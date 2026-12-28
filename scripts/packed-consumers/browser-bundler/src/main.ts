import {
  DEFAULT_DENSITY_SVG_COLORS,
  DEFAULT_DOTPLOT_MAX_VECTOR_POINTS,
  DEFAULT_MICRO_SVG_COLORS,
  layoutCircular,
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  layoutParallel,
  prepareDataset,
  reduceOneBestHit,
  schemaVersion,
  selectBlock,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeDotplotSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  summarizeDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  DEFAULT_CHART_COLORS,
  DEFAULT_DENSITY_COLORS,
  DEFAULT_DOTPLOT_COLORS,
  DEFAULT_MICRO_CHART_COLORS,
  HEX_COLOR_PATTERN,
  SHINYSYN_CHART_COLORS,
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createDensityChart,
  createDotplotChart,
  createMicroChart,
  createParallelChart,
  downloadBlob,
  linkDensityMicro,
  linkMacroDensityMicro,
  type ActiveBackend,
  type SelectionChangeEvent,
} from "@axonflux/synvista-browser";
import {
  SYNVISTA_COLUMNAR_FORMAT,
  SYNVISTA_PROXY_MESSAGE_TYPE,
  createSynvistaBridge,
  packSynvistaColumnar,
  unpackSynvistaPayload,
  type ShinyRuntimeLike,
} from "@axonflux/synvista-shiny";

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
        annotationSetId: "annq",
        id: "q2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 150,
        end: 240,
        kind: "gene",
        strand: "reverse",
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
      {
        annotationSetId: "anns",
        id: "s2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 360,
        end: 500,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "q1" },
        subject: { annotationSetId: "anns", featureId: "s1" },
      },
      {
        id: "p2",
        query: { annotationSetId: "annq", featureId: "q1" },
        subject: { annotationSetId: "anns", featureId: "s2" },
      },
      {
        id: "p3",
        query: { annotationSetId: "annq", featureId: "q2" },
        subject: { annotationSetId: "anns", featureId: "s2" },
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
        scores: [{ raw: "250", definitionId: "bitscore", numericValue: 250 }],
      },
      {
        id: "o2",
        pairId: "p2",
        sourceId,
        sourceGroup: null,
        sourceRecord: "2",
        tags: ["packed-browser"],
        scores: [{ raw: "120", definitionId: "bitscore", numericValue: 120 }],
      },
      {
        id: "o3",
        pairId: "p3",
        sourceId,
        sourceGroup: null,
        sourceRecord: "3",
        tags: ["packed-browser"],
        scores: [{ raw: "310", definitionId: "bitscore", numericValue: 310 }],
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
    memberships: [
      { blockId: "blk-1", pairId: "p1", observationIds: ["o1"] },
      { blockId: "blk-1", pairId: "p2", observationIds: ["o2"] },
      { blockId: "blk-1", pairId: "p3", observationIds: ["o3"] },
    ],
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
    scoreDefinitions: [
      {
        id: "bitscore",
        name: "Bitscore",
        description: "Synthetic bitscore",
        units: "bits",
        direction: "higher",
      },
    ],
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

interface ViewExportReport {
  readonly svgOk: boolean;
  readonly pngOk: boolean;
}

interface M3ConsumerReport {
  readonly coreOk: boolean;
  readonly circularBackend: ActiveBackend;
  readonly densityBackend: ActiveBackend;
  readonly microBackend: ActiveBackend;
  readonly dotplotBackend: ActiveBackend;
  readonly linkDensityMicroOk: boolean;
  readonly linkMacroDensityMicroOk: boolean;
  readonly downloadBlobOk: boolean;
  readonly allDisposed: boolean;
  readonly exports: {
    readonly parallel: ViewExportReport;
    readonly circular: ViewExportReport;
    readonly density: ViewExportReport;
    readonly micro: ViewExportReport;
    readonly dotplot: ViewExportReport;
  };
}

interface M4ConsumerReport {
  readonly shinyOk: boolean;
  readonly columnarOk: boolean;
  readonly proxySelectOk: boolean;
  readonly proxyExportSvgOk: boolean;
  readonly shinyDisposed: boolean;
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
  readonly m3?: M3ConsumerReport;
  readonly m4?: M4ConsumerReport;
  readonly error?: string;
}

declare global {
  interface Window {
    __packedConsumerResult?: ConsumerVerificationResult;
  }
}

async function verifyViewExport(chart: {
  exportSvg: () => { readonly ok: boolean; readonly value?: { readonly svg: string } };
  exportPng: () => Promise<{
    readonly ok: boolean;
    readonly value?: { readonly blob: Blob; readonly width: number; readonly height: number };
  }>;
}): Promise<ViewExportReport> {
  const svgRes = chart.exportSvg();
  const svgOk =
    svgRes.ok &&
    typeof svgRes.value?.svg === "string" &&
    svgRes.value.svg.includes("<svg") &&
    !svgRes.value.svg.includes("foreignObject");

  const pngRes = await chart.exportPng();
  const pngOk =
    pngRes.ok &&
    pngRes.value !== undefined &&
    pngRes.value.blob.type === "image/png" &&
    pngRes.value.blob.size > 100 &&
    pngRes.value.width > 0 &&
    pngRes.value.height > 0;

  return { svgOk, pngOk };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return predicate();
}

async function runVerification(): Promise<void> {
  const reportEl = document.getElementById("consumer-report")!;
  try {
    const webgl2Supported = probeWebGL2Support();
    const hostAuto = document.getElementById("chart-auto")!;
    const hostCanvas = document.getElementById("chart-canvas")!;
    const hostCircular = document.getElementById("chart-circular")!;
    const hostDensity = document.getElementById("chart-density")!;
    const hostMicro = document.getElementById("chart-micro")!;
    const hostDotplot = document.getElementById("chart-dotplot")!;

    // Verify browser color/style constants
    const constantsOk =
      HEX_COLOR_PATTERN.test(DEFAULT_CHART_COLORS.forwardFill) &&
      HEX_COLOR_PATTERN.test(SHINYSYN_CHART_COLORS.trackQueryFill) &&
      HEX_COLOR_PATTERN.test(DEFAULT_DENSITY_COLORS.barFill) &&
      HEX_COLOR_PATTERN.test(DEFAULT_MICRO_CHART_COLORS.forwardFeatureFill) &&
      HEX_COLOR_PATTERN.test(DEFAULT_DOTPLOT_COLORS.pointFill);
    if (!constantsOk) {
      throw new Error("Browser color constant validation failed");
    }

    const prepA1 = prepareDataset(makeDataset("packed-a", "r1"));
    const prepA2 = prepareDataset(makeDataset("packed-a", "r2"));
    const prepB1 = prepareDataset(makeDataset("packed-b", "r1"));
    const prepB2 = prepareDataset(makeDataset("packed-b", "r2"));
    if (!prepA1.ok || !prepA2.ok || !prepB1.ok || !prepB2.ok) {
      throw new Error("Dataset preparation failed in packed consumer");
    }

    const summaryA = summarizeDataset(prepA1.value);

    // Exercise M3 @axonflux/synvista-core APIs directly inside browser bundle
    const reduced = reduceOneBestHit(prepA1.value, { scoreDefinitionId: "bitscore" });
    const qRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 };
    const pGeom = layoutParallel(prepA1.value, { width: 500, height: 280 });
    const cGeom = layoutCircular(prepA1.value, { width: 480, height: 480 });
    const dGeom = layoutDensity(prepA1.value, { width: 500, height: 120, region: qRegion });
    const mGeom = layoutMicro(prepA1.value, { width: 500, height: 280, queryRegion: qRegion });
    const dpGeom = layoutDotplot(prepA1.value, {
      width: 480,
      height: 480,
      colorBy: "score",
      scoreDefinitionId: "bitscore",
    });
    const coreOk =
      reduced.ok &&
      reduced.value.counts.retainedPairs === 2 &&
      reduced.value.counts.droppedPairs === 1 &&
      pGeom.ok &&
      cGeom.ok &&
      dGeom.ok &&
      mGeom.ok &&
      dpGeom.ok &&
      serializeParallelSvg(pGeom.value).ok &&
      serializeCircularSvg(cGeom.value).ok &&
      serializeDensitySvg(dGeom.value, { colors: DEFAULT_DENSITY_SVG_COLORS }).ok &&
      serializeMicroSvg(mGeom.value, { colors: DEFAULT_MICRO_SVG_COLORS }).ok &&
      serializeDotplotSvg(dpGeom.value, {
        maxVectorPoints: DEFAULT_DOTPLOT_MAX_VECTOR_POINTS,
        overflowPolicy: "truncate",
      }).ok;

    // Omit explicit width so both charts auto-measure their host containers (600px -> 480px on resize)
    const createdA = await createParallelChart(hostAuto, {
      ...SHINYSYN_CHART_STYLE,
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
      throw new Error("Chart A selection disagreed with @axonflux/synvista-core");
    }
    if (chartB.getSelection() !== null) {
      throw new Error("Chart A selection leaked into Chart B");
    }

    // Export Parallel SVG/PNG before disposal
    const parallelExport = await verifyViewExport(chartA);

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

    // 6. M3 Multi-View Browser Factories, Linking Helpers, and All-View Exports
    const createdCircular = await createCircularChart(hostCircular, {
      ...SHINYSYN_CHART_STYLE,
      dataset: prepA1.value,
      label: "Packed Circular Chart",
      height: 360,
      backend: "auto",
    });
    const createdDensity = await createDensityChart(hostDensity, {
      dataset: prepA1.value,
      label: "Packed Density Chart",
      height: 130,
      side: "query",
      region: qRegion,
      backend: "auto",
    });
    const createdMicro = await createMicroChart(hostMicro, {
      dataset: prepA1.value,
      label: "Packed Micro Chart",
      height: 280,
      queryRegion: qRegion,
      oneBestHit: { scoreDefinitionId: "bitscore" },
      backend: "auto",
    });
    const createdDotplot = await createDotplotChart(hostDotplot, {
      dataset: prepA1.value,
      label: "Packed Dotplot Chart",
      height: 360,
      colorBy: "score",
      scoreDefinitionId: "bitscore",
      backend: "auto",
    });
    if (!createdCircular.ok || !createdDensity.ok || !createdMicro.ok || !createdDotplot.ok) {
      throw new Error("One or more M3 chart factories failed in packed browser consumer");
    }

    const circular = createdCircular.value;
    const density = createdDensity.value;
    const micro = createdMicro.value;
    const dotplot = createdDotplot.value;

    const circularBackend = circular.getStatus().activeBackend;
    const densityBackend = density.getStatus().activeBackend;
    const microBackend = micro.getStatus().activeBackend;
    const dotplotBackend = dotplot.getStatus().activeBackend;

    // Test linkDensityMicro: density brush -> micro queryRegion sync
    const dmLink = linkDensityMicro({
      density,
      micro,
      dataset: prepA1.value,
    });
    const brushRes = density.setBrushWindow({ start: 5, end: 180 });
    const dmSynced =
      brushRes.ok &&
      (await waitForCondition(() => {
        const qr = micro.getStatus().queryRegion;
        return qr !== null && qr.start === 5 && qr.end === 180;
      }));
    dmLink.dispose();
    const linkDensityMicroOk =
      dmSynced &&
      dmLink.disposed &&
      density.getStatus().state === "ready" &&
      micro.getStatus().state === "ready";

    // Test linkMacroDensityMicro with CircularChart + micro centerOnFeature
    const mdmLink = linkMacroDensityMicro({
      macro: circular,
      density,
      micro,
      dataset: prepA1.value,
      initialBrush: { kind: "full" },
    });
    const circSel = circular.selectBlock("blk-1");
    const mdmSynced =
      circSel.ok &&
      (await waitForCondition(() => {
        const qr = micro.getStatus().queryRegion;
        const bw = density.getBrushWindow();
        return qr !== null && qr.start === 0 && qr.end === 295 && bw !== null;
      }));
    const centerRes = micro.centerOnFeature({ annotationSetId: "annq", featureId: "q1" });
    const zoomRes = micro.setZoom({ scale: 2 });
    const resetZoomRes = micro.resetZoom();
    mdmLink.dispose();
    const linkMacroDensityMicroOk =
      mdmSynced &&
      centerRes.ok &&
      zoomRes.ok &&
      resetZoomRes.ok &&
      mdmLink.disposed &&
      circular.getStatus().state === "ready";

    // Test Dotplot viewport zoom, visible-pair queries, and reset
    const vpRes = dotplot.setViewport({
      xDomain: { start: 0, end: 150 },
      yDomain: { start: 0, end: 400 },
    });
    const visIds = dotplot.getVisiblePairIds(10);
    const visPairs = dotplot.queryVisiblePairs({ limit: 10 });
    const resetVp = dotplot.resetZoom();
    if (!vpRes.ok || !visIds.ok || !visPairs.ok || !resetVp.ok) {
      throw new Error("Dotplot viewport/query API failed in packed browser consumer");
    }

    // Export SVG + PNG across remaining 4 views
    const circularExport = await verifyViewExport(circular);
    const densityExport = await verifyViewExport(density);
    const microExport = await verifyViewExport(micro);
    const dotplotExport = await verifyViewExport(dotplot);

    // Exercise downloadBlob safely without triggering unhandled errors
    const dlRes = downloadBlob("<svg xmlns='http://www.w3.org/2000/svg'/>", "packed-check.svg");
    const downloadBlobOk = dlRes.ok;

    circular.dispose();
    density.dispose();
    micro.dispose();
    dotplot.dispose();
    const allDisposed =
      circular.getStatus().state === "disposed" &&
      density.getStatus().state === "disposed" &&
      micro.getStatus().state === "disposed" &&
      dotplot.getStatus().state === "disposed";

    // 7. M4 @axonflux/synvista-shiny columnar transport, htmlwidgets lifecycle, proxy & Shiny input bridge
    const hostShiny = document.getElementById("shiny-parallel")!;
    const shinyDataset = makeDataset("packed-shiny", "r1");
    const colEnvelope = packSynvistaColumnar(shinyDataset);
    const colUnpacked = unpackSynvistaPayload(colEnvelope);
    const columnarOk =
      colEnvelope.format === SYNVISTA_COLUMNAR_FORMAT &&
      colUnpacked.ok &&
      colUnpacked.value.blocks.length === 2;

    const shinyInputs: Array<{ name: string; value: unknown }> = [];
    const customHandlers = new Map<string, (msg: unknown) => void>();
    const mockShiny: ShinyRuntimeLike = {
      setInputValue(name, value) {
        shinyInputs.push({ name, value });
      },
      addCustomMessageHandler(type, handler) {
        customHandlers.set(type, handler);
      },
    };
    const shinyBridge = createSynvistaBridge({ shiny: mockShiny });
    const widgetFactory = shinyBridge.createHtmlWidgetFactory();
    const widgetInst = widgetFactory.factory(hostShiny, 520, 260);
    const renderedShiny = await widgetInst.renderValue({
      view: "parallel",
      dataset: colEnvelope,
    });
    if (!renderedShiny.ok) {
      throw new Error("Shiny widget renderValue failed in packed browser consumer");
    }

    const proxyHandler = customHandlers.get(SYNVISTA_PROXY_MESSAGE_TYPE);
    if (!proxyHandler) {
      throw new Error("Shiny bridge did not register synvista:proxy handler");
    }
    proxyHandler({ id: "shiny-parallel", action: "selectBlock", blockId: "blk-1" });
    const proxySelectOk = await waitForCondition(() =>
      shinyInputs.some(
        (ev) =>
          ev.name === "shiny-parallel_select" &&
          (ev.value as { blockId?: string } | null)?.blockId === "blk-1",
      ),
    );
    proxyHandler({ id: "shiny-parallel", action: "exportSvg", download: false });
    const proxyExportSvgOk = await waitForCondition(() =>
      shinyInputs.some(
        (ev) =>
          ev.name === "shiny-parallel_status" &&
          (ev.value as { reason?: string; exportResult?: { bytes?: number } } | null)?.reason ===
            "export-svg" &&
          Number(
            (ev.value as { exportResult?: { bytes?: number } } | null)?.exportResult?.bytes ?? 0,
          ) > 100,
      ),
    );
    const widgetRef = shinyBridge.getWidget("shiny-parallel");
    widgetInst.dispose();
    shinyBridge.dispose();
    const shinyDisposed = widgetRef !== null && widgetRef.disposed === true;
    const shinyOk = columnarOk && proxySelectOk && proxyExportSvgOk && shinyDisposed;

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
      m3: {
        coreOk,
        circularBackend,
        densityBackend,
        microBackend,
        dotplotBackend,
        linkDensityMicroOk,
        linkMacroDensityMicroOk,
        downloadBlobOk,
        allDisposed,
        exports: {
          parallel: parallelExport,
          circular: circularExport,
          density: densityExport,
          micro: microExport,
          dotplot: dotplotExport,
        },
      },
      m4: {
        shinyOk,
        columnarOk,
        proxySelectOk,
        proxyExportSvgOk,
        shinyDisposed,
      },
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
