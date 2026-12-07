import {
  prepareDataset,
  schemaVersion,
  selectBlock,
  summarizeDataset,
  type SyntenyDataset,
} from "@synvista/core";
import {
  createParallelChart,
  type ActiveBackend,
  type SelectionChangeEvent,
} from "@synvista/browser";

function makeDataset(datasetId: string, revision: string): SyntenyDataset {
  const sourceId = `src:${datasetId}`;
  return {
    schemaVersion,
    datasetId,
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", length: 295 },
      { assemblyId: "as", id: "S1", length: 585 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "q1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 10,
        end: 100,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "s1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 120,
        end: 320,
        kind: "gene",
        strand: "reverse",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "q1" },
        subject: { annotationSetId: "anns", featureId: "s1" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p1",
        sourceId,
        sourceGroup: null,
        sourceRecord: "1",
        tags: ["packed-browser"],
        scores: [],
      },
    ],
    blocks: [
      {
        id: "blk-1",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 585 },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: [sourceId],
        metrics: [],
      },
      {
        id: "blk-2",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 50, end: 220 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 100, end: 420 },
        membershipCoverage: "partial",
        orientation: "unknown",
        sourceIds: [sourceId],
        metrics: [],
      },
    ],
    memberships: [{ blockId: "blk-1", pairId: "p1", observationIds: ["o1"] }],
    sources: [
      {
        id: sourceId,
        kind: "synthetic",
        label: "Packed Browser Consumer Dataset",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: [sourceId], transformations: [] },
  };
}

function probeWebGL2Support(): boolean {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2");
  if (!gl) return false;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return true;
}

interface ConsumerVerificationResult {
  readonly ok: boolean;
  readonly webgl2Supported: boolean;
  readonly autoBackend: ActiveBackend;
  readonly canvasBackend: ActiveBackend;
  readonly autoWidthBeforeResize: number;
  readonly autoWidthAfterResize: number;
  readonly canvasWidthBeforeResize: number;
  readonly canvasWidthAfterResize: number;
  readonly autoEvents: readonly SelectionChangeEvent[];
  readonly canvasEvents: readonly SelectionChangeEvent[];
  readonly chartAStateAfterDispose: string;
  readonly chartBStateDuringADispose: string;
  readonly chartBStateAfterDispose: string;
  readonly summaryBlockCount: number;
  readonly error?: string;
}

declare global {
  interface Window {
    __packedConsumerResult?: ConsumerVerificationResult;
  }
}

