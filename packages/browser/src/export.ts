import {
  pointOnCircle,
  serializeCircularSvg,
  serializeParallelSvg,
  summarizeDataset,
  type CircularChord,
  type CircularGeometry,
  type CircularPoint,
  type GeometryPathCommand,
  type ParallelGeometry,
  type PreparedDataset,
  type SvgFontOptions,
} from "@axonflux/synvista-core";
import type {
  BrowserDiagnostic,
  BrowserResult,
  ChartPngExportOptions,
  ChartPngExportResult,
  ChartSvgExportOptions,
  ChartSvgExportResult,
} from "./types.js";
import {
  failResult,
  fromCoreDiagnostic,
  getOrientationFillHex,
  getRibbonFillHex,
  isValidHexColor,
  makeDiagnostic,
  okResult,
  qualifiedSequenceKey,
  type ResolvedChartStyle,
} from "./validation.js";

const DEFAULT_PNG_SCALE = 2;
const MAX_EXPORT_CANVAS_EDGE = 16384;
const MAX_EXPORT_CANVAS_PIXELS = 67_108_864; // 8192 x 8192
const DEFAULT_FONT_FAMILY = "system-ui, -apple-system, sans-serif";
const DEFAULT_LABEL_COLOR = "#0f172a";
const DEFAULT_TICK_LABEL_COLOR = "#475569";
const DEFAULT_EMPTY_LABEL_COLOR = "#475569";
const HALF_PI = Math.PI / 2;

export interface NormalizedSvgExportOptions {
  readonly title?: string;
  readonly description?: string;
  readonly background: string | null;
  readonly font?: SvgFontOptions;
  readonly includeLabels: boolean;
  readonly includeSelection: boolean;
  readonly includeTicks: boolean;
  readonly includeTickLabels: boolean;
  readonly showExtentBasis: boolean;
}

export interface NormalizedPngExportOptions {
  readonly scale: number;
  readonly background: string | null;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly fontWeight: string | number;
  readonly labelColor: string;
  readonly includeLabels: boolean;
  readonly includeSelection: boolean;
  readonly includeTicks: boolean;
  readonly includeTickLabels: boolean;
  readonly showExtentBasis: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateFontOption(
  rawFont: unknown,
  defaultSize: number,
  defaultWeight: string | number,
  errors: BrowserDiagnostic[],
): {
  readonly font?: SvgFontOptions;
  readonly family: string;
  readonly size: number;
  readonly weight: string | number;
  readonly color: string;
} {
  let family = DEFAULT_FONT_FAMILY;
  let size = defaultSize;
  let weight: string | number = defaultWeight;
  let color = DEFAULT_LABEL_COLOR;

  if (rawFont === undefined) {
    return { family, size, weight, color };
  }
  if (!isPlainRecord(rawFont)) {
    errors.push(makeDiagnostic("invalid-option", "error", ["font"], "font must be an object."));
    return { family, size, weight, color };
  }

  const clean: Record<string, string | number> = {};
  if (rawFont.family !== undefined) {
    if (typeof rawFont.family !== "string" || rawFont.family.trim().length === 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["font", "family"],
          "font.family must be a non-empty string.",
        ),
      );
    } else {
      family = rawFont.family;
      clean.family = rawFont.family;
    }
  }
  if (rawFont.size !== undefined) {
    if (typeof rawFont.size !== "number" || !Number.isFinite(rawFont.size) || rawFont.size <= 0) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["font", "size"],
          "font.size must be a positive finite number.",
        ),
      );
    } else {
      size = rawFont.size;
      clean.size = rawFont.size;
    }
  }
  if (rawFont.weight !== undefined) {
    if (
      typeof rawFont.weight !== "string" &&
      (typeof rawFont.weight !== "number" || !Number.isFinite(rawFont.weight))
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["font", "weight"],
          "font.weight must be a string or finite number.",
        ),
      );
    } else {
      weight = rawFont.weight;
      clean.weight = rawFont.weight;
    }
  }
  if (rawFont.color !== undefined) {
    if (!isValidHexColor(rawFont.color)) {
      errors.push(
        makeDiagnostic(
          "invalid-style",
          "error",
          ["font", "color"],
          "font.color must be a #RGB or #RRGGBB hex string.",
        ),
      );
    } else {
      color = rawFont.color;
      clean.color = rawFont.color;
    }
  }

  return {
    ...(Object.keys(clean).length > 0 ? { font: clean as SvgFontOptions } : {}),
    family,
    size,
    weight,
    color,
  };
}

