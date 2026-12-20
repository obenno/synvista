// Passive M3 transport & served-DOM observation; unmodified synteny.min.js owns every handler.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const [url, checkout, inputsDir, output] = process.argv.slice(2);
if (!url || !checkout || !inputsDir || !output) {
  throw new Error("Expected URL, pinned checkout, inputs directory, output directory");
}

const save = (name, value) => writeFile(join(output, name), JSON.stringify(value, null, 2) + "\n");
const saveCompact = (name, value) => writeFile(join(output, name), JSON.stringify(value) + "\n");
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
  if (message.type() === "warning" || message.type() === "error") {
    consoleMessages.push({ type: message.type(), text: message.text() });
  }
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
      return message.custom && Object.hasOwn(message.custom, type) ? [message.custom[type]] : [];
    } catch {
      return [];
    }
  });

const sentInputs = (inputKey) =>
  transport.flatMap((entry) => {
    if (entry.direction !== "sent") return [];
    try {
      const message = JSON.parse(entry.raw);
      return message.data && Object.hasOwn(message.data, inputKey) ? [message.data[inputKey]] : [];
    } catch {
      return [];
    }
  });

async function waitForCount(getter, priorCount, label) {
  if (getter().length <= priorCount) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        frameListeners.delete(observe);
        reject(new Error(`No new ${label} within 60 seconds`));
      }, 60_000);
      function observe() {
        if (getter().length <= priorCount) return;
        clearTimeout(timer);
        frameListeners.delete(observe);
        resolve();
      }
      frameListeners.add(observe);
      observe();
    });
  }
  return getter().at(-1);
}

const waitForCustom = (type, priorCount) =>
  waitForCount(() => customMessages(type), priorCount, `custom:${type}`);
const waitForSentInput = (key, priorCount) =>
  waitForCount(() => sentInputs(key), priorCount, `input:${key}`);

async function waitForShinyIdle() {
  await page.waitForFunction(() => !document.documentElement.classList.contains("shiny-busy"));
}

