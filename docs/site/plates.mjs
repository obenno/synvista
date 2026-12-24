const plates = {
  parallel: [
    "Parallel",
    "Follow query above subject at a shared bp scale. Blue runs forward, red twists in reverse and a dashed outline marks unknown orientation.",
    "Choose a block from the list with the arrow keys. Escape clears the outline.",
  ],
  circular: [
    "Circular",
    "Compare the arc lengths at a shared bp scale. The red chord twists where order reverses. Blue marks forward and dashed edges mark unknown orientation.",
    "Tab to the block list and press the arrow keys. Compare the selected ID with Parallel. Escape clears the outline.",
  ],
  density: [
    "Density",
    "Darker bins hold more feature starts on the query. The palest shade means zero. Automatic bin widths depend on the drawing area.",
    "Drag to replace a full brush. Tab to the brush controls. Shift + arrow adjusts the end, Alt + arrow the start. Escape clears the brush.",
  ],
  micro: [
    "Microsynteny",
    "Read each track on its own bp scale. Arrows indicate feature strand, twists indicate opposite strands and dashes mark unknowns.",
    "Use Tab to reach zoom controls, then Enter. Reset to see both tracks in full.",
  ],
  dotplot: [
    "Dotplot",
    "Each point joins two feature midpoints. Query X increases rightward and subject Y upward in accumulated bp. The viewport includes both edges [start,end]. Genomic intervals exclude the end [start,end). Blue marks forward, red reverse, purple unknown.",
    "Drag a rectangle or type X 588 to 1030, Y 580 to 1462. Tab to Apply bounds and press Enter. Only the two reverse IDs remain. Reset zoom restores five.",
  ],
};
export const views = Object.keys(plates);

export function gallery(example = "linked") {
  const linked = example === "linked";
  return `<p class="eyebrow">Live gallery &nbsp; / &nbsp; demo-synthetic-mixed · r1</p>
  <h1>${linked ? "Follow a reverse block" : "Inspect the comparison"}</h1>
  <nav class="tabs" aria-label="Gallery examples">${["linked", ...views].map((key) => `<a ${key === example ? 'aria-current="page"' : ""} href="${key === "linked" ? "gallery" : key}.html">${key === "linked" ? "Linked views" : plates[key][0]}</a>`).join("")}</nav>
  ${linked ? '<p class="intro">Select the twisted ribbon. Density follows its query interval. Microsynteny shows the two pairs inside it. Clear selection to restore the domain.</p>' : ""}
  <button id="toggle" disabled>Opening example…</button>
  <p role="alert" id="problem"></p>
  <noscript>Enable JavaScript to interact with these charts.</noscript>
  <div id="plots" data-example="${example}">${Object.entries(plates)
    .filter(([key]) => (linked ? ["parallel", "density", "micro"].includes(key) : key === example))
    .map(
      ([view, [title, reading, keys]], i) => `
  <section class="plate" id="${view}" aria-labelledby="${view}-title">
  <div><p class="eyebrow">Fig. 0${i + 1}</p><h2 id="${view}-title">${title}</h2><p>${reading}</p><p>${keys}</p></div>
  <div class="sheet"><div class="tools"></div><div class="plot"></div><output></output></div></section>`,
    )
    .join("")}</div>
  <aside class="note"><h2>Reproduce this view</h2>
  <p>Download the <a href="comparison.json" download>synthetic comparison</a> and <a href="gallery-source.js" download>gallery code</a>. This public teaching example uses the SynVista demo’s mixed scene, revision r1. All coordinates use <a href="guide.html#coordinates">half-open intervals</a>. Reopen the example to restore defaults.</p>
  <p>Use the default palette, automatic backend and responsive width. Density and micro start on syn-query:QChr1 [0,1200) bp. Micro infers the subject interval. Linking uses declared pairs, a full initial brush and the block’s subject interval. The independent dotplot uses orientation. No reduction applies.</p>
  <p>Save SVG for vector editing or PNG at 2×. The controls and explanations stay here. Copy the bounds and include the reading notes in a <a href="guide.html#caption">separate caption</a>.</p></aside>
  <script type="module" src="gallery.js"></script>`;
}