function validateBackgroundOption(
  rawBackground: unknown,
  defaultBackground: string,
  errors: BrowserDiagnostic[],
): string | null {
  if (rawBackground === undefined) {
    return defaultBackground;
  }
  if (rawBackground === null || rawBackground === "transparent") {
    return null;
  }
  if (isValidHexColor(rawBackground)) {
    return rawBackground;
  }
  errors.push(
    makeDiagnostic(
      "invalid-style",
      "error",
      ["background"],
      'background must be a #RGB/#RRGGBB hex string, "transparent", or null.',
    ),
  );
  return defaultBackground;
}

function validateBooleanOption(
  raw: unknown,
  name: string,
  defaultValue: boolean,
  errors: BrowserDiagnostic[],
): boolean {
  if (raw === undefined) return defaultValue;
  if (typeof raw !== "boolean") {
    errors.push(makeDiagnostic("invalid-option", "error", [name], `${name} must be a boolean.`));
    return defaultValue;
  }
  return raw;
}

export function validateSvgExportOptions(
  options: ChartSvgExportOptions | undefined,
  defaultBackground: string,
  defaultFontSize: number,
  defaultShowExtentBasis = false,
): BrowserResult<NormalizedSvgExportOptions> {
  if (options === undefined) {
    return okResult({
      background: defaultBackground,
      includeLabels: true,
      includeSelection: true,
      includeTicks: true,
      includeTickLabels: true,
      showExtentBasis: defaultShowExtentBasis,
    });
  }
  if (!isPlainRecord(options)) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["options"],
        "SVG export options must be an object.",
      ),
    ]);
  }

  const errors: BrowserDiagnostic[] = [];
  if (options.title !== undefined && typeof options.title !== "string") {
    errors.push(makeDiagnostic("invalid-option", "error", ["title"], "title must be a string."));
  }
  if (options.description !== undefined && typeof options.description !== "string") {
    errors.push(
      makeDiagnostic("invalid-option", "error", ["description"], "description must be a string."),
    );
  }

  const background = validateBackgroundOption(options.background, defaultBackground, errors);
  const fontParsed = validateFontOption(options.font, defaultFontSize, 700, errors);
  const includeLabels = validateBooleanOption(options.includeLabels, "includeLabels", true, errors);
  const includeSelection = validateBooleanOption(
    options.includeSelection,
    "includeSelection",
    true,
    errors,
  );
  const includeTicks = validateBooleanOption(options.includeTicks, "includeTicks", true, errors);
  const includeTickLabels = validateBooleanOption(
    options.includeTickLabels,
    "includeTickLabels",
    true,
    errors,
  );
  const showExtentBasis = validateBooleanOption(
    options.showExtentBasis,
    "showExtentBasis",
    defaultShowExtentBasis,
    errors,
  );

  if (errors.length > 0) {
    return failResult(errors);
  }

  return okResult({
    ...(typeof options.title === "string" ? { title: options.title } : {}),
    ...(typeof options.description === "string" ? { description: options.description } : {}),
    background,
    ...(fontParsed.font !== undefined ? { font: fontParsed.font } : {}),
    includeLabels,
    includeSelection,
    includeTicks,
    includeTickLabels,
    showExtentBasis,
  });
}

export function validatePngExportOptions(
  options: ChartPngExportOptions | undefined,
  defaultBackground: string,
  defaultFontSize: number,
  defaultShowExtentBasis = false,
): BrowserResult<NormalizedPngExportOptions> {
  if (options === undefined) {
    return okResult({
      scale: DEFAULT_PNG_SCALE,
      background: defaultBackground,
      fontFamily: DEFAULT_FONT_FAMILY,
      fontSize: defaultFontSize,
      fontWeight: 700,
      labelColor: DEFAULT_LABEL_COLOR,
      includeLabels: true,
      includeSelection: true,
      includeTicks: true,
      includeTickLabels: true,
      showExtentBasis: defaultShowExtentBasis,
    });
  }
  if (!isPlainRecord(options)) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["options"],
        "PNG export options must be an object.",
      ),
    ]);
  }

  const errors: BrowserDiagnostic[] = [];
  let scale = DEFAULT_PNG_SCALE;
  if (options.scale !== undefined) {
    if (
      typeof options.scale !== "number" ||
      !Number.isFinite(options.scale) ||
      options.scale <= 0
    ) {
      errors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["scale"],
          "scale must be a positive finite number.",
        ),
      );
    } else {
      scale = options.scale;
    }
  }

  const background = validateBackgroundOption(options.background, defaultBackground, errors);
  const fontParsed = validateFontOption(options.font, defaultFontSize, 700, errors);
  const includeLabels = validateBooleanOption(options.includeLabels, "includeLabels", true, errors);
  const includeSelection = validateBooleanOption(
    options.includeSelection,
    "includeSelection",
    true,
    errors,
  );
  const includeTicks = validateBooleanOption(options.includeTicks, "includeTicks", true, errors);
  const includeTickLabels = validateBooleanOption(
    options.includeTickLabels,
    "includeTickLabels",
    true,
    errors,
  );
  const showExtentBasis = validateBooleanOption(
    options.showExtentBasis,
    "showExtentBasis",
    defaultShowExtentBasis,
    errors,
  );

  if (errors.length > 0) {
    return failResult(errors);
  }

  return okResult({
    scale,
    background,
    fontFamily: fontParsed.family,
    fontSize: fontParsed.size,
    fontWeight: fontParsed.weight,
    labelColor: fontParsed.color,
    includeLabels,
    includeSelection,
    includeTicks,
    includeTickLabels,
    showExtentBasis,
  });
}

