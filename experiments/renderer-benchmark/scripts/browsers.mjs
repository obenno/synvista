import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { accessSync, constants as fsConstants, readFileSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { sha256Buffer } from "./env-manifest.mjs";

const SWAP_PRESENTATION_EVENT_PATTERNS = [
  /^SwapBuffers$/i,
  /SwapBuffers$/i,
  /^Presentation$/i,
  /DisplayCompositor/i,
  /DrawAndSwap$/i,
];

const MAX_STDERR_BYTES = 32 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".map": "application/json; charset=utf-8",
};

export const CDP_TRACE_CATEGORIES = [
  "devtools.timeline",
  "blink.user_timing",
  "cc",
  "viz",
  "gpu",
  "latencyInfo",
  "benchmark",
];

function getPipelineReporterState(ev) {
  return ev?.args?.frame_reporter?.state ?? ev?.args?.chrome_frame_reporter?.state ?? null;
}

function isRejectedPipelineState(state) {
  return (
    typeof state === "string" && (state.includes("DROPPED") || state.includes("NO_UPDATE_DESIRED"))
  );
}

function getAsyncEventKey(ev) {
  const pidPart = typeof ev.pid === "number" ? String(ev.pid) : "none";
  const idPart = ev.id2?.local ?? ev.id2?.global ?? ev.id ?? "none";
  return `${pidPart}:${String(idPart)}`;
}

function eventEndTsUs(ev) {
  const dur = typeof ev.dur === "number" && Number.isFinite(ev.dur) && ev.dur > 0 ? ev.dur : 0;
  return ev.ts + dur;
}

function extractCompositorPresentationRecords(events) {
  const records = [];
  const asyncEvents = [];

  for (let idx = 0; idx < events.length; idx++) {
    const ev = events[idx];
    if (
      !ev ||
      typeof ev !== "object" ||
      typeof ev.name !== "string" ||
      typeof ev.ts !== "number" ||
      !Number.isFinite(ev.ts)
    ) {
      continue;
    }

    if (/^PipelineReporter$/i.test(ev.name)) {
      if (ev.ph === "X") {
        const state = getPipelineReporterState(ev);
        if (!isRejectedPipelineState(state)) {
          records.push({
            name: ev.name,
            startTsUs: ev.ts,
            beginTsUs: ev.ts,
            submitTsUs: null,
            endTsUs: eventEndTsUs(ev),
            pid: typeof ev.pid === "number" ? ev.pid : null,
            isPipelineReporter: true,
          });
        }
      } else if (ev.ph === "b" || ev.ph === "e") {
        asyncEvents.push({ ev, idx });
      }
      continue;
    }

    if (ev.name === "SubmitCompositorFrameToPresentationCompositorFrame" && ev.ph === "b") {
      asyncEvents.push({ ev, idx });
      continue;
    }

    // For non-PipelineReporter compositor swap events, only accept completed "X" slices
    if (ev.ph === "X" && SWAP_PRESENTATION_EVENT_PATTERNS.some((re) => re.test(ev.name))) {
      records.push({
        name: ev.name,
        startTsUs: ev.ts,
        beginTsUs: ev.ts,
        submitTsUs: ev.ts,
        endTsUs: eventEndTsUs(ev),
        pid: typeof ev.pid === "number" ? ev.pid : null,
        isPipelineReporter: false,
      });
    }
  }

  // Pair PipelineReporter ph="b" and ph="e" chronologically per (pid, id2.local ?? id)
  asyncEvents.sort((a, b) => {
    if (a.ev.ts !== b.ev.ts) return a.ev.ts - b.ev.ts;
    const rank = (e) => {
      if (e.name === "PipelineReporter" && e.ph === "b") return 0;
      if (e.name === "SubmitCompositorFrameToPresentationCompositorFrame") return 1;
      return 2;
    };
    const dr = rank(a.ev) - rank(b.ev);
    return dr !== 0 ? dr : a.idx - b.idx;
  });

  const openPipelines = new Map();
  for (const { ev } of asyncEvents) {
    const key = getAsyncEventKey(ev);
    if (ev.name === "PipelineReporter" && ev.ph === "b") {
      let stack = openPipelines.get(key);
      if (!stack) {
        stack = [];
        openPipelines.set(key, stack);
      }
      stack.push({
        beginTsUs: ev.ts,
        submitTsUs: null,
        state: getPipelineReporterState(ev),
        pid: typeof ev.pid === "number" ? ev.pid : null,
        name: ev.name,
      });
    } else if (ev.name === "SubmitCompositorFrameToPresentationCompositorFrame") {
      const stack = openPipelines.get(key);
      const top = stack && stack.length > 0 ? stack[stack.length - 1] : null;
      if (top && top.submitTsUs === null && ev.ts >= top.beginTsUs) {
        top.submitTsUs = ev.ts;
      }
    } else if (ev.name === "PipelineReporter" && ev.ph === "e") {
      const stack = openPipelines.get(key);
      const open = stack && stack.length > 0 ? stack.pop() : null;
      if (!open || ev.ts < open.beginTsUs) {
        continue;
      }
      const state = open.state ?? getPipelineReporterState(ev);
      if (isRejectedPipelineState(state)) {
        continue;
      }
      records.push({
        name: open.name,
        startTsUs: open.submitTsUs ?? open.beginTsUs,
        beginTsUs: open.beginTsUs,
        submitTsUs: open.submitTsUs,
        endTsUs: ev.ts,
        pid: open.pid,
        isPipelineReporter: true,
      });
    }
  }

  records.sort((a, b) => a.endTsUs - b.endTsUs || a.startTsUs - b.startTsUs);
  return records;
}

function findMatchingPresentationRecord(
  presentations,
  commitEv,
  nextCommitTsUs = Number.POSITIVE_INFINITY,
) {
  const commitPid = typeof commitEv?.pid === "number" ? commitEv.pid : null;
  let firstPipe = null;
  let firstSwap = null;

  for (const rec of presentations) {
    if (rec.startTsUs < commitEv.ts || rec.endTsUs < commitEv.ts) {
      continue;
    }
    if (rec.startTsUs >= nextCommitTsUs) {
      continue;
    }
    if (rec.isPipelineReporter) {
      if (commitPid !== null && rec.pid !== null && rec.pid !== commitPid) {
        continue;
      }
      if (!firstPipe) {
        firstPipe = rec;
      }
    } else if (!firstSwap) {
      firstSwap = rec;
    }
    if (firstPipe && firstSwap) {
      break;
    }
  }

  // Prefer completed PipelineReporter ph="e" when it belongs to the same frame (started/submitted <= swap end)
  if (firstPipe && (!firstSwap || firstPipe.startTsUs <= firstSwap.endTsUs)) {
    return firstPipe;
  }
  return firstSwap ?? firstPipe ?? null;
}

