import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { layoutParallel, prepareDataset, summarizeDataset, validateDataset } from "@synvista/core";
import {
  SCENARIO_CATALOG,
  buildDotCloud,
  buildInteractionTrace,
  buildPanZoomTrajectory,
  buildSyntheticDataset,
  buildWorkloadBundle,
  computeDatasetSha256,
  createRng,
  getScenarioSpec,
  loadCompactReferenceDataset,
  loadFullReferenceDataset,
} from "../src/workloads.js";

describe("workloads: deterministic RNG, synthetic catalog, and @synvista/core compliance", () => {
  it("produces deterministic sequences from createRng and deterministic SHA-256 across repeated builds", () => {
    const r1 = createRng(12345);
    const r2 = createRng(12345);
    for (let i = 0; i < 20; i++) {
      assert.equal(r1(), r2());
    }

    const spec = getScenarioSpec("main-1000");
    const dsA = buildSyntheticDataset(spec);
    const dsB = buildSyntheticDataset(spec);
    assert.equal(computeDatasetSha256(dsA), computeDatasetSha256(dsB));
  });

  it("builds main-1000 with exact S4 counts (1000 ribbons: 400 fwd, 400 rev, 200 unk, 10 seqs/role) and valid probes", () => {
    const bundle = buildWorkloadBundle("main-1000");
    assert.equal(bundle.geometry.status, "ready");
    assert.equal(bundle.geometry.ribbons.length, 1000);

    const summary = summarizeDataset(bundle.prepared);
    assert.equal(summary.counts.blocks, 1000);
    assert.equal(summary.orientationCounts.forward, 400);
    assert.equal(summary.orientationCounts.reverse, 400);
    assert.equal(summary.orientationCounts.unknown, 200);
    assert.equal(summary.query.length, 10);
    assert.equal(summary.subject.length, 10);

    const probeKinds = new Set(bundle.probes.map((p) => p.kind));
    assert.ok(probeKinds.has("interior"), "main-1000 must have interior probe");
    assert.ok(probeKinds.has("overlap"), "main-1000 must have overlap probe");
    assert.ok(probeKinds.has("boundary-2px"), "main-1000 must have boundary-2px probe");
    assert.ok(probeKinds.has("miss"), "main-1000 must have miss probe");
    assert.ok(probeKinds.has("occluded-list-only"), "main-1000 must have occluded-list-only probe");
  });

  it("validates every synthetic scenario in SCENARIO_CATALOG through validateDataset, prepareDataset, and layoutParallel", () => {
    const syntheticSpecs = SCENARIO_CATALOG.filter((s) => s.kind === "synthetic");
    const expectedIds = [
      "main-1000",
      "main-1000-adversarial",
      "synth-100-cross0",
      "synth-100-cross50",
      "synth-100-cross100",
      "synth-1000-cross0",
      "synth-1000-cross50",
      "synth-1000-cross100",
      "synth-10000-cross0",
      "synth-10000-cross50",
      "synth-10000-cross100",
      "edge-cases",
      "empty-dataset",
      "block-only-dataset",
      "payload-1x",
      "payload-10x",
    ];
    for (const id of expectedIds) {
      assert.ok(
        syntheticSpecs.some((s) => s.id === id),
        `missing synthetic scenario ${id}`,
      );
    }

    for (const spec of syntheticSpecs) {
      const ds = buildSyntheticDataset(spec);
      const val = validateDataset(ds);
      assert.equal(
        val.ok,
        true,
        `${spec.id} failed validateDataset: ${JSON.stringify(val.diagnostics)}`,
      );
      const prep = prepareDataset(ds);
      assert.equal(prep.ok, true, `${spec.id} failed prepareDataset`);
      const layout = layoutParallel(prep.value, { width: spec.width, height: spec.height });
      assert.equal(layout.ok, true, `${spec.id} failed layoutParallel`);
      assert.equal(layout.value.status, "ready", `${spec.id} layout status`);
      assert.equal(layout.value.ribbons.length, spec.ribbonCount, `${spec.id} ribbonCount`);

      if (spec.id === "empty-dataset") {
        assert.equal(layout.value.emptyLabel, "No blocks");
        assert.equal(ds.blocks.length, 0);
      }
      if (spec.id === "block-only-dataset") {
        assert.equal(ds.features.length, 0);
        assert.equal(ds.anchorPairs.length, 0);
        assert.equal(ds.observations.length, 0);
        assert.ok(ds.blocks.length > 0);
      }
      if (spec.id === "edge-cases") {
        const hasHuge = ds.blocks.some((b) => b.query.start >= 2 ** 40);
        const hasSubpixel = layout.value.ribbons.some((r) => r.subpixel);
        const hasReverse = layout.value.ribbons.some((r) => r.orientation === "reverse");
        const hasUnknown = layout.value.ribbons.some((r) => r.orientation === "unknown");
        assert.ok(hasHuge, "edge-cases must include >= 2**40 genomic offset");
        assert.ok(hasSubpixel, "edge-cases must include subpixel ribbon");
        assert.ok(hasReverse, "edge-cases must include reverse ribbon");
        assert.ok(hasUnknown, "edge-cases must include unknown ribbon");
      }
    }
  });

  it("gives payload-1x and payload-10x identical ribbon/track geometry with 10x feature/observation collections", () => {
    const ds1 = buildSyntheticDataset(getScenarioSpec("payload-1x"));
    const ds10 = buildSyntheticDataset(getScenarioSpec("payload-10x"));

    assert.equal(ds10.features.length, ds1.features.length * 10);
    assert.equal(ds10.observations.length, ds1.observations.length * 10);

    const p1 = prepareDataset(ds1);
    const p10 = prepareDataset(ds10);
    assert.equal(p1.ok, true);
    assert.equal(p10.ok, true);

    const g1 = layoutParallel(p1.value, { width: 800, height: 400 });
    const g10 = layoutParallel(p10.value, { width: 800, height: 400 });
    assert.equal(g1.ok, true);
    assert.equal(g10.ok, true);

    assert.equal(g1.value.scale, g10.value.scale);
    assert.equal(g1.value.effectiveGap, g10.value.effectiveGap);
    assert.deepEqual(g1.value.tracks, g10.value.tracks);
    assert.deepEqual(g1.value.ribbons, g10.value.ribbons);
  });

  it("loads committed compact reference datasets and validates them with @synvista/core", async () => {
    const compactPath = path.resolve(
      process.cwd(),
      "../../fixtures/canonical/compact/datasets.json",
    );
    const compactIds = [
      "ref-compact-eligible-reverse-unequal",
      "ref-compact-scores-overlap",
      "ref-compact-scope-mapping",
      "ref-compact-block-only",
      "ref-compact-empty-anchors",
    ];
    for (const id of compactIds) {
      const ds = await loadCompactReferenceDataset(id, compactPath);
      const prep = prepareDataset(ds);
      assert.equal(prep.ok, true, `${id} failed prepareDataset`);
      const layout = layoutParallel(prep.value, { width: 800, height: 400 });
      assert.equal(layout.ok, true, `${id} failed layoutParallel`);
    }

    // Verify full reference loader with a local converted JSON file (both filtered & unfiltered keys)
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "synvista-t08-full-"));
    try {
      const sample = buildSyntheticDataset(getScenarioSpec("block-only-dataset"));
      const filePath = path.join(tmpDir, "full.json");
      await fs.writeFile(
        filePath,
        JSON.stringify({ referenceFiltered: sample, unfiltered: sample }),
        "utf8",
      );
      const loadedFiltered = await loadFullReferenceDataset("ref-full-filtered", filePath);
      const loadedUnfiltered = await loadFullReferenceDataset("ref-full-unfiltered", filePath);
      assert.equal(loadedFiltered.datasetId, sample.datasetId);
      assert.equal(loadedUnfiltered.blocks.length, sample.blocks.length);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("generates seeded interaction traces meeting S4 counts (>=200 hover, >=100 per selection modality, no-ops, alternating charts)", () => {
    const bundle0 = buildWorkloadBundle("synth-100-cross50");
    const bundle1 = buildWorkloadBundle("synth-100-cross50");
    const trace = buildInteractionTrace(
      bundle0.geometry,
      bundle1.geometry,
      bundle0.probes,
      bundle1.probes,
      99,
    );

    const counts = new Map<string, number>();
    let chart0Count = 0;
    let chart1Count = 0;
    for (const step of trace) {
      counts.set(step.kind, (counts.get(step.kind) ?? 0) + 1);
      if (step.chartIndex === 0) chart0Count++;
      else chart1Count++;
    }

    assert.ok((counts.get("hover") ?? 0) >= 200, `hover=${counts.get("hover")}`);
    assert.ok(
      (counts.get("select-pointer") ?? 0) >= 100,
      `pointer=${counts.get("select-pointer")}`,
    );
    assert.ok(
      (counts.get("select-keyboard") ?? 0) >= 100,
      `keyboard=${counts.get("select-keyboard")}`,
    );
    assert.equal(counts.get("select-api"), 110, `api=${counts.get("select-api")}`);
    assert.equal(counts.get("clear"), 2, `clear=${counts.get("clear")}`);
    assert.equal(counts.get("noop-clear"), 2, `noop-clear=${counts.get("noop-clear")}`);
    assert.ok((counts.get("noop-select") ?? 0) >= 4);
    assert.ok((counts.get("noop-update") ?? 0) >= 2);
    assert.ok(chart0Count > 100 && chart1Count > 100, "must exercise both chart 0 and chart 1");

    // Diagnostic sub-minimum mode for fast quick-lane verification
    const quickTrace = buildInteractionTrace(
      bundle0.geometry,
      bundle1.geometry,
      bundle0.probes,
      bundle1.probes,
      99,
      {
        hoverCount: 20,
        pointerSelectCount: 10,
        keyboardSelectCount: 10,
        apiSelectCount: 10,
        allowDiagnosticSubMinimum: true,
      },
    );
    const quickCounts = new Map<string, number>();
    for (const step of quickTrace) {
      quickCounts.set(step.kind, (quickCounts.get(step.kind) ?? 0) + 1);
    }
    assert.equal(quickCounts.get("hover"), 20);
    assert.equal(quickCounts.get("select-pointer"), 10);
    assert.equal(quickCounts.get("select-keyboard"), 10);
    // Exact apiSelectCount (10) — no extra no-op select-api steps polluting apiSamples!
    assert.equal(quickCounts.get("select-api"), 10);
    assert.equal(quickCounts.get("clear"), 2);
    assert.equal(quickCounts.get("noop-clear"), 2);
  });

  it("builds deterministic exploratory dot clouds and pan/zoom trajectories", () => {
    const dotsA = buildDotCloud(100_000, 7);
    const dotsB = buildDotCloud(100_000, 7);
    assert.equal(dotsA.count, 100_000);
    assert.equal(dotsA.x.length, 100_000);
    assert.equal(dotsA.y.length, 100_000);
    assert.equal(dotsA.category.length, 100_000);
    assert.equal(dotsA.x[0], dotsB.x[0]);
    assert.equal(dotsA.y[99_999], dotsB.y[99_999]);

    const traj = buildPanZoomTrajectory(60, 11);
    assert.equal(traj.length, 60);
    assert.equal(traj[0]!.frameIndex, 0);
    assert.ok(traj.every((f) => Number.isFinite(f.tx) && Number.isFinite(f.ty) && f.scale > 0));
  });
});