/**
 * Merges dataset-level sequence labels with chart-level `sequenceLabels` overrides using
 * identical precedence to the live DOM overlay (qualified override > unqualified override > dataset label).
 */
export function resolveChartSequenceLabels(
  prepared: PreparedDataset,
  overrideLabels: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const merged: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const key of Object.keys(overrideLabels)) {
    const val = overrideLabels[key];
    if (typeof val === "string" && val.length > 0) {
      merged[key] = val;
    }
  }
  const summary = summarizeDataset(prepared);
  const applyRows = (
    rows: readonly {
      readonly sequence: { readonly assemblyId: string; readonly sequenceId: string };
      readonly label?: string;
    }[],
  ): void => {
    for (const row of rows) {
      const qual = qualifiedSequenceKey(row.sequence.assemblyId, row.sequence.sequenceId);
      const hasOverride =
        Object.hasOwn(overrideLabels, qual) ||
        Object.hasOwn(overrideLabels, row.sequence.sequenceId);
      if (!hasOverride && typeof row.label === "string" && row.label.length > 0) {
        merged[qual] = row.label;
      }
    }
  };
  applyRows(summary.query);
  applyRows(summary.subject);
  return merged;
}

function resolveDisplaySequenceName(
  assemblyId: string,
  sequenceId: string,
  resolvedLabels: Readonly<Record<string, string>>,
  fallback?: string | null,
): string {
  const qual = qualifiedSequenceKey(assemblyId, sequenceId);
  const val = Object.hasOwn(resolvedLabels, qual)
    ? resolvedLabels[qual]
    : Object.hasOwn(resolvedLabels, sequenceId)
      ? resolvedLabels[sequenceId]
      : undefined;
  if (typeof val === "string" && val.length > 0) return val;
  if (typeof fallback === "string" && fallback.length > 0) return fallback;
  return sequenceId;
}

interface OffscreenCanvasLike {
  width: number;
  height: number;
  getContext(type: "2d"): CanvasRenderingContext2D | null;
  toBlob?: (callback: (blob: Blob | null) => void, type?: string) => void;
  convertToBlob?: (options?: { type?: string }) => Promise<Blob>;
}

/**
 * Reusable offscreen Canvas 2D PNG renderer & encoder shared across all SynVista browser views.
 * Works identically regardless of whether the live chart runs PixiJS WebGL or Canvas 2D fallback.
 */
