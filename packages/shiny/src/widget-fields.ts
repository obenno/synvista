import type {
  CircularChartOptions,
  DensityChartOptions,
  DotplotChartOptions,
  MicroChartOptions,
  ParallelChartOptions,
} from "@axonflux/synvista-browser";
import type { SynvistaViewType } from "./types.js";

// Use the public chart contract (including mount-only keys). An added, missing
// or misspelled option fails type checking without importing browser internals.
function keys<T>() {
  type Key = Exclude<keyof T, "dataset"> & string;
  return <K extends Key>(...names: Key extends K ? K[] : never): ReadonlySet<string> =>
    new Set(names);
}

const common = [
  "label",
  "height",
  "width",
  "autoSize",
  "colors",
  "sequenceLabels",
  "showControls",
  "showSummary",
  "backend",
] as const;
const macro = [
  ...common,
  "visibleBlockIds",
  "opacity",
  "gap",
  "trackHeight",
  "trackCornerRadius",
  "trackStrokeWidth",
  "trackOpacity",
  "hitTolerance",
  "subpixelOutlineWidth",
  "showExtentBasis",
] as const;
const linear = [
  ...common,
  "regionMode",
  "pairIds",
  "horizontalPadding",
  "topPadding",
  "bottomPadding",
  "tickTargetCount",
] as const;

export const widgetFields = {
  parallel: keys<ParallelChartOptions>()(
    ...macro,
    "horizontalPadding",
    "verticalPadding",
    "topPadding",
    "bottomPadding",
  ),
  circular: keys<CircularChartOptions>()(
    ...macro,
    "arcAllocation",
    "padding",
    "ringThickness",
    "gapAngle",
    "roleGapAngle",
    "startAngle",
    "tickTargetCount",
    "querySequenceIds",
    "subjectSequenceIds",
  ),
  density: keys<DensityChartOptions>()(
    ...linear,
    "side",
    "sequence",
    "region",
    "pairedRegion",
    "pairedRegionMode",
    "metric",
    "displayMode",
    "binning",
    "snapToBins",
    "initialBrush",
    "brushOpacity",
    "axisHeight",
    "barGap",
  ),
  micro: keys<MicroChartOptions>()(
    ...linear,
    "queryRegion",
    "subjectRegion",
    "oneBestHit",
    "scaleMode",
    "domainPaddingFraction",
    "glyph",
    "minArrowWidth",
    "trackHeight",
    "opacity",
    "hitTolerance",
    "subpixelOutlineWidth",
    "zoomExtent",
  ),
  dotplot: keys<DotplotChartOptions>()(
    ...common,
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "pointRadius",
    "opacity",
    "hitTolerance",
    "xDomain",
    "yDomain",
    "querySequenceIds",
    "subjectSequenceIds",
    "sourceId",
    "tag",
    "blockIds",
    "inBlockOnly",
    "oneBestHit",
    "colorBy",
    "scoreDefinitionId",
    "scoreRange",
    "labelRotation",
  ),
} satisfies Record<SynvistaViewType, ReadonlySet<string>>;