async function runVerification(): Promise<void> {
  const reportEl = document.getElementById("consumer-report")!;
  try {
    const webgl2Supported = probeWebGL2Support();
    const hostAuto = document.getElementById("chart-auto")!;
    const hostCanvas = document.getElementById("chart-canvas")!;

    const prepA1 = prepareDataset(makeDataset("packed-a", "r1"));
    const prepA2 = prepareDataset(makeDataset("packed-a", "r2"));
    const prepB1 = prepareDataset(makeDataset("packed-b", "r1"));
    const prepB2 = prepareDataset(makeDataset("packed-b", "r2"));
    if (!prepA1.ok || !prepA2.ok || !prepB1.ok || !prepB2.ok) {
      throw new Error("Dataset preparation failed in packed consumer");
    }

    const summaryA = summarizeDataset(prepA1.value);

    // Omit explicit width so both charts auto-measure their host containers (600px -> 480px on resize)
    const createdA = await createParallelChart(hostAuto, {
      dataset: prepA1.value,
      label: "Packed Auto Chart",
      height: 300,
      backend: "auto",
    });
    const createdB = await createParallelChart(hostCanvas, {
      dataset: prepB1.value,
      label: "Packed Canvas Chart",
      height: 300,
      backend: "canvas",
    });
    if (!createdA.ok || !createdB.ok) {
      throw new Error("createParallelChart failed in packed browser consumer");
    }

    const chartA = createdA.value;
    const chartB = createdB.value;
    const autoEvents: SelectionChangeEvent[] = [];
    const canvasEvents: SelectionChangeEvent[] = [];
    chartA.on("selectionchange", (ev) => autoEvents.push(ev));
    chartB.on("selectionchange", (ev) => canvasEvents.push(ev));

    const autoBackend = chartA.getStatus().activeBackend;
    const canvasBackend = chartB.getStatus().activeBackend;

    // 1. Select on Chart A and verify core agreement while Chart B stays unselected.
    const selA = chartA.selectBlock("blk-1");
    const coreSelA = selectBlock(prepA1.value, "blk-1");
    if (!selA.ok || !coreSelA.ok || selA.value.block.id !== coreSelA.value.block.id) {
      throw new Error("Chart A selection disagreed with @synvista/core");
    }
    if (chartB.getSelection() !== null) {
      throw new Error("Chart A selection leaked into Chart B");
    }

    // 2. Update Chart A to r2 -> preserves selection with revision-refresh.
    const updA = await chartA.update({ dataset: prepA2.value });
    if (!updA.ok || chartA.getSelection()?.revision !== "r2") {
      throw new Error("Chart A revision update did not preserve selection");
    }

    // 3. Resize Chart A -> genuinely changes measured width (600 -> 480) and preserves selection.
    const autoWidthBeforeResize = chartA.getStatus().width;
    hostAuto.style.width = "480px";
    const resA = chartA.resize();
    const autoWidthAfterResize = chartA.getStatus().width;
    if (
      !resA.ok ||
      autoWidthAfterResize !== 480 ||
      autoWidthAfterResize === autoWidthBeforeResize ||
      chartA.getSelection()?.blockId !== "blk-1"
    ) {
      throw new Error(
        `Chart A resize failed or did not change width (${autoWidthBeforeResize} -> ${autoWidthAfterResize})`,
      );
    }

    // 4. Select on Chart B, dispose Chart A, verify Chart B remains fully functional.
    const selB = chartB.selectBlock("blk-2");
    if (!selB.ok) {
      throw new Error("Chart B selection failed");
    }
    chartA.dispose();
    const chartAStateAfterDispose = chartA.getStatus().state;
    const chartBStateDuringADispose = chartB.getStatus().state;
    if (chartB.getSelection()?.blockId !== "blk-2") {
      throw new Error("Disposing Chart A affected Chart B selection");
    }

    // 5. Update, resize (600 -> 480), and dispose Chart B.
    const updB = await chartB.update({ dataset: prepB2.value });
    if (!updB.ok || chartB.getSelection()?.revision !== "r2") {
      throw new Error("Chart B update failed after Chart A disposal");
    }
    const canvasWidthBeforeResize = chartB.getStatus().width;
    hostCanvas.style.width = "480px";
    const resB = chartB.resize();
    const canvasWidthAfterResize = chartB.getStatus().width;
    if (
      !resB.ok ||
      canvasWidthAfterResize !== 480 ||
      canvasWidthAfterResize === canvasWidthBeforeResize
    ) {
      throw new Error(
        `Chart B resize failed or did not change width (${canvasWidthBeforeResize} -> ${canvasWidthAfterResize})`,
      );
    }
    chartB.dispose();
    const chartBStateAfterDispose = chartB.getStatus().state;

    const result: ConsumerVerificationResult = {
      ok: true,
      webgl2Supported,
      autoBackend,
      canvasBackend,
      autoWidthBeforeResize,
      autoWidthAfterResize,
      canvasWidthBeforeResize,
      canvasWidthAfterResize,
      autoEvents,
      canvasEvents,
      chartAStateAfterDispose,
      chartBStateDuringADispose,
      chartBStateAfterDispose,
      summaryBlockCount: summaryA.counts.blocks,
    };
    window.__packedConsumerResult = result;
    reportEl.textContent = JSON.stringify(result, null, 2);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failure: ConsumerVerificationResult = {
      ok: false,
      webgl2Supported: false,
      autoBackend: null,
      canvasBackend: null,
      autoWidthBeforeResize: 0,
      autoWidthAfterResize: 0,
      canvasWidthBeforeResize: 0,
      canvasWidthAfterResize: 0,
      autoEvents: [],
      canvasEvents: [],
      chartAStateAfterDispose: "error",
      chartBStateDuringADispose: "error",
      chartBStateAfterDispose: "error",
      summaryBlockCount: 0,
      error: message,
    };
    window.__packedConsumerResult = failure;
    reportEl.textContent = `ERROR: ${message}`;
  }
}

void runVerification();
