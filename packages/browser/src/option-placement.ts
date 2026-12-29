import type { DensityChartUpdateOptions } from "./density-types.js";
import type { DotplotChartUpdateOptions } from "./dotplot-types.js";
import type { MicroChartUpdateOptions } from "./micro-types.js";
import type { CircularChartUpdateOptions, ParallelChartUpdateOptions } from "./types.js";
import { makeDiagnostic } from "./validation.js";

const common = {
  label: true,
  height: true,
  width: true,
  autoSize: true,
  colors: true,
  sequenceLabels: true,
  showControls: true,
  showSummary: true,
} as const;
const macro = {
  ...common,
  visibleBlockIds: true,
  opacity: true,
  gap: true,
  trackHeight: true,
  trackCornerRadius: true,
  trackStrokeWidth: true,
  trackOpacity: true,
  hitTolerance: true,
  subpixelOutlineWidth: true,
  showExtentBasis: true,
} as const;
type UpdateKeys<T> = Record<keyof T, true>;

const fields = {
  parallel: {
    ...macro,
    horizontalPadding: true,
    verticalPadding: true,
    topPadding: true,
    bottomPadding: true,
  } satisfies UpdateKeys<ParallelChartUpdateOptions>,
  circular: {
    ...macro,
    arcAllocation: true,
    padding: true,
    ringThickness: true,
    gapAngle: true,
    roleGapAngle: true,
    startAngle: true,
    tickTargetCount: true,
    querySequenceIds: true,
    subjectSequenceIds: true,
  } satisfies UpdateKeys<CircularChartUpdateOptions>,
  density: {
    ...common,
    side: true,
    sequence: true,
    region: true,
    regionMode: true,
    pairedRegion: true,
    pairedRegionMode: true,
    pairIds: true,
    metric: true,
    displayMode: true,
    binning: true,
    snapToBins: true,
    brushOpacity: true,
    horizontalPadding: true,
    topPadding: true,
    bottomPadding: true,
    axisHeight: true,
    tickTargetCount: true,
    barGap: true,
  } satisfies UpdateKeys<DensityChartUpdateOptions>,
  micro: {
    ...common,
    queryRegion: true,
    subjectRegion: true,
    regionMode: true,
    pairIds: true,
    oneBestHit: true,
    scaleMode: true,
    domainPaddingFraction: true,
    glyph: true,
    minArrowWidth: true,
    horizontalPadding: true,
    topPadding: true,
    bottomPadding: true,
    trackHeight: true,
    tickTargetCount: true,
    opacity: true,
    hitTolerance: true,
    subpixelOutlineWidth: true,
    zoomExtent: true,
  } satisfies UpdateKeys<MicroChartUpdateOptions>,
  dotplot: {
    ...common,
    paddingTop: true,
    paddingRight: true,
    paddingBottom: true,
    paddingLeft: true,
    pointRadius: true,
    opacity: true,
    hitTolerance: true,
    xDomain: true,
    yDomain: true,
    querySequenceIds: true,
    subjectSequenceIds: true,
    sourceId: true,
    tag: true,
    blockIds: true,
    inBlockOnly: true,
    oneBestHit: true,
    colorBy: true,
    scoreDefinitionId: true,
    scoreRange: true,
    labelRotation: true,
  } satisfies UpdateKeys<DotplotChartUpdateOptions>,
};

type View = keyof typeof fields;
function creationOnly(view: View, key: string) {
  return key === "backend" || (view === "density" && key === "initialBrush");
}

function creationRemedy(key: string) {
  return key === "initialBrush"
    ? "Set initialBrush at chart creation. Call chart.setBrushWindow() to change the brush."
    : `Set ${key} at chart creation. Omit it from chart.update().`;
}

// Check only known fields. Extra application metadata is still ignored.
function knownOption(view: View, input: unknown) {
  if (!input || typeof input !== "object") return;
  return Object.keys(input).find(
    (key) => Object.hasOwn(fields[view], key) || creationOnly(view, key),
  );
}

export function misplacedCreation(view: View, input: object) {
  const key = "options" in input && knownOption(view, input.options);
  return key
    ? makeDiagnostic(
        "invalid-option",
        "error",
        ["options", key],
        `Pass ${key} alongside dataset when creating a chart. Remove the options wrapper.`,
      )
    : null;
}

export function misplacedUpdate(view: View, input: object) {
  const options = "options" in input ? input.options : undefined;
  const key = knownOption(view, input);
  if (key)
    return makeDiagnostic(
      "invalid-option",
      "error",
      [key],
      creationOnly(view, key)
        ? creationRemedy(key)
        : `Move ${key} to options.${key} in chart.update().`,
    );
  if (!options || typeof options !== "object") return null;
  if (Object.hasOwn(options, "dataset"))
    return makeDiagnostic(
      "invalid-option",
      "error",
      ["options", "dataset"],
      "Move dataset to the top level of chart.update(), alongside options.",
    );
  const nested = "options" in options && knownOption(view, options.options);
  if (nested)
    return makeDiagnostic(
      "invalid-option",
      "error",
      ["options", "options", nested],
      creationOnly(view, nested)
        ? creationRemedy(nested)
        : `Remove the extra options wrapper. Use options.${nested}.`,
    );
  const fixed = Object.keys(options).find((name) => creationOnly(view, name));
  if (fixed)
    return makeDiagnostic("invalid-option", "error", ["options", fixed], creationRemedy(fixed));
  return null;
}