export async function renderOffscreenPng(params: {
  readonly ownerDocument: Document | null;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly scale: number;
  readonly background: string | null;
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}): Promise<BrowserResult<ChartPngExportResult>> {
  const { ownerDocument, cssWidth, cssHeight, scale, background, draw } = params;
  if (!(cssWidth > 0 && cssHeight > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG from a zero-size or suspended chart.",
      ),
    ]);
  }

  const pixelWidth = Math.max(1, Math.round(cssWidth * scale));
  const pixelHeight = Math.max(1, Math.round(cssHeight * scale));
  if (
    pixelWidth > MAX_EXPORT_CANVAS_EDGE ||
    pixelHeight > MAX_EXPORT_CANVAS_EDGE ||
    pixelWidth * pixelHeight > MAX_EXPORT_CANVAS_PIXELS
  ) {
    return failResult([
      makeDiagnostic(
        "resource-limit",
        "error",
        ["scale"],
        `Requested PNG export size (${pixelWidth}x${pixelHeight}px) exceeds safe offscreen canvas limits.`,
      ),
    ]);
  }

  let canvas: OffscreenCanvasLike | null = null;
  if (ownerDocument && typeof ownerDocument.createElement === "function") {
    canvas = ownerDocument.createElement("canvas") as unknown as OffscreenCanvasLike;
  } else if (typeof globalThis.OffscreenCanvas === "function") {
    canvas = new globalThis.OffscreenCanvas(
      pixelWidth,
      pixelHeight,
    ) as unknown as OffscreenCanvasLike;
  }

  if (!canvas || typeof canvas.getContext !== "function") {
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        "Offscreen Canvas 2D is unavailable in this environment.",
      ),
    ]);
  }

  canvas.width = pixelWidth;
  canvas.height = pixelHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        "CanvasRenderingContext2D unavailable for offscreen PNG export.",
      ),
    ]);
  }

  try {
    const scaleX = pixelWidth / cssWidth;
    const scaleY = pixelHeight / cssHeight;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.globalAlpha = 1;
    if (background !== null && background !== "transparent") {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, cssWidth, cssHeight);
    } else if (typeof ctx.clearRect === "function") {
      ctx.clearRect(0, 0, cssWidth, cssHeight);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cssWidth, cssHeight);
    ctx.clip();
    draw(ctx);
    ctx.restore();

    let blob: Blob | null = null;
    if (typeof canvas.convertToBlob === "function") {
      blob = await canvas.convertToBlob({ type: "image/png" });
    } else if (typeof canvas.toBlob === "function") {
      blob = await new Promise<Blob | null>((resolve) => {
        canvas!.toBlob!((result) => resolve(result), "image/png");
      });
    } else {
      return failResult([
        makeDiagnostic(
          "export-failed",
          "error",
          [],
          "Canvas PNG blob encoding (toBlob/convertToBlob) is unavailable.",
        ),
      ]);
    }

    if (!blob) {
      return failResult([
        makeDiagnostic("export-failed", "error", [], "Canvas PNG encoder returned an empty blob."),
      ]);
    }

    return okResult({
      blob,
      width: pixelWidth,
      height: pixelHeight,
      cssWidth,
      cssHeight,
      scale,
    });
  } catch (err) {
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        `Offscreen PNG export failed: ${err instanceof Error ? err.message : String(err)}`,
      ),
    ]);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function traceParallelCommands(
  ctx: CanvasRenderingContext2D,
  commands: readonly GeometryPathCommand[],
): void {
  ctx.beginPath();
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        ctx.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        ctx.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        ctx.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        ctx.closePath();
        break;
    }
  }
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function traceCircularChord(
  ctx: CanvasRenderingContext2D,
  chord: CircularChord,
  center: CircularPoint,
): void {
  const r = chord.radius;
  const sa0 = chord.source.startAngle;
  const sa1 = chord.source.endAngle;
  const ta0 = chord.target.startAngle;
  const ta1 = chord.target.endAngle;

  const A0 = pointOnCircle(center, r, sa0);
  const B0 = pointOnCircle(center, r, ta0);

  ctx.beginPath();
  ctx.moveTo(A0.x, A0.y);
  ctx.arc(center.x, center.y, r, sa0 - HALF_PI, sa1 - HALF_PI, false);
  ctx.quadraticCurveTo(center.x, center.y, B0.x, B0.y);
  ctx.arc(center.x, center.y, r, ta0 - HALF_PI, ta1 - HALF_PI, chord.target.anticlockwise);
  ctx.quadraticCurveTo(center.x, center.y, A0.x, A0.y);
  ctx.closePath();
}

