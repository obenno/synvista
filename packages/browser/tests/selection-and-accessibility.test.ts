import { beforeEach, describe, expect, it } from "vitest";
import {
  layoutParallel,
  prepareDataset,
  selectBlock as coreSelectBlock,
} from "@axonflux/synvista-core";
import {
  createParallelChart,
  type SelectionChangeEvent,
  type StatusChangeEvent,
} from "../src/index.js";
import {
  createFakeContainer,
  FakeDocument,
  FakeResizeObserver,
  loadCompactDatasets,
  makeOccludedDataset,
  removeBlock,
} from "./helpers/fake-dom.js";

const compactDatasets = loadCompactDatasets();
const makeOccludedTwoBlockDataset = () => makeOccludedDataset();

describe("T11 Slice 3: Complete selection continuity, pointer/keyboard/API parity, and accessible focus/announcements", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("enforces all S3 selection continuity rules across revision-refresh, block-removed, filtered-out, dataset-replaced, no-ops, and invalid requests", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc);
    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const block0 = rev1.blocks[0]!.id;
    const block1 = rev1.blocks[1]!.id;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: rev1,
      label: "Continuity Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const selEvents: SelectionChangeEvent[] = [];
    const statusEvents: StatusChangeEvent[] = [];
    chart.on("selectionchange", (e) => selEvents.push(e));
    chart.on("statuschange", (e) => statusEvents.push(e));

    // Empty clear is a no-op emitting nothing
    expect(chart.clearSelection().ok).toBe(true);
    expect(selEvents).toHaveLength(0);

    // Revision change with NO selection before or after emits NO selectionchange (only statuschange)
    const rev1b = structuredClone(rev1);
    rev1b.revision = "rev-1b";
    expect((await chart.update({ dataset: rev1b })).ok).toBe(true);
    expect(selEvents).toHaveLength(0);
    expect(statusEvents).toHaveLength(1);

    // Select block0 via API -> re-selecting block0 emits nothing -> invalid selection preserves block0
    expect(chart.selectBlock(block0).ok).toBe(true);
    expect(chart.selectBlock(block0).ok).toBe(true);
    expect(selEvents).toHaveLength(1);

    const badSel = chart.selectBlock("nonexistent-block-id");
    expect(badSel.ok).toBe(false);
    if (!badSel.ok) {
      expect(badSel.diagnostics[0]!.code).toBe("ineligible-block");
    }
    expect(chart.getSelection()?.blockId).toBe(block0);
    expect(selEvents).toHaveLength(1);

    // Same snapshot with style / label / no-op updates -> NO selectionchange
    expect(
      (await chart.update({ options: { opacity: 0.75, label: "Continuity Renamed" } })).ok,
    ).toBe(true);
    expect((await chart.update({})).ok).toBe(true);
    expect(selEvents).toHaveLength(1);

    // 1. Same dataset + same eligible ID + new revision -> ONE revision-refresh referencing new snapshot
    const rev2 = structuredClone(rev1);
    rev2.revision = "rev-2";
    expect((await chart.update({ dataset: rev2 })).ok).toBe(true);
    expect(selEvents).toHaveLength(2);
    expect(selEvents[1]).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: block0,
      reason: "revision-refresh",
    });

    // 2. Same dataset + selected ID hidden by visibleBlockIds -> filtered-out
    expect((await chart.update({ options: { visibleBlockIds: [block1] } })).ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(selEvents).toHaveLength(3);
    expect(selEvents[2]).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: null,
      reason: "filtered-out",
    });

    // Empty filter [] also clears selected block with filtered-out and shows "No blocks"
    expect(chart.selectBlock(block1).ok).toBe(true);
    expect((await chart.update({ options: { visibleBlockIds: [] } })).ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(chart.getStatus().eligibleBlockCount).toBe(0);
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: rev2.datasetId,
      revision: "rev-2",
      blockId: null,
      reason: "filtered-out",
    });

    // Restore all blocks and select block0
    expect((await chart.update({ options: { visibleBlockIds: null } })).ok).toBe(true);
    expect(chart.selectBlock(block0).ok).toBe(true);

    // 3. Same dataset + selected ID removed in new revision -> block-removed
    const rev3 = removeBlock(rev1, "rev-3", block0);
    expect((await chart.update({ dataset: rev3 })).ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: rev3.datasetId,
      revision: "rev-3",
      blockId: null,
      reason: "block-removed",
    });

    // 4. Different datasetId with SAME textual blockId selected -> dataset-replaced!
    expect(chart.selectBlock(block1).ok).toBe(true);
    const replacedDs = structuredClone(rev3);
    replacedDs.datasetId = "different-dataset-id";
    replacedDs.revision = "rev-a";
    expect(replacedDs.blocks.some((b) => b.id === block1)).toBe(true);

    expect((await chart.update({ dataset: replacedDs })).ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: "different-dataset-id",
      revision: "rev-a",
      blockId: null,
      reason: "dataset-replaced",
    });

    // Escape from clear button clears with reason "keyboard"
    expect(chart.selectBlock(block1).ok).toBe(true);
    const clearBtn = container.querySelector('[data-role="clear-selection"]')!;
    clearBtn.dispatchEvent("keydown", { key: "Escape" });
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: "different-dataset-id",
      revision: "rev-a",
      blockId: null,
      reason: "keyboard",
    });

    // Pointer click on clear button (MouseEvent detail > 0) clears with reason "pointer"
    expect(chart.selectBlock(block1).ok).toBe(true);
    clearBtn.dispatchEvent("click", { detail: 1 });
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: "different-dataset-id",
      revision: "rev-a",
      blockId: null,
      reason: "pointer",
    });

    // Keyboard activation on clear button (click with detail === 0) clears with reason "keyboard"
    expect(chart.selectBlock(block1).ok).toBe(true);
    clearBtn.dispatchEvent("click", { detail: 0 });
    expect(chart.getSelection()).toBeNull();
    expect(selEvents[selEvents.length - 1]).toEqual({
      datasetId: "different-dataset-id",
      revision: "rev-a",
      blockId: null,
      reason: "keyboard",
    });

    chart.dispose();
  });

  it("maintains pointer, keyboard, and API core-resolution parity for occluded blocks, unavailable membership, and text-only metadata", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const ds = makeOccludedTwoBlockDataset();
    // Inject HTML-like characters into sequence label to confirm strictly text-only rendering
    ds.sequences[0]!.label = "<img src=x onerror=alert(1)>";

    const prep = prepareDataset(ds);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    expect(geom.ok && geom.value.status === "ready").toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Occluded Parity Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const selectEl = container.querySelector("select")!;
    const optionValues = selectEl.children.map((c) => c.value);
    // Supplied order preserved including fully occluded bottom block
    expect(optionValues).toEqual(["", "block-bottom-occluded", "block-top-covering"]);
    // List entry includes ID, query/subject sequence & bounds, orientation, and membership coverage
    const bottomOptText = selectEl.children[1]!.textContent;
    expect(bottomOptText).toContain("block-bottom-occluded");
    expect(bottomOptText).toContain("forward");
    expect(bottomOptText).toContain("coverage: unavailable");
    expect(bottomOptText).toContain("0-based half-open");

    // Plain-text rendering check: raw markup appears as literal text, zero <img> elements created
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelector('[data-role="semantic-summary"]')!.textContent).toContain(
      "<img src=x onerror=alert(1)>",
    );

    // 1. Pointer click on shared interior picks LAST-DRAWN top block
    const topRibbon = geom.value.ribbons[1]!;
    const midX = topRibbon.bounds.x + topRibbon.bounds.width * 0.5;
    const midY = topRibbon.bounds.y + topRibbon.bounds.height * 0.5;
    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    canvasHost.dispatchEvent("click", { clientX: midX, clientY: midY });
    await new Promise((r) => setTimeout(r, 10));

    expect(chart.getSelection()?.blockId).toBe("block-top-covering");
    const coreTop = coreSelectBlock(prep.value, "block-top-covering");
    expect(coreTop.ok).toBe(true);
    const detailsAfterPointer = container.querySelector('[data-role="details"]')!.textContent;

    // 2. Keyboard/list selection can reach the fully occluded bottom block
    selectEl.value = "block-bottom-occluded";
    selectEl.dispatchEvent("change");
    expect(chart.getSelection()?.blockId).toBe("block-bottom-occluded");
    const detailsAfterKeyboard = container.querySelector('[data-role="details"]')!.textContent;

    // 3. API selection matches core block semantics identically for both blocks
    const apiBottom = chart.selectBlock("block-bottom-occluded");
    const coreBottom = coreSelectBlock(prep.value, "block-bottom-occluded");
    expect(apiBottom.ok && coreBottom.ok).toBe(true);
    if (apiBottom.ok && coreBottom.ok) {
      expect(apiBottom.value).toEqual(coreBottom.value);
      expect(apiBottom.value.membershipCoverage).toBe("unavailable");
    }

    const apiTop = chart.selectBlock("block-top-covering");
    expect(apiTop.ok && coreTop.ok).toBe(true);
    if (apiTop.ok && coreTop.ok) {
      expect(apiTop.value).toEqual(coreTop.value);
    }
    expect(container.querySelector('[data-role="details"]')!.textContent).toBe(detailsAfterPointer);
    expect(detailsAfterKeyboard).toContain("block-bottom-occluded");
    expect(detailsAfterKeyboard).toContain("Membership coverage: unavailable");

    chart.dispose();
  });

  it("synchronizes pointer/API without stealing focus, retains focus/identity on reorder, moves focus and announces on removal/filtering, and isolates two charts", async () => {
    const doc = new FakeDocument();
    const { container: cA } = createFakeContainer(doc);
    const { container: cB } = createFakeContainer(doc);
    const externalBtn = doc.createElement("button");
    doc.body.appendChild(externalBtn);

    const rev1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const b0 = rev1.blocks[0]!.id;
    const b1 = rev1.blocks[1]!.id;

    const rA = await createParallelChart(cA as unknown as HTMLElement, {
      dataset: rev1,
      label: "Chart One",
      backend: "canvas",
    });
    const rB = await createParallelChart(cB as unknown as HTMLElement, {
      dataset: rev1,
      label: "Chart Two",
      backend: "canvas",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const chartA = rA.value;
    const chartB = rB.value;

    const selectA = cA.querySelector("select")!;
    const clearA = cA.querySelector('[data-role="clear-selection"]')!;
    const statusA = cA.querySelector('[data-role="status"]')!;
    const selectB = cB.querySelector("select")!;
    const clearB = cB.querySelector('[data-role="clear-selection"]')!;
    const statusB = cB.querySelector('[data-role="status"]')!;

    // Unique accessible labels across both charts including clear button and status region
    expect(clearA.getAttribute("aria-label")).toContain("Chart One");
    expect(clearB.getAttribute("aria-label")).toContain("Chart Two");
    expect(clearA.getAttribute("aria-label")).not.toBe(clearB.getAttribute("aria-label"));
    expect(statusA.getAttribute("aria-label")).toContain("Chart One");
    expect(statusB.getAttribute("aria-label")).toContain("Chart Two");

    // 1. API selection synchronizes selectA.value WITHOUT stealing focus from externalBtn
    externalBtn.focus();
    expect(doc.activeElement).toBe(externalBtn);
    expect(chartA.selectBlock(b0).ok).toBe(true);
    expect(selectA.value).toBe(b0);
    expect(doc.activeElement).toBe(externalBtn);

    // 2. Reordering blocks while focus is in selectA retains focus on selectA and preserves b0 identity & option node
    selectA.focus();
    const b0OptionBefore = selectA.children.find((o) => o.value === b0);
    expect(b0OptionBefore).toBeDefined();
    const reorderedRev2 = structuredClone(rev1);
    reorderedRev2.revision = "rev-reordered";
    reorderedRev2.blocks = [...reorderedRev2.blocks].reverse();

    expect((await chartA.update({ dataset: reorderedRev2 })).ok).toBe(true);
    expect(doc.activeElement).toBe(selectA);
    expect(selectA.value).toBe(b0);
    const b0OptionAfter = selectA.children.find((o) => o.value === b0);
    expect(b0OptionAfter).toBe(b0OptionBefore);
    expect(statusA.textContent).toContain("rev-reordered");

    // 3. Filtering out b0 while focus is on clearA moves focus predictably to selectA and announces filtered-out (without touching Chart B!)
    clearA.focus();
    expect((await chartA.update({ options: { visibleBlockIds: [b1] } })).ok).toBe(true);
    expect(doc.activeElement).toBe(selectA);
    expect(selectA.value).toBe("");
    expect(statusA.textContent.toLowerCase()).toContain("filtered out");
    expect(statusB.textContent.toLowerCase()).not.toContain("filtered out");

    // 4. Removing b1 while focus is in Chart B does NOT steal focus from Chart B, and Chart A announces removal independently
    expect(chartA.selectBlock(b1).ok).toBe(true);
    expect(chartB.selectBlock(b1).ok).toBe(true);
    selectB.focus();
    const removedRev3 = removeBlock(rev1, "rev-removed", b1);
    expect(
      (await chartA.update({ dataset: removedRev3, options: { visibleBlockIds: null } })).ok,
    ).toBe(true);
    expect(doc.activeElement).toBe(selectB); // did NOT steal focus from Chart B!
    expect(statusA.textContent.toLowerCase()).toContain("removed");
    expect(chartB.getSelection()?.blockId).toBe(b1);

    // 5. Escape on Chart B clears ONLY Chart B
    selectB.dispatchEvent("keydown", { key: "Escape" });
    expect(chartB.getSelection()).toBeNull();
    expect(statusB.textContent.toLowerCase()).toContain("cleared");

    chartA.dispose();
    chartB.dispose();
  });

  it("ignores Object.prototype keys when formatting semantic summary and track labels for sequence IDs like toString and constructor (B4)", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const ds = structuredClone(compactDatasets["block-only"]!.unfiltered);
    const oldQ = ds.sequences.find((s) => s.assemblyId === ds.comparison.query.assemblyId)!;
    const oldS = ds.sequences.find((s) => s.assemblyId === ds.comparison.subject.assemblyId)!;
    const oldQId = oldQ.id;
    const oldSId = oldS.id;
    oldQ.id = "toString";
    delete oldQ.label;
    oldS.id = "constructor";
    delete oldS.label;
    if (ds.comparison.query.sequenceIds) {
      ds.comparison.query.sequenceIds = ds.comparison.query.sequenceIds.map((id) =>
        id === oldQId ? "toString" : id,
      );
    }
    if (ds.comparison.subject.sequenceIds) {
      ds.comparison.subject.sequenceIds = ds.comparison.subject.sequenceIds.map((id) =>
        id === oldSId ? "constructor" : id,
      );
    }
    ds.features = [];
    ds.anchorPairs = [];
    ds.observations = [];
    ds.memberships = [];
    ds.sourceMappings = [];
    for (const block of ds.blocks) {
      if (block.query.sequence.sequenceId === oldQId) {
        block.query.sequence.sequenceId = "toString";
      }
      if (block.subject.sequence.sequenceId === oldSId) {
        block.subject.sequence.sequenceId = "constructor";
      }
    }

    const created = await createParallelChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Prototype Key Safety Chart",
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const summaryText = container.querySelector('[data-role="semantic-summary"]')!.textContent;
    expect(summaryText).toContain("toString:");
    expect(summaryText).toContain("constructor:");
    expect(summaryText).not.toContain("function");
    expect(summaryText).not.toContain("[native code]");

    const trackLabelsText = container.querySelector('[data-role="track-labels"]')!.textContent;
    expect(trackLabelsText).toContain("toString");
    expect(trackLabelsText).toContain("constructor");
    expect(trackLabelsText).not.toContain("function");

    // Explicit caller label for "toString" still applies cleanly
    expect((await chart.update({ options: { sequenceLabels: { toString: "Chr TS" } } })).ok).toBe(
      true,
    );
    expect(container.querySelector('[data-role="semantic-summary"]')!.textContent).toContain(
      "Chr TS (toString)",
    );

    chart.dispose();
  });
});
