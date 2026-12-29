import {
  DEFAULT_DOTPLOT_MAX_VECTOR_POINTS,
  serializeDotplotSvg,
  type DotplotLabelRotation,
  type PreparedDataset,
} from "@axonflux/synvista-core";
import { computeDotplotLabelLayout } from "./dotplot-labels.js";
import {
  buildColorPaletteHex,
  materializeDotplotGeometry,
  type DotplotFilteredCache,
  type DotplotRenderScene,
  type ResolvedDotplotStyle,
} from "./dotplot-spatial.js";
import type {
  DotplotChartPngExportOptions,
  DotplotChartSvgExportOptions,
  DotplotChartSvgExportResult,
} from "./dotplot-types.js";
import {
  renderOffscreenPng,
  resolveChartSequenceLabels,
  validatePngExportOptions,
  validateSvgExportOptions,
} from "./export.js";
import type { BrowserDiagnostic, BrowserResult, ChartPngExportResult } from "./types.js";
import { failResult, fromCoreDiagnostic, makeDiagnostic, okResult } from "./validation.js";

const TWO_PI = 2 * Math.PI;
const CIRCLE_POINT_THRESHOLD = 2_000;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function exportDotplotSvg(params: {
  readonly prepared: PreparedDataset;
  readonly cache: DotplotFilteredCache;
  readonly scene: DotplotRenderScene;
  readonly style: ResolvedDotplotStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly labelRotation?: DotplotLabelRotation;
  readonly options?: DotplotChartSvgExportOptions;
}): BrowserResult<DotplotChartSvgExportResult> {
  const {
    prepared,
    cache,
    scene,
    style,
    sequenceLabels,
    labelRotation: defaultLabelRotation = "auto",
    options,
  } = params;

  const parsed = validateSvgExportOptions(options, style.colors.backgroundColor, 11);
  if (!parsed.ok) return parsed;
  const norm = parsed.value;

  const errors: BrowserDiagnostic[] = [];
  const opts: DotplotChartSvgExportOptions = (options ?? {}) as DotplotChartSvgExportOptions;

  const includeGridlines =
    typeof opts.includeGridlines === "boolean" ? opts.includeGridlines : true;
  if (opts.includeGridlines !== undefined && typeof opts.includeGridlines !== "boolean") {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["includeGridlines"],
        "includeGridlines must be a boolean.",
      ),
    );
  }

  const rawMaxVectorPoints: unknown = opts.maxVectorPoints;
  const maxVectorPoints =
    typeof rawMaxVectorPoints === "number" &&
    Number.isSafeInteger(rawMaxVectorPoints) &&
    rawMaxVectorPoints >= 0
      ? rawMaxVectorPoints
      : DEFAULT_DOTPLOT_MAX_VECTOR_POINTS;
  if (
    rawMaxVectorPoints !== undefined &&
    (typeof rawMaxVectorPoints !== "number" ||
      !Number.isSafeInteger(rawMaxVectorPoints) ||
      rawMaxVectorPoints < 0)
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["maxVectorPoints"],
        "maxVectorPoints must be a non-negative safe integer.",
      ),
    );
  }

  const rawOverflowPolicy: unknown = opts.overflowPolicy;
  const overflowPolicy: "error" | "truncate" | "allow" =
    rawOverflowPolicy === "error" ||
    rawOverflowPolicy === "truncate" ||
    rawOverflowPolicy === "allow"
      ? rawOverflowPolicy
      : "error";
  if (
    rawOverflowPolicy !== undefined &&
    rawOverflowPolicy !== "error" &&
    rawOverflowPolicy !== "truncate" &&
    rawOverflowPolicy !== "allow"
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["overflowPolicy"],
        'overflowPolicy must be "error", "truncate", or "allow".',
      ),
    );
  }

  const rawLabelRotation: unknown = opts.labelRotation;
  const labelRotation: DotplotLabelRotation =
    rawLabelRotation === "auto" || rawLabelRotation === "none"
      ? rawLabelRotation
      : defaultLabelRotation;
  if (
    rawLabelRotation !== undefined &&
    rawLabelRotation !== "auto" &&
    rawLabelRotation !== "none"
  ) {
    errors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["labelRotation"],
        'labelRotation must be "auto" or "none".',
      ),
    );
  }

  if (errors.length > 0) return failResult(errors);

  const geometry = materializeDotplotGeometry(cache, scene);
  const resolvedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const coreRes = serializeDotplotSvg(geometry, {
    ...(norm.title !== undefined ? { title: norm.title } : {}),
    ...(norm.description !== undefined ? { description: norm.description } : {}),
    background: norm.background,
    ...(norm.font !== undefined ? { font: norm.font } : {}),
    includeLabels: norm.includeLabels,
    includeGridlines,
    sequenceLabels: resolvedLabels,
    colors: {
      pointFill: style.colors.pointFill,
      forwardFill: style.colors.forwardFill,
      reverseFill: style.colors.reverseFill,
      unknownFill: style.colors.unknownFill,
      scoreLowFill: style.colors.scoreLowFill,
      scoreHighFill: style.colors.scoreHighFill,
      unscoredFill: style.colors.unscoredFill,
      gridlineStroke: style.colors.gridlineStroke,
      frameStroke: style.colors.frameStroke,
      backgroundColor: style.colors.backgroundColor,
      labelColor: style.colors.labelColor,
      emptyLabelColor: style.colors.emptyLabelColor,
    },
    pointRadius: style.pointRadius,
    opacity: style.opacity,
    maxVectorPoints,
    overflowPolicy,
    labelRotation,
  });

  if (!coreRes.ok) {
    return failResult(coreRes.diagnostics.map(fromCoreDiagnostic));
  }

  return okResult(
    Object.freeze({
      svg: coreRes.value.svg,
      width: coreRes.value.width,
      height: coreRes.value.height,
      totalPoints: coreRes.value.totalPoints,
      emittedPoints: coreRes.value.emittedPoints,
      truncated: coreRes.value.truncated,
    }),
    coreRes.diagnostics.map(fromCoreDiagnostic),
  );
}

