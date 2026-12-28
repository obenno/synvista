import {
  layoutCircular,
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  layoutParallel,
  listBlocks,
  selectBlock,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeDotplotSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  summarizeDataset,
  type CircularArcAllocation,
  type CircularLayoutOptions,
  type CircularSvgOptions,
  type DensityBinningMode,
  type DensityBinningOptions,
  type DensityDisplayMode,
  type DensityLayoutOptions,
  type DensityMetric,
  type DensitySvgOptions,
  type Diagnostic,
  type DotplotColorBy,
  type DotplotLayoutOptions,
  type DotplotOneBestHitOptions,
  type DotplotSvgOptions,
  type DotplotSvgOverflowPolicy,
  type LayoutOptions,
  type MicroGlyphKind,
  type MicroLayoutOptions,
  type MicroScaleMode,
  type MicroSvgOptions,
  type OneBestHitDirection,
  type OneBestHitMissingScore,
  type OneBestHitRequest,
  type OneBestHitTies,
  type ParallelSvgOptions,
  type PreparedDataset,
  type Region,
  type RegionMode,
  type SvgSerializeBaseOptions,
} from "@axonflux/synvista-core";
import {
  getBoolFlag,
  getStringArrayFlag,
  getStringFlag,
  parseCommandArgs,
  parseEnumFlag,
  parseFiniteNumber,
  parseNonNegativeInt,
  parsePositiveNumber,
  resolveDatasetSource,
  type ParsedCommandArgs,
} from "../args.js";
import { subcommandHelpText } from "../help.js";
import { serializeStandaloneHtml, type StandaloneHtmlBackend } from "../html.js";
import { formatJson, loadPreparedDataset, writeArtifactFile, writeOutput } from "../io.js";
import {
  domainError,
  EXIT_OK,
  usageError,
  type CliContext,
  type CliExitCode,
  type RenderFormat,
  type RenderReceipt,
  type RenderView,
} from "../types.js";

const RENDER_VIEWS = ["parallel", "circular", "density", "micro", "dotplot", "linked"] as const;

const COMMON_RENDER_OPTIONS = {
  help: { type: "boolean", short: "h" },
  input: { type: "string" },
  format: { type: "string" },
  backend: { type: "string" },
  width: { type: "string" },
  height: { type: "string" },
  title: { type: "string" },
  description: { type: "string" },
  background: { type: "string" },
  "no-labels": { type: "boolean" },
  "no-controls": { type: "boolean" },
  "show-summary": { type: "boolean" },
  out: { type: "string", short: "o" },
  pretty: { type: "boolean" },
} as const;

function resolveFormatAndBackend(
  values: ParsedCommandArgs["values"],
  defaultFormat: RenderFormat,
  command: string,
): {
  readonly format: RenderFormat;
  readonly backend: StandaloneHtmlBackend;
  readonly htmlUiOptions: Readonly<{ showControls?: boolean; showSummary?: boolean }>;
} {
  const format =
    parseEnumFlag(getStringFlag(values, "format"), ["svg", "html"] as const, "format", command) ??
    defaultFormat;
  const rawBackend = getStringFlag(values, "backend");
  const backend = parseEnumFlag(rawBackend, ["auto", "canvas"] as const, "backend", command);
  const noControls = getBoolFlag(values, "no-controls");
  const showSummary = getBoolFlag(values, "show-summary");
  if (format === "svg" && rawBackend !== undefined) {
    throw usageError("Option --backend is only supported with --format html.", command);
  }
  if (format === "svg" && noControls) {
    throw usageError("Option --no-controls is only supported with --format html.", command);
  }
  if (format === "svg" && showSummary) {
    throw usageError("Option --show-summary is only supported with --format html.", command);
  }
  return {
    format,
    backend: backend ?? "auto",
    htmlUiOptions: {
      ...(noControls ? { showControls: false } : {}),
      ...(showSummary ? { showSummary: true } : {}),
    },
  };
}

function deriveDefaultMicroQueryRegion(prepared: PreparedDataset): Region | null {
  const summary = summarizeDataset(prepared);
  for (const seq of summary.query) {
    if (seq.displayDomain && seq.displayDomain.end > seq.displayDomain.start) {
      return {
        sequence: { ...seq.sequence },
        start: seq.displayDomain.start,
        end: seq.displayDomain.end,
      };
    }
  }
  return null;
}

function buildBaseSvgOptions(values: ParsedCommandArgs["values"]): SvgSerializeBaseOptions {
  const title = getStringFlag(values, "title");
  const description = getStringFlag(values, "description");
  const bgRaw = getStringFlag(values, "background");
  const background = bgRaw === undefined ? undefined : bgRaw === "none" ? null : bgRaw;
  const noLabels = getBoolFlag(values, "no-labels");
  return {
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(background !== undefined ? { background } : {}),
    ...(noLabels ? { includeLabels: false } : {}),
  };
}

async function emitRenderOutput(
  ctx: CliContext,
  view: RenderView,
  format: RenderFormat,
  artifact: {
    readonly content: string;
    readonly width: number;
    readonly height: number;
    readonly totalPoints?: number;
    readonly emittedPoints?: number;
    readonly truncated?: boolean;
  },
  warnings: readonly Diagnostic[],
  options: { readonly out?: string; readonly pretty: boolean },
): Promise<CliExitCode> {
  const command = `render ${view}`;
  if (options.out !== undefined) {
    const written = await writeArtifactFile(options.out, artifact.content, command);
    const receipt: RenderReceipt = {
      ok: true,
      format,
      path: written.path,
      bytes: written.bytes,
      sha256: written.sha256,
      view,
      width: artifact.width,
      height: artifact.height,
      warnings,
      ...(artifact.totalPoints !== undefined ? { totalPoints: artifact.totalPoints } : {}),
      ...(artifact.emittedPoints !== undefined ? { emittedPoints: artifact.emittedPoints } : {}),
      ...(artifact.truncated !== undefined ? { truncated: artifact.truncated } : {}),
    };
    writeOutput(ctx.stdout, formatJson(receipt, options.pretty));
    return EXIT_OK;
  }

  writeOutput(ctx.stdout, artifact.content);
  return EXIT_OK;
}

