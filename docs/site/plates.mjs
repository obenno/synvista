const plates = {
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
export const views = Object.keys(plates);

export function gallery(view = "parallel") {
  const { title, insight, reading, keys, options } = plates[view];
  const factory = `create${view[0].toUpperCase()}${view.slice(1)}Chart`;
  return `<nav class="tabs" aria-label="Gallery examples">${views
    .map(
      (key) =>
        `<a href="${key}.html" ${key === view ? 'aria-current="page"' : ""}><svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="currentColor">${plates[key].icon}</svg>${plates[key].title}</a>`,
    )
    .join("")}</nav>
  <section class="plate" id="${view}" aria-labelledby="${view}-title">
    <div class="finding"><h1 id="${view}-title">${title}</h1><p>${insight}</p></div>
    <div class="sheet">
      <div class="tools"></div><p role="alert" id="problem"></p>
      <noscript>Enable JavaScript to interact with this chart.</noscript>
      <div class="plot"></div><output></output>
    </div>
    <div class="notes">
      <h2>Read the plot</h2><p>${reading}</p><p>${keys}</p>
      <h2>Example data</h2><p>Synthetic · gallery-${view} · r1<br><a href="${view}.json" download>${view}.json</a> &nbsp; <a href="gallery-source.js" download>Gallery code</a></p>
      <details><summary>Reproduce this plot</summary>
      <p>Use the <a href="quick-starts.html#browser">browser setup</a>. Pass the downloaded dataset and these settings to <a href="reference.html#${factory}"><code>${factory}</code></a>. Width follows the container. No reduction applies.</p>
      <pre tabindex="0"><code id="settings">${JSON.stringify({ label: `${title} · synthetic`, ...options }, null, 2)}</code></pre>
      <p>Save SVG for editing or PNG at 2×. Record the current bounds and key in a <a href="guide.html#caption">separate caption</a>. Genomic intervals use <a href="guide.html#coordinates">half-open coordinates</a>.</p></details>
    </div>
  </section>
  <script type="module" src="gallery.js"></script>`;
}
