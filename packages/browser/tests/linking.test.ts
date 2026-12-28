import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  prepareDataset,
  type CircularGeometry,
  type DensityGeometry,
  type MicroGeometry,
  type ParallelGeometry,
  type PreparedDataset,
  type Region,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import { createParallelChartInternal } from "../src/chart.js";
import { createCircularChartInternal } from "../src/circular-chart.js";
import { createDensityChartInternal } from "../src/density-chart.js";
import type { DensityRenderFrameState } from "../src/density-types.js";
import { createMicroChartInternal } from "../src/micro-chart.js";
import type { MicroRenderFrameState } from "../src/micro-types.js";
import type {
  CandidatePrepareContext,
  CandidateResourceHandle,
  RenderFrameState,
  RendererAdapter,
  RendererInitResult,
} from "../src/renderer-types.js";
import { createFakeContainer, FakeDocument, type FakeElement } from "./helpers/fake-dom.js";
import {
  linkDensityMicro,
  linkMacroDensityMicro,
  type BrowserDiagnostic,
  type BrowserResult,
  type ChartEventMap,
  type ChartStatus,
  type DensityBrushChangeEvent,
  type DensityBrushRange,
  type DensityBrushWindow,
  type DensityChartEventMap,
  type DensityChartStatus,
  type DensityChartUpdateInput,
  type LinkableDensityChart,
  type LinkableMacroChart,
  type LinkableMicroChart,
  type MicroChartEventMap,
  type MicroChartStatus,
  type MicroChartUpdateInput,
  type MicroFocusChangeEvent,
  type SelectionChangeEvent,
  type SelectionReference,
  type SetBrushWindowOptions,
} from "../src/index.js";

