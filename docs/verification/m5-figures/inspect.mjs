// Check the detached figures, independently of the live chart or product modules.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = process.argv[2];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const expected = {
    parallel: ["Shared bp", "QChr2", "SChr2", "Selected: syn-block-reverse"],
    circular: ["Shared bp", "QChr2", "SChr2", "Selected: syn-block-reverse"],
    density: ["0–1 per bin", "Brush ["],
    micro: ["independent bp", "Focus: qg3", "Selected: qg3"],
    dotplot: ["X query [", "Y subject [", "2/5 pairs", "− reverse"],
  };
  for (const width of [390, 1440])
    for (const backend of ["auto", "canvas"])
      for (const [view, fragments] of Object.entries(expected)) {
        const file = pathToFileURL(resolve(root, `after-${width}-${backend}-${view}`)).href;
        await page.goto(`${file}.svg`);
        const keys = await page.evaluate(() => {
          const svg = document.documentElement;
          const frame = svg.getBoundingClientRect();
          const nodes = Array.from(svg.querySelectorAll('[data-layer="figure-key"] text'));
          return nodes.map((n) => {
            const box = n.getBoundingClientRect();
            return {
              text: n.textContent,
              top: box.top - frame.top,
              bottom: box.bottom - frame.top,
              inside:
                box.right <= frame.right && box.bottom <= frame.bottom && box.left >= frame.left,
            };
          });
        });
        for (const expected of fragments)
          assert(
            keys.some((k) => k.text.includes(expected)),
            `${file}: expected ${expected}`,
          );
        assert(
          keys.every((k) => k.inside),
          `${file}: key exceeds frame`,
        );
        await page.goto(`${file}.png`);
        const ink = await page.evaluate(async (keys) => {
          const img = document.querySelector("img");
          await img.decode();
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          return keys.map(({ top, bottom }) => {
            const pixels = ctx.getImageData(
              0,
              Math.floor(top * 2) + 3,
              canvas.width,
              Math.floor((bottom - top) * 2) - 6,
            ).data;
            let count = 0;
            for (let i = 0; i < pixels.length; i += 4)
              if (
                pixels[i + 3] > 190 &&
                pixels[i] < 150 &&
                pixels[i + 1] < 150 &&
                pixels[i + 2] < 150
              )
                count++;
            return count;
          });
        }, keys);
        assert(
          ink.every((n) => n > 60),
          `${file}: empty PNG key line`,
        );
        console.log(
          width,
          backend,
          view,
          keys.length,
          "lines",
          Math.min(...ink),
          "minimum dark pixels per line",
        );
      }
} finally {
  await browser.close();
}