export function exportParallelSvg(params: {
  readonly prepared: PreparedDataset;
  readonly geometry: ParallelGeometry;
  readonly style: ResolvedChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly selectedBlockId: string | null;
  readonly showExtentBasis?: boolean;
  readonly options?: ChartSvgExportOptions;
}): BrowserResult<ChartSvgExportResult> {
  const {
    prepared,
    geometry,
    style,
    sequenceLabels,
    selectedBlockId,
    showExtentBasis = false,
    options,
  } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export SVG from a suspended or zero-size chart.",
      ),
    ]);
  }

  const parsed = validateSvgExportOptions(
    options,
    style.colors.backgroundColor,
    12,
    showExtentBasis,
  );
  if (!parsed.ok) return parsed;
  const opts = parsed.value;

  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const coreRes = serializeParallelSvg(geometry, {
    ...(opts.title !== undefined ? { title: opts.title } : {}),
    ...(opts.description !== undefined ? { description: opts.description } : {}),
    background: opts.background,
    ...(opts.font !== undefined ? { font: opts.font } : {}),
    colors: style.colors,
    opacity: style.opacity,
    trackCornerRadius: style.trackCornerRadius,
    trackStrokeWidth: style.trackStrokeWidth,
    trackOpacity: style.trackOpacity,
    subpixelOutlineWidth: style.subpixelOutlineWidth,
    selectedBlockId: opts.includeSelection ? selectedBlockId : null,
    sequenceLabels: mergedLabels,
    includeLabels: opts.includeLabels,
    showExtentBasis: opts.showExtentBasis,
  });

  if (!coreRes.ok) {
    return failResult(coreRes.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(
    {
      svg: coreRes.value.svg,
      width: coreRes.value.width,
      height: coreRes.value.height,
    },
    coreRes.diagnostics.map(fromCoreDiagnostic),
  );
}

export async function exportParallelPng(params: {
  readonly ownerDocument: Document | null;
  readonly prepared: PreparedDataset;
  readonly geometry: ParallelGeometry;
  readonly style: ResolvedChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly selectedBlockId: string | null;
  readonly showExtentBasis?: boolean;
  readonly options?: ChartPngExportOptions;
}): Promise<BrowserResult<ChartPngExportResult>> {
  const {
    ownerDocument,
    prepared,
    geometry,
    style,
    sequenceLabels,
    selectedBlockId,
    showExtentBasis = false,
    options,
  } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG from a suspended or zero-size chart.",
      ),
    ]);
  }

  const parsed = validatePngExportOptions(
    options,
    style.colors.backgroundColor,
    12,
    showExtentBasis,
  );
  if (!parsed.ok) return parsed;
  const opts = parsed.value;

  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const effectiveSelectedId = opts.includeSelection ? selectedBlockId : null;

  return renderOffscreenPng({
    ownerDocument,
    cssWidth: geometry.width,
    cssHeight: geometry.height,
    scale: opts.scale,
    background: opts.background,
    draw(ctx) {
      // 1. Ribbons
      for (const ribbon of geometry.ribbons) {
        const isSelected = ribbon.blockId === effectiveSelectedId;
        const fillHex =
          isSelected && style.colors.selectedFill
            ? style.colors.selectedFill
            : getRibbonFillHex(ribbon, style);

        ctx.globalAlpha = ribbon.opacity;
        ctx.fillStyle = fillHex;
        traceParallelCommands(ctx, ribbon.commands);
        ctx.fill("nonzero");

        if (ribbon.dashed) {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = style.colors.unknownStroke;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          traceParallelCommands(ctx, ribbon.commands);
          ctx.stroke();
          ctx.restore();
        } else if (ribbon.displayTreatment === "subpixel-outline") {
          ctx.save();
          ctx.globalAlpha = Math.min(1, ribbon.opacity + 0.35);
          ctx.strokeStyle = fillHex;
          ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
          traceParallelCommands(ctx, ribbon.commands);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Selection stroke overlay
      if (effectiveSelectedId) {
        const sr = geometry.ribbons.find((r) => r.blockId === effectiveSelectedId);
        if (
          sr &&
          (!style.colors.selectedFill || style.colors.selectedStroke !== style.colors.selectedFill)
        ) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = style.colors.selectedStroke;
          ctx.lineWidth = 2.5;
          traceParallelCommands(ctx, sr.commands);
          ctx.stroke();
        }
      }

      // 3. Tracks
      for (const track of geometry.tracks) {
        const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
        if (w <= 0 || track.height <= 0) continue;
        ctx.globalAlpha = style.trackOpacity;
        ctx.fillStyle =
          track.side === "query" ? style.colors.trackQueryFill : style.colors.trackSubjectFill;
        if (style.trackCornerRadius > 0) {
          traceRoundedRect(ctx, track.x, track.y, w, track.height, style.trackCornerRadius);
          ctx.fill();
          if (style.trackStrokeWidth > 0) {
            ctx.strokeStyle = style.colors.trackStroke;
            ctx.lineWidth = style.trackStrokeWidth;
            ctx.stroke();
          }
        } else {
          ctx.fillRect(track.x, track.y, w, track.height);
          if (style.trackStrokeWidth > 0) {
            ctx.strokeStyle = style.colors.trackStroke;
            ctx.lineWidth = style.trackStrokeWidth;
            ctx.strokeRect(track.x, track.y, w, track.height);
          }
        }
      }

      // 4. Crisp sequence labels & empty banner
      ctx.globalAlpha = 1;
      if (opts.includeLabels) {
        ctx.font = `${opts.fontWeight} ${opts.fontSize}px ${opts.fontFamily}`;
        ctx.fillStyle = opts.labelColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        for (const track of geometry.tracks) {
          if (track.width < 18) continue;
          const baseName = resolveDisplaySequenceName(
            track.sequence.assemblyId,
            track.sequence.sequenceId,
            mergedLabels,
          );
          const basisTag = track.extentBasis === "full-length" ? "full" : "data";
          const text =
            opts.showExtentBasis && track.width >= 90
              ? `${baseName} (${basisTag})`
              : track.width < 5 * opts.fontSize
                ? fitLabel(track.sequence.sequenceId, track.width + 4, opts.fontSize * 0.86)
                : baseName;
          const cx = track.x + track.width / 2;
          const cy =
            track.side === "query"
              ? Math.max(opts.fontSize * 0.7, track.y - 11)
              : Math.min(geometry.height - opts.fontSize * 0.7, track.y + track.height + 11);
          ctx.fillText(text, cx, cy, Math.max(18, track.width));
        }
      }

      if (geometry.emptyLabel !== null) {
        ctx.font = `400 13px ${opts.fontFamily}`;
        ctx.fillStyle = DEFAULT_EMPTY_LABEL_COLOR;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(geometry.emptyLabel, geometry.width / 2, geometry.height / 2);
      }
    },
  });
}

