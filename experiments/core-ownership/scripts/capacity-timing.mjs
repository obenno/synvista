import { performance } from "node:perf_hooks";

const categories = ["processing", "oracle", "overhead"];
export const capacityPhases = [
  ["input-generation", "overhead"],
  ["request-generation", "overhead"],
  ["input-serialization", "overhead"],
  ["input-identity", "overhead"],
  ["prepare", "processing"],
  ["independent-fingerprint", "oracle"],
  ["summarize", "processing"],
  ["count-query-batch-120", "processing"],
  ["independent-summary-counts", "oracle"],
  ["full-selection-0", "processing"],
  ["independent-oracle-0", "oracle"],
  ["full-selection-1", "processing"],
  ["independent-oracle-1", "oracle"],
  ["layout", "processing"],
  ["independent-geometry", "oracle"],
  ["snapshot-export", "processing"],
  ["snapshot-serialization-hash-validation", "overhead"],
  ["allocation-inventory", "processing"],
  ["harness-fanout-build", "overhead"],
  ["pinned-selection", "processing"],
  ["dispose-prepared", "processing"],
  ["pinned-materialization", "processing"],
  ["independent-retained-before-release", "oracle"],
  ["dispose-selection", "processing"],
  ["independent-retained-after-release", "oracle"],
  ["verification-identities", "overhead"],
  ["harness-fanout-quantiles", "overhead"],
];

// One sequential phase at a time. Start/end writes are tiny, synchronous records;
// no per-query telemetry, retained operation results, or candidate-specific logic.
export function createPhaseTimer(emit = () => {}) {
  const start = performance.now();
  const seconds = () => (performance.now() - start) / 1000;
  const phases = [];
  let active = false;
  let parentPhase = null;
  const fileDetails = [];
  let finished = false;
  emit({ type: "worker-start", atSeconds: 0 });
  return {
    detail(event) {
      if (!active || !["start", "complete", "error"].includes(event.type))
        throw new Error("File detail outside API phase");
      const detail = {
        ...event,
        type: `file-${event.type}`,
        parentPhase,
        atSeconds: seconds(),
        scope: "nested nonexclusive detail; never summed with API phases",
      };
      fileDetails.push(detail);
      emit(detail);
    },
    async phase(name, category, operation) {
      if (
        active ||
        finished ||
        !categories.includes(category) ||
        phases.some((p) => p.name === name)
      )
        throw new Error("Invalid or overlapping capacity phase");
      active = true;
      parentPhase = name;
      const begin = { name, category, startSeconds: seconds() };
      emit({ type: "phase-start", ...begin, atSeconds: begin.startSeconds });
      let value;
      try {
        value = await operation();
      } catch (error) {
        emit({ type: "phase-error", name, atSeconds: seconds() });
        // A rejected operation is not a completed phase or completed worker total.
        throw error;
      }
      const endSeconds = seconds();
      phases.push({ ...begin, endSeconds, wallSeconds: endSeconds - begin.startSeconds });
      emit({
        type: "phase-complete",
        name,
        atSeconds: endSeconds,
        memory: process.memoryUsage(),
        cpu: process.cpuUsage(),
        resourceScope:
          "lifecycle checkpoint, not retained live allocation; RSS includes threads; overlapping counters never summed",
      });
      active = false;
      return value;
    },
    finish() {
      if (active || finished) throw new Error("Capacity worker has unfinished phases");
      finished = true;
      const workerBodyWallSeconds = seconds();
      emit({ type: "worker-complete", atSeconds: workerBodyWallSeconds });
      return { ...completedTotals(phases, workerBodyWallSeconds), fileDetails };
    },
  };
}

function completedTotals(phases, workerBodyWallSeconds) {
  const categoryWallSeconds = Object.fromEntries(
    categories.map((category) => [
      category,
      phases.filter((p) => p.category === category).reduce((sum, p) => sum + p.wallSeconds, 0),
    ]),
  );
  return {
    phases,
    categoryWallSeconds,
    totalProcessingSeconds: categoryWallSeconds.processing,
    workerBodyWallSeconds,
    unattributedWorkerSeconds:
      workerBodyWallSeconds - Object.values(categoryWallSeconds).reduce((sum, s) => sum + s, 0),
  };
}