function estimateFrameIntervalMs(presentations, displayRefreshHz) {
  if (
    typeof displayRefreshHz === "number" &&
    Number.isFinite(displayRefreshHz) &&
    displayRefreshHz > 0
  ) {
    return 1000 / displayRefreshHz;
  }
  if (presentations.length >= 2) {
    const deltas = [];
    for (let i = 1; i < presentations.length; i++) {
      const dMs = (presentations[i].endTsUs - presentations[i - 1].endTsUs) / 1000;
      if (dMs >= 4 && dMs <= 40) {
        deltas.push(dMs);
      }
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      return deltas[Math.floor(deltas.length / 2)];
    }
  }
  return 1000 / 60;
}

export function parseChromePresentationTrace(
  traceEvents,
  startMarkName,
  commitMarkName,
  options = {},
) {
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  const starts = [];
  const commits = [];

  for (const ev of events) {
    if (!ev || typeof ev !== "object" || typeof ev.ts !== "number" || !Number.isFinite(ev.ts)) {
      continue;
    }
    if (ev.name === startMarkName) {
      starts.push(ev);
    } else if (ev.name === commitMarkName) {
      commits.push(ev);
    }
  }

  const presentations = extractCompositorPresentationRecords(events);

  starts.sort((a, b) => a.ts - b.ts);
  commits.sort((a, b) => a.ts - b.ts);

  const pairs = [];
  let commitCursor = 0;
  for (let i = 0; i < starts.length; i++) {
    const startEv = starts[i];
    const nextStartTs = i + 1 < starts.length ? starts[i + 1].ts : Number.POSITIVE_INFINITY;
    while (commitCursor < commits.length && commits[commitCursor].ts < startEv.ts) {
      commitCursor++;
    }
    if (commitCursor >= commits.length || commits[commitCursor].ts > nextStartTs) {
      continue;
    }
    const commitEv = commits[commitCursor];
    commitCursor++;

    const presentRec = findMatchingPresentationRecord(presentations, commitEv);
    const presentTsUs = presentRec ? presentRec.endTsUs : null;
    const semanticCommitMs = (commitEv.ts - startEv.ts) / 1000;
    const presentationMs = presentTsUs !== null ? (presentTsUs - startEv.ts) / 1000 : null;
    const commitToPresentMs = presentTsUs !== null ? (presentTsUs - commitEv.ts) / 1000 : null;

    pairs.push({
      startTsUs: startEv.ts,
      commitTsUs: commitEv.ts,
      presentTsUs,
      semanticCommitMs,
      presentationMs,
      commitToPresentMs,
      presentationEventName: presentRec ? presentRec.name : null,
    });
  }

  const frameIntervalMs = estimateFrameIntervalMs(presentations, options.displayRefreshHz);
  const quantizationUncertaintyMs = 0.5 * frameIntervalMs;
  const latest = pairs.length > 0 ? pairs[pairs.length - 1] : null;
  const hasPresentationEvidence = pairs.some((p) => p.presentTsUs !== null);

  return {
    hasPresentationEvidence,
    semanticCommitMs: latest ? latest.semanticCommitMs : null,
    presentationMs: latest ? latest.presentationMs : null,
    commitToPresentMs: latest ? latest.commitToPresentMs : null,
    presentationEventName: latest ? latest.presentationEventName : null,
    frameIntervalMs,
    quantizationUncertaintyMs,
    pairs,
  };
}

export function parseChromeStepPresentationTrace(traceEvents, stepIds, options = {}) {
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  const ids = Array.isArray(stepIds) ? stepIds : [];
  const markPrefix = options.markPrefix ?? "synvista:action";

  const startByName = new Map();
  const commitByName = new Map();

  for (const ev of events) {
    if (!ev || typeof ev !== "object" || typeof ev.ts !== "number" || !Number.isFinite(ev.ts)) {
      continue;
    }
    if (typeof ev.name === "string" && ev.name.startsWith(`${markPrefix}-start-`)) {
      const existing = startByName.get(ev.name);
      if (!existing || ev.ts > existing.ts) startByName.set(ev.name, ev);
    } else if (typeof ev.name === "string" && ev.name.startsWith(`${markPrefix}-commit-`)) {
      const existing = commitByName.get(ev.name);
      if (!existing || ev.ts > existing.ts) commitByName.set(ev.name, ev);
    }
  }

  const presentations = extractCompositorPresentationRecords(events);

  const resolved = ids.map((stepId) => {
    const startEv = startByName.get(`${markPrefix}-start-${stepId}`) ?? null;
    const commitEv = commitByName.get(`${markPrefix}-commit-${stepId}`) ?? null;
    return { stepId, startEv, commitEv };
  });

  const steps = resolved.map((entry, idx) => {
    const { stepId, startEv, commitEv } = entry;
    if (!startEv || !commitEv || commitEv.ts < startEv.ts) {
      return {
        stepId,
        startTsUs: startEv ? startEv.ts : null,
        commitTsUs: commitEv ? commitEv.ts : null,
        presentTsUs: null,
        semanticCommitMs: null,
        presentationMs: null,
        commitToPresentMs: null,
        presentationEventName: null,
      };
    }

    // Bound search window by the next step's commit timestamp so a no-op step
    // without a compositor swap never borrows a subsequent step's presentation event.
    let nextCommitTsUs = Number.POSITIVE_INFINITY;
    for (let j = idx + 1; j < resolved.length; j++) {
      const nc = resolved[j].commitEv;
      if (nc && nc.ts > commitEv.ts) {
        nextCommitTsUs = nc.ts;
        break;
      }
    }

    const presentRec = findMatchingPresentationRecord(presentations, commitEv, nextCommitTsUs);
    const presentTsUs = presentRec ? presentRec.endTsUs : null;
    const semanticCommitMs = (commitEv.ts - startEv.ts) / 1000;
    const presentationMs = presentTsUs !== null ? (presentTsUs - startEv.ts) / 1000 : null;
    const commitToPresentMs = presentTsUs !== null ? (presentTsUs - commitEv.ts) / 1000 : null;

    return {
      stepId,
      startTsUs: startEv.ts,
      commitTsUs: commitEv.ts,
      presentTsUs,
      semanticCommitMs,
      presentationMs,
      commitToPresentMs,
      presentationEventName: presentRec ? presentRec.name : null,
    };
  });

  const frameIntervalMs = estimateFrameIntervalMs(presentations, options.displayRefreshHz);
  return {
    hasPresentationEvidence: steps.some((s) => s.presentTsUs !== null),
    frameIntervalMs,
    quantizationUncertaintyMs: 0.5 * frameIntervalMs,
    steps,
  };
}