function makeLinkedDataset(opts?: {
  readonly revision?: string;
  readonly datasetId?: string;
}): SyntenyDataset {
  const revision = opts?.revision ?? "r1";
  const datasetId = opts?.datasetId ?? "linking-test-ds";
  return {
    schemaVersion: "0.1.0",
    datasetId,
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Query Chr1", length: 20000 },
      { assemblyId: "aq", id: "Q2", label: "Query Chr2", length: 20000 },
      { assemblyId: "as", id: "S1", label: "Subject Chr1", length: 25000 },
      { assemblyId: "as", id: "S2", label: "Subject Chr2", length: 25000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 2000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 5000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf3",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 8000,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "annq",
        id: "qf4",
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 2000,
        end: 3500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1200,
        end: 2400,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 4500,
        end: 5800,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf3",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 7500,
        end: 8800,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "anns",
        id: "sf4",
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 3000,
        end: 4500,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
      {
        id: "p2",
        query: { annotationSetId: "annq", featureId: "qf2" },
        subject: { annotationSetId: "anns", featureId: "sf2" },
      },
      {
        id: "p3",
        query: { annotationSetId: "annq", featureId: "qf3" },
        subject: { annotationSetId: "anns", featureId: "sf3" },
      },
      {
        id: "p4",
        query: { annotationSetId: "annq", featureId: "qf4" },
        subject: { annotationSetId: "anns", featureId: "sf4" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p1",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "90", definitionId: "score", numericValue: 90 }],
      },
      {
        id: "o2",
        pairId: "p2",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "2",
        tags: [],
        scores: [{ raw: "80", definitionId: "score", numericValue: 80 }],
      },
      {
        id: "o3",
        pairId: "p3",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "3",
        tags: [],
        scores: [{ raw: "70", definitionId: "score", numericValue: 70 }],
      },
      {
        id: "o4",
        pairId: "p4",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "4",
        tags: [],
        scores: [{ raw: "95", definitionId: "score", numericValue: 95 }],
      },
    ],
    blocks: [
      {
        id: "blk-1",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 12000 },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: ["src1"],
        metrics: [],
      },
      {
        id: "blk-2",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 8000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 9000 },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: ["src1"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "blk-1", pairId: "p1", observationIds: ["o1"] },
      { blockId: "blk-1", pairId: "p2", observationIds: ["o2"] },
      // Notice p3 is inside blk-1's geometric region [0, 10000) x [0, 12000)
      // but intentionally NOT a member of blk-1 to distinguish selectionMode "block" vs "region"!
      { blockId: "blk-2", pairId: "p4", observationIds: ["o4"] },
    ],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Linking Test Fixture",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "score", description: "Score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

function createMockDensityChart(prepared: PreparedDataset): {
  readonly chart: LinkableDensityChart;
  readonly emitBrushChange: (event: DensityBrushChangeEvent) => void;
  readonly updateCalls: DensityChartUpdateInput[];
  readonly setBrushCalls: Array<{
    readonly window: DensityBrushRange | DensityBrushWindow | null;
    readonly options?: SetBrushWindowOptions;
  }>;
  readonly clearBrushCalls: Array<SetBrushWindowOptions | undefined>;
  readonly listenerCount: () => number;
} {
  const listeners = {
    brushchange: new Set<(p: DensityBrushChangeEvent) => void>(),
    statuschange: new Set<(p: DensityChartEventMap["statuschange"]) => void>(),
    diagnostic: new Set<(p: BrowserDiagnostic) => void>(),
  };
  let status: DensityChartStatus = {
    instanceId: "mock-density",
    label: "Mock density",
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.datasetId,
    revision: prepared.revision,
    generation: 1,
    width: 600,
    height: 120,
    dpr: 1,
    side: "query",
    sequence: { assemblyId: "aq", sequenceId: "Q1" },
    domain: { start: 0, end: 10000 },
    metric: "feature-count",
    displayMode: "heatmap",
    binCount: 10,
    totalCount: 3,
    maxCount: 1,
    emptyLabel: null,
    diagnostics: [],
  };
  let brushWindow: DensityBrushWindow | null = null;
  const updateCalls: DensityChartUpdateInput[] = [];
  const setBrushCalls: Array<{
    readonly window: DensityBrushRange | DensityBrushWindow | null;
    readonly options?: SetBrushWindowOptions;
  }> = [];
  const clearBrushCalls: Array<SetBrushWindowOptions | undefined> = [];

  const chart: LinkableDensityChart = {
    async update(input): Promise<BrowserResult<DensityChartStatus>> {
      updateCalls.push(input);
      if (input.options?.region) {
        status = {
          ...status,
          side: input.options.side ?? status.side,
          sequence: input.options.region.sequence,
          domain: { start: input.options.region.start, end: input.options.region.end },
          generation: status.generation + 1,
        };
      }
      return { ok: true, value: status, diagnostics: [] };
    },
    setBrushWindow(win, opts): BrowserResult<DensityBrushWindow | null> {
      setBrushCalls.push(opts !== undefined ? { window: win, options: opts } : { window: win });
      if (win === null) {
        brushWindow = null;
      } else {
        brushWindow = {
          side: status.side,
          sequence: status.sequence!,
          start: win.start,
          end: win.end,
        };
      }
      if (!opts?.silent) {
        for (const fn of listeners.brushchange) {
          fn({
            datasetId: status.datasetId!,
            revision: status.revision!,
            window: brushWindow,
            reason: "api",
          });
        }
      }
      return { ok: true, value: brushWindow, diagnostics: [] };
    },
    getBrushWindow() {
      return brushWindow;
    },
    clearBrush(opts): BrowserResult<null> {
      clearBrushCalls.push(opts);
      brushWindow = null;
      return { ok: true, value: null, diagnostics: [] };
    },
    getStatus() {
      return status;
    },
    on(event, listener) {
      const set = listeners[event] as Set<(payload: never) => void>;
      set.add(listener as (payload: never) => void);
      return {
        ok: true,
        value: () => {
          set.delete(listener as (payload: never) => void);
        },
        diagnostics: [],
      };
    },
  };

  return {
    chart,
    emitBrushChange(event) {
      brushWindow = event.window;
      for (const fn of listeners.brushchange) fn(event);
    },
    updateCalls,
    setBrushCalls,
    clearBrushCalls,
    listenerCount: () =>
      listeners.brushchange.size + listeners.statuschange.size + listeners.diagnostic.size,
  };
}

function createMockMicroChart(prepared: PreparedDataset): {
  readonly chart: LinkableMicroChart;
  readonly emitFocusChange: (event: MicroFocusChangeEvent) => void;
  readonly updateCalls: MicroChartUpdateInput[];
  readonly listenerCount: () => number;
} {
  const listeners = {
    selectionchange: new Set<(p: MicroChartEventMap["selectionchange"]) => void>(),
    focuschange: new Set<(p: MicroFocusChangeEvent) => void>(),
    zoomchange: new Set<(p: MicroChartEventMap["zoomchange"]) => void>(),
    statuschange: new Set<(p: MicroChartEventMap["statuschange"]) => void>(),
    diagnostic: new Set<(p: BrowserDiagnostic) => void>(),
  };
  let status: MicroChartStatus = {
    instanceId: "mock-micro",
    label: "Mock micro",
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.datasetId,
    revision: prepared.revision,
    generation: 1,
    width: 600,
    height: 300,
    dpr: 1,
    scaleMode: "independent",
    glyph: "arrow",
    queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
    subjectRegion: null,
    subjectRegionDerived: true,
    queryFeatureCount: 3,
    subjectFeatureCount: 3,
    ribbonCount: 3,
    zoom: { scale: 1, translateX: 0, minScale: 1, maxScale: 10 },
    emptyLabel: null,
    diagnostics: [],
  };
  const updateCalls: MicroChartUpdateInput[] = [];

  const chart: LinkableMicroChart = {
    async update(input): Promise<BrowserResult<MicroChartStatus>> {
      updateCalls.push(input);
      if (input.options?.queryRegion) {
        status = {
          ...status,
          queryRegion: input.options.queryRegion as Region,
          scaleMode: input.options.scaleMode ?? status.scaleMode,
          glyph: input.options.glyph ?? status.glyph,
          generation: status.generation + 1,
        };
      }
      return { ok: true, value: status, diagnostics: [] };
    },
    getStatus() {
      return status;
    },
    on(event, listener) {
      const set = listeners[event] as Set<(payload: never) => void>;
      set.add(listener as (payload: never) => void);
      return {
        ok: true,
        value: () => {
          set.delete(listener as (payload: never) => void);
        },
        diagnostics: [],
      };
    },
  };

  return {
    chart,
    emitFocusChange(event) {
      status = { ...status, queryRegion: event.queryRegion, subjectRegion: event.subjectRegion };
      for (const fn of listeners.focuschange) fn(event);
    },
    updateCalls,
    listenerCount: () =>
      listeners.selectionchange.size +
      listeners.focuschange.size +
      listeners.zoomchange.size +
      listeners.statuschange.size +
      listeners.diagnostic.size,
  };
}

function createMockMacroChart(
  prepared: PreparedDataset,
  kind: "parallel" | "circular" = "parallel",
): {
  readonly chart: LinkableMacroChart;
  readonly emitSelectionChange: (event: SelectionChangeEvent) => void;
  readonly listenerCount: () => number;
} {
  const listeners = {
    selectionchange: new Set<(p: SelectionChangeEvent) => void>(),
    statuschange: new Set<(p: ChartEventMap["statuschange"]) => void>(),
    diagnostic: new Set<(p: BrowserDiagnostic) => void>(),
  };
  let selection: SelectionReference | null = null;
  const status: ChartStatus = {
    instanceId: `mock-macro-${kind}`,
    label: `Mock ${kind} macro`,
    state: "ready",
    requestedBackend: "canvas",
    activeBackend: "canvas2d",
    datasetId: prepared.datasetId,
    revision: prepared.revision,
    generation: 1,
    width: 600,
    height: 400,
    dpr: 1,
    eligibleBlockCount: 2,
    emptyLabel: null,
    diagnostics: [],
  };

  const chart: LinkableMacroChart = {
    getSelection() {
      return selection;
    },
    getStatus() {
      return status;
    },
    on(event, listener) {
      const set = listeners[event] as Set<(payload: never) => void>;
      set.add(listener as (payload: never) => void);
      return {
        ok: true,
        value: () => {
          set.delete(listener as (payload: never) => void);
        },
        diagnostics: [],
      };
    },
  };

  return {
    chart,
    emitSelectionChange(event) {
      selection =
        event.blockId === null
          ? null
          : { datasetId: event.datasetId, revision: event.revision, blockId: event.blockId };
      for (const fn of listeners.selectionchange) fn(event);
    },
    listenerCount: () =>
      listeners.selectionchange.size + listeners.statuschange.size + listeners.diagnostic.size,
  };
}

describe("linkDensityMicro", () => {
  it("syncs density brushchange to micro.update with configured options and handles brush clear", async () => {
    const prep = prepareDataset(makeLinkedDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const density = createMockDensityChart(prep.value);
    const micro = createMockMicroChart(prep.value);

    const link = linkDensityMicro({
      density: density.chart,
      micro: micro.chart,
      dataset: prep.value,
      regionMode: "overlap",
      scaleMode: "shared",
      glyph: "rect",
      oneBestHit: { scoreDefinitionId: "score" },
    });

    density.emitBrushChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 6000,
      },
      reason: "pointer",
    });

    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(1);
    expect(micro.updateCalls[0]?.options).toEqual({
      queryRegion: {
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 6000,
      },
      subjectRegion: null,
      regionMode: "overlap",
      scaleMode: "shared",
      glyph: "rect",
      oneBestHit: { scoreDefinitionId: "score" },
    });

    // Clear brush -> defaults to syncing full density domain
    density.emitBrushChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      window: null,
      reason: "api",
    });
    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(2);
    expect(micro.updateCalls[1]?.options?.queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 0,
      end: 10000,
    });

    link.dispose();
    link.dispose(); // idempotent
    expect(link.disposed).toBe(true);
    expect(density.listenerCount()).toBe(0);
    expect(micro.listenerCount()).toBe(0);
  });

  it("syncs micro focuschange back to density.setBrushWindow({ silent: true }) with clamping and zero re-entrancy loop", async () => {
    const prep = prepareDataset(makeLinkedDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const density = createMockDensityChart(prep.value);
    const micro = createMockMicroChart(prep.value);

    // Wrap density.setBrushWindow to simulate an adversarial chart that ignores `silent: true`
    // and synchronously fires `brushchange` anyway — our explicit re-entrancy guard MUST block any loop!
    const adversarialDensity: LinkableDensityChart = {
      ...density.chart,
      setBrushWindow(win, opts) {
        const res = density.chart.setBrushWindow(win, opts);
        if (res.ok) {
          density.emitBrushChange({
            datasetId: prep.value.datasetId,
            revision: prep.value.revision,
            window: res.value,
            reason: "api",
          });
        }
        return res;
      },
    };

    const link = linkDensityMicro({
      density: adversarialDensity,
      micro: micro.chart,
      dataset: prep.value,
    });

    // Focus shifts window extending slightly beyond density's [0, 10000) domain -> clamped to [8500, 10000)
    micro.emitFocusChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      feature: { annotationSetId: "annq", featureId: "qf3" },
      side: "query",
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 8500, end: 11500 },
      subjectRegion: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 7500, end: 8800 },
      reason: "center-on-feature",
    });

    await Promise.resolve();
    expect(density.setBrushCalls).toHaveLength(1);
    expect(density.setBrushCalls[0]).toEqual({
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 8500,
        end: 10000,
      },
      options: { silent: true },
    });
    // Zero micro.update feedback loop despite adversarial brushchange!
    expect(micro.updateCalls).toHaveLength(0);

    // Repeating focuschange with identical clamped window is a no-op
    micro.emitFocusChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      feature: { annotationSetId: "annq", featureId: "qf3" },
      side: "query",
      queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 8500, end: 11500 },
      subjectRegion: null,
      reason: "center-on-feature",
    });
    expect(density.setBrushCalls).toHaveLength(1);

    link.dispose();
    expect(density.listenerCount()).toBe(0);
    expect(micro.listenerCount()).toBe(0);
  });

  it("fences out-of-order async brush updates when earlier promise resolves AFTER later promise", async () => {
    const prep = prepareDataset(makeLinkedDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const density = createMockDensityChart(prep.value);
    const micro = createMockMicroChart(prep.value);
    const diagnostics: BrowserDiagnostic[] = [];

    const pending: Array<{
      readonly input: MicroChartUpdateInput;
      readonly resolve: (res: BrowserResult<MicroChartStatus>) => void;
    }> = [];

    const deferredMicro: LinkableMicroChart = {
      ...micro.chart,
      update(input) {
        return new Promise<BrowserResult<MicroChartStatus>>((resolve) => {
          pending.push({ input, resolve });
        });
      },
    };

    const link = linkDensityMicro({
      density: density.chart,
      micro: deferredMicro,
      dataset: prep.value,
      onDiagnostic: (d) => diagnostics.push(d),
    });

    // Rapid brush #1 (slow) then brush #2 (fast)
    density.emitBrushChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 500,
        end: 2500,
      },
      reason: "pointer",
    });
    density.emitBrushChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 4000,
        end: 8000,
      },
      reason: "pointer",
    });

    expect(pending).toHaveLength(2);
    // Resolve #2 FIRST
    pending[1]!.resolve({ ok: true, value: micro.chart.getStatus(), diagnostics: [] });
    await Promise.resolve();

    // Resolve #1 SECOND with an error — MUST be fenced and NOT forwarded to onDiagnostic!
    pending[0]!.resolve({
      ok: false,
      diagnostics: [
        {
          code: "render-failed",
          severity: "error",
          path: [],
          message: "Stale error from earlier brush",
        },
      ],
    });
    await Promise.resolve();

    expect(diagnostics).toHaveLength(0);
    expect(pending[1]!.input.options?.queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 4000,
      end: 8000,
    });

    link.dispose();
  });

  it("supports onBrushClear preserve, syncInitial, dataset revision switches, and diagnostic forwarding", async () => {
    const prep1 = prepareDataset(makeLinkedDataset({ revision: "r1" }));
    const prep2 = prepareDataset(makeLinkedDataset({ revision: "r2" }));
    expect(prep1.ok && prep2.ok).toBe(true);
    if (!prep1.ok || !prep2.ok) return;

    const density = createMockDensityChart(prep1.value);
    const micro = createMockMicroChart(prep1.value);
    const diagnostics: BrowserDiagnostic[] = [];

    // Pre-existing brush window before linking
    density.chart.setBrushWindow({ start: 1000, end: 3000 }, { silent: true });

    const link = linkDensityMicro({
      density: density.chart,
      micro: micro.chart,
      dataset: prep1.value,
      onBrushClear: "preserve",
      syncInitial: true,
      onDiagnostic: (d) => diagnostics.push(d),
    });

    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(1);
    expect(micro.updateCalls[0]?.options?.queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 1000,
      end: 3000,
    });

    // Clear brush under "preserve" -> no additional micro update
    density.emitBrushChange({
      datasetId: prep1.value.datasetId,
      revision: prep1.value.revision,
      window: null,
      reason: "api",
    });
    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(1);

    // Event for r2 before setDataset -> warns and ignores stale cross-revision event
    density.emitBrushChange({
      datasetId: prep2.value.datasetId,
      revision: prep2.value.revision,
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 2000,
        end: 5000,
      },
      reason: "pointer",
    });
    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(1);
    expect(diagnostics.some((d) => d.code === "revision-fingerprint-mismatch")).toBe(true);

    // Now switch dataset via setDataset(prep2) -> next r2 brush passes dataset: prep2 to micro!
    const setRes = link.setDataset(prep2.value);
    expect(setRes.ok).toBe(true);
    density.emitBrushChange({
      datasetId: prep2.value.datasetId,
      revision: prep2.value.revision,
      window: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 2000,
        end: 5000,
      },
      reason: "pointer",
    });
    await Promise.resolve();
    expect(micro.updateCalls).toHaveLength(2);
    expect(micro.updateCalls[1]?.dataset).toBe(prep2.value);

    link.dispose();
  });
});