export function exportCircularSvg(params: {
  readonly prepared: PreparedDataset;
  readonly geometry: CircularGeometry;
  readonly style: ResolvedChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly selectedBlockId: string | null;
  readonly showExtentBasis?: boolean;
  readonly options?: ChartSvgExportOptions;
}): BrowserResult<ChartSvgExportResult> {
  const {
    prepared,
    geometry,
    style,
    sequenceLabels,
    selectedBlockId,
    showExtentBasis = false,
    options,
  } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export SVG from a suspended or zero-size chart.",
      ),
    ]);
  }

  const parsed = validateSvgExportOptions(
    options,
    style.colors.backgroundColor,
    11,
    showExtentBasis,
  );
  if (!parsed.ok) return parsed;
  const opts = parsed.value;

  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const coreRes = serializeCircularSvg(geometry, {
    ...(opts.title !== undefined ? { title: opts.title } : {}),
    ...(opts.description !== undefined ? { description: opts.description } : {}),
    background: opts.background,
    ...(opts.font !== undefined ? { font: opts.font } : {}),
    colors: style.colors,
    opacity: style.opacity,
    trackStrokeWidth: style.trackStrokeWidth,
    trackOpacity: style.trackOpacity,
    subpixelOutlineWidth: style.subpixelOutlineWidth,
    selectedBlockId: opts.includeSelection ? selectedBlockId : null,
    sequenceLabels: mergedLabels,
    includeLabels: opts.includeLabels,
    includeTicks: opts.includeTicks,
    includeTickLabels: opts.includeTickLabels,
    showExtentBasis: opts.showExtentBasis,
  });

  if (!coreRes.ok) {
    return failResult(coreRes.diagnostics.map(fromCoreDiagnostic));
  }
  return okResult(
    {
      svg: coreRes.value.svg,
      width: coreRes.value.width,
      height: coreRes.value.height,
    },
    coreRes.diagnostics.map(fromCoreDiagnostic),
  );
}