export function applyChromeMountPresentationTrace(stageTimings, traceEvents, options = {}) {
  const base = {
    ...stageTimings,
    presentationMs: stageTimings?.presentationMs ?? null,
    firstUsableDisplayFromValidatedMs: stageTimings?.firstUsableDisplayFromValidatedMs ?? null,
    firstUsableDisplayRawMs: stageTimings?.firstUsableDisplayRawMs ?? null,
  };

  const parsed = parseChromePresentationTrace(
    traceEvents,
    "synvista:mount-start",
    "synvista:mount-commit",
    options,
  );
  const latest = parsed.pairs.length > 0 ? parsed.pairs[parsed.pairs.length - 1] : null;
  if (!parsed.hasPresentationEvidence || !latest || latest.presentTsUs === null) {
    return {
      ...base,
      hasPresentationEvidence: false,
    };
  }

  const presentTsUs = latest.presentTsUs;
  const presentationMs = Math.max(0, (presentTsUs - latest.commitTsUs) / 1000);
  const firstUsableDisplayRawMs = Math.max(0, (presentTsUs - latest.startTsUs) / 1000);

  // Use the EARLIEST synvista:validated-snapshot within [mount-start, mount-commit]
  // so shared and independent mounts both anchor to chart 0's validated snapshot and
  // firstUsableDisplayRawMs >= firstUsableDisplayFromValidatedMs >= presentationMs always holds.
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  let earliestValidatedTsUs = null;
  for (const ev of events) {
    if (
      ev &&
      ev.name === "synvista:validated-snapshot" &&
      typeof ev.ts === "number" &&
      Number.isFinite(ev.ts) &&
      ev.ts >= latest.startTsUs &&
      ev.ts <= latest.commitTsUs
    ) {
      if (earliestValidatedTsUs === null || ev.ts < earliestValidatedTsUs) {
        earliestValidatedTsUs = ev.ts;
      }
    }
  }

  const extraChart1ValidateMs =
    typeof stageTimings?.chart1ValidateDetachMs === "number" &&
    Number.isFinite(stageTimings.chart1ValidateDetachMs) &&
    stageTimings.chart1ValidateDetachMs > 0
      ? stageTimings.chart1ValidateDetachMs
      : 0;

  const firstUsableDisplayFromValidatedMs =
    earliestValidatedTsUs !== null
      ? Math.max(
          presentationMs,
          (presentTsUs - earliestValidatedTsUs) / 1000 - extraChart1ValidateMs,
        )
      : firstUsableDisplayRawMs;

  return {
    ...base,
    presentationMs,
    firstUsableDisplayRawMs,
    firstUsableDisplayFromValidatedMs,
    hasPresentationEvidence: true,
  };
}

function estimateGeckoFrameIntervalMs(vsyncTimestamps, displayRefreshHz) {
  if (vsyncTimestamps.length >= 2) {
    const sorted = [...vsyncTimestamps].sort((a, b) => a - b);
    const deltas = [];
    for (let i = 1; i < sorted.length; i++) {
      const dMs = sorted[i] - sorted[i - 1];
      if (dMs >= 4 && dMs <= 40) {
        deltas.push(dMs);
      }
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      return deltas[Math.floor(deltas.length / 2)];
    }
  }
  if (
    typeof displayRefreshHz === "number" &&
    Number.isFinite(displayRefreshHz) &&
    displayRefreshHz > 0
  ) {
    return 1000 / displayRefreshHz;
  }
  return 1000 / 60;
}

