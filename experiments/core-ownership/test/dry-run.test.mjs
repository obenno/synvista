import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { candidates } from "../consumers/corpus.mjs";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";
import { verifySession } from "../consumers/replay.mjs";
import { tiny, broad, unwrap } from "./fixtures.mjs";

test("untimed replay rejects reference substitution, corrupt snapshots, geometry, and revision deltas", () => {
  // Faults injected at the harness's public core-adapter seam, never private state.
  const data = tiny();
  const options = candidates.find((c) => c.id === "TS-store-optimized").options;
  assert.throws(
    () =>
      verifySession(
        { ...core, prepareDataset: (input) => core.prepareDataset(input) },
        data,
        [broad],
        "Short",
        options,
      ),
    /replay ownership/,
  );
  assert.throws(
    () =>
      verifySession(
        {
          ...core,
          exportSnapshot: (p) => {
            const snapshot = unwrap(core.exportSnapshot(p));
            return { ok: true, value: { ...snapshot, revision: "stale" } };
          },
        },
        data,
        [broad],
        "Short",
        options,
      ),
    /replay prepared snapshot.revision/,
  );
  assert.throws(
    () =>
      verifySession(
        {
          ...core,
          layoutParallel: (p, o) => {
            const g = unwrap(core.layoutParallel(p, o));
            return {
              ok: true,
              value: { ...g, ribbons: g.ribbons.map((r) => ({ ...r, order: r.order + 1e-12 })) },
            };
          },
        },
        data,
        [broad],
        "Short",
        options,
      ),
    /ribbons.0.order/,
  );
  assert.throws(
    () =>
      verifySession(
        {
          ...core,
          prepareDataset: (input, config) =>
            core.prepareDataset(
              input.revision === "session-1" ? { ...input, provenance: data.provenance } : input,
              config,
            ),
        },
        data,
        [broad],
        "Revisions10",
        options,
      ),
    /replay prepared snapshot.provenance/,
  );
});

test("session dry runs complete all consumers with bounded sinks and explicit revision lifetimes", async () => {
  const { runSession } = await import("../consumers/sessions.mjs");
  const data = generateDataset({ features: 200, seed: 11 }),
    requests = generateRequests(data);
  for (const name of [
    "Short",
    "Interactive100",
    "Reuse1000",
    "Revisions10",
    "Revisions10-retained",
  ]) {
    const receipt = runSession(core, data, requests, name, {}, () => 0);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.finalMeasurement, false);
    assert.equal(receipt.livePreparedAtEnd, 0);
    assert.equal(receipt.liveSelectionsAtEnd, 0);
    assert.ok(receipt.maximumSinkEntries <= 1);
    assert.ok(receipt.completedOutputs > 0);
    assert.equal(receipt.sinkLiveAtTimerEnd, true);
    if (name === "Interactive100") assert.equal(receipt.actions, 100);
    if (name === "Reuse1000") assert.equal(receipt.actions, 1000);
    if (name.startsWith("Revisions10")) {
      assert.equal(receipt.revisions, 10);
      assert.equal(receipt.actions, 200);
      assert.deepEqual(receipt.actionsByConsumer, [100, 100]);
    }
  }
});

test(
  "dry-run CLI attributes samples and complete session replay to the actual manifest configuration",
  { timeout: 180000 },
  async (t) => {
    const cwd = fileURLToPath(new URL("../", import.meta.url));
    await mkdir(join(cwd, ".local"), { recursive: true });
    const dir = await mkdtemp(join(cwd, ".local/dry-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const result = spawnSync(process.execPath, ["scripts/dry-run.mjs", join(dir, "run"), "200"], {
      cwd,
      encoding: "utf8",
      timeout: 170000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const receipt = JSON.parse(await readFile(join(dir, "run/receipt.json"), "utf8"));
    assert.equal(receipt.measurements.length, 6);
    for (const m of receipt.measurements) {
      const manifest = candidates.find((c) => c.id === m.candidate);
      assert.deepEqual(m.configuration, manifest);
      assert.equal(
        m.configurationSha256,
        createHash("sha256").update(JSON.stringify(manifest)).digest("hex"),
      );
      assert.equal(m.counts.features, 200);
      assert.equal(
        m.verification.inventory.canonicalOwner,
        manifest.options.ownership === "compact" ? "compact-token-store" : "rows",
      );
      assert.equal(
        m.verification.inventory.construction,
        manifest.options.construction ?? "descriptor",
      );
      assert.equal(m.verification.requests, 120);
      assert.deepEqual(
        m.taskSamples.map((s) => s.id),
        ["V", "lookup-cold", "lookup-warm", "detail", "snapshot"],
      );
      for (const sample of m.taskSamples) {
        assert.equal(sample.configurationSha256, m.configurationSha256);
        assert.equal(sample.outputVerified, true);
        assert.equal(sample.hashingOutsideTimer, true);
      }
      assert.equal(m.verification.sessions.length, 5);
      for (const replay of m.verification.sessions) {
        const timed = m.sessions.find((s) => s.name === replay.name);
        assert.equal(replay.actions, timed.actions);
        assert.equal(replay.completedOutputs, timed.completedOutputs);
        assert.equal(replay.preparations.length, timed.revisions);
        assert.equal(replay.timed, false);
        assert.match(replay.completeOutputSha256, /^[a-f0-9]{64}$/);
        if (replay.name.startsWith("Revisions10")) {
          assert.equal(new Set(replay.preparations.map((p) => p.fingerprint)).size, 10);
          assert.deepEqual(
            replay.preparations.map((p) => p.revision),
            ["r1", ...Array.from({ length: 9 }, (_, i) => `session-${i + 1}`)],
          );
        }
        if (replay.name.endsWith("retained")) assert.ok(replay.retainedSelectionsVerified > 0);
      }
    }
    for (const profile of ["balanced", "evidence-heavy"]) {
      const rows = receipt.measurements.filter((m) => m.profile === profile);
      assert.equal(new Set(rows.map((m) => m.verification.completeOutputSha256)).size, 1);
      for (let i = 0; i < 5; i++)
        assert.equal(
          new Set(rows.map((m) => m.verification.sessions[i].completeOutputSha256)).size,
          1,
        );
    }
    assert.equal(receipt.memoryEvidence.candidate, "TS-reference");
  },
);