describe("linkMacroDensityMicro", () => {
  it.each(["parallel", "circular"] as const)(
    "resolves selectionMode block vs region and initialBrush strategies identically for %s macro charts",
    async (macroKind) => {
      const prep = prepareDataset(makeLinkedDataset());
      expect(prep.ok).toBe(true);
      if (!prep.ok) return;

      // Mode 1: "block" + fraction center initial brush
      const macro1 = createMockMacroChart(prep.value, macroKind);
      const density1 = createMockDensityChart(prep.value);
      const micro1 = createMockMicroChart(prep.value);

      const link1 = linkMacroDensityMicro({
        macro: macro1.chart,
        density: density1.chart,
        micro: micro1.chart,
        dataset: prep.value,
        selectionMode: "block",
        initialBrush: { kind: "fraction", fraction: 0.5, align: "center" },
        scaleMode: "shared",
      });

      macro1.emitSelectionChange({
        datasetId: prep.value.datasetId,
        revision: prep.value.revision,
        blockId: "blk-1",
        reason: "pointer",
      });

      await Promise.resolve();
      await Promise.resolve();

      expect(density1.updateCalls).toHaveLength(1);
      expect(density1.updateCalls[0]?.options?.region).toEqual({
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 0,
        end: 10000,
      });
      // "block" mode restricts pairs strictly to blk-1 memberships (p1, p2; excludes non-member p3)
      expect(density1.updateCalls[0]?.options?.pairIds).toEqual(["p1", "p2"]);
      // Centered 50% fraction of [0, 10000) -> [2500, 7500)
      expect(density1.setBrushCalls).toHaveLength(1);
      expect(density1.setBrushCalls[0]).toEqual({
        window: {
          side: "query",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 2500,
          end: 7500,
        },
        options: { silent: true },
      });
      expect(micro1.updateCalls).toHaveLength(1);
      expect(micro1.updateCalls[0]?.options).toMatchObject({
        queryRegion: {
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 2500,
          end: 7500,
        },
        pairIds: ["p1", "p2"],
        scaleMode: "shared",
      });

      // Subsequent manual density brush drag preserves blk-1's pairIds filter!
      density1.emitBrushChange({
        datasetId: prep.value.datasetId,
        revision: prep.value.revision,
        window: {
          side: "query",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
          start: 1000,
          end: 4500,
        },
        reason: "pointer",
      });
      await Promise.resolve();
      expect(micro1.updateCalls).toHaveLength(2);
      expect(micro1.updateCalls[1]?.options?.pairIds).toEqual(["p1", "p2"]);

      link1.dispose();
      expect(macro1.listenerCount()).toBe(0);
      expect(density1.listenerCount()).toBe(0);
      expect(micro1.listenerCount()).toBe(0);

      // Mode 2: "region" + span initial brush -> includes p3 inside geometric interval!
      const macro2 = createMockMacroChart(prep.value, macroKind);
      const density2 = createMockDensityChart(prep.value);
      const micro2 = createMockMicroChart(prep.value);

      const link2 = linkMacroDensityMicro({
        macro: macro2.chart,
        density: density2.chart,
        micro: micro2.chart,
        dataset: prep.value,
        selectionMode: "region",
        initialBrush: { kind: "span", spanBp: 3000, align: "end" },
      });

      macro2.emitSelectionChange({
        datasetId: prep.value.datasetId,
        revision: prep.value.revision,
        blockId: "blk-1",
        reason: "pointer",
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(density2.updateCalls[0]?.options?.pairIds).toEqual(["p1", "p2", "p3"]);
      expect(density2.setBrushCalls[0]?.window).toEqual({
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7000,
        end: 10000,
      });
      expect(micro2.updateCalls[0]?.options?.pairIds).toEqual(["p1", "p2", "p3"]);
      link2.dispose();
    },
  );

  it("fences rapid out-of-order async macro clicks so earlier slow update never clobbers latest selection", async () => {
    const prep = prepareDataset(makeLinkedDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const macro = createMockMacroChart(prep.value, "circular");
    const baseDensity = createMockDensityChart(prep.value);
    const micro = createMockMicroChart(prep.value);
    const diagnostics: BrowserDiagnostic[] = [];

    const pendingDensity: Array<{
      readonly input: DensityChartUpdateInput;
      readonly resolve: (res: BrowserResult<DensityChartStatus>) => void;
    }> = [];

    const deferredDensity: LinkableDensityChart = {
      ...baseDensity.chart,
      update(input) {
        return new Promise<BrowserResult<DensityChartStatus>>((resolve) => {
          pendingDensity.push({ input, resolve });
        });
      },
    };

    const link = linkMacroDensityMicro({
      macro: macro.chart,
      density: deferredDensity,
      micro: micro.chart,
      dataset: prep.value,
      onDiagnostic: (d) => diagnostics.push(d),
    });

    // Rapid click #1 (blk-1, slow) then click #2 (blk-2, fast)
    macro.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: "blk-1",
      reason: "pointer",
    });
    macro.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: "blk-2",
      reason: "pointer",
    });

    expect(pendingDensity).toHaveLength(2);

    // Resolve click #2 (blk-2) FIRST
    const blk2Status: DensityChartStatus = {
      ...baseDensity.chart.getStatus(),
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      domain: { start: 0, end: 8000 },
    };
    pendingDensity[1]!.resolve({ ok: true, value: blk2Status, diagnostics: [] });
    await Promise.resolve();
    await Promise.resolve();

    expect(baseDensity.setBrushCalls).toHaveLength(1);
    expect(baseDensity.setBrushCalls[0]?.window).toEqual({
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });
    expect(micro.updateCalls).toHaveLength(1);
    expect(micro.updateCalls[0]?.options?.queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });
    expect(micro.updateCalls[0]?.options?.pairIds).toEqual(["p4"]);

    // Now resolve click #1 (blk-1) SECOND — MUST be strictly fenced!
    const blk1Status: DensityChartStatus = {
      ...baseDensity.chart.getStatus(),
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      domain: { start: 0, end: 10000 },
    };
    pendingDensity[0]!.resolve({ ok: true, value: blk1Status, diagnostics: [] });
    await Promise.resolve();
    await Promise.resolve();

    // Zero additional setBrushWindow or micro.update calls from stale blk-1!
    expect(baseDensity.setBrushCalls).toHaveLength(1);
    expect(micro.updateCalls).toHaveLength(1);
    expect(diagnostics).toHaveLength(0);

    link.dispose();
  });

  it("handles macro deselection, dynamic dataset getter switches, diagnostics, and dispose fencing", async () => {
    const prep1 = prepareDataset(makeLinkedDataset({ revision: "r1" }));
    const prep2 = prepareDataset(makeLinkedDataset({ revision: "r2" }));
    expect(prep1.ok && prep2.ok).toBe(true);
    if (!prep1.ok || !prep2.ok) return;

    let activeDataset: PreparedDataset = prep1.value;
    const macro = createMockMacroChart(prep1.value, "parallel");
    const density = createMockDensityChart(prep1.value);
    const micro = createMockMicroChart(prep1.value);
    const diagnostics: BrowserDiagnostic[] = [];

    const link = linkMacroDensityMicro({
      macro: macro.chart,
      density: density.chart,
      micro: micro.chart,
      dataset: () => activeDataset,
      onMacroDeselect: "clear-brush",
      onDiagnostic: (d) => diagnostics.push(d),
    });

    // Select unknown block -> diagnostic forwarded without throwing
    macro.emitSelectionChange({
      datasetId: prep1.value.datasetId,
      revision: prep1.value.revision,
      blockId: "nonexistent-blk",
      reason: "api",
    });
    await Promise.resolve();
    expect(diagnostics.some((d) => d.code === "unresolved-reference")).toBe(true);

    // Select valid blk-1 then deselect -> clears density brush and removes block pairIds filter
    macro.emitSelectionChange({
      datasetId: prep1.value.datasetId,
      revision: prep1.value.revision,
      blockId: "blk-1",
      reason: "pointer",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(density.chart.getBrushWindow()).not.toBeNull();

    macro.emitSelectionChange({
      datasetId: prep1.value.datasetId,
      revision: prep1.value.revision,
      blockId: null,
      reason: "api",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(density.clearBrushCalls).toHaveLength(1);
    expect(density.chart.getBrushWindow()).toBeNull();
    expect(micro.updateCalls[micro.updateCalls.length - 1]?.options?.pairIds).toBeNull();

    // Switch dataset via getter -> next macro selection propagates dataset: prep2 to density and micro
    activeDataset = prep2.value;
    macro.emitSelectionChange({
      datasetId: prep2.value.datasetId,
      revision: prep2.value.revision,
      blockId: "blk-2",
      reason: "pointer",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(density.updateCalls[density.updateCalls.length - 1]?.dataset).toBe(prep2.value);
    expect(micro.updateCalls[micro.updateCalls.length - 1]?.dataset).toBe(prep2.value);

    // Dispose cleans up all listeners without disposing charts
    link.dispose();
    link.dispose();
    expect(link.disposed).toBe(true);
    expect(macro.listenerCount()).toBe(0);
    expect(density.listenerCount()).toBe(0);
    expect(micro.listenerCount()).toBe(0);
    expect(macro.chart.getStatus().state).toBe("ready");
    expect(density.chart.getStatus().state).toBe("ready");
    expect(micro.chart.getStatus().state).toBe("ready");
  });

  it("supports onMacroDeselect reset-domain & preserve, initialBrush none & callback, and disposed-chart subscribe guard", async () => {
    const prep = prepareDataset(makeLinkedDataset());
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    // 1. reset-domain + custom callback + invalid callback diagnostic
    const macro = createMockMacroChart(prep.value, "parallel");
    const density = createMockDensityChart(prep.value);
    const micro = createMockMicroChart(prep.value);
    const diags: BrowserDiagnostic[] = [];

    const link = linkMacroDensityMicro({
      macro: macro.chart,
      density: density.chart,
      micro: micro.chart,
      dataset: prep.value,
      onMacroDeselect: "reset-domain",
      initialBrush: (ctx) => ({ start: ctx.region.start + 500, end: ctx.region.start + 2500 }),
      onDiagnostic: (d) => diags.push(d),
    });

    macro.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: "blk-1",
      reason: "pointer",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(density.setBrushCalls[0]?.window).toMatchObject({ start: 500, end: 2500 });

    macro.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: null,
      reason: "api",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(density.updateCalls[density.updateCalls.length - 1]?.options).toEqual({
      region: null,
      pairedRegion: null,
      pairIds: null,
    });
    link.dispose();

    // 2. initialBrush: { kind: "none" }
    const macroNone = createMockMacroChart(prep.value, "circular");
    const densityNone = createMockDensityChart(prep.value);
    const microNone = createMockMicroChart(prep.value);
    const linkNone = linkMacroDensityMicro({
      macro: macroNone.chart,
      density: densityNone.chart,
      micro: microNone.chart,
      dataset: prep.value,
      initialBrush: { kind: "none" },
      onMacroDeselect: "preserve",
    });
    macroNone.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: "blk-1",
      reason: "pointer",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(densityNone.clearBrushCalls).toHaveLength(1);
    expect(microNone.updateCalls).toHaveLength(1);
    macroNone.emitSelectionChange({
      datasetId: prep.value.datasetId,
      revision: prep.value.revision,
      blockId: null,
      reason: "api",
    });
    await Promise.resolve();
    expect(microNone.updateCalls).toHaveLength(1);
    linkNone.dispose();

    // 3. Subscribe failure on already-disposed chart cleans up partial listeners & marks disposed
    const failingMicro: LinkableMicroChart = {
      ...micro.chart,
      on() {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", path: [], message: "Already disposed" },
          ],
        };
      },
    };
    const subDiags: BrowserDiagnostic[] = [];
    const failedLink = linkMacroDensityMicro({
      macro: macro.chart,
      density: density.chart,
      micro: failingMicro,
      dataset: prep.value,
      onDiagnostic: (d) => subDiags.push(d),
    });
    expect(failedLink.disposed).toBe(true);
    expect(macro.listenerCount()).toBe(0);
    expect(density.listenerCount()).toBe(0);
    expect(subDiags.some((d) => d.code === "disposed-instance")).toBe(true);

    // 4. Rejects same (datasetId, revision) with mismatched content fingerprint
    const validLink = linkDensityMicro({
      density: density.chart,
      micro: micro.chart,
      dataset: prep.value,
      onDiagnostic: (d) => diags.push(d),
    });
    const mutatedSameRev = makeLinkedDataset({ revision: "r1" });
    mutatedSameRev.blocks[0]!.orientation = "reverse";
    const mismatchRes = validLink.setDataset(mutatedSameRev);
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.diagnostics[0]?.code).toBe("revision-fingerprint-mismatch");
    }
    validLink.dispose();
  });
});

