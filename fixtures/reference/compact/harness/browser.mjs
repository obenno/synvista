// Passive transport observation; the app's minified asset owns every handler.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const [url, checkout, output, replayPath] = process.argv.slice(2);
if (!url || !checkout || !output) throw new Error("Expected URL, pinned checkout, output");
const save = (name, value) => writeFile(join(output, name), JSON.stringify(value, null, 2) + "\n");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const transport = [];
const actions = [];
const errors = [];
const consoleMessages = [];
const frameListeners = new Set();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1100 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(60_000);
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "warning" || message.type() === "error")
    consoleMessages.push({ type: message.type(), text: message.text() });
});
page.on("websocket", (socket) => {
  for (const [event, direction] of [
    ["framesent", "sent"],
    ["framereceived", "received"],
  ]) {
    socket.on(event, ({ payload }) => {
      transport.push({ direction, raw: payload.toString() });
      for (const listener of frameListeners) listener();
    });
  }
});
const customMessages = (type) =>
  transport.flatMap((entry) => {
    if (entry.direction !== "received") return [];
    try {
      const message = JSON.parse(entry.raw);
      return message.custom?.[type] ? [message.custom[type]] : [];
    } catch {
      return [];
    }
  });
const selectedInputs = () =>
  transport.flatMap((entry) => {
    if (entry.direction !== "sent") return [];
    try {
      const message = JSON.parse(entry.raw);
      return message.data?.selected_macroRegion ? [message.data.selected_macroRegion] : [];
    } catch {
      return [];
    }
  });