export async function exportCircularPng(params: {
  readonly ownerDocument: Document | null;
  readonly prepared: PreparedDataset;
  readonly geometry: CircularGeometry;
  readonly style: ResolvedChartStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly selectedBlockId: string | null;
  readonly showExtentBasis?: boolean;
  readonly options?: ChartPngExportOptions;
}): Promise<BrowserResult<ChartPngExportResult>> {
  const {
    ownerDocument,
    prepared,
    geometry,
    style,
    sequenceLabels,
    selectedBlockId,
    showExtentBasis = false,
    options,
  } = params;
  if (geometry.status !== "ready" || !(geometry.width > 0 && geometry.height > 0)) {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG from a suspended or zero-size chart.",
      ),
    ]);
  }

  const parsed = validatePngExportOptions(
    options,
    style.colors.backgroundColor,
    11,
    showExtentBasis,
  );
  if (!parsed.ok) return parsed;
  const opts = parsed.value;

  const mergedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const effectiveSelectedId = opts.includeSelection ? selectedBlockId : null;

  return renderOffscreenPng({
    ownerDocument,
    cssWidth: geometry.width,
    cssHeight: geometry.height,
    scale: opts.scale,
    background: opts.background,
    draw(ctx) {
      // 1. Chords
      for (const chord of geometry.chords) {
        const isSelected = chord.blockId === effectiveSelectedId;
        const fillHex =
          isSelected && style.colors.selectedFill
            ? style.colors.selectedFill
            : getOrientationFillHex(chord.orientation, style);

        ctx.globalAlpha = chord.opacity;
        ctx.fillStyle = fillHex;
        traceCircularChord(ctx, chord, geometry.center);
        ctx.fill("nonzero");

        if (chord.dashed) {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = style.colors.unknownStroke;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          traceCircularChord(ctx, chord, geometry.center);
          ctx.stroke();
          ctx.restore();
        } else if (chord.displayTreatment === "subpixel-outline") {
          ctx.save();
          ctx.globalAlpha = Math.min(1, chord.opacity + 0.35);
          ctx.strokeStyle = fillHex;
          ctx.lineWidth = Math.max(1, style.subpixelOutlineWidth);
          traceCircularChord(ctx, chord, geometry.center);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Selection stroke overlay
      if (effectiveSelectedId) {
        const sc = geometry.chords.find((c) => c.blockId === effectiveSelectedId);
        if (
          sc &&
          (!style.colors.selectedFill || style.colors.selectedStroke !== style.colors.selectedFill)
        ) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = style.colors.selectedStroke;
          ctx.lineWidth = 2.5;
          traceCircularChord(ctx, sc, geometry.center);
          ctx.stroke();
        }
      }

      // 3. Sequence arcs, radial ticks, tick labels, and rotated arc labels
      const { x: cx, y: cy } = geometry.center;
      for (const arc of geometry.arcs) {
        let a0 = arc.startAngle;
        let a1 = arc.endAngle;
        if (arc.subpixel && arc.outerRadius > 0) {
          const minSpan = Math.max(1, style.subpixelOutlineWidth) / arc.outerRadius;
          if (a1 - a0 < minSpan) {
            const mid = 0.5 * (a0 + a1);
            a0 = mid - 0.5 * minSpan;
            a1 = mid + 0.5 * minSpan;
          }
        }

        ctx.globalAlpha = style.trackOpacity;
        ctx.fillStyle =
          arc.side === "query" ? style.colors.trackQueryFill : style.colors.trackSubjectFill;
        ctx.beginPath();
        ctx.arc(cx, cy, arc.outerRadius, a0 - HALF_PI, a1 - HALF_PI, false);
        ctx.arc(cx, cy, arc.innerRadius, a1 - HALF_PI, a0 - HALF_PI, true);
        ctx.closePath();
        ctx.fill();

        if (style.trackStrokeWidth > 0) {
          ctx.strokeStyle = style.colors.trackStroke;
          ctx.lineWidth = style.trackStrokeWidth;
          ctx.stroke();
        }

        if (opts.includeTicks && arc.ticks.length > 0) {
          ctx.beginPath();
          for (const tick of arc.ticks) {
            ctx.moveTo(tick.innerPoint.x, tick.innerPoint.y);
            ctx.lineTo(tick.outerPoint.x, tick.outerPoint.y);
          }
          ctx.strokeStyle = style.colors.trackStroke;
          ctx.lineWidth = 1;
          ctx.stroke();

          if (opts.includeTickLabels) {
            let lastPlacedAngle = Number.NEGATIVE_INFINITY;
            const minTickAngleSpacing = arc.outerRadius > 0 ? 12 / arc.outerRadius : 0;
            ctx.globalAlpha = 1;
            ctx.font = `400 9px ${opts.fontFamily}`;
            ctx.fillStyle = DEFAULT_TICK_LABEL_COLOR;
            ctx.textBaseline = "middle";

            for (const tick of arc.ticks) {
              if (tick.angle - lastPlacedAngle < minTickAngleSpacing) continue;
              lastPlacedAngle = tick.angle;
              ctx.save();
              ctx.translate(tick.labelPoint.x, tick.labelPoint.y);
              ctx.rotate((tick.rotationDeg * Math.PI) / 180);
              ctx.textAlign = tick.textAnchor === "end" ? "right" : "left";
              ctx.fillText(tick.label, 0, 0);
              ctx.restore();
            }
          }
        }

        const arcLengthPx = (arc.endAngle - arc.startAngle) * arc.outerRadius;
        if (opts.includeLabels && arcLengthPx >= 14) {
          const baseName = resolveDisplaySequenceName(
            arc.sequence.assemblyId,
            arc.sequence.sequenceId,
            mergedLabels,
            arc.label,
          );
          const basisTag = arc.extentBasis === "full-length" ? "full" : "data";
          const text =
            opts.showExtentBasis && arcLengthPx >= 85 ? `${baseName} (${basisTag})` : baseName;

          ctx.save();
          ctx.globalAlpha = 1;
          ctx.translate(arc.labelAnchor.x, arc.labelAnchor.y);
          ctx.rotate((arc.labelAnchor.rotationDeg * Math.PI) / 180);
          ctx.font = `${opts.fontWeight} ${opts.fontSize}px ${opts.fontFamily}`;
          ctx.fillStyle = opts.labelColor;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, 0, 0);
          ctx.restore();
        }
      }

      if (geometry.emptyLabel !== null) {
        ctx.globalAlpha = 1;
        ctx.font = `400 13px ${opts.fontFamily}`;
        ctx.fillStyle = DEFAULT_EMPTY_LABEL_COLOR;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(geometry.emptyLabel, geometry.width / 2, geometry.height / 2);
      }
    },
  });
}