export function parseFirefoxGeckoProfile(profileJson, markSpecs, options = {}) {
  const specs = Array.isArray(markSpecs) ? markSpecs : [];
  const rootStartTime =
    typeof profileJson?.meta?.startTime === "number" && Number.isFinite(profileJson.meta.startTime)
      ? profileJson.meta.startTime
      : 0;

  const userTimingMarks = new Map();
  const vsyncTimestamps = [];
  const presentationEvents = [];

  const processes = [];
  if (profileJson && typeof profileJson === "object") {
    processes.push({ proc: profileJson, offsetMs: 0, isRoot: true });
    if (Array.isArray(profileJson.processes)) {
      for (const proc of profileJson.processes) {
        if (!proc || typeof proc !== "object") continue;
        const procStart =
          typeof proc?.meta?.startTime === "number" && Number.isFinite(proc.meta.startTime)
            ? proc.meta.startTime
            : rootStartTime;
        processes.push({ proc, offsetMs: procStart - rootStartTime, isRoot: false });
      }
    }
  }

  for (const { proc, offsetMs, isRoot } of processes) {
    const threads = Array.isArray(proc.threads) ? proc.threads : [];
    for (const thread of threads) {
      if (!thread || typeof thread !== "object") continue;
      const markers = thread.markers;
      const rows = Array.isArray(markers?.data) ? markers.data : [];
      if (rows.length === 0) continue;

      const schema = markers.schema ?? {};
      const nameIdx = typeof schema.name === "number" ? schema.name : 0;
      const startIdx = typeof schema.startTime === "number" ? schema.startTime : 1;
      const endIdx = typeof schema.endTime === "number" ? schema.endTime : 2;
      const phaseIdx = typeof schema.phase === "number" ? schema.phase : 3;
      const dataIdx = typeof schema.data === "number" ? schema.data : 5;
      const strings = Array.isArray(thread.stringTable)
        ? thread.stringTable
        : Array.isArray(thread.stringArray)
          ? thread.stringArray
          : [];
      const threadName = typeof thread.name === "string" ? thread.name : "";

      const openIntervalStacks = new Map();

      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const rawName = row[nameIdx];
        const markerName =
          typeof rawName === "number" ? (strings[rawName] ?? "") : String(rawName ?? "");
        const startRaw = row[startIdx];
        const endRaw = row[endIdx];
        const phase = row[phaseIdx];
        const data = row[dataIdx];

        // Collect UserTiming marks across ALL processes aligned to ROOT clock
        if (
          data &&
          typeof data === "object" &&
          data.type === "UserTiming" &&
          data.entryType !== "measure" &&
          typeof data.name === "string" &&
          typeof startRaw === "number" &&
          Number.isFinite(startRaw)
        ) {
          const rootMs = offsetMs + startRaw;
          let list = userTimingMarks.get(data.name);
          if (!list) {
            list = [];
            userTimingMarks.set(data.name, list);
          }
          list.push(rootMs);
        }

        if (!isRoot) continue;

        if (threadName === "Compositor") {
          if (
            markerName === "VsyncTimestamp" &&
            phase === 0 &&
            typeof startRaw === "number" &&
            Number.isFinite(startRaw)
          ) {
            vsyncTimestamps.push(startRaw);
          } else if (
            markerName === "ContentPaint Payload Presented" ||
            markerName === "CONTENT_FRAME_TIME"
          ) {
            const priority = markerName === "ContentPaint Payload Presented" ? 1 : 2;
            if (
              phase === 1 &&
              typeof startRaw === "number" &&
              Number.isFinite(startRaw) &&
              typeof endRaw === "number" &&
              Number.isFinite(endRaw) &&
              endRaw >= startRaw
            ) {
              presentationEvents.push({
                name: markerName,
                startRootMs: startRaw,
                endRootMs: endRaw,
                source: "Compositor",
                priority,
              });
            } else if (phase === 2 && typeof startRaw === "number" && Number.isFinite(startRaw)) {
              let stack = openIntervalStacks.get(markerName);
              if (!stack) {
                stack = [];
                openIntervalStacks.set(markerName, stack);
              }
              stack.push(startRaw);
            } else if (phase === 3) {
              const stack = openIntervalStacks.get(markerName);
              const openStart = stack && stack.length > 0 ? stack.pop() : null;
              const endTs =
                typeof endRaw === "number" && Number.isFinite(endRaw)
                  ? endRaw
                  : typeof startRaw === "number" && Number.isFinite(startRaw)
                    ? startRaw
                    : null;
              if (openStart !== null && endTs !== null && endTs >= openStart) {
                presentationEvents.push({
                  name: markerName,
                  startRootMs: openStart,
                  endRootMs: endTs,
                  source: "Compositor",
                  priority,
                });
              }
            }
          }
        } else if (threadName === "Renderer") {
          if (/^Composite(?:\s+#\d+)?$/.test(markerName)) {
            if (
              phase === 1 &&
              typeof startRaw === "number" &&
              Number.isFinite(startRaw) &&
              typeof endRaw === "number" &&
              Number.isFinite(endRaw) &&
              endRaw >= startRaw
            ) {
              presentationEvents.push({
                name: markerName,
                startRootMs: startRaw,
                endRootMs: endRaw,
                source: "Renderer",
                priority: 3,
              });
            } else if (phase === 2 && typeof startRaw === "number" && Number.isFinite(startRaw)) {
              let stack = openIntervalStacks.get(markerName);
              if (!stack) {
                stack = [];
                openIntervalStacks.set(markerName, stack);
              }
              stack.push(startRaw);
            } else if (phase === 3) {
              const stack = openIntervalStacks.get(markerName);
              const openStart = stack && stack.length > 0 ? stack.pop() : null;
              const endTs =
                typeof endRaw === "number" && Number.isFinite(endRaw)
                  ? endRaw
                  : typeof startRaw === "number" && Number.isFinite(startRaw)
                    ? startRaw
                    : null;
              if (openStart !== null && endTs !== null && endTs >= openStart) {
                presentationEvents.push({
                  name: markerName,
                  startRootMs: openStart,
                  endRootMs: endTs,
                  source: "Renderer",
                  priority: 3,
                });
              }
            }
          }
        }
      }
    }
  }

  for (const list of userTimingMarks.values()) {
    list.sort((a, b) => a - b);
  }
  presentationEvents.sort((a, b) => a.endRootMs - b.endRootMs || a.startRootMs - b.startRootMs);

  const frameIntervalMs = estimateGeckoFrameIntervalMs(vsyncTimestamps, options.displayRefreshHz);

  const resolveMarkLatest = (name) => {
    const list = userTimingMarks.get(name);
    return list && list.length > 0 ? list[list.length - 1] : null;
  };

  const resolveValidatedEarliestInWindow = (validatedMark, startRootMs, commitRootMs) => {
    const searchNames = validatedMark
      ? validatedMark === "synvista:validated-snapshot"
        ? ["synvista:validated-snapshot"]
        : [validatedMark, "synvista:validated-snapshot"]
      : [];
    for (const markName of searchNames) {
      const list = userTimingMarks.get(markName);
      if (!list) continue;
      for (const ts of list) {
        if (ts >= startRootMs - 0.5 && ts <= commitRootMs + 0.5) {
          return ts;
        }
      }
    }
    return null;
  };

  // Pre-resolve start/commit timestamps so sequential bounding can bound by next spec's commit
  const resolvedSpecs = specs.map((spec) => {
    const startRootMs = resolveMarkLatest(spec.startMark);
    const commitRootMs = resolveMarkLatest(spec.commitMark);
    return { spec, startRootMs, commitRootMs };
  });

  const results = {};
  let anyMatched = false;

  for (let i = 0; i < resolvedSpecs.length; i++) {
    const { spec, startRootMs, commitRootMs } = resolvedSpecs[i];
    if (startRootMs === null || commitRootMs === null || commitRootMs < startRootMs) {
      results[spec.key] = {
        startRootMs,
        commitRootMs,
        validatedRootMs: null,
        presentEndRootMs: null,
        commitMs: null,
        commitToPresentMs: null,
        presentationMs: null,
        fromValidatedMs: null,
        matchedEventName: null,
        hasPresentationEvidence: false,
      };
      continue;
    }

    let nextCommitRootMs = Number.POSITIVE_INFINITY;
    if (options.sequential) {
      for (let j = i + 1; j < resolvedSpecs.length; j++) {
        const nc = resolvedSpecs[j].commitRootMs;
        if (nc !== null && nc > commitRootMs) {
          nextCommitRootMs = nc;
          break;
        }
      }
    }

    let firstContentPaint = null;
    let firstContentFrameTime = null;
    let firstComposite = null;

    for (const ev of presentationEvents) {
      if (ev.endRootMs < commitRootMs) continue;
      if (ev.startRootMs < startRootMs - 1) continue;
      if (ev.startRootMs >= nextCommitRootMs) continue;

      if (ev.priority === 1 && !firstContentPaint) {
        firstContentPaint = ev;
      } else if (ev.priority === 2 && !firstContentFrameTime) {
        firstContentFrameTime = ev;
      } else if (ev.priority === 3 && !firstComposite) {
        firstComposite = ev;
      }
      if (firstContentPaint && firstContentFrameTime && firstComposite) {
        break;
      }
    }

    let matched = null;
    if (
      firstContentPaint &&
      (!firstComposite || firstContentPaint.endRootMs <= firstComposite.endRootMs + frameIntervalMs)
    ) {
      matched = firstContentPaint;
    } else if (
      firstContentFrameTime &&
      (!firstComposite ||
        firstContentFrameTime.endRootMs <= firstComposite.endRootMs + frameIntervalMs)
    ) {
      matched = firstContentFrameTime;
    } else {
      matched = firstComposite ?? firstContentPaint ?? firstContentFrameTime ?? null;
    }

    const validatedRootMs = resolveValidatedEarliestInWindow(
      spec.validatedMark,
      startRootMs,
      commitRootMs,
    );
    const commitMs = commitRootMs - startRootMs;
    const presentEndRootMs = matched ? matched.endRootMs : null;
    const presentationMs = presentEndRootMs !== null ? presentEndRootMs - startRootMs : null;
    const commitToPresentMs = presentEndRootMs !== null ? presentEndRootMs - commitRootMs : null;
    const fromValidatedMs =
      validatedRootMs !== null && presentEndRootMs !== null
        ? presentEndRootMs - validatedRootMs
        : null;

    if (matched) anyMatched = true;

    results[spec.key] = {
      startRootMs,
      commitRootMs,
      validatedRootMs,
      presentEndRootMs,
      commitMs,
      commitToPresentMs,
      presentationMs,
      fromValidatedMs,
      matchedEventName: matched ? matched.name : null,
      hasPresentationEvidence: matched !== null,
    };
  }

  return {
    hasPresentationEvidence: specs.length > 0 ? anyMatched : presentationEvents.length > 0,
    frameIntervalMs,
    quantizationUncertaintyMs: 0.5 * frameIntervalMs,
    compositorEventCount: presentationEvents.length,
    vsyncCount: vsyncTimestamps.length,
    results,
  };
}

