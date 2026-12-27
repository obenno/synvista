const parallelHeight = 320;
const microHeight = 280;

const inversion = {
  sequence: { assemblyId: "linked-query", sequenceId: "Q" },
  start: 5_000_000,
  end: 6_200_000,
};

export const plates = {
  gallery: {
    title: "Macrosynteny",
    icon: '<path d="M1 4h30v3H1zm0 21h30v3H1zM3 9h9l3 14H6zm13 0h13L18 23h11Z"/>',
    insight:
      "Eight gene pairs reverse order on Q1. Select the twist, then switch layouts to follow the same block.",
    reading:
      "Parallel places query (Q) above subject (S). Circular wraps the same chromosomes around a ring. Both share one bp scale. Blue runs forward. The red twist spans 4–8 Mb on Q1 and 4.8–8.8 Mb on S1. A crossing alone does not show a reversal.",
    keys: "Choose Select reverse or use the arrow keys in the block list. Tab to Parallel or Circular and press Space. Escape in the list clears the outline.",
    layouts: {
      parallel: { label: "Parallel · synthetic", height: parallelHeight },
      circular: {
        label: "Circular · synthetic",
        height: 380,
        padding: 36,
        tickTargetCount: 0,
        roleGapAngle: 0.16,
      },
    },
  },
  micro: {
    title: "Microsynteny",
    icon: '<path d="M1 5h10l4 4-4 4H1zm17 4 4-4h9v8h-9zM1 19h6l4 4-4 4H1zm12 4 4-4h14v8H17z"/>',
    insight: "Gene D has no partner below. The last two pairs switch order and strand.",
    reading:
      "Query Q and subject S share a 60 kb scale. Arrows show gene strand. Ribbons twist when strands differ. The missing match at D models a possible loss, but an unmatched gene alone cannot prove loss.",
    keys: "Select D to locate the gap. Use the feature list to inspect G and H. Tab to Zoom in and press Enter. Reset zoom restores both tracks.",
    options: {
      height: microHeight,
      trackHeight: 22,
      scaleMode: "shared",
      tickTargetCount: 4,
      queryRegion: {
        sequence: { assemblyId: "micro-query", sequenceId: "Q" },
        start: 0,
        end: 60_000,
      },
      subjectRegion: {
        sequence: { assemblyId: "micro-subject", sequenceId: "S" },
        start: 0,
        end: 60_000,
      },
    },
  },
  linked: {
    title: "Linked plots",
    icon: '<path d="M1 2h30v3H1zm1 25h8l3 2-3 2H2zm17 2 3-2h8v4h-8zM6 6h20l-5 6H11zM1 14h6v9H1zm12 0h6v9h-6zm12 0h6v9h-6z"/><path opacity=".4" d="M7 14h6v9H7zm12 0h6v9h-6z"/>',
    insight:
      "The inversion has 28 query genes and 24 anchor pairs. Choose a block, then brush the gene density band to inspect its genes.",
    reading:
      "Query Q sits above subject S. Blue blocks run forward and the red block reverses order. The heatmap divides the selected query interval into 48 equal bins. Darker purple means a higher count. Gene arrows show strand. Microsynteny scales each track independently and fits the subject to the matched pairs.",
    keys: "Choose Inversion, then Brush middle to see 14 query genes and 12 ribbons. Try Gap, then Brush gap to find seven genes with no partners. A gap alone cannot establish a deletion. Tab to the brush and use the arrow keys to move it. Hold Shift to adjust the end or Alt to adjust the start. Escape clears the brush. Clear selection in Macrosynteny restores the whole sequence.",
    layouts: {
      parallel: { label: "Block overview", height: parallelHeight, showControls: false },
      density: {
        label: "Query counts",
        height: 90,
        metric: "feature-count",
        displayMode: "heatmap",
        binning: { mode: "fixed-count", count: 48 },
        region: inversion,
      },
      micro: {
        label: "Gene tracks",
        height: microHeight,
        trackHeight: 20,
        tickTargetCount: 4,
        queryRegion: inversion,
      },
    },
    link: {
      selectionMode: "block",
      densitySide: "query",
      initialBrush: { kind: "none" },
      onMacroDeselect: "reset-domain",
      regionMode: "contained",
    },
  },
  dotplot: {
    title: "Dotplot",
    icon: '<path fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-dasharray=".1 5" d="M3 28 14 17m0-11 11 11m-2-9 6-6"/>',
    insight: "A reverse block of 25 anchor pairs breaks the rising diagonal on Q2.",
    reading:
      "Each dot represents one anchor pair at its gene midpoints. Read query X to the right and subject Y upward, in accumulated bp across both chromosomes. Blue rises (forward), red falls (reverse).",
    keys: "Choose Isolate reverse or set both axes to 4000000–5000000 and press Apply bounds. Both viewport edges count. Reset zoom restores 140 pairs.",
    options: { height: 365, colorBy: "orientation", pointRadius: 1.35 },
  },
};