async function clickRibbon(index) {
  const path = page.locator("#macroSyntenyBlock .macroRibbons path").nth(index);
  await path.scrollIntoViewIfNeeded();
  const pointHandle = await page.waitForFunction(
    (node) => {
      const bounds = node.getBoundingClientRect();
      for (let row = 1; row < 40; row++) {
        for (let column = 1; column < 40; column++) {
          const x = bounds.x + (bounds.width * column) / 40;
          const y = bounds.y + (bounds.height * row) / 40;
          if (document.elementFromPoint(x, y) === node) return { x, y };
        }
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

async function readMicroDom() {
  return page.evaluate(() => {
    const queryRects = Array.from(
      document.querySelectorAll("#microSyntenyBlock .microQueryGroup rect"),
      (node) => ({
        elementID: node.getAttribute("id"),
        gene: node.__data__.gene,
        chr: node.__data__.chr,
        start: node.__data__.start,
        end: node.__data__.end,
        strand: node.__data__.strand,
        x: Number(node.getAttribute("x")),
        width: Number(node.getAttribute("width")),
        fill: node.style.fill,
      }),
    );
    const subjectRects = Array.from(
      document.querySelectorAll("#microSyntenyBlock .microSubjectGroup rect"),
      (node) => ({
        elementID: node.getAttribute("id"),
        gene: node.__data__.gene,
        chr: node.__data__.chr,
        start: node.__data__.start,
        end: node.__data__.end,
        strand: node.__data__.strand,
        x: Number(node.getAttribute("x")),
        width: Number(node.getAttribute("width")),
        fill: node.style.fill,
      }),
    );
    const ribbons = Array.from(
      document.querySelectorAll("#microSyntenyBlock .microRibbons path"),
      (node) => ({
        sourceId: node.__data__.source.id,
        targetId: node.__data__.target.id,
        twisted: node.__data__.target.x > node.__data__.target.x1,
        pathTitle: node.__data__.pathTitle,
      }),
    );
    const queryBounds = queryRects.length
      ? {
          chr: queryRects[0].chr,
          start: Math.min(...queryRects.map((item) => item.start)),
          end: Math.max(...queryRects.map((item) => item.end)),
        }
      : null;
    const subjectBounds = subjectRects.length
      ? {
          chr: subjectRects[0].chr,
          start: Math.min(...subjectRects.map((item) => item.start)),
          end: Math.max(...subjectRects.map((item) => item.end)),
        }
      : null;
    return {
      queryBounds,
      subjectBounds,
      queryCount: queryRects.length,
      subjectCount: subjectRects.length,
      ribbonCount: ribbons.length,
      queryFeatures: queryRects,
      subjectFeatures: subjectRects,
      ribbons,
    };
  });
}

async function readDensityDom() {
  return page.evaluate(() => {
    const svg = document.querySelector("#geneDensityBlock svg");
    if (!svg) return { rendered: false, binCount: 0, bins: [], brushSelection: null };
    const bins = Array.from(svg.querySelectorAll(".geneDensity rect"), (node, index) => ({
      index,
      start: node.__data__.start,
      end: node.__data__.end,
      queryGeneCount: node.__data__.queryGenes.length,
      anchorCount: node.__data__.anchors.length,
      x: Number(node.getAttribute("x")),
      width: Number(node.getAttribute("width")),
    }));
    const selectionNode = svg.querySelector(".brush .selection");
    const brushSelection =
      selectionNode && selectionNode.getAttribute("x") !== null
        ? {
            x: Number(selectionNode.getAttribute("x")),
            width: Number(selectionNode.getAttribute("width")),
          }
        : null;
    return {
      rendered: true,
      binCount: bins.length,
      bins,
      brushSelection,
    };
  });
}

async function waitForBrushStable(selector) {
  await page.waitForFunction(
    (sel) => {
      const node = document.querySelector(sel);
      if (!node) return false;
      const key = `${node.getAttribute("x")}|${node.getAttribute("width")}`;
      if (window.__synvistaBrushPrev === key) {
        window.__synvistaBrushStableCount = (window.__synvistaBrushStableCount || 0) + 1;
        return window.__synvistaBrushStableCount >= 4;
      }
      window.__synvistaBrushPrev = key;
      window.__synvistaBrushStableCount = 0;
      return false;
    },
    selector,
    { polling: 100 },
  );
  await page.evaluate(() => {
    delete window.__synvistaBrushPrev;
    delete window.__synvistaBrushStableCount;
  });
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
    if (digest(bytes) !== digest(await readFile(join(checkout, name)))) {
      throw new Error(`Asset changed: ${name}`);
    }
    servedAssets[name] = { sha256: digest(bytes), bytes: bytes.length };
  }
  const loadedScripts = await page
    .locator("script[src]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src")));
  if (!loadedScripts.includes("js/synteny.min.js")) {
    throw new Error("Application did not load the minified asset");
  }

  // Configure species, enable dotplot, and switch macro plot mode to Circular.
  await page.locator("#query_species_main").fill("M3Query");
  await page.locator("#subject_species_main").fill("M3Subject");
  await page.locator("#generateDotPlot").setChecked(true);
  await page.locator('#macroPlotMode label:has-text("Circular")').click();
  await waitForShinyIdle();
  actions.push({
    action: "configure-inputs",
    querySpecies: "M3Query",
    subjectSpecies: "M3Subject",
    generateDotPlot: true,
    macroPlotMode: "Circular",
  });

  // Upload self-authored M3 biological inputs.
  for (const [id, name] of Object.entries({
    queryBED: "query.bed",
    subjectBED: "subject.bed",
    anchorFile: "seed.anchors",
    anchorLiftedFile: "lifted.anchors",
  })) {
    actions.push({ action: "upload", input: id, file: name });
    await page.locator(`#${id}`).setInputFiles(join(inputsDir, name));
    await page.waitForFunction(
      (inputId) =>
        document.querySelector(`#${inputId}_progress .progress-bar`)?.textContent ===
        "Upload complete",
      id,
    );
  }

  await page.waitForFunction(() =>
    ["synteny_query_chr", "synteny_subject_chr"].every(
      (id) =>
        document.getElementById(id)?.selectize &&
        Object.keys(document.getElementById(id).selectize.options).length >= 2,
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
  actions.push({ action: "select-all-sequences", order });

  // Trigger circular macro + dotplot generation.
  const priorMacroCount = customMessages("plotMacroSynteny").length;
  const priorDotCount = customMessages("plotDotView").length;
  const priorSelectedAnchorsCount = sentInputs("selected_anchors").length;
  await page.locator("#macroSynteny").click();
  const circularMacro = await waitForCustom("plotMacroSynteny", priorMacroCount);
  const dotPayload = await waitForCustom("plotDotView", priorDotCount);
  const initialSelectedAnchors = await waitForSentInput(
    "selected_anchors",
    priorSelectedAnchorsCount,
  );
  await page.locator("#macroSyntenyBlock .macroRibbons path").first().waitFor();
  await waitForShinyIdle();

  if (circularMacro.plotMode !== "circular") {
    throw new Error(`Expected circular plotMode, got ${circularMacro.plotMode}`);
  }
  const circularMacroDigest = digest(JSON.stringify(circularMacro));

  // Read circular arcs, ticks, and chord angles directly from served DOM __data__.
  const circularDom = await page.evaluate(() => {
    const extractArcs = (selector) =>
      Array.from(document.querySelectorAll(selector), (node) => ({
        chr: node.__data__.data.chr,
        start: node.__data__.data.start,
        end: node.__data__.data.end,
        chrLength: node.__data__.data.chrLength,
        index: node.__data__.index,
        value: node.__data__.value,
        startAngle: node.__data__.startAngle,
        endAngle: node.__data__.endAngle,
        padAngle: node.__data__.padAngle,
        ticks: node.__data__.tickData.map((tick) => ({ value: tick.value, angle: tick.angle })),
      }));
    const chords = Array.from(
      document.querySelectorAll("#macroSyntenyBlock .macroRibbons path"),
      (node) => ({
        blockID: node.__data__.blockID,
        orientation: node.__data__.orientation,
        source: node.__data__.ribbonAngle.source,
        target: node.__data__.ribbonAngle.target,
        path: node.getAttribute("d"),
        biological: Object.fromEntries(
          Object.keys(node.__data__)
            .filter((key) => key !== "ribbonAngle")
            .map((key) => [key, node.__data__[key]]),
        ),
      }),
    );
    return {
      queryArcs: extractArcs("#macroSyntenyBlock .macroQueryArc > g"),
      subjectArcs: extractArcs("#macroSyntenyBlock .macroSubjectArc > g"),
      chords,
    };
  });

  if (circularDom.chords.length !== circularMacro.ribbon.blockID.length) {
    throw new Error("Circular raw/DOM chord count differs");
  }
  for (const chord of circularDom.chords) {
    const idx = circularMacro.ribbon.blockID.indexOf(chord.blockID);
    for (const [key, value] of Object.entries(chord.biological)) {
      if (JSON.stringify(circularMacro.ribbon[key]?.[idx]) !== JSON.stringify(value)) {
        throw new Error(
          `Circular served handler changed biological field: ${chord.blockID}.${key}`,
        );
      }
    }
  }

  // Click all four circular chords to capture all adaptive density bin tiers and oneBestSubject ON/OFF.
  const circularClicks = [];
  const densityTiers = [];
  let block1BrushObservation = null;

  const blockIndex = (blockID) =>
    circularDom.chords.findIndex((chord) => chord.blockID === blockID);
  const clickSequence = [
    ["block2-tier-le50-reverse", 2, false],
    ["block3-tier-51to100", 3, false],
    ["block4-tier-gt1000", 4, false],
    ["block1-tier-101to1000-off", 1, false],
  ];

  for (const [label, blockID, oneBest] of clickSequence) {
    await page.locator("#oneBestSubject").setChecked(oneBest);
    const beforeMicro = customMessages("plotSelectedMicroSynteny").length;
    const beforeInput = sentInputs("selected_macroRegion").length;
    actions.push({
      action: "circular-ribbon-click",
      label,
      blockID,
      oneBestSubject: oneBest,
    });
    actions.at(-1).pointer = await clickRibbon(blockIndex(blockID));
    const result = await waitForCustom("plotSelectedMicroSynteny", beforeMicro);
    const input = await waitForSentInput("selected_macroRegion", beforeInput);
    await page.locator("#microSyntenyBlock svg").waitFor();
    await waitForShinyIdle();

    const densityDom = await readDensityDom();
    const microDom = await readMicroDom();
    densityTiers.push({
      label,
      blockID,
      queryFeatureCount: result.microQueryRegion.gene.length,
      densityRendered: densityDom.rendered,
      binCount: densityDom.binCount,
      bins: densityDom.bins,
      initialBrushSelection: densityDom.brushSelection,
      initialMicroQueryBounds: microDom.queryBounds,
      initialMicroSubjectBounds: microDom.subjectBounds,
      initialMicroQueryCount: microDom.queryCount,
    });
    circularClicks.push({
      label,
      blockID,
      orientation: circularDom.chords[blockIndex(blockID)].orientation,
      oneBestSubject: oneBest,
      input,
      result,
      microDom,
    });

    // On Block 1 (50-bin density tier), perform a native 1D brush drag and record brushed slice.
    if (blockID === 1 && !oneBest) {
      const overlay = page.locator("#geneDensityBlock svg .brush .overlay");
      await overlay.scrollIntoViewIfNeeded();
      const box = await overlay.boundingBox();
      if (!box) throw new Error("Density brush overlay bounding box unavailable");
      const startX = Math.round(box.x + box.width * 0.18);
      const endX = Math.round(box.x + box.width * 0.28);
      const midY = Math.round(box.y + box.height * 0.5);
      const beforeFirstGene = microDom.queryFeatures[0]?.gene ?? null;
      actions.push({
        action: "density-brush-drag",
        blockID: 1,
        from: { x: startX, y: midY },
        to: { x: endX, y: midY },
      });
      await page.mouse.move(startX, midY);
      await page.mouse.down();
      await page.mouse.move(endX, midY, { steps: 6 });
      await page.mouse.up();
      await page.waitForFunction((prevGene) => {
        const first = document.querySelector("#microSyntenyBlock .microQueryGroup rect");
        return first && first.__data__?.gene !== prevGene;
      }, beforeFirstGene);
      await waitForBrushStable("#geneDensityBlock svg .brush .selection");
      const brushedDensity = await readDensityDom();
      const brushedMicro = await readMicroDom();
      block1BrushObservation = {
        blockID: 1,
        beforeBrushSelection: densityDom.brushSelection,
        afterBrushSelection: brushedDensity.brushSelection,
        beforeMicroQueryBounds: microDom.queryBounds,
        afterMicroQueryBounds: brushedMicro.queryBounds,
        afterMicroSubjectBounds: brushedMicro.subjectBounds,
        afterMicroQueryCount: brushedMicro.queryCount,
        afterMicroSubjectCount: brushedMicro.subjectCount,
        afterMicroRibbonCount: brushedMicro.ribbonCount,
        afterMicroQueryGenes: brushedMicro.queryFeatures.map((item) => item.gene),
      };
    }
  }

  // Toggle oneBestSubject ON -> intermediate Block 2 click -> Block 1 click.
  await page.locator("#oneBestSubject").setChecked(true);
  {
    const beforeMicro = customMessages("plotSelectedMicroSynteny").length;
    actions.push({ action: "intermediate-circular-click", blockID: 2, oneBestSubject: true });
    actions.at(-1).pointer = await clickRibbon(blockIndex(2));
    await waitForCustom("plotSelectedMicroSynteny", beforeMicro);
    await waitForShinyIdle();
  }
  {
    const beforeMicro = customMessages("plotSelectedMicroSynteny").length;
    const beforeInput = sentInputs("selected_macroRegion").length;
    actions.push({
      action: "circular-ribbon-click",
      label: "block1-tier-101to1000-on",
      blockID: 1,
      oneBestSubject: true,
    });
    actions.at(-1).pointer = await clickRibbon(blockIndex(1));
    const result = await waitForCustom("plotSelectedMicroSynteny", beforeMicro);
    const input = await waitForSentInput("selected_macroRegion", beforeInput);
    await page.locator("#microSyntenyBlock svg").waitFor();
    await waitForShinyIdle();
    const microDom = await readMicroDom();
    circularClicks.push({
      label: "block1-tier-101to1000-on",
      blockID: 1,
      orientation: circularDom.chords[blockIndex(1)].orientation,
      oneBestSubject: true,
      input,
      result,
      microDom,
    });
  }

  // Native DataTable page-1 row-10 click (q1_010, bin index 3) to trigger center_microSynteny (5-bin centered shift).
  await page.locator("#microAnchor_out tbody tr").nth(9).waitFor();
  await waitForShinyIdle();
  const centerRow = page.locator("#microAnchor_out tbody tr").nth(9);
  await centerRow.scrollIntoViewIfNeeded();
  const centerTargetGene = (await centerRow.locator("td").first().textContent())?.trim();

  const beforeCenterMsg = customMessages("center_microSynteny").length;
  const beforeRowSelect = sentInputs("microAnchor_out_rows_selected").length;
  actions.push({
    action: "micro-table-row-click",
    targetGene: centerTargetGene,
    page: 1,
    rowOnPage: 10,
  });
  await centerRow.click();
  const centerMessage = await waitForCustom("center_microSynteny", beforeCenterMsg);
  const rowsSelectedRaw = await waitForSentInput("microAnchor_out_rows_selected", beforeRowSelect);
  const rowsSelected = Array.isArray(rowsSelectedRaw) ? rowsSelectedRaw[0] : rowsSelectedRaw;
  await page.waitForFunction(() => {
    const highlighted = Array.from(
      document.querySelectorAll("#microSyntenyBlock .microQueryGroup rect"),
    ).find((node) => node.style.fill === "rgb(255, 87, 51)");
    return Boolean(highlighted);
  });
  await waitForBrushStable("#geneDensityBlock svg .brush .selection");
  await waitForShinyIdle();

  const centerDensityDom = await readDensityDom();
  const centerMicroDom = await readMicroDom();
  const highlightedFeature = centerMicroDom.queryFeatures.find(
    (item) => item.fill === "rgb(255, 87, 51)",
  );
  if (!highlightedFeature) {
    throw new Error("center_microSynteny did not highlight target query feature");
  }
  const centerObservation = {
    rowsSelected,
    message: centerMessage,
    highlightedElementId: highlightedFeature.elementID,
    highlightedGene: highlightedFeature.gene,
    highlightedStrand: highlightedFeature.strand,
    highlightedFill: highlightedFeature.fill,
    brushSelectionAfterCenter: centerDensityDom.brushSelection,
    microQueryBoundsAfterCenter: centerMicroDom.queryBounds,
    microSubjectBoundsAfterCenter: centerMicroDom.subjectBounds,
    microQueryCountAfterCenter: centerMicroDom.queryCount,
    microSubjectCountAfterCenter: centerMicroDom.subjectCount,
    microRibbonCountAfterCenter: centerMicroDom.ribbonCount,
    microQueryGenesAfterCenter: centerMicroDom.queryFeatures.map((item) => item.gene),
  };

  // Switch to Parallel mode (dotplot unchecked to preserve rendered #dotView) and verify click parity.
  await page.locator("#generateDotPlot").setChecked(false);
  await page.locator('#macroPlotMode label:has-text("Parallel")').click();
  await waitForShinyIdle();
  const priorParallelMacro = customMessages("plotMacroSynteny").length;
  actions.push({ action: "switch-macro-mode", macroPlotMode: "Parallel", generateDotPlot: false });
  await page.locator("#macroSynteny").click();
  const parallelMacro = await waitForCustom("plotMacroSynteny", priorParallelMacro);
  await page.locator("#macroSyntenyBlock .macroQueryGroup rect").first().waitFor();
  await waitForShinyIdle();
  if (parallelMacro.plotMode !== "parallel") {
    throw new Error(`Expected parallel plotMode, got ${parallelMacro.plotMode}`);
  }

  const parallelDom = await page
    .locator("#macroSyntenyBlock .macroRibbons path")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        blockID: node.__data__.blockID,
        orientation: node.__data__.orientation,
      })),
    );
  const parallelClicks = [];
  // Click Block 2 first because the preceding Circular click selected Block 1,
  // and Shiny suppresses identical consecutive selected_macroRegion payloads.
  for (const [label, blockID, oneBest] of [
    ["parallel-block2-reverse", 2, false],
    ["parallel-block1-forward", 1, true],
  ]) {
    await page.locator("#oneBestSubject").setChecked(oneBest);
    const idx = parallelDom.findIndex((item) => item.blockID === blockID);
    const beforeMicro = customMessages("plotSelectedMicroSynteny").length;
    const beforeInput = sentInputs("selected_macroRegion").length;
    actions.push({ action: "parallel-ribbon-click", label, blockID, oneBestSubject: oneBest });
    actions.at(-1).pointer = await clickRibbon(idx);
    const result = await waitForCustom("plotSelectedMicroSynteny", beforeMicro);
    const input = await waitForSentInput("selected_macroRegion", beforeInput);
    await page.locator("#microSyntenyBlock svg").waitFor();
    await waitForShinyIdle();
    parallelClicks.push({
      label,
      blockID,
      orientation: parallelDom[idx].orientation,
      oneBestSubject: oneBest,
      input,
      result,
    });
  }

  const parityChecks = [1, 2].map((blockID) => {
    const circularStep = circularClicks.find((step) => step.blockID === blockID);
    const parallelStep = parallelClicks.find((step) => step.blockID === blockID);
    return {
      blockID,
      orientation: circularStep.orientation,
      circularInput: circularStep.input,
      parallelInput: parallelStep.input,
    };
  });

  // Switch to Dot View tab, read initial dotplot geometry, then perform native 2D brush zoom.
  actions.push({ action: "open-dot-view-tab" });
  await page.locator('a[data-value="Dot View"]').click();
  const dotOverlay = page.locator("#dotView svg .brush .overlay");
  await dotOverlay.waitFor({ state: "visible" });
  await waitForShinyIdle();

  const readDotDom = () =>
    page.evaluate(() => {
      const svg = document.querySelector("#dotView svg");
      const queryAxes = Array.from(svg.querySelectorAll(".xLabel text"), (node) => ({
        chr: node.__data__.chr,
        start: node.__data__.start,
        end: node.__data__.end,
        chrLength: node.__data__.chrLength,
        idx: node.__data__.idx,
        accumulate_start: node.__data__.accumulate_start,
        accumulate_end: node.__data__.accumulate_end,
        labelX: Number(node.getAttribute("x")),
      }));
      const subjectAxes = Array.from(svg.querySelectorAll(".yLabel g"), (node) => ({
        chr: node.__data__.chr,
        start: node.__data__.start,
        end: node.__data__.end,
        chrLength: node.__data__.chrLength,
        idx: node.__data__.idx,
        accumulate_start: node.__data__.accumulate_start,
        accumulate_end: node.__data__.accumulate_end,
        transform: node.getAttribute("transform"),
      }));
      return {
        viewBox: svg.getAttribute("viewBox"),
        hasForeignObjectCanvas: Boolean(svg.querySelector("foreignObject canvas")),
        queryAxes,
        subjectAxes,
      };
    });

  const dotDomBefore = await readDotDom();
  const dotBox = await dotOverlay.boundingBox();
  if (!dotBox) throw new Error("Dotplot 2D brush overlay bounding box unavailable");

  // Drag 2D brush rectangle squarely over Q1 x S1 (Block 1 diagonal) in dotplot overlay.
  const x0Px = Math.round(dotBox.x + dotBox.width * 0.02);
  const x1Px = Math.round(dotBox.x + dotBox.width * 0.22);
  const y0Px = Math.round(dotBox.y + dotBox.height * 0.78);
  const y1Px = Math.round(dotBox.y + dotBox.height * 0.98);
  const priorZoomAnchors = sentInputs("selected_anchors").length;
  actions.push({
    action: "dotplot-2d-brush-zoom",
    from: { x: x0Px, y: y0Px },
    to: { x: x1Px, y: y1Px },
  });
  await page.mouse.move(x0Px, y0Px);
  await page.mouse.down();
  await page.mouse.move(x1Px, y1Px, { steps: 6 });
  await page.mouse.up();

  const zoomedSelectedAnchors = await waitForSentInput("selected_anchors", priorZoomAnchors);
  await waitForShinyIdle();
  // Wait for 750ms D3 axis-label zoom transition to finish.
  await page.waitForFunction(
    (initialX) => {
      const label = document.querySelector("#dotView svg .xLabel text");
      if (!label) return false;
      const current = label.getAttribute("x");
      if (current === String(initialX)) return false;
      if (window.__synvistaDotX === current) {
        window.__synvistaDotStable = (window.__synvistaDotStable || 0) + 1;
        return window.__synvistaDotStable >= 5;
      }
      window.__synvistaDotX = current;
      window.__synvistaDotStable = 0;
      return false;
    },
    dotDomBefore.queryAxes[0].labelX,
    { polling: 100 },
  );
  await page.evaluate(() => {
    delete window.__synvistaDotX;
    delete window.__synvistaDotStable;
  });

  const dotDomAfter = await readDotDom();

  // Compute exact brushed data domains from the SVG brush overlay fractions (viewBox 660x660, margins L=50 R=10 T=10 B=50).
  const totalQueryEnd = dotDomBefore.queryAxes.at(-1).accumulate_end;
  const totalQueryStart = dotDomBefore.queryAxes[0].accumulate_start;
  const totalSubjectEnd = dotDomBefore.subjectAxes.at(-1).accumulate_end;
  const totalSubjectStart = dotDomBefore.subjectAxes[0].accumulate_start;
  const fx0 = (x0Px - dotBox.x) / dotBox.width;
  const fx1 = (x1Px - dotBox.x) / dotBox.width;
  const fy0 = (y0Px - dotBox.y) / dotBox.height;
  const fy1 = (y1Px - dotBox.y) / dotBox.height;
  const brushedDomain = {
    x: [
      totalQueryStart + fx0 * (totalQueryEnd - totalQueryStart),
      totalQueryStart + fx1 * (totalQueryEnd - totalQueryStart),
    ],
    y: [
      totalSubjectStart + (1 - fy1) * (totalSubjectEnd - totalSubjectStart),
      totalSubjectStart + (1 - fy0) * (totalSubjectEnd - totalSubjectStart),
    ],
  };

  if (circularMacroDigest !== digest(JSON.stringify(circularMacro))) {
    throw new Error("Observation altered raw circular macro payload");
  }

  await saveCompact("results.json", {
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
    options: {
      generateDotPlot: true,
      macroPlotModes: ["Circular", "Parallel"],
      oneBestSubject: "on/off per logged action",
    },
    circular: {
      macro: circularMacro,
      dom: circularDom,
      clicks: circularClicks,
    },
    parallel: {
      macro: parallelMacro,
      clicks: parallelClicks,
    },
    parityChecks,
    density: {
      tiers: densityTiers,
      brush: block1BrushObservation,
    },
    center: centerObservation,
    dotplot: {
      payload: dotPayload,
      domBefore: dotDomBefore,
      domAfter: dotDomAfter,
      brushedDomain,
      initialSelectedAnchors,
      zoomedSelectedAnchors,
    },
    biologicalFieldsUnchanged: true,
    errors,
    consoleMessages,
  });

  if (errors.length) {
    throw new Error(`M3 app JavaScript errors: ${errors.join("; ")}`);
  }
} finally {
  await saveCompact("transport.json", transport);
  await save("actions.json", actions);
  await save("browser-errors.json", { errors, consoleMessages });
  await browser.close();
}