export function applyFirefoxMountPresentationTrace(stageTimings, parsedSample) {
  const base = {
    ...stageTimings,
    presentationMs: null,
    firstUsableDisplayFromValidatedMs: null,
    firstUsableDisplayRawMs: null,
  };

  if (
    !parsedSample ||
    !parsedSample.hasPresentationEvidence ||
    typeof parsedSample.presentationMs !== "number" ||
    !Number.isFinite(parsedSample.presentationMs) ||
    typeof parsedSample.commitToPresentMs !== "number" ||
    !Number.isFinite(parsedSample.commitToPresentMs)
  ) {
    return {
      ...base,
      hasPresentationEvidence: false,
    };
  }

  const presentationMs = Math.max(0, parsedSample.commitToPresentMs);
  const firstUsableDisplayRawMs = Math.max(presentationMs, parsedSample.presentationMs);
  const extraChart1ValidateMs =
    typeof stageTimings?.chart1ValidateDetachMs === "number" &&
    Number.isFinite(stageTimings.chart1ValidateDetachMs) &&
    stageTimings.chart1ValidateDetachMs > 0
      ? stageTimings.chart1ValidateDetachMs
      : 0;
  const firstUsableDisplayFromValidatedMs =
    typeof parsedSample.fromValidatedMs === "number" &&
    Number.isFinite(parsedSample.fromValidatedMs)
      ? Math.max(presentationMs, parsedSample.fromValidatedMs - extraChart1ValidateMs)
      : firstUsableDisplayRawMs;

  return {
    ...base,
    presentationMs,
    firstUsableDisplayRawMs,
    firstUsableDisplayFromValidatedMs,
    hasPresentationEvidence: true,
  };
}

async function loadStaticAssets(distAppDir) {
  const assets = new Map();
  const inventory = {};

  async function walk(dir, relPrefix) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const urlPath = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(abs, urlPath);
      } else if (entry.isFile()) {
        const body = await readFile(abs);
        const ext = path.extname(entry.name).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
        assets.set(urlPath, { body, contentType });
        inventory[urlPath] = { sha256: sha256Buffer(body), bytes: body.byteLength };
      }
    }
  }

  await walk(distAppDir, "");
  return { assets, inventory };
}

async function resolveFullReferenceVariantBuffer(fullRefDir, variant) {
  if (!fullRefDir) return null;
  if (variant !== "referenceFiltered" && variant !== "unfiltered") {
    return null;
  }

  const directCandidates = [
    path.join(fullRefDir, `${variant}.json`),
    path.join(fullRefDir, "datasets.json"),
    path.join(fullRefDir, "full.json"),
  ];

  for (const candidatePath of directCandidates) {
    let raw;
    try {
      raw = await readFile(candidatePath, "utf8");
    } catch {
      continue;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      if ("schemaVersion" in parsed) {
        return Buffer.from(JSON.stringify(parsed), "utf8");
      }
      if (variant in parsed && parsed[variant] && typeof parsed[variant] === "object") {
        return Buffer.from(JSON.stringify(parsed[variant]), "utf8");
      }
      // tools/fixtures/convert.mjs --full writes { [datasetId]: { unfiltered, referenceFiltered } }
      for (const value of Object.values(parsed)) {
        if (value && typeof value === "object" && variant in value) {
          return Buffer.from(JSON.stringify(value[variant]), "utf8");
        }
      }
    }
  }
  return null;
}

export async function startBenchmarkServer({
  distAppDir,
  fullRefDir = null,
  compactDatasetsPath = null,
  host = "127.0.0.1",
}) {
  const { assets, inventory } = await loadStaticAssets(distAppDir);
  const fullRefCache = new Map();
  let compactDatasetsCache = undefined;
  const compactVariantBufCache = new Map();

  const loadCompactDatasets = async () => {
    if (compactDatasetsCache !== undefined) return compactDatasetsCache;
    if (!compactDatasetsPath) {
      compactDatasetsCache = null;
      return null;
    }
    try {
      const raw = await readFile(compactDatasetsPath, "utf8");
      const parsed = JSON.parse(raw);
      compactDatasetsCache = parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      compactDatasetsCache = null;
    }
    return compactDatasetsCache;
  };

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Cache-Control": "no-store" }).end();
        return;
      }
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = reqUrl.pathname;

      if (pathname.startsWith("/api/compact-reference/")) {
        const rest = pathname.slice("/api/compact-reference/".length);
        const parts = rest.split("/");
        if (parts.length !== 2) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Invalid compact reference path");
          return;
        }
        const caseId = decodeURIComponent(parts[0]);
        const variant = decodeURIComponent(parts[1]);
        if (variant !== "referenceFiltered" && variant !== "unfiltered") {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Unknown compact variant");
          return;
        }
        const cacheKey = `${caseId}\0${variant}`;
        let buf = compactVariantBufCache.get(cacheKey);
        if (buf === undefined) {
          const allCompact = await loadCompactDatasets();
          if (
            allCompact &&
            Object.hasOwn(allCompact, caseId) &&
            allCompact[caseId] &&
            typeof allCompact[caseId] === "object" &&
            Object.hasOwn(allCompact[caseId], variant)
          ) {
            buf = Buffer.from(JSON.stringify(allCompact[caseId][variant]), "utf8");
          } else {
            buf = null;
          }
          compactVariantBufCache.set(cacheKey, buf);
        }
        if (!buf) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Compact reference not found");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        res.end(req.method === "HEAD" ? undefined : buf);
        return;
      }

      if (pathname.startsWith("/api/full-reference/")) {
        const variant = decodeURIComponent(pathname.slice("/api/full-reference/".length));
        if (variant !== "referenceFiltered" && variant !== "unfiltered") {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Unknown variant");
          return;
        }
        let buf = fullRefCache.get(variant);
        if (buf === undefined) {
          buf = await resolveFullReferenceVariantBuffer(fullRefDir, variant);
          fullRefCache.set(variant, buf);
        }
        if (!buf) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Full reference not available");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        res.end(req.method === "HEAD" ? undefined : buf);
        return;
      }

      const lookupPath = pathname === "/" ? "/index.html" : pathname;
      const asset = assets.get(lookupPath);
      if (!asset) {
        res.writeHead(404, { "Cache-Control": "no-store" }).end("Not Found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": asset.contentType,
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(req.method === "HEAD" ? undefined : asset.body);
    } catch (error) {
      res.writeHead(500, { "Cache-Control": "no-store" }).end(String(error));
    }
  });

  server.listen(0, host);
  await once(server, "listening");
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const url = `http://${host}:${port}/`;

  return {
    url,
    port,
    assetInventory: inventory,
    async close() {
      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err && err.code !== "ERR_SERVER_NOT_RUNNING") reject(err);
          else resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}

