import { describe, expect, test } from "vitest";
import { prepareDataset, selectBlock, summarizeDataset, validateDataset } from "@synvista/core";
import {
  DEMO_SCENES,
  createInvalidUpdateProbe,
  createNextRevisionDataset,
  getDemoSceneById,
} from "../demo/src/scenes.ts";
import { formatCoreDetailReport } from "../demo/src/details.ts";

describe("T12 demo scenes and core-resolved detail formatting", () => {
  test("all required demo scenes (reference, synthetic, empty, block-only) validate and prepare cleanly", () => {
    const ids = DEMO_SCENES.map((s) => s.id);
    expect(ids).toContain("reference-reverse");
    expect(ids).toContain("reference-scores");
    expect(ids).toContain("reference-unknown");
    expect(ids).toContain("synthetic-mixed");
    expect(ids).toContain("empty-no-blocks");
    expect(ids).toContain("block-only");

    for (const scene of DEMO_SCENES) {
      const validated = validateDataset(scene.dataset);
      expect(validated.ok, `Scene ${scene.id} failed validation`).toBe(true);
      const prepared = prepareDataset(scene.dataset);
      expect(prepared.ok, `Scene ${scene.id} failed preparation`).toBe(true);
    }
  });

  test("synthetic-mixed scene covers full-length, data-extent, unavailable-extent, and all three orientations", () => {
    const scene = getDemoSceneById("synthetic-mixed");
    expect(scene).toBeDefined();
    const prepared = prepareDataset(scene!.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    const bases = new Set([...summary.query, ...summary.subject].map((s) => s.extentBasis));
    expect(bases.has("full-length")).toBe(true);
    expect(bases.has("data-extent")).toBe(true);
    expect(bases.has("unavailable")).toBe(true);
    expect(summary.orientationCounts.forward).toBeGreaterThanOrEqual(1);
    expect(summary.orientationCounts.reverse).toBeGreaterThanOrEqual(1);
    expect(summary.orientationCounts.unknown).toBeGreaterThanOrEqual(1);
    expect(summary.counts.blocks).toBeGreaterThanOrEqual(3);
  });

  test("createNextRevisionDataset produces a new valid immutable revision with distinct fingerprint without mutating source", () => {
    const scene = getDemoSceneById("reference-reverse")!;
    const originalCopy = structuredClone(scene.dataset);
    const p1 = prepareDataset(scene.dataset);
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const rev2 = createNextRevisionDataset(scene.dataset, 2);
    expect(scene.dataset).toEqual(originalCopy);
    expect(rev2.datasetId).toBe(scene.dataset.datasetId);
    expect(rev2.revision).not.toBe(scene.dataset.revision);

    const p2 = prepareDataset(rev2);
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.value.fingerprint).not.toBe(p1.value.fingerprint);
    expect(rev2.blocks.map((b) => b.id)).toEqual(scene.dataset.blocks.map((b) => b.id));
  });

  test("createInvalidUpdateProbe provides an invalid update payload for diagnostic verification", () => {
    const probe = createInvalidUpdateProbe();
    expect(probe.options?.colors?.forwardFill).toBe("not-a-hex-color");
    expect(probe.options?.visibleBlockIds).toEqual(["__nonexistent_demo_block__"]);
  });

  test("formatCoreDetailReport uses core summarizeDataset and selectBlock without reimplementing joins", () => {
    const scene = getDemoSceneById("reference-reverse")!;
    const prepared = prepareDataset(scene.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const blockId = scene.dataset.blocks[0]!.id;
    const expectedCoreBlock = selectBlock(prepared.value, blockId);
    expect(expectedCoreBlock.ok).toBe(true);
    if (!expectedCoreBlock.ok) return;

    const report = formatCoreDetailReport(prepared.value, blockId);
    expect(report).toContain("zero-based half-open [start, end)");
    expect(report).toContain("data-extent [0, 295)");
    expect(report).toContain("data-extent [0, 585)");
    expect(report).toContain(blockId);
    expect(report).toContain(`Orientation: ${expectedCoreBlock.value.block.orientation}`);
    expect(report).toContain(`Membership coverage: ${expectedCoreBlock.value.membershipCoverage}`);
    expect(report).toContain(`Declared pairs: ${expectedCoreBlock.value.pairs.length}`);
    expect(report).toContain(
      `Supporting observations: ${expectedCoreBlock.value.observations.length}`,
    );

    const syntheticPrep = prepareDataset(getDemoSceneById("synthetic-mixed")!.dataset);
    expect(syntheticPrep.ok).toBe(true);
    if (!syntheticPrep.ok) return;
    const synthReport = formatCoreDetailReport(syntheticPrep.value, null);
    expect(synthReport).toContain("full-length");
    expect(synthReport).toContain("data-extent");
    expect(synthReport).toContain("unavailable extent");
    expect(synthReport).toContain("No block selected");
  });
});