function createNoopAdapter<TGeometry, TFrameState>(opts?: {
  readonly prepareHook?: (
    ctx: CandidatePrepareContext<TGeometry>,
  ) => Promise<CandidateResourceHandle | void>;
}): RendererAdapter<TGeometry, TFrameState> {
  let canvas: FakeElement | null = null;
  return {
    backendId: "canvas2d",
    async init(host, size): Promise<RendererInitResult> {
      const doc = (host as unknown as FakeElement).ownerDocument;
      canvas = doc.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.setRect({ left: 0, top: 0, width: size.width, height: size.height });
      (host as unknown as FakeElement).appendChild(canvas);
      return { supported: true, activeBackend: "canvas2d", reason: null };
    },
    async prepare(ctx) {
      if (opts?.prepareHook) return opts.prepareHook(ctx);
      return { release() {} };
    },
    async render() {},
    resize(width, height) {
      if (canvas) {
        canvas.width = width;
        canvas.height = height;
      }
    },
    getCanvas() {
      return canvas as unknown as HTMLCanvasElement | null;
    },
    dispose() {
      if (canvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      canvas = null;
    },
  };
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

describe("linking architectural boundary & real chart integration", () => {
  it("uses exclusively public chart interfaces with zero internal chart imports or reverse coupling", () => {
    const linkingSrc = readFileSync(
      resolve(process.cwd(), "packages/browser/src/linking.ts"),
      "utf8",
    );
    // Must not runtime-import any local chart/engine/dom/backend module (only pure validation leaf permitted)
    const runtimeLocalImports = linkingSrc
      .split("\n")
      .filter((line) => /^\s*import\s+(?!type\b).*from\s+["']\.\//.test(line))
      .filter((line) => !/from\s+["']\.\/validation\.js["']/.test(line));
    expect(runtimeLocalImports).toEqual([]);

    // No chart primitive or engine may import linking.ts
    for (const file of [
      "chart.ts",
      "circular-chart.ts",
      "density-chart.ts",
      "micro-chart.ts",
      "semantic-engine.ts",
      "circular-engine.ts",
      "density-engine.ts",
      "micro-engine.ts",
    ]) {
      const src = readFileSync(resolve(process.cwd(), "packages/browser/src", file), "utf8");
      expect(src.includes("linking")).toBe(false);
    }
  });

  it.each(["parallel", "circular"] as const)(
    "coordinates real %s macro -> density -> micro charts end-to-end with out-of-order fencing, centerOnFeature, revision switch, deselect, and dispose",
    async (macroKind) => {
      const ds1 = makeLinkedDataset({ revision: "r1" });
      const ds2 = makeLinkedDataset({ revision: "r2" });
      const doc = new FakeDocument();

      const { container: macroContainer } = createFakeContainer(doc, { width: 600, height: 320 });
      const { container: densityContainer } = createFakeContainer(doc, { width: 600, height: 120 });
      const { container: microContainer } = createFakeContainer(doc, { width: 600, height: 260 });

      const deferredDensityPrepares: Array<() => void> = [];
      let delayDensityPrepares = false;

      const macroRes =
        macroKind === "parallel"
          ? await createParallelChartInternal(
              macroContainer as unknown as HTMLElement,
              {
                dataset: ds1,
                label: "Real parallel macro",
                width: 600,
                height: 320,
                backend: "canvas",
              },
              {
                createCanvasAdapter: () => createNoopAdapter<ParallelGeometry, RenderFrameState>(),
              },
            )
          : await createCircularChartInternal(
              macroContainer as unknown as HTMLElement,
              {
                dataset: ds1,
                label: "Real circular macro",
                width: 600,
                height: 320,
                backend: "canvas",
              },
              {
                createCanvasAdapter: () => createNoopAdapter<CircularGeometry, RenderFrameState>(),
              },
            );
      expect(macroRes.ok).toBe(true);
      if (!macroRes.ok) return;

      const densityRes = await createDensityChartInternal(
        densityContainer as unknown as HTMLElement,
        {
          dataset: ds1,
          label: "Real density",
          width: 600,
          height: 120,
          backend: "canvas",
        },
        {
          createCanvasAdapter: () =>
            createNoopAdapter<DensityGeometry, DensityRenderFrameState>({
              prepareHook: async () => {
                if (delayDensityPrepares) {
                  await new Promise<void>((resolve) => {
                    deferredDensityPrepares.push(resolve);
                  });
                }
                return { release() {} };
              },
            }),
        },
      );
      expect(densityRes.ok).toBe(true);
      if (!densityRes.ok) return;

      const microRes = await createMicroChartInternal(
        microContainer as unknown as HTMLElement,
        {
          dataset: ds1,
          label: "Real micro",
          queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
          width: 600,
          height: 260,
          backend: "canvas",
        },
        {
          createCanvasAdapter: () => createNoopAdapter<MicroGeometry, MicroRenderFrameState>(),
        },
      );
      expect(microRes.ok).toBe(true);
      if (!microRes.ok) return;

      const macro = macroRes.value;
      const density = densityRes.value;
      const micro = microRes.value;
      const diagnostics: BrowserDiagnostic[] = [];

      const link = linkMacroDensityMicro({
        macro,
        density,
        micro,
        dataset: ds1,
        selectionMode: "block",
        initialBrush: { kind: "full" },
        onDiagnostic: (d) => diagnostics.push(d),
      });

      // 1. Select blk-1 -> density updates to Q1 [0, 10000) with full brush -> micro shows blk-1 pairs (p1, p2)
      expect(macro.selectBlock("blk-1").ok).toBe(true);
      await flushMicrotasks();

      expect(density.getStatus().sequence?.sequenceId).toBe("Q1");
      expect(density.getBrushWindow()).toMatchObject({
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 0,
        end: 10000,
      });
      expect(micro.getStatus().queryRegion).toEqual({
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 0,
        end: 10000,
      });
      expect(micro.getStatus().ribbonCount).toBe(2);

      // 2. Narrow density brush -> micro updates to sub-window with only p1
      expect(density.setBrushWindow({ start: 500, end: 3000 }).ok).toBe(true);
      await flushMicrotasks();
      expect(micro.getStatus().queryRegion).toEqual({
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 500,
        end: 3000,
      });
      expect(micro.getStatus().ribbonCount).toBe(1);

      // 3. micro.centerOnFeature(qf2) -> density brush repositions cleanly ONCE with zero feedback loop!
      let brushEventsDuringCenter = 0;
      const brushProbe = density.on("brushchange", () => {
        brushEventsDuringCenter += 1;
      });
      expect(brushProbe.ok).toBe(true);
      const genBeforeCenter = micro.getStatus().generation;
      const centerRes = micro.centerOnFeature(
        { annotationSetId: "annq", featureId: "qf2" },
        { windowSpan: 2000 },
      );
      expect(centerRes.ok).toBe(true);
      await flushMicrotasks();

      expect(brushEventsDuringCenter).toBe(0);
      expect(micro.getStatus().generation).toBe(genBeforeCenter + 1);
      expect(density.getBrushWindow()).toMatchObject({
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 3500,
        end: 5500,
      });
      if (brushProbe.ok) brushProbe.value();

      // 4. Rapid out-of-order async macro clicks on REAL charts (blk-2 slow resolves AFTER blk-1 fast)
      // First clear selection so both blk-2 and blk-1 emit genuine selectionchange transitions.
      expect(macro.clearSelection().ok).toBe(true);
      await flushMicrotasks();

      delayDensityPrepares = true;
      expect(macro.selectBlock("blk-1").ok).toBe(true);
      expect(macro.selectBlock("blk-2").ok).toBe(true);
      await flushMicrotasks();
      expect(deferredDensityPrepares).toHaveLength(2);

      // Resolve blk-2 FIRST, then blk-1 SECOND
      deferredDensityPrepares[1]!();
      await flushMicrotasks();
      deferredDensityPrepares[0]!();
      await flushMicrotasks();
      delayDensityPrepares = false;

      expect(density.getStatus().sequence?.sequenceId).toBe("Q2");
      expect(density.getBrushWindow()).toMatchObject({
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 0,
        end: 8000,
      });
      expect(micro.getStatus().queryRegion).toEqual({
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 0,
        end: 8000,
      });
      expect(micro.getStatus().ribbonCount).toBe(1);

      // 5. Dataset revision switch (r1 -> r2): setting dataset before macro.update
      // automatically propagates macro's "revision-refresh" event across density and micro!
      expect(link.setDataset(ds2).ok).toBe(true);
      expect((await macro.update({ dataset: ds2 })).ok).toBe(true);
      await flushMicrotasks();
      expect(density.getStatus().revision).toBe("r2");
      expect(micro.getStatus().revision).toBe("r2");
      expect(density.getStatus().sequence?.sequenceId).toBe("Q2");

      expect(macro.selectBlock("blk-1").ok).toBe(true);
      await flushMicrotasks();
      expect(density.getStatus().sequence?.sequenceId).toBe("Q1");

      // 6. Macro deselection clears density brush cleanly
      expect(macro.clearSelection().ok).toBe(true);
      await flushMicrotasks();
      expect(density.getBrushWindow()).toBeNull();

      // 7. Dispose link: charts stay alive and operate completely independently
      link.dispose();
      link.dispose();
      expect(link.disposed).toBe(true);
      expect(macro.getStatus().state).toBe("ready");
      expect(density.getStatus().state).toBe("ready");
      expect(micro.getStatus().state).toBe("ready");

      const microGenAfterDispose = micro.getStatus().generation;
      expect(macro.selectBlock("blk-2").ok).toBe(true);
      await flushMicrotasks();
      expect(density.getStatus().sequence?.sequenceId).toBe("Q1");
      expect(micro.getStatus().generation).toBe(microGenAfterDispose);

      expect(diagnostics).toEqual([]);

      macro.dispose();
      density.dispose();
      micro.dispose();
    },
  );

  it("updates micro.queryRegion to block.query when densitySide is 'subject' across query chromosomes, brush drags, and dataset switches", async () => {
    const ds1 = makeLinkedDataset({ revision: "r1" });
    const ds2: SyntenyDataset = {
      ...ds1,
      datasetId: "linking-alt-ds",
      revision: "r2",
      comparison: {
        query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q_ALT"] },
        subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S_ALT"] },
      },
      sequences: [
        { assemblyId: "aq", id: "Q_ALT", label: "Alt Query", length: 15000 },
        { assemblyId: "as", id: "S_ALT", label: "Alt Subject", length: 15000 },
      ],
      features: [
        {
          annotationSetId: "annq",
          id: "qf_alt",
          sequence: { assemblyId: "aq", sequenceId: "Q_ALT" },
          start: 1000,
          end: 2500,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "anns",
          id: "sf_alt",
          sequence: { assemblyId: "as", sequenceId: "S_ALT" },
          start: 2000,
          end: 4000,
          kind: "gene",
          strand: "forward",
        },
      ],
      anchorPairs: [
        {
          id: "p_alt",
          query: { annotationSetId: "annq", featureId: "qf_alt" },
          subject: { annotationSetId: "anns", featureId: "sf_alt" },
        },
      ],
      observations: [
        {
          id: "o_alt",
          pairId: "p_alt",
          sourceId: "src1",
          sourceGroup: null,
          sourceRecord: "1",
          tags: [],
          scores: [{ raw: "90", definitionId: "score", numericValue: 90 }],
        },
      ],
      blocks: [
        {
          id: "blk-alt",
          query: { sequence: { assemblyId: "aq", sequenceId: "Q_ALT" }, start: 0, end: 8000 },
          subject: { sequence: { assemblyId: "as", sequenceId: "S_ALT" }, start: 0, end: 9000 },
          membershipCoverage: "complete",
          orientation: "forward",
          sourceIds: ["src1"],
          metrics: [],
        },
      ],
      memberships: [{ blockId: "blk-alt", pairId: "p_alt", observationIds: ["o_alt"] }],
    };

    const doc = new FakeDocument();
    const { container: macroHost } = createFakeContainer(doc, { width: 640, height: 300 });
    const { container: densityHost } = createFakeContainer(doc, { width: 640, height: 140 });
    const { container: microHost } = createFakeContainer(doc, { width: 640, height: 280 });

    const macroRes = await createParallelChartInternal(
      macroHost as unknown as HTMLElement,
      { dataset: ds1, label: "Macro", width: 640, height: 300, backend: "canvas" },
      { createCanvasAdapter: () => createNoopAdapter<ParallelGeometry, RenderFrameState>() },
    );
    expect(macroRes.ok).toBe(true);
    if (!macroRes.ok) return;

    const densityRes = await createDensityChartInternal(
      densityHost as unknown as HTMLElement,
      {
        dataset: ds1,
        label: "Density",
        width: 640,
        height: 140,
        backend: "canvas",
        side: "subject",
        sequence: { assemblyId: "as", sequenceId: "S1" },
      },
      {
        createCanvasAdapter: () => createNoopAdapter<DensityGeometry, DensityRenderFrameState>(),
      },
    );
    expect(densityRes.ok).toBe(true);
    if (!densityRes.ok) return;

    const microRes = await createMicroChartInternal(
      microHost as unknown as HTMLElement,
      {
        dataset: ds1,
        label: "Micro",
        width: 640,
        height: 280,
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
        subjectRegion: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 12000 },
      },
      {
        createCanvasAdapter: () => createNoopAdapter<MicroGeometry, MicroRenderFrameState>(),
      },
    );
    expect(microRes.ok).toBe(true);
    if (!microRes.ok) return;

    const macro = macroRes.value;
    const density = densityRes.value;
    const micro = microRes.value;

    const diagnostics: BrowserDiagnostic[] = [];
    const link = linkMacroDensityMicro({
      macro,
      density,
      micro,
      dataset: ds1,
      densitySide: "subject",
      onDiagnostic: (d) => diagnostics.push(d),
    });

    // 1. Select blk-2 (Q2 [0, 8000) x S2 [0, 9000)) while micro was previously on Q1
    expect(macro.selectBlock("blk-2").ok).toBe(true);
    await flushMicrotasks();

    expect(density.getStatus().side).toBe("subject");
    expect(density.getStatus().sequence?.sequenceId).toBe("S2");
    expect(micro.getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });
    expect(micro.getStatus().subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S2" },
      start: 0,
      end: 9000,
    });
    expect(micro.getStatus().ribbonCount).toBe(1);

    // 2. Subsequent subject-side brush drag retains block.query (Q2) while narrowing subjectRegion
    expect(density.setBrushWindow({ start: 1000, end: 6000 }).ok).toBe(true);
    await flushMicrotasks();

    expect(micro.getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });
    expect(micro.getStatus().subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S2" },
      start: 1000,
      end: 6000,
    });
    expect(micro.getStatus().ribbonCount).toBe(1);

    // 3. Switch to ds2 whose query/subject sequence IDs changed completely (Q_ALT / S_ALT)
    expect(link.setDataset(ds2).ok).toBe(true);
    expect((await macro.update({ dataset: ds2 })).ok).toBe(true);
    await flushMicrotasks();

    expect(macro.selectBlock("blk-alt").ok).toBe(true);
    await flushMicrotasks();

    expect(micro.getStatus().datasetId).toBe("linking-alt-ds");
    expect(micro.getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q_ALT" },
      start: 0,
      end: 8000,
    });
    expect(micro.getStatus().subjectRegion).toEqual({
      sequence: { assemblyId: "as", sequenceId: "S_ALT" },
      start: 0,
      end: 9000,
    });
    expect(micro.getStatus().ribbonCount).toBe(1);
    expect(diagnostics).toEqual([]);

    link.dispose();
    macro.dispose();
    density.dispose();
    micro.dispose();
  });
});
