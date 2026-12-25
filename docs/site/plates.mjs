export const plates = {
  parallel: {
    title: "Parallel",
    icon: '<path d="M1 4h30v3H1zm0 21h30v3H1zM3 9h9l3 14H6zm13 0h13L18 23h11Z"/>',
    insight: "Eight gene pairs reverse order on Q1. Gene order on either side stays the same.",
    reading:
      "Read query (top) and subject (bottom) at the same bp scale. Blue ribbons run forward. The red twist spans 4–8 Mb on Q1 and 4.8–8.8 Mb on S1.",
    keys: "Select the twist or use the arrow keys in the block list. Check the outlined block’s support, then press Escape in the list to clear it.",
    options: { height: 320 },
  },
  circular: {
    title: "Circular",
    icon: '<path fill="none" stroke="currentColor" stroke-width="3" d="M14 3a13 13 0 0 0 0 26m4 0a13 13 0 0 0 0-26M6 8Q23 11 22 27M10 27Q10 13 26 9"/>',
    insight: "Q1 and Q2 exchange ends. Q3 stays together on S3.",
    reading:
      "The three query arcs (Q) and three subject arcs (S) share one bp scale. Blue chords run forward. The red Q2–S1 chord reverses order. A crossing alone does not show a reversal.",
    keys: "Trace Q1 to S2, then use the arrow keys in the block list to find Q2-S1. Escape clears the outline.",
    options: { height: 380, padding: 36, tickTargetCount: 0, roleGapAngle: 0.16 },
  },
  density: {
    title: "Density",
    icon: '<path opacity=".35" d="M1 9h5v14H1zm15 0h5v14h-5z"/><path opacity=".65" d="M6 9h5v14H6zm20 0h5v14h-5z"/><path d="M11 9h5v14h-5zm10 0h5v14h-5z"/>',
    insight:
      "The darkest bin holds 18 anchor pairs. Seven bins from 2 to 2.7 Mb have genes but no pairs.",
    reading:
      "Each rectangle in the heatmap spans 100 kb on query sequence Q. Darker purple means more anchor pairs, counted by the start of each query gene. The palest bins have no pairs. A gap alone cannot establish a deletion.",
    keys: "Choose Brush gap or drag across the band to select an interval. Tab to the brush and use the left and right arrows to move it. Hold Shift to adjust the end or Alt to adjust the start. Escape clears the brush.",
    options: {
      height: 135,
      metric: "anchor-count",
      displayMode: "heatmap",
      binning: { mode: "fixed-count", count: 48 },
      region: {
        sequence: { assemblyId: "density-query", sequenceId: "Q" },
        start: 0,
        end: 4_800_000,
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
      height: 280,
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