// Parent receives fd 3 independently of stdout. Keep the raw records and reception
// offsets so interrupted lower bounds can be checked without aligning process clocks.
export function createProgressCollector() {
  let pending = "";
  const records = [];
  const errors = [];
  return {
    push(chunk, receivedProcessSeconds) {
      pending += chunk;
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        try {
          records.push({ event: JSON.parse(line), receivedProcessSeconds });
        } catch {
          errors.push("Invalid progress JSON");
        }
      }
    },
    finish({ successful, lastObservedAliveProcessSeconds = null }) {
      if (pending) errors.push("Truncated progress record");
      const phases = [];
      let active = null;
      let workerStarted = false;
      let workerEnd = null;
      let previous = -1;
      const fileDetails = [];
      for (const { event: e, receivedProcessSeconds } of records) {
        if (!Number.isFinite(e?.atSeconds) || e.atSeconds < previous || workerEnd !== null) {
          errors.push("Invalid progress clock or event after worker completion");
          continue;
        }
        previous = e.atSeconds;
        if (
          ["file-start", "file-complete", "file-error"].includes(e.type) &&
          active?.name === e.parentPhase
        ) {
          fileDetails.push({ ...e, receivedProcessSeconds });
          continue;
        }
        if (e.type === "worker-start" && !workerStarted && e.atSeconds === 0) {
          workerStarted = true;
        } else if (
          e.type === "phase-start" &&
          workerStarted &&
          !active &&
          typeof e.name === "string" &&
          categories.includes(e.category) &&
          e.startSeconds === e.atSeconds &&
          !phases.some((p) => p.name === e.name)
        ) {
          active = {
            name: e.name,
            category: e.category,
            startSeconds: e.atSeconds,
            receivedProcessSeconds,
            errorAtSeconds: null,
          };
        } else if (
          e.type === "phase-complete" &&
          active?.name === e.name &&
          active.errorAtSeconds === null
        ) {
          phases.push({
            name: active.name,
            category: active.category,
            startSeconds: active.startSeconds,
            endSeconds: e.atSeconds,
            wallSeconds: e.atSeconds - active.startSeconds,
          });
          active = null;
        } else if (
          e.type === "phase-error" &&
          active?.name === e.name &&
          active.errorAtSeconds === null
        ) {
          active.errorAtSeconds = e.atSeconds;
        } else if (e.type === "worker-complete" && workerStarted && !active) {
          workerEnd = e.atSeconds;
        } else {
          errors.push("Invalid progress event ordering");
        }
      }
      const complete = successful && workerEnd !== null && errors.length === 0;
      const totals = completedTotals(phases, workerEnd ?? 0);
      return {
        complete,
        records,
        errors,
        fileDetails,
        completedPhases: phases,
        completedCategoryWallSeconds: totals.categoryWallSeconds,
        totalProcessingSeconds: complete ? totals.totalProcessingSeconds : null,
        workerBodyWallSeconds: complete ? workerEnd : null,
        unattributedWorkerSeconds: complete ? totals.unattributedWorkerSeconds : null,
        interruptedPhase:
          active && errors.length === 0
            ? {
                ...active,
                state: active.errorAtSeconds === null ? "interrupted" : "rejected",
                elapsedSecondsLowerBound:
                  active.errorAtSeconds !== null
                    ? active.errorAtSeconds - active.startSeconds
                    : Math.max(
                        0,
                        (lastObservedAliveProcessSeconds ?? active.receivedProcessSeconds) -
                          active.receivedProcessSeconds,
                      ),
                basis:
                  active.errorAtSeconds !== null
                    ? "worker monotonic phase start through observed rejection (not completion)"
                    : "parent phase-start reception through last positive-RSS live sample; excludes delivery delay and unsampled tail",
              }
            : null,
        lastObservedAliveProcessSeconds,
      };
    },
  };
}

export const timingScope = {
  phaseContract: capacityPhases,
  harnessLifetimes:
    "Full input retained for independent original-revision oracles. JSON identity streamed one top-level row at a time; snapshot fully demanded/verified then released before inventory/retention. Retained full result stays live through both handle disposals and second independent comparison. No forced GC in capacity.",
  fileDetails:
    "file-encode-compress-write and file-reopen-read-decode include writer shutdown / reader startup, format inspection and bounded hash I/O; file-cleanup nested in disposal. Nonexclusive details within API phases; never added to totals. Canonical validation/mapping/index preparation outside named file stages remains within prepare.",
  processWall:
    "parent performance.now immediately before spawn through close; includes startup/static imports, worker, final output/exit and pipe closure; preflight skip null",
  workerBody:
    "worker performance.now after static imports through completion before final resource measurement/stdout; includes disjoint phases and unattributed setup/telemetry gaps",
  processing:
    "sum of completed awaited API phases only (including unwrap); no generation, oracle checking, serialization/hash or fanout; tiny phase-start telemetry write included",
  overhead:
    "input/request generation, input serialization/identity, snapshot serialization/hash/validation, harness fanout; oracle checks separate",
  failure:
    "completed phase sums are partial only; no completed totalProcessingSeconds or workerBodyWallSeconds on failure; interrupted lower bound from fd3 progress and last live sample/rejection",
};