async function clickRibbon(index) {
  const path = page.locator("#macroSyntenyBlock .macroRibbons path").nth(index);
  await path.scrollIntoViewIfNeeded();
  const pointHandle = await page.waitForFunction(
    (node) => {
      const bounds = node.getBoundingClientRect();
      for (let row = 1; row < 40; row++)
        for (let column = 1; column < 40; column++) {
          const x = bounds.x + (bounds.width * column) / 40;
          const y = bounds.y + (bounds.height * row) / 40;
          if (document.elementFromPoint(x, y) === node) return { x, y };
        }
      return false;
    },
    await path.elementHandle(),
  );
  const point = await pointHandle.jsonValue();
  await pointHandle.dispose();
  await page.mouse.click(point.x, point.y);
  return point;
}
async function waitForCustom(type, count) {
  if (customMessages(type).length <= count)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        frameListeners.delete(observe);
        reject(new Error(`No new ${type} message within 60 seconds`));
      }, 60_000);
      function observe() {
        if (customMessages(type).length <= count) return;
        clearTimeout(timer);
        frameListeners.delete(observe);
        resolve();
      }
      frameListeners.add(observe);
      observe();
    });
  return customMessages(type).at(-1);
}
try {
  actions.push({ action: "navigate", url });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.Shiny?.shinyapp?.isConnected());
  const servedAssets = {};
  for (const name of ["www/js/synteny.min.js", "www/js/synteny.js"]) {
    const response = await context.request.get(url + "/" + name.replace("www/", ""));
    if (!response.ok()) throw new Error(`Asset request failed: ${name}`);
    const bytes = await response.body();
    if (digest(bytes) !== digest(await readFile(join(checkout, name))))
      throw new Error(`Asset changed: ${name}`);
    servedAssets[name] = { sha256: digest(bytes), bytes: bytes.length };
  }
  const loadedScripts = await page
    .locator("script[src]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src")));
  if (!loadedScripts.includes("js/synteny.min.js"))
    throw new Error("Application did not load the minified asset");
  if (replayPath) {
    const records = JSON.parse(await readFile(replayPath, "utf8"));
    const cases = [];
    for (const id of ["scores-overlap", "eligible-reverse-unequal"]) {
      const record = records.find((record) => record.id === id);
      actions.push({
        action: "controlled-served-handler-replay",
        caseId: id,
        note: "Unmodified served handler receives actual captured R payload; not an app round trip",
      });
      const macroHash = digest(JSON.stringify(record.macro));
      await page.evaluate((payload) => window.plotMacroSynteny(payload), record.macro);
      const rowWidths = await page.evaluate(() =>
        [".macroQueryGroup rect", ".macroSubjectGroup rect"].map((selector) =>
          Array.from(document.querySelectorAll(selector), (node) => ({
            width: Number(node.getAttribute("width")),
            data: node.__data__,
          })),
        ),
      );
      const steps = [];
      for (const step of record.steps) {
        if (!step.result) continue;
        const before = errors.length;
        try {
          await page.evaluate((payload) => window.plotSelectedMicroSynteny(payload), step.result);
          steps.push({ id: step.id, outcome: "rendered", errors: errors.slice(before) });
        } catch (error) {
          steps.push({
            id: step.id,
            outcome: "legacy-js-error",
            error: error.message.split("\n")[0],
          });
        }
      }
      cases.push({
        id,
        mode: "controlled-served-handler-replay",
        rowWidths,
        steps,
        sourcePayloadSha256: macroHash,
      });
      await page.locator("#macroSyntenyBlock").screenshot({ path: join(output, `${id}.png`) });
    }
    await save("results.json", {
      mode: "controlled-served-handler-replay",
      browser: { name: "Chromium", version: browser.version() },
      servedAssets,
      cases,
    });
  } else {
    await page.locator("#query_species_main").fill("Athaliana167");
    await page.locator("#subject_species_main").fill("Alyrata384");
    await page.locator("#generateDotPlot").uncheck();
    for (const [id, name] of Object.entries({
      queryBED: "Athaliana167.bed",
      subjectBED: "Alyrata384.bed",
      anchorFile: "Athaliana167.Alyrata384.anchors",
      anchorLiftedFile: "Athaliana167.Alyrata384.lifted.anchors",
    })) {
      actions.push({ action: "upload", input: id, path: `test_data/${name}` });
      await page.locator(`#${id}`).setInputFiles(join(checkout, "test_data", name));
      await page.waitForFunction(
        (id) =>
          document.querySelector(`#${id}_progress .progress-bar`)?.textContent ===
          "Upload complete",
        id,
      );
    }
    await page.waitForFunction(() =>
      ["synteny_query_chr", "synteny_subject_chr"].every(
        (id) =>
          document.getElementById(id)?.selectize &&
          Object.keys(document.getElementById(id).selectize.options).length > 1,
      ),
    );
    const order = await page.evaluate(() => {
      const result = {};
      for (const [role, id] of [
        ["query", "synteny_query_chr"],
        ["subject", "synteny_subject_chr"],
      ]) {
        const control = document.getElementById(id).selectize;
        result[role] = Object.keys(control.options);
        control.setValue(result[role]);
      }
      return result;
    });
    actions.push({
      action: "select-all-sequences",
      order,
      note: "Server-supplied choices; selectize public setValue preserves choice insertion order",
    });
    await page.locator("#macroSynteny").click();
    await page.locator("#macroSyntenyBlock .macroRibbons path").first().waitFor();
    const macro = customMessages("plotMacroSynteny").at(-1);
    if (!macro) throw new Error("Rendered app has no raw macro message");
    const macroBefore = digest(JSON.stringify(macro));
    const dom = await page.locator("#macroSyntenyBlock .macroRibbons path").evaluateAll((nodes) =>
      nodes.map((node) => ({
        blockID: node.__data__.blockID,
        orientation: node.__data__.orientation,
        source: node.__data__.ribbonPosition.source,
        target: node.__data__.ribbonPosition.target,
        path: node.getAttribute("d"),
        biological: Object.fromEntries(
          Object.keys(node.__data__)
            .filter((key) => key !== "ribbonPosition")
            .map((key) => [key, node.__data__[key]]),
        ),
      })),
    );
    if (dom.length !== macro.ribbon.blockID.length) throw new Error("Raw/DOM ribbon count differs");
    for (const node of dom) {
      const index = macro.ribbon.blockID.indexOf(node.blockID);
      for (const [key, value] of Object.entries(node.biological)) {
        if (JSON.stringify(macro.ribbon[key]?.[index]) !== JSON.stringify(value))
          throw new Error(`Served handler changed a biological field: ${node.blockID}.${key}`);
      }
    }
    await page.locator("#macroSyntenyBlock").screenshot({ path: join(output, "macro.png") });
    const clicks = [];
    const forward = dom.find((node) => node.orientation === "+");
    const reverse = dom.find((node) => node.orientation === "-");
    const block22 = dom.find((node) => node.blockID === 22);
    const block1 = dom.find((node) => node.blockID === 1);
    if (!forward || !reverse || !block22 || !block1)
      throw new Error("Required forward/reverse/block22/block1 ribbon unavailable");
    for (const [label, node, oneBest] of [
      ["forward", forward, true],
      ["reverse", reverse, true],
      ["block22-off", block22, false],
      ["block22-on", block22, true],
      ["outside-block1", block1, false],
    ]) {
      await page.locator("#oneBestSubject").setChecked(oneBest);
      // Selecting another ribbon is required: the real Shiny input suppresses an
      // identical value. This is logged, not worked around by fabricated inputs.
      if (clicks.at(-1)?.blockID === node.blockID) {
        const alternate = node.blockID === forward.blockID ? reverse : forward;
        const alternateCount = customMessages("plotSelectedMicroSynteny").length;
        actions.push({
          action: "intermediate-ribbon-click",
          blockID: alternate.blockID,
          oneBestSubject: oneBest,
        });
        actions.at(-1).pointer = await clickRibbon(dom.indexOf(alternate));
        await waitForCustom("plotSelectedMicroSynteny", alternateCount);
        await page.waitForFunction(
          () => !document.documentElement.classList.contains("shiny-busy"),
        );
        await page.locator("#microSyntenyBlock svg").waitFor();
      }
      const before = customMessages("plotSelectedMicroSynteny").length;
      actions.push({
        action: "ribbon-click",
        label,
        blockID: node.blockID,
        oneBestSubject: oneBest,
        dispatch:
          "Native Chromium mouse click at exposed SVG path; unchanged served handler constructs input",
      });
      actions.at(-1).pointer = await clickRibbon(dom.indexOf(node));
      await page.waitForFunction(() => !document.documentElement.classList.contains("shiny-busy"));
      await page.locator("#microSyntenyBlock svg").waitFor();
      const result = await waitForCustom("plotSelectedMicroSynteny", before);
      const input = selectedInputs().at(-1);
      if (!input) throw new Error("Actual click emitted no selected_macroRegion");
      for (const [field, source] of Object.entries({
        macroQueryChr: "queryChr",
        macroQueryStart: "queryStart",
        macroQueryEnd: "queryEnd",
        macroSubjectChr: "subjectChr",
        macroSubjectStart: "subjectStart",
        macroSubjectEnd: "subjectEnd",
      })) {
        if (input[field] !== node.biological[source])
          throw new Error(`Pointer selected wrong ribbon: ${label}.${field}`);
      }
      clicks.push({
        label,
        blockID: node.blockID,
        orientation: node.orientation,
        oneBestSubject: oneBest,
        input,
        result,
      });
      await page.locator("#microSyntenyBlock").screenshot({ path: join(output, `${label}.png`) });
    }
    const reordered = { query: [...order.query].reverse(), subject: [...order.subject].reverse() };
    await page.evaluate((order) => {
      document.getElementById("synteny_query_chr").selectize.setValue(order.query);
      document.getElementById("synteny_subject_chr").selectize.setValue(order.subject);
    }, reordered);
    actions.push({ action: "sequence-reorder", order: reordered });
    const oldMacroCount = customMessages("plotMacroSynteny").length;
    await page.locator("#macroSynteny").click();
    await page.waitForFunction(
      (first) =>
        document.querySelector("#macroSyntenyBlock .macroQueryGroup rect")?.__data__.chr === first,
      reordered.query[0],
    );
    const reorderedMacro = await waitForCustom("plotMacroSynteny", oldMacroCount);
    if (macroBefore !== digest(JSON.stringify(macro)))
      throw new Error("Observation altered raw payload");
    await save("results.json", {
      mode: "app-session",
      browser: { name: "Chromium", version: browser.version() },
      playwrightVersion: JSON.parse(
        await readFile(
          new URL("../../node_modules/playwright/package.json", import.meta.url),
          "utf8",
        ),
      ).version,
      loadedScripts,
      servedAssets,
      order,
      options: { generateDotPlot: false, macroPlotMode: "Parallel" },
      macro,
      dom,
      clicks,
      reorderedMacro,
      biologicalFieldsUnchanged: true,
      errors,
      consoleMessages,
    });
    if (errors.length) throw new Error(`App JavaScript errors: ${errors.join("; ")}`);
  }
} finally {
  await save("transport.json", transport);
  await save("actions.json", actions);
  await save("browser-errors.json", { errors, consoleMessages });
  await browser.close();
}