/**
 * Triggers a client-side file download for an SVG string or binary `Blob` (such as an exported PNG).
 * Strictly defers all DOM/URL/Blob access until invoked so importing `@axonflux/synvista-browser` stays global-free.
 */
export function downloadBlob(
  blobOrSvg: Blob | string,
  filename: string,
  mimeType?: string,
): BrowserResult<null> {
  const isString = typeof blobOrSvg === "string";
  const isBlob = typeof globalThis.Blob === "function" && blobOrSvg instanceof globalThis.Blob;
  if (!isString && !isBlob) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["blobOrSvg"],
        "blobOrSvg must be an SVG string or Blob instance.",
      ),
    ]);
  }
  if (typeof filename !== "string" || filename.trim().length === 0) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["filename"],
        "filename must be a non-empty string.",
      ),
    ]);
  }
  if (mimeType !== undefined && (typeof mimeType !== "string" || mimeType.trim().length === 0)) {
    return failResult([
      makeDiagnostic(
        "invalid-option",
        "error",
        ["mimeType"],
        "mimeType must be a non-empty string when provided.",
      ),
    ]);
  }

  const doc = (globalThis as { readonly document?: Document }).document;
  const urlApi = (globalThis as { readonly URL?: typeof URL }).URL;
  if (
    !doc ||
    typeof doc.createElement !== "function" ||
    !urlApi ||
    typeof urlApi.createObjectURL !== "function" ||
    typeof urlApi.revokeObjectURL !== "function"
  ) {
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        "Browser download APIs (document and URL.createObjectURL) are unavailable.",
      ),
    ]);
  }

  let objectUrl: string | null = null;
  let anchor: HTMLAnchorElement | null = null;
  try {
    let blob: Blob;
    if (isString) {
      if (typeof globalThis.Blob !== "function") {
        return failResult([
          makeDiagnostic("export-failed", "error", [], "Blob constructor is unavailable."),
        ]);
      }
      blob = new globalThis.Blob([blobOrSvg], {
        type: mimeType ?? "image/svg+xml;charset=utf-8",
      });
    } else if (mimeType !== undefined && blobOrSvg.type !== mimeType) {
      blob = new globalThis.Blob([blobOrSvg], { type: mimeType });
    } else {
      blob = blobOrSvg;
    }

    objectUrl = urlApi.createObjectURL(blob);
    anchor = doc.createElement("a") as HTMLAnchorElement;
    anchor.href = objectUrl;
    anchor.download = filename.trim();
    if (anchor.style) {
      anchor.style.display = "none";
    }
    const mountParent = doc.body ?? doc.documentElement ?? null;
    if (mountParent && typeof mountParent.appendChild === "function") {
      mountParent.appendChild(anchor);
    }
    if (typeof anchor.click === "function") {
      anchor.click();
    }
    if (typeof anchor.remove === "function") {
      anchor.remove();
    } else if (anchor.parentNode && typeof anchor.parentNode.removeChild === "function") {
      anchor.parentNode.removeChild(anchor);
    }
    anchor = null;

    const urlToRevoke = objectUrl;
    objectUrl = null;
    const schedule = (globalThis as { readonly setTimeout?: typeof setTimeout }).setTimeout;
    if (typeof schedule === "function") {
      schedule(() => {
        try {
          urlApi.revokeObjectURL(urlToRevoke);
        } catch {
          // Ignore revocation errors on teardown
        }
      }, 0);
    } else {
      urlApi.revokeObjectURL(urlToRevoke);
    }

    return okResult(null);
  } catch (err) {
    if (anchor) {
      try {
        if (typeof anchor.remove === "function") {
          anchor.remove();
        } else if (anchor.parentNode && typeof anchor.parentNode.removeChild === "function") {
          anchor.parentNode.removeChild(anchor);
        }
      } catch {
        // Ignore cleanup errors on failure path
      }
    }
    if (objectUrl !== null) {
      try {
        urlApi.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revocation errors on failure path
      }
    }
    return failResult([
      makeDiagnostic(
        "export-failed",
        "error",
        [],
        `Download failed: ${err instanceof Error ? err.message : String(err)}`,
      ),
    ]);
  }
}
/** Match the SVG character budget and retain distinguishing ID suffixes. */
export function fitLabel(text: string, width: number, size: number): string {
  const chars = Array.from(text);
  const budget = Math.floor(width / (size * 0.63));
  if (chars.length <= budget) return text;
  return budget < 4
    ? "…"
    : `${chars.slice(0, Math.floor(budget / 2)).join("")}…${chars.slice(1 - Math.ceil(budget / 2)).join("")}`;
}
