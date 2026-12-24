// Inspect the detached downloads without the demo or chart modules.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const root = process.argv[2];
const baseline = process.argv[3];
const { records } = JSON.parse(await readFile(resolve(root, "after.json"), "utf8"));
const macro = [
  '[data-layer="selection"] [data-block-id="syn-block-reverse"]',
  '[data-orientation="unknown"]',
];
const marks = {
  parallel: macro,
  circular: macro,
  density: ['[data-count="0"]', '[data-count="1"]', '[data-role="brush-selection"]'],
  micro: [
    '[data-feature-id="qg3"][data-strand="reverse"]',
    '[data-feature-id="sg4"]',
    "[data-highlight]",
  ],
  dotplot: ['[data-layer="points"] circle[data-orientation="reverse"]'],
};

// Compare coverage in 8 CSS px cells. Allow adjacent cells to account for
// font metrics and antialiasing; fail on displaced art or an extra PNG footer.
async function inspect({ svg, png, selectors }) {
  const xml = new DOMParser().parseFromString(svg, "image/svg+xml");
  document.body.replaceChildren(document.importNode(xml.documentElement, true));
  const chart = document.querySelector("svg");
  const frame = chart.getBoundingClientRect();
  const labels = Array.from(chart.querySelectorAll("text"));
  const clipped = labels.filter((n) => {
    const box = n.getBoundingClientRect();
    return (
      box.left < frame.left ||
      box.top < frame.top ||
      box.right > frame.right ||
      box.bottom > frame.bottom
    );
  });
  async function coverage(src) {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const w = (canvas.width = frame.width * 2);
    const h = (canvas.height = frame.height * 2);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const cells = new Set();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] > 128 && Math.min(data[i], data[i + 1], data[i + 2]) < 210)
          cells.add(Math.floor(y / 16) * stride + Math.floor(x / 16));
      }
    }
    return cells;
  }
  const stride = Math.ceil(frame.width / 8) + 2;
  function unmatched(a, b) {
    const offsets = [-stride, 0, stride].flatMap((row) => [row - 1, row, row + 1]);
    return [...a].filter((cell) => !offsets.some((d) => b.has(cell + d))).length;
  }
  const vector = await coverage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const raster = await coverage(`data:image/png;base64,${png}`);
  return {
    missing: selectors.filter((s) => !chart.querySelector(s)),
    clipped: clipped.map((n) => n.textContent),
    labels: labels.length,
    points: chart.querySelectorAll('[data-orientation="reverse"]').length,
    vector: vector.size,
    raster: raster.size,
    svgOnly: unmatched(vector, raster),
    pngOnly: unmatched(raster, vector),
  };
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  for (const width of [390, 1440])
    for (const backend of ["auto", "canvas"])
      for (const [view, selectors] of Object.entries(marks)) {
        const file = resolve(root, `after-${width}-${backend}-${view}`);
        const svg = await readFile(`${file}.svg`, "utf8");
        const png = await readFile(`${file}.png`, "base64");
        if (baseline && width === 1440) {
          const original = resolve(baseline, `before-${width}-${backend}-${view}`);
          const painted = (text) =>
            text.replace(/ aria-label="[^"]*"| data-orientation="[^"]*"/g, "");
          assert.equal(painted(svg), painted(await readFile(`${original}.svg`, "utf8")), file);
          assert(png === (await readFile(`${original}.png`, "base64")), `${file}: PNG changed`);
        }
        const row = records.find(
          (r) => r.width === width && r.backend === backend && r.view === view,
        );
        assert.doesNotMatch(
          svg,
          /figure-key|Reading guide|Arrows:|Twist:|− reverse|per bin|scale\(|<foreignObject|<image/,
        );
        if (view === "density") assert(svg.includes(`Brush ${row.state.split("brush=")[1]} bp`));
        if (view === "dotplot") {
          const [x0, x1, y0, y1] = row.bounds;
          assert(svg.includes(`X query [${x0},${x1}] · Y subject [${y0},${y1}]`));
          assert.doesNotMatch(svg, /<path\b/);
          assert(svg.includes(">Query Chr 1</text>") && svg.includes(">Subject Chr 1</text>"));
        }
        const report = await page.evaluate(inspect, { svg, png, selectors });
        console.log(width, backend, view, JSON.stringify(report));
        assert.deepEqual(report.missing, [], file);
        assert.deepEqual(report.clipped, [], file);
        if (view === "dotplot") assert.equal(report.points, 2);
        assert(report.labels >= 2 && report.vector > 10 && report.raster > 10, file);
        assert.equal(report.svgOnly + report.pngOnly, 0, `${file}: displaced or extra content`);
      }
} finally {
  await browser.close();
}