async function renderParallel(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render parallel";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      opacity: { type: "string" },
      gap: { type: "string" },
      "track-height": { type: "string" },
      "horizontal-padding": { type: "string" },
      "vertical-padding": { type: "string" },
      "visible-block": { type: "string", multiple: true },
      "selected-block": { type: "string" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(parsed.values, "svg", command);
  const width =
    parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 1200;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 640;
  const opacity = parseFiniteNumber(getStringFlag(parsed.values, "opacity"), "opacity", command);
  const gap = parseFiniteNumber(getStringFlag(parsed.values, "gap"), "gap", command);
  const trackHeight = parsePositiveNumber(
    getStringFlag(parsed.values, "track-height"),
    "track-height",
    command,
  );
  const horizontalPadding = parseFiniteNumber(
    getStringFlag(parsed.values, "horizontal-padding"),
    "horizontal-padding",
    command,
  );
  const verticalPadding = parseFiniteNumber(
    getStringFlag(parsed.values, "vertical-padding"),
    "vertical-padding",
    command,
  );
  const visibleBlocks = getStringArrayFlag(parsed.values, "visible-block");
  const selectedBlock = getStringFlag(parsed.values, "selected-block");

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const layoutOpts: LayoutOptions = {
    width,
    height,
    ...(opacity !== undefined ? { opacity } : {}),
    ...(gap !== undefined ? { gap } : {}),
    ...(trackHeight !== undefined ? { trackHeight } : {}),
    ...(horizontalPadding !== undefined ? { horizontalPadding } : {}),
    ...(verticalPadding !== undefined ? { verticalPadding } : {}),
    ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
  };

  const geom = layoutParallel(prepared, layoutOpts);
  if (!geom.ok) {
    throw domainError(
      geom.diagnostics[0]?.code ?? "layout-failed",
      geom.diagnostics[0]?.message ?? "Parallel layout failed.",
      geom.diagnostics,
      command,
    );
  }

  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  if (format === "html") {
    if (selectedBlock !== undefined) {
      const sel = selectBlock(prepared, selectedBlock);
      if (!sel.ok) {
        throw domainError(
          sel.diagnostics[0]?.code ?? "select-block-failed",
          sel.diagnostics[0]?.message ?? `Selected block "${selectedBlock}" not found.`,
          sel.diagnostics,
          command,
        );
      }
    }
    const html = serializeStandaloneHtml({
      dataset,
      view: "parallel",
      width,
      height,
      ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
      ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
      backend,
      options: {
        ...(opacity !== undefined ? { opacity } : {}),
        ...(gap !== undefined ? { gap } : {}),
        ...(trackHeight !== undefined ? { trackHeight } : {}),
        ...(horizontalPadding !== undefined ? { horizontalPadding } : {}),
        ...(verticalPadding !== undefined ? { verticalPadding } : {}),
        ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
        ...(selectedBlock !== undefined ? { selectedBlockId: selectedBlock } : {}),
        ...htmlUiOptions,
      },
      svgOptions: baseSvgOpts as Readonly<Record<string, unknown>>,
    });
    return emitRenderOutput(
      ctx,
      "parallel",
      "html",
      { content: html, width, height },
      geom.diagnostics,
      {
        pretty,
        ...(out !== undefined ? { out } : {}),
      },
    );
  }

  const svgOpts: ParallelSvgOptions = {
    ...baseSvgOpts,
    ...(selectedBlock !== undefined ? { selectedBlockId: selectedBlock } : {}),
  };
  const svgRes = serializeParallelSvg(geom.value, svgOpts);
  if (!svgRes.ok) {
    throw domainError(
      svgRes.diagnostics[0]?.code ?? "svg-serialize-failed",
      svgRes.diagnostics[0]?.message ?? "Parallel SVG serialization failed.",
      svgRes.diagnostics,
      command,
    );
  }

  return emitRenderOutput(
    ctx,
    "parallel",
    "svg",
    { content: svgRes.value.svg, width: svgRes.value.width, height: svgRes.value.height },
    [...geom.diagnostics, ...svgRes.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

async function renderCircular(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render circular";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      allocation: { type: "string" },
      "ring-thickness": { type: "string" },
      padding: { type: "string" },
      "start-angle": { type: "string" },
      opacity: { type: "string" },
      "visible-block": { type: "string", multiple: true },
      "query-seq": { type: "string", multiple: true },
      "subject-seq": { type: "string", multiple: true },
      "selected-block": { type: "string" },
      "no-ticks": { type: "boolean" },
      "no-tick-labels": { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(parsed.values, "svg", command);
  const width = parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 900;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 900;
  const allocation: CircularArcAllocation | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "allocation"),
    ["shared-scale", "half-circle"] as const,
    "allocation",
    command,
  );
  const ringThickness = parsePositiveNumber(
    getStringFlag(parsed.values, "ring-thickness"),
    "ring-thickness",
    command,
  );
  const padding = parseFiniteNumber(getStringFlag(parsed.values, "padding"), "padding", command);
  const startAngle = parseFiniteNumber(
    getStringFlag(parsed.values, "start-angle"),
    "start-angle",
    command,
  );
  const opacity = parseFiniteNumber(getStringFlag(parsed.values, "opacity"), "opacity", command);
  const visibleBlocks = getStringArrayFlag(parsed.values, "visible-block");
  const querySeqs = getStringArrayFlag(parsed.values, "query-seq");
  const subjectSeqs = getStringArrayFlag(parsed.values, "subject-seq");
  const selectedBlock = getStringFlag(parsed.values, "selected-block");
  const noTicks = getBoolFlag(parsed.values, "no-ticks");
  const noTickLabels = getBoolFlag(parsed.values, "no-tick-labels");

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const layoutOpts: CircularLayoutOptions = {
    width,
    height,
    ...(allocation !== undefined ? { arcAllocation: allocation } : {}),
    ...(ringThickness !== undefined ? { ringThickness } : {}),
    ...(padding !== undefined ? { padding } : {}),
    ...(startAngle !== undefined ? { startAngle } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
    ...(querySeqs.length > 0 ? { querySequenceIds: [...querySeqs] } : {}),
    ...(subjectSeqs.length > 0 ? { subjectSequenceIds: [...subjectSeqs] } : {}),
  };

  const geom = layoutCircular(prepared, layoutOpts);
  if (!geom.ok) {
    throw domainError(
      geom.diagnostics[0]?.code ?? "layout-failed",
      geom.diagnostics[0]?.message ?? "Circular layout failed.",
      geom.diagnostics,
      command,
    );
  }

  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  if (format === "html") {
    if (selectedBlock !== undefined) {
      const sel = selectBlock(prepared, selectedBlock);
      if (!sel.ok) {
        throw domainError(
          sel.diagnostics[0]?.code ?? "select-block-failed",
          sel.diagnostics[0]?.message ?? `Selected block "${selectedBlock}" not found.`,
          sel.diagnostics,
          command,
        );
      }
    }
    const html = serializeStandaloneHtml({
      dataset,
      view: "circular",
      width,
      height,
      ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
      ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
      backend,
      options: {
        ...(allocation !== undefined ? { arcAllocation: allocation } : {}),
        ...(ringThickness !== undefined ? { ringThickness } : {}),
        ...(padding !== undefined ? { padding } : {}),
        ...(startAngle !== undefined ? { startAngle } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
        ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
        ...(querySeqs.length > 0 ? { querySequenceIds: [...querySeqs] } : {}),
        ...(subjectSeqs.length > 0 ? { subjectSequenceIds: [...subjectSeqs] } : {}),
        ...(selectedBlock !== undefined ? { selectedBlockId: selectedBlock } : {}),
        ...htmlUiOptions,
      },
      svgOptions: {
        ...baseSvgOpts,
        ...(noTicks ? { includeTicks: false } : {}),
        ...(noTickLabels ? { includeTickLabels: false } : {}),
      },
    });
    return emitRenderOutput(
      ctx,
      "circular",
      "html",
      { content: html, width, height },
      geom.diagnostics,
      {
        pretty,
        ...(out !== undefined ? { out } : {}),
      },
    );
  }

  const svgOpts: CircularSvgOptions = {
    ...baseSvgOpts,
    ...(selectedBlock !== undefined ? { selectedBlockId: selectedBlock } : {}),
    ...(noTicks ? { includeTicks: false } : {}),
    ...(noTickLabels ? { includeTickLabels: false } : {}),
  };
  const svgRes = serializeCircularSvg(geom.value, svgOpts);
  if (!svgRes.ok) {
    throw domainError(
      svgRes.diagnostics[0]?.code ?? "svg-serialize-failed",
      svgRes.diagnostics[0]?.message ?? "Circular SVG serialization failed.",
      svgRes.diagnostics,
      command,
    );
  }

  return emitRenderOutput(
    ctx,
    "circular",
    "svg",
    { content: svgRes.value.svg, width: svgRes.value.width, height: svgRes.value.height },
    [...geom.diagnostics, ...svgRes.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

async function renderDensity(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render density";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      side: { type: "string" },
      assembly: { type: "string" },
      sequence: { type: "string" },
      start: { type: "string" },
      end: { type: "string" },
      "region-mode": { type: "string" },
      metric: { type: "string" },
      mode: { type: "string" },
      style: { type: "string" },
      binning: { type: "string" },
      "bin-count": { type: "string" },
      "bin-size": { type: "string" },
      "brush-start": { type: "string" },
      "brush-end": { type: "string" },
      "no-ticks": { type: "boolean" },
      "no-tick-labels": { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(parsed.values, "svg", command);
  const width =
    parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 1000;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 240;
  const side = parseEnumFlag(
    getStringFlag(parsed.values, "side"),
    ["query", "subject"] as const,
    "side",
    command,
  );
  const sequenceId = getStringFlag(parsed.values, "sequence");
  const explicitAssembly = getStringFlag(parsed.values, "assembly");
  const start = parseNonNegativeInt(getStringFlag(parsed.values, "start"), "start", command);
  const end = parseNonNegativeInt(getStringFlag(parsed.values, "end"), "end", command);
  if ((start !== undefined) !== (end !== undefined)) {
    throw usageError(
      "Specify both --start and --end together for an explicit density region.",
      command,
    );
  }
  if (start !== undefined && sequenceId === undefined) {
    throw usageError("Explicit --start/--end region requires --sequence.", command);
  }

  const regionMode: RegionMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "region-mode"),
    ["contained", "overlap"] as const,
    "region-mode",
    command,
  );
  const metric: DensityMetric | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "metric"),
    ["feature-count", "anchor-count"] as const,
    "metric",
    command,
  );
  const modeFlag: DensityDisplayMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "mode"),
    ["heatmap", "bars"] as const,
    "mode",
    command,
  );
  const styleFlag: DensityDisplayMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "style"),
    ["heatmap", "bars"] as const,
    "style",
    command,
  );
  if (modeFlag !== undefined && styleFlag !== undefined && modeFlag !== styleFlag) {
    throw usageError("Conflicting values for --mode and --style.", command);
  }
  const displayMode = modeFlag ?? styleFlag;

  const binningMode: DensityBinningMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "binning"),
    ["auto", "fixed-count", "fixed-size"] as const,
    "binning",
    command,
  );
  const binCount = parseNonNegativeInt(
    getStringFlag(parsed.values, "bin-count"),
    "bin-count",
    command,
  );
  const binSize = parseNonNegativeInt(
    getStringFlag(parsed.values, "bin-size"),
    "bin-size",
    command,
  );
  let binning: DensityBinningOptions | undefined;
  if (binningMode !== undefined || binCount !== undefined || binSize !== undefined) {
    const mode: DensityBinningMode =
      binningMode ??
      (binCount !== undefined ? "fixed-count" : binSize !== undefined ? "fixed-size" : "auto");
    binning = {
      mode,
      ...(binCount !== undefined ? { count: binCount } : {}),
      ...(binSize !== undefined ? { size: binSize } : {}),
    };
  }

  const brushStart = parseNonNegativeInt(
    getStringFlag(parsed.values, "brush-start"),
    "brush-start",
    command,
  );
  const brushEnd = parseNonNegativeInt(
    getStringFlag(parsed.values, "brush-end"),
    "brush-end",
    command,
  );
  if ((brushStart !== undefined) !== (brushEnd !== undefined)) {
    throw usageError("Specify both --brush-start and --brush-end together.", command);
  }

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const resolvedSide = side ?? "query";
  const resolvedAssembly =
    explicitAssembly ??
    (resolvedSide === "query"
      ? dataset.comparison.query.assemblyId
      : dataset.comparison.subject.assemblyId);

  const sequenceRef =
    sequenceId !== undefined ? { assemblyId: resolvedAssembly, sequenceId } : undefined;
  const region: Region | undefined =
    sequenceRef !== undefined && start !== undefined && end !== undefined
      ? { sequence: sequenceRef, start, end }
      : undefined;

  const layoutOpts: DensityLayoutOptions = {
    width,
    height,
    side: resolvedSide,
    ...(sequenceRef !== undefined && region === undefined ? { sequence: sequenceRef } : {}),
    ...(region !== undefined ? { region } : {}),
    ...(regionMode !== undefined ? { regionMode } : {}),
    ...(metric !== undefined ? { metric } : {}),
    ...(displayMode !== undefined ? { displayMode } : {}),
    ...(binning !== undefined ? { binning } : {}),
  };

  const geom = layoutDensity(prepared, layoutOpts);
  if (!geom.ok) {
    throw domainError(
      geom.diagnostics[0]?.code ?? "layout-failed",
      geom.diagnostics[0]?.message ?? "Density layout failed.",
      geom.diagnostics,
      command,
    );
  }

  const noTicks = getBoolFlag(parsed.values, "no-ticks");
  const noTickLabels = getBoolFlag(parsed.values, "no-tick-labels");
  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  if (format === "html") {
    const html = serializeStandaloneHtml({
      dataset,
      view: "density",
      width,
      height,
      ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
      ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
      backend,
      options: {
        side: resolvedSide,
        ...(sequenceRef !== undefined && region === undefined ? { sequence: sequenceRef } : {}),
        ...(region !== undefined ? { region } : {}),
        ...(regionMode !== undefined ? { regionMode } : {}),
        ...(metric !== undefined ? { metric } : {}),
        ...(displayMode !== undefined ? { displayMode } : {}),
        ...(binning !== undefined ? { binning } : {}),
        ...(brushStart !== undefined && brushEnd !== undefined
          ? { initialBrush: { start: brushStart, end: brushEnd } }
          : {}),
        ...htmlUiOptions,
      },
      svgOptions: {
        ...baseSvgOpts,
        ...(noTicks ? { includeTicks: false } : {}),
        ...(noTickLabels ? { includeTickLabels: false } : {}),
      },
    });
    return emitRenderOutput(
      ctx,
      "density",
      "html",
      { content: html, width, height },
      geom.diagnostics,
      {
        pretty,
        ...(out !== undefined ? { out } : {}),
      },
    );
  }

  const svgOpts: DensitySvgOptions = {
    ...baseSvgOpts,
    ...(brushStart !== undefined && brushEnd !== undefined
      ? { brushWindow: { start: brushStart, end: brushEnd }, includeBrush: true }
      : {}),
    ...(noTicks ? { includeTicks: false } : {}),
    ...(noTickLabels ? { includeTickLabels: false } : {}),
  };
  const svgRes = serializeDensitySvg(geom.value, svgOpts);
  if (!svgRes.ok) {
    throw domainError(
      svgRes.diagnostics[0]?.code ?? "svg-serialize-failed",
      svgRes.diagnostics[0]?.message ?? "Density SVG serialization failed.",
      svgRes.diagnostics,
      command,
    );
  }

  return emitRenderOutput(
    ctx,
    "density",
    "svg",
    { content: svgRes.value.svg, width: svgRes.value.width, height: svgRes.value.height },
    [...geom.diagnostics, ...svgRes.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

async function renderMicro(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render micro";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      block: { type: "string" },
      "query-assembly": { type: "string" },
      "query-seq": { type: "string" },
      "query-start": { type: "string" },
      "query-end": { type: "string" },
      "subject-assembly": { type: "string" },
      "subject-seq": { type: "string" },
      "subject-start": { type: "string" },
      "subject-end": { type: "string" },
      "region-mode": { type: "string" },
      "scale-mode": { type: "string" },
      glyph: { type: "string" },
      opacity: { type: "string" },
      "pair-id": { type: "string", multiple: true },
      "score-definition": { type: "string" },
      direction: { type: "string" },
      source: { type: "string" },
      "missing-score": { type: "string" },
      ties: { type: "string" },
      "no-ticks": { type: "boolean" },
      "no-tick-labels": { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const inputSource = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(parsed.values, "svg", command);
  const width =
    parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 1200;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 480;

  const blockId = getStringFlag(parsed.values, "block");
  const queryAssemblyFlag = getStringFlag(parsed.values, "query-assembly");
  const querySeq = getStringFlag(parsed.values, "query-seq");
  const queryStart = parseNonNegativeInt(
    getStringFlag(parsed.values, "query-start"),
    "query-start",
    command,
  );
  const queryEnd = parseNonNegativeInt(
    getStringFlag(parsed.values, "query-end"),
    "query-end",
    command,
  );
  const hasAnyQuery = querySeq !== undefined || queryStart !== undefined || queryEnd !== undefined;

  const subjectSeq = getStringFlag(parsed.values, "subject-seq");
  const subjectStart = parseNonNegativeInt(
    getStringFlag(parsed.values, "subject-start"),
    "subject-start",
    command,
  );
  const subjectEnd = parseNonNegativeInt(
    getStringFlag(parsed.values, "subject-end"),
    "subject-end",
    command,
  );
  const hasAnySubject =
    subjectSeq !== undefined || subjectStart !== undefined || subjectEnd !== undefined;

  if (blockId !== undefined && (hasAnyQuery || queryAssemblyFlag !== undefined)) {
    throw usageError(
      "Cannot combine --block with --query-seq, --query-start, --query-end, or --query-assembly.",
      command,
    );
  }
  if (format === "svg" && blockId === undefined && !hasAnyQuery) {
    throw usageError(
      "Micro render requires --query-seq, --query-start, and --query-end (or --block <id>).",
      command,
    );
  }
  if (
    hasAnyQuery &&
    (querySeq === undefined || queryStart === undefined || queryEnd === undefined)
  ) {
    throw usageError("Specify --query-seq, --query-start, and --query-end together.", command);
  }
  if (
    hasAnySubject &&
    (subjectSeq === undefined || subjectStart === undefined || subjectEnd === undefined)
  ) {
    throw usageError(
      "Specify --subject-seq, --subject-start, and --subject-end together.",
      command,
    );
  }

  const regionMode: RegionMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "region-mode"),
    ["contained", "overlap"] as const,
    "region-mode",
    command,
  );
  const scaleMode: MicroScaleMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "scale-mode"),
    ["independent", "shared"] as const,
    "scale-mode",
    command,
  );
  const glyph: MicroGlyphKind | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "glyph"),
    ["arrow", "rect"] as const,
    "glyph",
    command,
  );
  const opacity = parseFiniteNumber(getStringFlag(parsed.values, "opacity"), "opacity", command);
  const pairIds = getStringArrayFlag(parsed.values, "pair-id");

  const scoreDefId = getStringFlag(parsed.values, "score-definition");
  const direction: OneBestHitDirection | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "direction"),
    ["higher-is-better", "lower-is-better"] as const,
    "direction",
    command,
  );
  const scoreSource = getStringFlag(parsed.values, "source");
  const missingScore: OneBestHitMissingScore | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "missing-score"),
    ["rank-last", "exclude"] as const,
    "missing-score",
    command,
  );
  const ties: OneBestHitTies | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "ties"),
    ["canonical-first", "keep-all-ties"] as const,
    "ties",
    command,
  );
  if (
    scoreDefId === undefined &&
    (direction !== undefined ||
      scoreSource !== undefined ||
      missingScore !== undefined ||
      ties !== undefined)
  ) {
    throw usageError(
      "Options --direction/--source/--missing-score/--ties require --score-definition.",
      command,
    );
  }
  const oneBestHit: OneBestHitRequest | undefined =
    scoreDefId !== undefined
      ? {
          scoreDefinitionId: scoreDefId,
          ...(scoreSource !== undefined ? { sourceId: scoreSource } : {}),
          ...(direction !== undefined ? { direction } : {}),
          ...(missingScore !== undefined ? { missingScore } : {}),
          ...(ties !== undefined ? { ties } : {}),
        }
      : undefined;

  const { dataset, prepared } = await loadPreparedDataset(inputSource, ctx, command);

  let queryRegion: Region;
  let subjectRegion: Region | undefined;

  if (blockId !== undefined) {
    const sel = selectBlock(prepared, blockId);
    if (!sel.ok) {
      throw domainError(
        sel.diagnostics[0]?.code ?? "select-block-failed",
        sel.diagnostics[0]?.message ?? "Block not found for micro render.",
        sel.diagnostics,
        command,
      );
    }
    queryRegion = {
      sequence: { ...sel.value.block.query.sequence },
      start: sel.value.block.query.start,
      end: sel.value.block.query.end,
    };
    subjectRegion = {
      sequence: { ...sel.value.block.subject.sequence },
      start: sel.value.block.subject.start,
      end: sel.value.block.subject.end,
    };
  } else if (hasAnyQuery) {
    const queryAssembly = queryAssemblyFlag ?? dataset.comparison.query.assemblyId;
    queryRegion = {
      sequence: { assemblyId: queryAssembly, sequenceId: querySeq! },
      start: queryStart!,
      end: queryEnd!,
    };
  } else {
    const derived = deriveDefaultMicroQueryRegion(prepared);
    if (!derived) {
      throw domainError(
        "invalid-option",
        "Dataset has no query sequence with a positive displayDomain; specify --block or --query-seq/--query-start/--query-end.",
        [
          {
            code: "invalid-option",
            severity: "error",
            path: "queryRegion",
            message:
              "Dataset has no query sequence with a positive displayDomain; specify --block or --query-seq/--query-start/--query-end.",
          },
        ],
        command,
      );
    }
    queryRegion = derived;
  }

  if (hasAnySubject) {
    const subjectAssembly =
      getStringFlag(parsed.values, "subject-assembly") ?? dataset.comparison.subject.assemblyId;
    subjectRegion = {
      sequence: { assemblyId: subjectAssembly, sequenceId: subjectSeq! },
      start: subjectStart!,
      end: subjectEnd!,
    };
  }

  const layoutOpts: MicroLayoutOptions = {
    width,
    height,
    queryRegion,
    ...(subjectRegion !== undefined ? { subjectRegion } : {}),
    ...(regionMode !== undefined ? { regionMode } : {}),
    ...(scaleMode !== undefined ? { scaleMode } : {}),
    ...(glyph !== undefined ? { glyph } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(pairIds.length > 0 ? { pairIds: [...pairIds] } : {}),
    ...(oneBestHit !== undefined ? { oneBestHit } : {}),
  };

  const geom = layoutMicro(prepared, layoutOpts);
  if (!geom.ok) {
    throw domainError(
      geom.diagnostics[0]?.code ?? "layout-failed",
      geom.diagnostics[0]?.message ?? "Microsynteny layout failed.",
      geom.diagnostics,
      command,
    );
  }

  const noTicks = getBoolFlag(parsed.values, "no-ticks");
  const noTickLabels = getBoolFlag(parsed.values, "no-tick-labels");
  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  if (format === "html") {
    const html = serializeStandaloneHtml({
      dataset,
      view: "micro",
      width,
      height,
      ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
      ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
      backend,
      options: {
        queryRegion,
        ...(subjectRegion !== undefined ? { subjectRegion } : {}),
        ...(regionMode !== undefined ? { regionMode } : {}),
        ...(scaleMode !== undefined ? { scaleMode } : {}),
        ...(glyph !== undefined ? { glyph } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
        ...(pairIds.length > 0 ? { pairIds: [...pairIds] } : {}),
        ...(oneBestHit !== undefined ? { oneBestHit } : {}),
        ...htmlUiOptions,
      },
      svgOptions: {
        ...baseSvgOpts,
        ...(noTicks ? { includeTicks: false } : {}),
        ...(noTickLabels ? { includeTickLabels: false } : {}),
      },
    });
    return emitRenderOutput(
      ctx,
      "micro",
      "html",
      { content: html, width, height },
      geom.diagnostics,
      {
        pretty,
        ...(out !== undefined ? { out } : {}),
      },
    );
  }

  const svgOpts: MicroSvgOptions = {
    ...baseSvgOpts,
    ...(noTicks ? { includeTicks: false } : {}),
    ...(noTickLabels ? { includeTickLabels: false } : {}),
  };
  const svgRes = serializeMicroSvg(geom.value, svgOpts);
  if (!svgRes.ok) {
    throw domainError(
      svgRes.diagnostics[0]?.code ?? "svg-serialize-failed",
      svgRes.diagnostics[0]?.message ?? "Microsynteny SVG serialization failed.",
      svgRes.diagnostics,
      command,
    );
  }

  return emitRenderOutput(
    ctx,
    "micro",
    "svg",
    { content: svgRes.value.svg, width: svgRes.value.width, height: svgRes.value.height },
    [...geom.diagnostics, ...svgRes.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

async function renderDotplot(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render dotplot";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      "color-by": { type: "string" },
      "score-definition": { type: "string" },
      "one-best-hit": { type: "boolean" },
      direction: { type: "string" },
      "missing-score": { type: "string" },
      ties: { type: "string" },
      source: { type: "string" },
      tag: { type: "string" },
      "in-block-only": { type: "boolean" },
      block: { type: "string", multiple: true },
      "query-seq": { type: "string", multiple: true },
      "subject-seq": { type: "string", multiple: true },
      "point-radius": { type: "string" },
      opacity: { type: "string" },
      "max-vector-points": { type: "string" },
      "overflow-policy": { type: "string" },
      "no-gridlines": { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const inputSource = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(parsed.values, "svg", command);
  const width = parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 900;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 900;
  const colorBy: DotplotColorBy | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "color-by"),
    ["uniform", "orientation", "score"] as const,
    "color-by",
    command,
  );
  const scoreDefId = getStringFlag(parsed.values, "score-definition");
  const useOneBestHit = getBoolFlag(parsed.values, "one-best-hit");
  const direction: OneBestHitDirection | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "direction"),
    ["higher-is-better", "lower-is-better"] as const,
    "direction",
    command,
  );
  const missingScore: OneBestHitMissingScore | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "missing-score"),
    ["rank-last", "exclude"] as const,
    "missing-score",
    command,
  );
  const ties: OneBestHitTies | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "ties"),
    ["canonical-first", "keep-all-ties"] as const,
    "ties",
    command,
  );
  const sourceId = getStringFlag(parsed.values, "source");
  const tag = getStringFlag(parsed.values, "tag");
  const inBlockOnly = getBoolFlag(parsed.values, "in-block-only");
  const blockIds = getStringArrayFlag(parsed.values, "block");
  const querySeqs = getStringArrayFlag(parsed.values, "query-seq");
  const subjectSeqs = getStringArrayFlag(parsed.values, "subject-seq");
  const pointRadius = parsePositiveNumber(
    getStringFlag(parsed.values, "point-radius"),
    "point-radius",
    command,
  );
  const opacity = parseFiniteNumber(getStringFlag(parsed.values, "opacity"), "opacity", command);
  const maxVectorPoints = parseNonNegativeInt(
    getStringFlag(parsed.values, "max-vector-points"),
    "max-vector-points",
    command,
  );
  const overflowPolicy: DotplotSvgOverflowPolicy | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "overflow-policy"),
    ["error", "truncate", "allow"] as const,
    "overflow-policy",
    command,
  );
  const noGridlines = getBoolFlag(parsed.values, "no-gridlines");

  if (useOneBestHit && scoreDefId === undefined) {
    throw usageError("Option --one-best-hit requires --score-definition.", command);
  }
  if (
    !useOneBestHit &&
    (direction !== undefined || missingScore !== undefined || ties !== undefined)
  ) {
    throw usageError("Options --direction/--missing-score/--ties require --one-best-hit.", command);
  }

  const oneBestHit: DotplotOneBestHitOptions | undefined =
    useOneBestHit && scoreDefId !== undefined
      ? {
          scoreDefinitionId: scoreDefId,
          ...(sourceId !== undefined ? { sourceId } : {}),
          ...(direction !== undefined ? { direction } : {}),
          ...(missingScore !== undefined ? { missingScore } : {}),
          ...(ties !== undefined ? { ties } : {}),
        }
      : undefined;

  const { dataset, prepared } = await loadPreparedDataset(inputSource, ctx, command);
  const layoutOpts: DotplotLayoutOptions = {
    width,
    height,
    ...(colorBy !== undefined ? { colorBy } : {}),
    ...(scoreDefId !== undefined ? { scoreDefinitionId: scoreDefId } : {}),
    ...(oneBestHit !== undefined ? { oneBestHit } : {}),
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(tag !== undefined ? { tag } : {}),
    ...(inBlockOnly ? { inBlockOnly: true } : {}),
    ...(blockIds.length > 0 ? { blockIds: [...blockIds] } : {}),
    ...(querySeqs.length > 0 ? { querySequenceIds: [...querySeqs] } : {}),
    ...(subjectSeqs.length > 0 ? { subjectSequenceIds: [...subjectSeqs] } : {}),
    ...(pointRadius !== undefined ? { pointRadius } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
  };

  const geom = layoutDotplot(prepared, layoutOpts);
  if (!geom.ok) {
    throw domainError(
      geom.diagnostics[0]?.code ?? "layout-failed",
      geom.diagnostics[0]?.message ?? "Dotplot layout failed.",
      geom.diagnostics,
      command,
    );
  }

  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  if (format === "html") {
    const html = serializeStandaloneHtml({
      dataset,
      view: "dotplot",
      width,
      height,
      ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
      ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
      backend,
      options: {
        ...(colorBy !== undefined ? { colorBy } : {}),
        ...(scoreDefId !== undefined ? { scoreDefinitionId: scoreDefId } : {}),
        ...(oneBestHit !== undefined ? { oneBestHit } : {}),
        ...(sourceId !== undefined ? { sourceId } : {}),
        ...(tag !== undefined ? { tag } : {}),
        ...(inBlockOnly ? { inBlockOnly: true } : {}),
        ...(blockIds.length > 0 ? { blockIds: [...blockIds] } : {}),
        ...(querySeqs.length > 0 ? { querySequenceIds: [...querySeqs] } : {}),
        ...(subjectSeqs.length > 0 ? { subjectSequenceIds: [...subjectSeqs] } : {}),
        ...(pointRadius !== undefined ? { pointRadius } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
        ...htmlUiOptions,
      },
      svgOptions: {
        ...baseSvgOpts,
        ...(maxVectorPoints !== undefined ? { maxVectorPoints } : {}),
        ...(overflowPolicy !== undefined ? { overflowPolicy } : {}),
        ...(noGridlines ? { includeGridlines: false } : {}),
      },
    });
    return emitRenderOutput(
      ctx,
      "dotplot",
      "html",
      { content: html, width, height },
      geom.diagnostics,
      {
        pretty,
        ...(out !== undefined ? { out } : {}),
      },
    );
  }

  const svgOpts: DotplotSvgOptions = {
    ...baseSvgOpts,
    ...(maxVectorPoints !== undefined ? { maxVectorPoints } : {}),
    ...(overflowPolicy !== undefined ? { overflowPolicy } : {}),
    ...(noGridlines ? { includeGridlines: false } : {}),
  };
  const svgRes = serializeDotplotSvg(geom.value, svgOpts);
  if (!svgRes.ok) {
    throw domainError(
      svgRes.diagnostics[0]?.code ?? "svg-serialize-failed",
      svgRes.diagnostics[0]?.message ?? "Dotplot SVG serialization failed.",
      svgRes.diagnostics,
      command,
    );
  }

  return emitRenderOutput(
    ctx,
    "dotplot",
    "svg",
    {
      content: svgRes.value.svg,
      width: svgRes.value.width,
      height: svgRes.value.height,
      totalPoints: svgRes.value.totalPoints,
      emittedPoints: svgRes.value.emittedPoints,
      truncated: svgRes.value.truncated,
    },
    [...geom.diagnostics, ...svgRes.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

async function renderLinked(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "render linked";
  const parsed = parseCommandArgs(
    argv,
    {
      ...COMMON_RENDER_OPTIONS,
      "selected-block": { type: "string" },
      side: { type: "string" },
      metric: { type: "string" },
      mode: { type: "string" },
      style: { type: "string" },
      binning: { type: "string" },
      "bin-count": { type: "string" },
      "bin-size": { type: "string" },
      opacity: { type: "string" },
      "visible-block": { type: "string", multiple: true },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { format, backend, htmlUiOptions } = resolveFormatAndBackend(
    parsed.values,
    "html",
    command,
  );
  if (format === "svg") {
    throw usageError(
      'Linked view does not support "--format svg"; use "--format html" (default).',
      command,
    );
  }

  const width =
    parsePositiveNumber(getStringFlag(parsed.values, "width"), "width", command) ?? 1200;
  const height =
    parsePositiveNumber(getStringFlag(parsed.values, "height"), "height", command) ?? 760;
  const selectedBlock = getStringFlag(parsed.values, "selected-block");
  const side =
    parseEnumFlag(
      getStringFlag(parsed.values, "side"),
      ["query", "subject"] as const,
      "side",
      command,
    ) ?? "query";
  const metric: DensityMetric =
    parseEnumFlag(
      getStringFlag(parsed.values, "metric"),
      ["feature-count", "anchor-count"] as const,
      "metric",
      command,
    ) ?? "feature-count";
  const modeFlag: DensityDisplayMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "mode"),
    ["heatmap", "bars"] as const,
    "mode",
    command,
  );
  const styleFlag: DensityDisplayMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "style"),
    ["heatmap", "bars"] as const,
    "style",
    command,
  );
  if (modeFlag !== undefined && styleFlag !== undefined && modeFlag !== styleFlag) {
    throw usageError("Conflicting values for --mode and --style.", command);
  }
  const displayMode: DensityDisplayMode = modeFlag ?? styleFlag ?? "heatmap";

  const binningMode: DensityBinningMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "binning"),
    ["auto", "fixed-count", "fixed-size"] as const,
    "binning",
    command,
  );
  const binCount = parseNonNegativeInt(
    getStringFlag(parsed.values, "bin-count"),
    "bin-count",
    command,
  );
  const binSize = parseNonNegativeInt(
    getStringFlag(parsed.values, "bin-size"),
    "bin-size",
    command,
  );
  const binning: DensityBinningOptions =
    binningMode !== undefined || binCount !== undefined || binSize !== undefined
      ? {
          mode:
            binningMode ??
            (binCount !== undefined
              ? "fixed-count"
              : binSize !== undefined
                ? "fixed-size"
                : "auto"),
          ...(binCount !== undefined ? { count: binCount } : {}),
          ...(binSize !== undefined ? { size: binSize } : {}),
        }
      : { mode: "auto" };

  const opacity = parseFiniteNumber(getStringFlag(parsed.values, "opacity"), "opacity", command);
  const visibleBlocks = getStringArrayFlag(parsed.values, "visible-block");

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);

  if (selectedBlock !== undefined) {
    const sel = selectBlock(prepared, selectedBlock);
    if (!sel.ok) {
      throw domainError(
        sel.diagnostics[0]?.code ?? "select-block-failed",
        sel.diagnostics[0]?.message ?? `Selected block "${selectedBlock}" not found.`,
        sel.diagnostics,
        command,
      );
    }
  }

  const macroGeom = layoutParallel(prepared, {
    width,
    height: 320,
    ...(opacity !== undefined ? { opacity } : {}),
    ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
  });
  if (!macroGeom.ok) {
    throw domainError(
      macroGeom.diagnostics[0]?.code ?? "layout-failed",
      macroGeom.diagnostics[0]?.message ?? "Linked parallel layout failed.",
      macroGeom.diagnostics,
      command,
    );
  }

  const densityGeom = layoutDensity(prepared, {
    width,
    height: 120,
    side,
    metric,
    displayMode,
    binning,
  });
  if (!densityGeom.ok) {
    throw domainError(
      densityGeom.diagnostics[0]?.code ?? "layout-failed",
      densityGeom.diagnostics[0]?.message ?? "Linked density layout failed.",
      densityGeom.diagnostics,
      command,
    );
  }

  const hasMicroRegion =
    listBlocks(prepared).length > 0 || deriveDefaultMicroQueryRegion(prepared) !== null;
  if (!hasMicroRegion) {
    throw domainError(
      "invalid-option",
      "Dataset has no blocks or query sequence with a positive displayDomain for linked view.",
      [
        {
          code: "invalid-option",
          severity: "error",
          path: "queryRegion",
          message:
            "Dataset has no blocks or query sequence with a positive displayDomain for linked view.",
        },
      ],
      command,
    );
  }

  const out = getStringFlag(parsed.values, "out");
  const pretty = getBoolFlag(parsed.values, "pretty");
  const baseSvgOpts = buildBaseSvgOptions(parsed.values);

  const html = serializeStandaloneHtml({
    dataset,
    view: "linked",
    width,
    height,
    ...(baseSvgOpts.title !== undefined ? { title: baseSvgOpts.title } : {}),
    ...(baseSvgOpts.description !== undefined ? { description: baseSvgOpts.description } : {}),
    backend,
    options: {
      ...(selectedBlock !== undefined ? { selectedBlockId: selectedBlock } : {}),
      side,
      metric,
      displayMode,
      binning,
      ...(opacity !== undefined ? { opacity } : {}),
      ...(visibleBlocks.length > 0 ? { visibleBlockIds: [...visibleBlocks] } : {}),
      ...htmlUiOptions,
    },
    svgOptions: baseSvgOpts as Readonly<Record<string, unknown>>,
  });

  return emitRenderOutput(
    ctx,
    "linked",
    "html",
    { content: html, width, height },
    [...macroGeom.diagnostics, ...densityGeom.diagnostics],
    { pretty, ...(out !== undefined ? { out } : {}) },
  );
}

export async function runRender(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const view = argv[0];
  if (view === undefined || view === "-h" || view === "--help") {
    writeOutput(ctx.stdout, subcommandHelpText("render")!);
    return EXIT_OK;
  }
  const rest = argv.slice(1);
  switch (view) {
    case "parallel":
      return renderParallel(rest, ctx);
    case "circular":
      return renderCircular(rest, ctx);
    case "density":
      return renderDensity(rest, ctx);
    case "micro":
      return renderMicro(rest, ctx);
    case "dotplot":
      return renderDotplot(rest, ctx);
    case "linked":
      return renderLinked(rest, ctx);
    default:
      throw usageError(
        `Unknown render view "${view}". Expected one of: ${RENDER_VIEWS.join(", ")}.`,
        "render",
      );
  }
}
