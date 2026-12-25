// From repository root, pass the directory containing the production demo build.
import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { startStaticServer } from "../../../scripts/check-packed.mjs";

const [stage, dist, out] = process.argv.slice(2);
assert(["before", "after"].includes(stage) && dist && out, "capture.mjs before|after DIST OUT");
const after = stage === "after";
await mkdir(out, { recursive: true });
await copyFile(new URL("index.html", import.meta.url), resolve(out, "index.html"));
const browser = await chromium.launch();
const server = await startStaticServer(resolve(dist));
const records = [];
async function capture(width, backend) {
  const narrow = width === 390;
  const page = await browser.newPage({
    viewport: { width, height: narrow ? 844 : 1000 },
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(server.url, { waitUntil: "networkidle" });
  const panel = (name) => page.locator(`[data-demo-panel="${name}"]`);
  const control = (name) => page.locator(`[data-control="${name}"]`);
  const status = (name) => panel(name).locator("[data-output=status]");
  const canvas = (name) => panel(name).locator("canvas").first();
  const wait = (name, text) => status(name).filter({ hasText: text }).waitFor();
  const stem = `${stage}-${width}-${backend}`;
  const file = (name) => resolve(out, `${stem}-${name}`);
  const blocks = page.locator("[data-role=block-list]");
  const drag = async (name, x0, y0, x1, y1) => {
    const chart = canvas(name);
    await chart.scrollIntoViewIfNeeded();
    if (!after && narrow)
      await chart.evaluate(
        (el, c) =>
          window.scrollBy(el.getBoundingClientRect().x + el.clientWidth * c - innerWidth / 2, 0),
        (x0 + x1) / 2,
      );
    const { x, y, width: w, height: h } = await chart.boundingBox();
    const move = (a, b) => page.mouse.move(Math.round(x + a * w), Math.round(y + b * h));
    await move(x0, y0);
    await page.mouse.down();
    await move(x1, y1);
    await page.mouse.up();
  };
  const save = async (view) => {
    const name = ["parallel", "circular"].includes(view) ? "macro" : view;
    const box = await canvas(name).boundingBox();
    const host = panel(name).locator("[data-output=chart-host]");
    const state = await status(name).innerText();
    await page.mouse.move(0, 0);
    await host.screenshot({ path: file(`${view}-screen.png`) });
    const record = { view, width, backend, state };
    if (after) {
      const guide = panel(name).getByRole("note");
      record.guide = await guide.innerText();
      assert.match(record.guide, /Reading guide/);
      assert.doesNotMatch(await host.innerText(), /Reading guide|Twists indicate|− reverse/);
      if (view === "dotplot") {
        record.bounds = await host
          .locator("input")
          .evaluateAll((inputs) => inputs.map((i) => i.value));
        assert.equal(record.bounds.length, 4);
      }
    }
    for (const type of ["svg", "png"]) {
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        panel(name).locator(`[data-control=export-${type}]`).click(),
      ]);
      const buf = await readFile(await dl.path());
      const info = await page.evaluate(
        async ({ data, type }) => {
          const img = new Image();
          img.src = `data:image/${type === "svg" ? "svg+xml" : "png"};base64,${data}`;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const pixels = new Uint32Array(ctx.getImageData(0, 0, c.width, c.height).data.buffer);
          return { width: img.width, height: img.height, colors: new Set(pixels).size };
        },
        { data: buf.toString("base64"), type },
      );
      assert(info.colors > 4);
      const scale = type === "png" ? 2 : 1;
      assert.equal(info.width, Math.round(box.width * scale));
      assert.equal(info.height, Math.round(box.height * scale));
      record[type] = info;
      if (type === "svg") {
        assert.doesNotMatch(buf.toString(), /<(?:foreignObject|image)\b/i);
        if (after) {
          assert.doesNotMatch(buf.toString(), /figure-key|Reading guide|scale\(/);
          assert.match(buf.toString(), /data-layer="labels"/);
        }
      }
      await writeFile(file(`${view}.${type}`), buf);
    }
    console.log(stem, view, state);
    records.push(record);
  };
  await control("workspace-scene").selectOption("synthetic-mixed");
  await blocks.locator("option[value=syn-block-reverse]").waitFor({ state: "attached" });
  if (backend === "canvas") await control("workspace-backend").selectOption("canvas");
  for (const name of ["macro", "density", "micro", "dotplot"]) {
    await panel(name)
      .locator("[data-output=backend-badge]")
      .filter({ hasText: backend === "canvas" ? "canvas2d" : "pixi-webgl" })
      .waitFor();
  }
  if (after) assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  await blocks.press("Home");
  await blocks.press("ArrowDown");
  await blocks.press("ArrowDown");
  await blocks.press("Enter");
  assert.equal(await blocks.inputValue(), "syn-block-reverse");
  await blocks.press("Escape");
  const click = async (fx, fy) => {
    const chart = canvas("macro");
    await chart.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
    const { x, y, width: w, height: h } = await chart.boundingBox();
    await page.mouse.click(Math.round(x + fx * w), Math.round(y + fy * h));
  };
  await click(0.45, 0.23);
  assert.equal(await blocks.inputValue(), "syn-block-reverse");
  await wait("micro", "QChr1[560,1080)");
  await save("parallel");
  await control("macro-mode").selectOption("circular");
  await wait("macro", "mode=circular");
  assert.equal(await blocks.inputValue(), "syn-block-reverse");
  await save("circular");
  if (!after) await control("density-clear-brush").click();
  await drag("density", 0.075, 0.45, 0.38, 0.45);
  await page.locator("[data-role=brush-control]").press("Shift+ArrowRight");
  const adjusted = /brush=(\[\d+,\d+\))/.exec(await status("density").innerText())[1];
  assert.notEqual(adjusted, "[560,1080)");
  await wait("micro", adjusted);
  await save("density");
  await page.locator("[data-role=brush-control]").press("Escape");
  await wait("micro", "QChr1[560,1080)");
  await page.getByRole("button", { name: "qg3 ↔ sg4" }).press("Enter");
  await wait("micro", "QChr1[420,940)");
  await wait("density", "[560,940)");
  await save("micro");
  await blocks.press("End");
  await wait("micro", "QChr2[40,240)");
  if (after) await wait("micro", "focus=none");
  await panel("micro").screenshot({ path: file("unknown.png") });
  await control("dotplot-color-by").selectOption("orientation");
  await drag("dotplot", 0.46, 0.2, 0.74, 0.61);
  const anchors = panel("dotplot").locator("[data-output=dotplot-anchors]");
  await anchors.filter({ hasText: "2 of 2" }).waitFor();
  const text = await anchors.innerText();
  for (const id of ["pair-rev-1", "pair-rev-2"]) assert(text.includes(id));
  const reset = async () => {
    await control("dotplot-reset-zoom").press("Enter");
    await anchors.filter({ hasText: "5 of 5" }).waitFor();
  };
  if (after) {
    const fields = panel("dotplot").locator("[data-role=dotplot-controls] input");
    const bounds = await fields.evaluateAll((inputs) => inputs.map((i) => i.value));
    const replay = async (values) => {
      await reset();
      for (const [i, value] of values.entries()) {
        const input = fields.nth(i);
        await input.press("Control+a");
        await input.pressSequentially(value);
        await input.press("Tab");
      }
      await page.keyboard.press("Enter");
      assert.equal(await anchors.innerText(), text);
      assert.deepEqual(await fields.evaluateAll((inputs) => inputs.map((i) => i.value)), values);
    };
    await replay(bounds);
    // Reflow shifts the drag by a fraction of a CSS pixel. Match the original
    // 639 × 360 viewport exactly for both wide downloads and screenshots.
    if (!narrow)
      await replay(["587.6543209876543", "1029.6296296296296", "580.40625", "1462.40625"]);
    console.log(stem, "drag bounds", bounds);
  }
  await save("dotplot");
  await reset();
  assert.deepEqual(errors, []);
  await page.close();
}
try {
  for (const width of [390, 1440])
    for (const backend of ["auto", "canvas"]) await capture(width, backend);
  await writeFile(
    resolve(out, `${stage}.json`),
    JSON.stringify({ browser: browser.version(), records }, null, 2) + "\n",
  );
} finally {
  await browser.close();
  await server.close();
}