export function buildChromeLaunchArgs({ headless, env = process.env }) {
  // ZERO experimental GPU-enabling flags (S4 strict rule).
  // When headed (!headless), strip Playwright's software/SwiftShader overrides so native vendor GPU defaults apply.
  const ignoreDefaultArgs = headless
    ? []
    : [
        "--use-gl=angle",
        "--use-angle=swiftshader-webgl",
        "--enable-unsafe-swiftshader",
        "--disable-gpu",
        "--ozone-platform=headless",
      ];
  const args = ["--no-first-run", "--no-default-browser-check"];
  // Pure Wayland backend selection when headed and DISPLAY is unset (display backend selection, NOT an experimental GPU flag)
  if (!headless && env?.WAYLAND_DISPLAY && !env?.DISPLAY) {
    args.push("--ozone-platform=wayland");
  }
  return {
    ignoreDefaultArgs,
    args,
  };
}

function isExecutable(filePath) {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function queryVersionCommand(binary, args = ["--version"]) {
  try {
    const out = execFileSync(binary, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10_000,
    });
    return out.trim().split("\n")[0]?.trim() ?? "unknown";
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout).trim() : "";
    if (stdout) return stdout.split("\n")[0]?.trim() ?? "unknown";
    return "unknown";
  }
}

export function resolveNativeChromeBinary() {
  const candidate = process.env.SYNVISTA_CHROME_BIN || "/opt/google/chrome/google-chrome";
  const exists = isExecutable(candidate);
  const versionRaw = exists ? queryVersionCommand(candidate, ["--version"]) : "missing";
  const versionMatch = /(\d+\.\d+\.\d+\.\d+)/.exec(versionRaw);
  return {
    binaryPath: candidate,
    exists,
    version: versionMatch ? versionMatch[1] : versionRaw,
    versionRaw,
    channel: "native-chrome",
  };
}

export function resolveNativeFirefoxBinaries() {
  const firefoxBin =
    process.env.SYNVISTA_FIREFOX_BIN || "/snap/firefox/current/usr/lib/firefox/firefox";
  const geckodriverBin = process.env.SYNVISTA_GECKODRIVER_BIN || "/snap/bin/geckodriver";
  const firefoxExists = isExecutable(firefoxBin);
  const geckodriverExists = isExecutable(geckodriverBin);
  const versionRaw = firefoxExists ? queryVersionCommand(firefoxBin, ["--version"]) : "missing";
  const versionMatch = /(\d+\.\d+(?:\.\d+)?)/.exec(versionRaw);
  const geckodriverVersion = geckodriverExists
    ? queryVersionCommand(geckodriverBin, ["--version"])
    : "missing";
  let snapRev = null;
  let buildId = null;
  let resolvedBinaryPath = firefoxBin;
  if (firefoxExists) {
    try {
      resolvedBinaryPath = realpathSync(firefoxBin);
      const revMatch = /\/snap\/firefox\/(\d+)\//.exec(resolvedBinaryPath);
      if (revMatch) snapRev = revMatch[1];
      const appIniPath = path.join(path.dirname(resolvedBinaryPath), "application.ini");
      const appIni = readFileSync(appIniPath, "utf8");
      const bidMatch = /^BuildID=(\S+)/m.exec(appIni);
      if (bidMatch) buildId = bidMatch[1];
    } catch {
      // application.ini or realpath optional
    }
  }
  return {
    firefoxBin,
    resolvedBinaryPath,
    snapRev,
    buildId,
    geckodriverBin,
    firefoxExists,
    geckodriverExists,
    version: versionMatch ? versionMatch[1] : versionRaw,
    versionRaw,
    geckodriverVersion,
    channel: "native-firefox",
  };
}