export async function exportDotplotPng(params: {
  readonly ownerDocument: Document | null;
  readonly prepared: PreparedDataset;
  readonly scene: DotplotRenderScene;
  readonly style: ResolvedDotplotStyle;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly labelRotation?: DotplotLabelRotation;
  readonly options?: DotplotChartPngExportOptions;
}): Promise<BrowserResult<ChartPngExportResult>> {
  const {
    ownerDocument,
    prepared,
    scene,
    style,
    sequenceLabels,
    labelRotation: defaultLabelRotation = "auto",
    options,
  } = params;

  if (scene.status !== "ready") {
    return failResult([
      makeDiagnostic(
        "insufficient-size",
        "error",
        [],
        "Cannot export PNG from a suspended dotplot chart.",
      ),
    ]);
  }

  if (options !== undefined && isPlainRecord(options)) {
    const extraErrors: BrowserDiagnostic[] = [];
    if (options.includeGridlines !== undefined && typeof options.includeGridlines !== "boolean") {
      extraErrors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["includeGridlines"],
          "includeGridlines must be a boolean.",
        ),
      );
    }
    if (
      options.labelRotation !== undefined &&
      options.labelRotation !== "auto" &&
      options.labelRotation !== "none"
    ) {
      extraErrors.push(
        makeDiagnostic(
          "invalid-option",
          "error",
          ["labelRotation"],
          'labelRotation must be "auto" or "none".',
        ),
      );
    }
    if (extraErrors.length > 0) {
      return failResult(extraErrors);
    }
  }

  const validated = validatePngExportOptions(options, style.colors.backgroundColor, 11);
  if (!validated.ok) return validated;
  const opts = validated.value;
  const typedOpts = options as DotplotChartPngExportOptions | undefined;
  const includeGridlines = typedOpts?.includeGridlines ?? true;
  const labelRotation: DotplotLabelRotation = typedOpts?.labelRotation ?? defaultLabelRotation;
  const resolvedLabels = resolveChartSequenceLabels(prepared, sequenceLabels);
  const colors = style.colors;

  return renderOffscreenPng({
    ownerDocument,
    cssWidth: scene.width,
    cssHeight: scene.height,
    scale: opts.scale,
    background: opts.background,
    draw: (ctx) => {
      const pb = scene.plotBounds;

      // Dashed sequence boundary gridlines
      if (includeGridlines && scene.gridlines.length > 0) {
        ctx.save();
        ctx.strokeStyle = colors.gridlineStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (const line of scene.gridlines) {
          if (line.axis === "x") {
            ctx.moveTo(line.pixelPosition, pb.y);
            ctx.lineTo(line.pixelPosition, pb.y + pb.height);
          } else {
            ctx.moveTo(pb.x, line.pixelPosition);
            ctx.lineTo(pb.x + pb.width, line.pixelPosition);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Clipped points
      const n = scene.visibleCount;
      if (n > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(pb.x, pb.y, pb.width, pb.height);
        ctx.clip();

        const palette = buildColorPaletteHex(scene.colorBy, colors);
        const sx = scene.screenX;
        const sy = scene.screenY;
        const buckets = scene.visibleColorBuckets;
        const r = Math.max(0.75, style.pointRadius);
        const d = r * 2;
        ctx.globalAlpha = style.opacity;

        if (palette.length === 1) {
          ctx.fillStyle = palette[0]!;
          if (n <= CIRCLE_POINT_THRESHOLD) {
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
              const x = sx[i]!;
              const y = sy[i]!;
              ctx.moveTo(x + r, y);
              ctx.arc(x, y, r, 0, TWO_PI);
            }
            ctx.fill();
          } else {
            for (let i = 0; i < n; i++) {
              ctx.fillRect(sx[i]! - r, sy[i]! - r, d, d);
            }
          }
        } else {
          const bucketCount = palette.length;
          const counts = new Uint32Array(bucketCount);
          for (let i = 0; i < n; i++) {
            const b = buckets[i]!;
            counts[b] = counts[b]! + 1;
          }
          const offsets = new Uint32Array(bucketCount + 1);
          for (let b = 0; b < bucketCount; b++) {
            offsets[b + 1] = offsets[b]! + counts[b]!;
          }
          const grouped = new Uint32Array(n);
          const cursor = offsets.slice(0, bucketCount);
          for (let i = 0; i < n; i++) {
            const b = buckets[i]!;
            const pos = cursor[b]!;
            grouped[pos] = i;
            cursor[b] = pos + 1;
          }

          for (let b = 0; b < bucketCount; b++) {
            const start = offsets[b]!;
            const end = offsets[b + 1]!;
            if (start === end) continue;
            ctx.fillStyle = palette[b]!;
            if (n <= CIRCLE_POINT_THRESHOLD) {
              ctx.beginPath();
              for (let k = start; k < end; k++) {
                const idx = grouped[k]!;
                const x = sx[idx]!;
                const y = sy[idx]!;
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, TWO_PI);
              }
              ctx.fill();
            } else {
              for (let k = start; k < end; k++) {
                const idx = grouped[k]!;
                ctx.fillRect(sx[idx]! - r, sy[idx]! - r, d, d);
              }
            }
          }
        }

        ctx.restore();
      }

      // Plot frame border
      ctx.save();
      ctx.strokeStyle = colors.frameStroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(pb.x, pb.y, pb.width, pb.height);
      ctx.restore();

      // Clipped sequence labels
      if (opts.includeLabels) {
        const labelLayout = computeDotplotLabelLayout({
          width: scene.width,
          height: scene.height,
          plotBounds: pb,
          querySequences: scene.querySequences,
          subjectSequences: scene.subjectSequences,
          sequenceLabels: resolvedLabels,
          fontSize: opts.fontSize,
          labelRotation,
        });

        ctx.save();
        ctx.fillStyle = typedOpts?.font?.color ?? colors.labelColor;
        ctx.font = `${opts.fontWeight} ${opts.fontSize}px ${opts.fontFamily}`;
        ctx.textBaseline = "middle";

        for (const lbl of labelLayout.xLabels) {
          if (lbl.rotationDeg === 0) {
            ctx.textAlign = "center";
            ctx.fillText(lbl.text, lbl.x, lbl.y);
          } else {
            ctx.save();
            ctx.translate(lbl.x, lbl.y);
            ctx.rotate((lbl.rotationDeg * Math.PI) / 180);
            ctx.textAlign = "right";
            ctx.fillText(lbl.text, 0, 0);
            ctx.restore();
          }
        }

        for (const lbl of labelLayout.yLabels) {
          if (lbl.rotationDeg === -90) {
            ctx.save();
            ctx.translate(lbl.x, lbl.y);
            ctx.rotate(-Math.PI / 2);
            ctx.textAlign = "center";
            ctx.fillText(lbl.text, 0, 0);
            ctx.restore();
          } else {
            ctx.textAlign = "right";
            ctx.fillText(lbl.text, lbl.x, lbl.y);
          }
        }
        ctx.restore();
      }

      // Empty state label
      if (scene.emptyLabel !== null) {
        ctx.save();
        ctx.fillStyle = colors.emptyLabelColor;
        ctx.font = `500 13px ${opts.fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(scene.emptyLabel, pb.x + pb.width * 0.5, pb.y + pb.height * 0.5);
        ctx.restore();
      }
    },
  });
}