export async function launchChromeSession({
  executablePath,
  headless,
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
  channel = "native-chrome",
}) {
  const { chromium } = await import("playwright");
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "synvista-chrome-profile-"));
  const { ignoreDefaultArgs, args } = buildChromeLaunchArgs({ headless });

  let context = null;
  let page = null;
  let cdp = null;
  let browserVersion = "unknown";
  let browserRevision = null;
  let effectiveLaunchArgs = [...args, ...(headless ? ["--headless"] : [])];

  try {
    context = await chromium.launchPersistentContext(profileDir, {
      executablePath: executablePath || undefined,
      headless,
      ignoreDefaultArgs,
      args,
      viewport,
      deviceScaleFactor: dpr,
      timeout: 30_000,
    });

    page = context.pages()[0] ?? (await context.newPage());
    cdp = await context.newCDPSession(page);
    try {
      const ver = await cdp.send("Browser.getVersion");
      browserVersion = ver.product || ver.jsVersion || "unknown";
      browserRevision = ver.revision || null;
    } catch {
      browserVersion = "unknown";
    }
    try {
      const procArgs = await cdp.send("SystemInfo.getProcessInfo").catch(() => null);
      if (procArgs && Array.isArray(procArgs.processInfo)) {
        // Keep configured args explicit; effective Chrome flags are already bounded by ignoreDefaultArgs
      }
    } catch {
      // ignore optional CDP SystemInfo
    }
  } catch (error) {
    if (context) {
      await context.close().catch(() => {});
    }
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  let tracingActive = false;
  let collectedChunks = [];
  let traceCompleteResolve = null;

  cdp.on("Tracing.dataCollected", (payload) => {
    if (Array.isArray(payload?.value)) {
      collectedChunks.push(...payload.value);
    }
  });
  cdp.on("Tracing.tracingComplete", () => {
    if (traceCompleteResolve) {
      traceCompleteResolve();
      traceCompleteResolve = null;
    }
  });

  return {
    ok: true,
    browserName: "chrome",
    dpr,
    browserInfo: {
      browserName: "chrome",
      browserVersion,
      browserRevision,
      browserChannel: channel,
      browserBinaryPath: executablePath || "playwright-bundled-chromium",
      launchArgs: effectiveLaunchArgs,
      ignoredDefaultArgs: ignoreDefaultArgs,
      profileDir,
    },
    page,
    cdp,
    async goto(url) {
      await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    },
    async evaluate(fn, arg) {
      return await page.evaluate(fn, arg);
    },
    async startTracing() {
      if (tracingActive) return;
      collectedChunks = [];
      await cdp.send("Tracing.start", {
        transferMode: "ReportEvents",
        traceConfig: {
          recordMode: "recordUntilFull",
          includedCategories: CDP_TRACE_CATEGORIES,
        },
      });
      tracingActive = true;
    },
    async stopTracing() {
      if (!tracingActive) return [];
      const done = new Promise((resolve) => {
        traceCompleteResolve = resolve;
      });
      try {
        await cdp.send("Tracing.end");
        await Promise.race([done, sleep(5000)]);
      } finally {
        traceCompleteResolve = null;
        tracingActive = false;
      }
      const events = collectedChunks;
      collectedChunks = [];
      return events;
    },
    async pressKey(key) {
      await page.keyboard.press(key);
    },
    async clickPoint(x, y) {
      await page.mouse.click(x, y);
    },
    async mouseMove(x, y) {
      await page.mouse.move(x, y);
    },
    async close() {
      try {
        if (tracingActive) {
          await cdp.send("Tracing.end").catch(() => {});
          tracingActive = false;
        }
      } finally {
        await context.close().catch(() => {});
        await rm(profileDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function wdRequest(baseUrl, method, endpoint, body = undefined) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`WebDriver non-JSON response (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const msg = json?.value?.message || json?.value?.error || text.slice(0, 200);
    throw new Error(`WebDriver ${method} ${endpoint} failed (${res.status}): ${msg}`);
  }
  return json.value;
}

const WEBDRIVER_KEY_MAP = {
  ArrowDown: "\uE015",
  ArrowUp: "\uE013",
  ArrowLeft: "\uE012",
  ArrowRight: "\uE014",
  Enter: "\uE007",
  Escape: "\uE00C",
  Tab: "\uE004",
  Space: "\uE00D",
  Home: "\uE011",
  End: "\uE010",
};

export async function makeSafeGeckoProfilePath(outDir, tag = "profile") {
  const home = os.homedir();
  const resolvedOut = path.resolve(outDir);
  const safeTag = String(tag).replace(/[^a-zA-Z0-9._-]+/g, "-");
  const filename = `.tmp-gecko-profile-${safeTag}-${process.pid}-${Date.now()}.json`;
  // Snap Firefox AppArmor confinement blocks writes to /tmp; keep profile under $HOME!
  if (resolvedOut === home || resolvedOut.startsWith(home + path.sep)) {
    await mkdir(resolvedOut, { recursive: true });
    return path.join(resolvedOut, filename);
  }
  const fallbackDir = path.join(home, ".cache", "synvista-gecko-profiles");
  await mkdir(fallbackDir, { recursive: true });
  return path.join(fallbackDir, filename);
}

export async function launchFirefoxSession({
  firefoxBin,
  geckodriverBin,
  headless,
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
  geckoProfilePath = null,
}) {
  const resolved = resolveNativeFirefoxBinaries();
  const ffBin = firefoxBin || resolved.firefoxBin;
  const gdBin = geckodriverBin || resolved.geckodriverBin;

  if (!isExecutable(ffBin) || !isExecutable(gdBin)) {
    return {
      ok: false,
      browserName: "firefox",
      blockedReason: !isExecutable(ffBin)
        ? `native-firefox-binary-missing:${ffBin}`
        : `geckodriver-binary-missing:${gdBin}`,
      error: "Native Firefox or geckodriver binary not found",
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        launchArgs: headless ? ["-headless"] : [],
      },
    };
  }

  if (geckoProfilePath) {
    await rm(geckoProfilePath, { force: true }).catch(() => {});
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const ffArgs = headless ? ["-headless"] : [];
  let stderrTail = "";

  const childEnv = { ...process.env };
  if (!headless && childEnv.WAYLAND_DISPLAY) {
    childEnv.MOZ_ENABLE_WAYLAND = "1";
  }
  if (geckoProfilePath) {
    childEnv.MOZ_PROFILER_STARTUP = "1";
    childEnv.MOZ_PROFILER_STARTUP_FILTERS = "GeckoMain,Compositor,Renderer";
    childEnv.MOZ_PROFILER_STARTUP_FEATURES = "nostacksampling";
    childEnv.MOZ_PROFILER_SHUTDOWN = geckoProfilePath;
  }

  const child = spawn(gdBin, ["--host", "127.0.0.1", "--port", String(port)], {
    stdio: ["ignore", "ignore", "pipe"],
    env: childEnv,
  });
  child.stderr.on("data", (chunk) => {
    stderrTail += chunk.toString("utf8");
    if (stderrTail.length > MAX_STDERR_BYTES) {
      stderrTail = stderrTail.slice(-MAX_STDERR_BYTES);
    }
  });

  // Wait for geckodriver /status readiness
  let ready = false;
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) break;
    try {
      const status = await wdRequest(baseUrl, "GET", "/status");
      if (status?.ready) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await sleep(150);
  }

  if (!ready) {
    child.kill("SIGKILL");
    return {
      ok: false,
      browserName: "firefox",
      blockedReason: "geckodriver-failed-to-start",
      error: stderrTail.trim() || "geckodriver did not become ready",
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        snapRev: resolved.snapRev,
        launchArgs: ffArgs,
      },
    };
  }

  let sessionId = null;
  let capabilities = {};
  let firefoxBuildId = null;
  let actualInnerViewport = null;
  try {
    // ZERO experimental GPU-enabling flags/prefs
    const sessionResp = await wdRequest(baseUrl, "POST", "/session", {
      capabilities: {
        alwaysMatch: {
          browserName: "firefox",
          "moz:firefoxOptions": {
            binary: ffBin,
            args: ffArgs,
            prefs: {
              "layout.css.devPixelsPerPx": String(dpr),
            },
          },
        },
      },
    });
    sessionId = sessionResp.sessionId;
    capabilities = sessionResp.capabilities ?? {};
    await wdRequest(baseUrl, "POST", `/session/${sessionId}/window/rect`, {
      width: viewport.width,
      height: viewport.height + 120,
    }).catch(() => {});

    // Verify actual inner viewport (and adjust outer height if browser chrome shrinks innerHeight < viewport.height)
    const probe = await wdRequest(baseUrl, "POST", `/session/${sessionId}/execute/sync`, {
      script:
        "return { innerWidth: window.innerWidth, innerHeight: window.innerHeight, outerWidth: window.outerWidth, outerHeight: window.outerHeight, buildID: navigator.buildID || null };",
      args: [],
    }).catch(() => null);
    if (probe && typeof probe === "object") {
      firefoxBuildId =
        resolved.buildId || (typeof probe.buildID === "string" ? probe.buildID : null);
      const needW = Math.max(viewport.width, 1200);
      const needH = Math.max(viewport.height, 1000);
      if (probe.innerHeight < needH || probe.innerWidth < needW) {
        const chromeH = Math.max(0, (probe.outerHeight ?? needH) - (probe.innerHeight ?? 0));
        const chromeW = Math.max(0, (probe.outerWidth ?? needW) - (probe.innerWidth ?? 0));
        await wdRequest(baseUrl, "POST", `/session/${sessionId}/window/rect`, {
          width: needW + chromeW,
          height: needH + chromeH,
        }).catch(() => {});
        const recheck = await wdRequest(baseUrl, "POST", `/session/${sessionId}/execute/sync`, {
          script: "return { innerWidth: window.innerWidth, innerHeight: window.innerHeight };",
          args: [],
        }).catch(() => null);
        actualInnerViewport = recheck ?? {
          innerWidth: probe.innerWidth,
          innerHeight: probe.innerHeight,
        };
      } else {
        actualInnerViewport = {
          innerWidth: probe.innerWidth,
          innerHeight: probe.innerHeight,
        };
      }
    }
  } catch (error) {
    child.kill("SIGKILL");
    const msg = error instanceof Error ? error.message : String(error);
    const blockedReason = /DISPLAY|x11|Xauthority|headless|connect|session not created/i.test(
      `${msg} ${stderrTail}`,
    )
      ? "native-firefox-display-or-snap-confinement-blocked"
      : "native-firefox-session-creation-failed";
    return {
      ok: false,
      browserName: "firefox",
      blockedReason,
      error: `${msg}${stderrTail.length > 0 ? ` | stderr: ${stderrTail.trim().slice(0, 400)}` : ""}`,
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        snapRev: resolved.snapRev,
        launchArgs: ffArgs,
      },
    };
  }

  const baseBrowserVersion = capabilities.browserVersion || resolved.version;
  const browserVersion =
    firefoxBuildId || resolved.snapRev
      ? `${baseBrowserVersion} (buildID=${firefoxBuildId ?? "unknown"}${resolved.snapRev ? `, snap-rev=${resolved.snapRev}` : ""})`
      : baseBrowserVersion;

  let closed = false;

  const terminateGeckodriver = async () => {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await sleep(100);
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  };

  return {
    ok: true,
    browserName: "firefox",
    dpr,
    geckoProfilePath,
    browserInfo: {
      browserName: "firefox",
      browserVersion,
      firefoxBuildId,
      snapRev: resolved.snapRev,
      actualInnerViewport,
      browserChannel: "native-firefox",
      browserBinaryPath: ffBin,
      launchArgs: ffArgs,
      geckodriverBinaryPath: gdBin,
      geckodriverVersion: resolved.geckodriverVersion,
      presentationLimitation: geckoProfilePath
        ? "Gecko Profiler compositor presentation markers active."
        : "Unprivileged WebDriver Firefox lacks CDP compositor presentation traces; use Gecko Profiler shutdown capture for compositor evidence.",
    },
    async goto(url) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/url`, { url });
    },
    async evaluate(fn, arg) {
      const script = `
        const done = arguments[arguments.length - 1];
        const arg = arguments[0];
        Promise.resolve((${fn.toString()})(arg))
          .then((val) => done({ ok: true, value: val }))
          .catch((err) => done({ ok: false, error: err && err.stack ? err.stack : String(err) }));
      `;
      const result = await wdRequest(baseUrl, "POST", `/session/${sessionId}/execute/async`, {
        script,
        args: [arg ?? null],
      });
      if (!result?.ok) {
        throw new Error(`Firefox evaluate error: ${result?.error ?? "unknown"}`);
      }
      return result.value;
    },
    async pressKey(key) {
      const code = WEBDRIVER_KEY_MAP[key] ?? key;
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "key",
            id: "keyboard",
            actions: [
              { type: "keyDown", value: code },
              { type: "keyUp", value: code },
            ],
          },
        ],
      });
    },
    async clickPoint(x, y) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "pointer",
            id: "mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              {
                type: "pointerMove",
                duration: 0,
                x: Math.round(x),
                y: Math.round(y),
                origin: "viewport",
              },
              { type: "pointerDown", button: 0 },
              { type: "pointerUp", button: 0 },
            ],
          },
        ],
      });
    },
    async mouseMove(x, y) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "pointer",
            id: "mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              {
                type: "pointerMove",
                duration: 0,
                x: Math.round(x),
                y: Math.round(y),
                origin: "viewport",
              },
            ],
          },
        ],
      });
    },
    async closeAndReadGeckoProfile() {
      if (closed) return null;
      closed = true;
      try {
        if (sessionId) {
          await wdRequest(baseUrl, "DELETE", `/session/${sessionId}`).catch(() => {});
        }
        if (!geckoProfilePath) {
          return null;
        }
        const deadline = Date.now() + 15_000;
        let lastSize = -1;
        let stableSince = 0;
        let parsedProfile = null;
        while (Date.now() < deadline) {
          try {
            const st = await stat(geckoProfilePath);
            if (st.size > 0) {
              if (st.size === lastSize) {
                if (Date.now() - stableSince >= 150) {
                  try {
                    const text = await readFile(geckoProfilePath, "utf8");
                    parsedProfile = JSON.parse(text);
                    break;
                  } catch {
                    // Still flushing JSON
                  }
                }
              } else {
                lastSize = st.size;
                stableSince = Date.now();
              }
            }
          } catch {
            // File not yet created
          }
          await sleep(100);
        }
        if (!parsedProfile) {
          // Final attempt right at deadline
          try {
            const text = await readFile(geckoProfilePath, "utf8");
            parsedProfile = JSON.parse(text);
          } catch {
            parsedProfile = null;
          }
        }
        return parsedProfile;
      } finally {
        await terminateGeckodriver();
        if (geckoProfilePath) {
          await rm(geckoProfilePath, { force: true }).catch(() => {});
        }
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        if (sessionId) {
          await wdRequest(baseUrl, "DELETE", `/session/${sessionId}`).catch(() => {});
        }
      } finally {
        await terminateGeckodriver();
        if (geckoProfilePath) {
          await rm(geckoProfilePath, { force: true }).catch(() => {});
        }
      }
    },
  };
}

export async function launchPlaywrightFunctionalSession({
  engine = "chromium",
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
  headless = true,
}) {
  if (engine === "chromium") {
    return await launchChromeSession({
      executablePath: undefined,
      headless,
      dpr,
      viewport,
      channel: "playwright-functional",
    });
  }
  const { firefox } = await import("playwright");
  const browser = await firefox.launch({ headless, timeout: 30_000 });
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  const page = await context.newPage();
  return {
    ok: true,
    browserName: "firefox",
    browserInfo: {
      browserName: "firefox",
      browserVersion: browser.version(),
      browserChannel: "playwright-functional",
      browserBinaryPath: "playwright-bundled-firefox",
      launchArgs: headless ? ["-headless"] : [],
      presentationLimitation:
        "Playwright patched Firefox is functional-only, never scored baseline.",
    },
    page,
    async goto(url) {
      await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    },
    async evaluate(fn, arg) {
      return await page.evaluate(fn, arg);
    },
    async pressKey(key) {
      await page.keyboard.press(key);
    },
    async clickPoint(x, y) {
      await page.mouse.click(x, y);
    },
    async mouseMove(x, y) {
      await page.mouse.move(x, y);
    },
    async close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
