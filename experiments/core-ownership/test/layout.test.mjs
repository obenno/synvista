import assert from "node:assert/strict";
import test from "node:test";
import { tiny, unwrap } from "./fixtures.mjs";

test("finite underflowing viewports return a resource result instead of collapsed zero-scale geometry", async () => {
  const c = await import("../dist/index.js"),
    p = unwrap(c.prepareDataset(tiny()));
  const result = c.layoutParallel(p, {
    width: Number.MIN_VALUE,
    height: 200,
    horizontalPadding: 0,
  });
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "resource-limit");
  assert.equal(c.layoutParallel(p, { width: 232, height: 200 }).ok, true);
});

test("S3 layout returns literal shared-scale reverse paths and unknown envelopes", async () => {
  const c = await import("../dist/index.js");
  const p = unwrap(c.prepareDataset(tiny()));
  const g = unwrap(c.layoutParallel(p, { width: 232, height: 200 }));
  assert.equal(g.status, "ready");
  assert.equal(g.scale, 10);
  assert.equal(g.effectiveGap, 12);
  assert.deepEqual(
    g.tracks.map((t) => [t.side, t.x, t.width, t.y, t.height]),
    [
      ["query", 16, 140, 32, 12],
      ["subject", 16, 200, 156, 12],
    ],
  );
  const literal = [
    ["M", 16, 44],
    ["C", 16, 94.4, 116, 105.6, 116, 156],
    ["L", 16, 156],
    ["C", 16, 105.6, 116, 94.4, 116, 44],
    ["Z"],
  ];
  for (let i = 0; i < literal.length; i++) {
    assert.equal(g.ribbons[0].commands[i][0], literal[i][0]);
    assert.equal(g.ribbons[0].commands[i].length, literal[i].length);
    for (let j = 1; j < literal[i].length; j++)
      assert.ok(
        Math.abs(g.ribbons[0].commands[i][j] - literal[i][j]) <=
          1e-9 + 1e-12 * Math.abs(literal[i][j]),
      );
  }
  assert.equal(g.ribbons[1].orientation, "unknown");
  assert.equal(g.ribbons[1].dashed, true);
  assert.equal(g.ribbons[1].label, "orientation unknown");
  assert.equal(c.layoutParallel(p, { width: -1, height: 200 }).ok, false);
  assert.equal(unwrap(c.layoutParallel(p, { width: 0, height: 0 })).status, "suspended");
  assert.equal(
    unwrap(c.layoutParallel(p, { width: 232, height: 200, visibleBlockIds: [] })).ribbons.length,
    0,
  );
  assert.equal(
    c.layoutParallel(p, { width: 232, height: 200, visibleBlockIds: ["b", "b"] }).ok,
    false,
  );
});

test("large local origins and domain totals above MAX_SAFE remain valid without coordinate narrowing", async () => {
  const c = await import("../dist/index.js"),
    data = tiny(),
    offset = 2 ** 40;
  for (const f of data.features) {
    f.start += offset;
    f.end += offset;
  }
  for (const b of data.blocks)
    for (const side of ["query", "subject"]) {
      b[side].start += offset;
      b[side].end += offset;
    }
  const p = unwrap(c.prepareDataset(data, { stores: { coordinates: "typed", indexes: "typed" } }));
  assert.equal(
    unwrap(c.layoutParallel(p, { width: 232, height: 200 })).ribbons[0].commands[0][1],
    16,
  );
  data.sequences[0].length = Number.MAX_SAFE_INTEGER;
  data.sequences.push({ assemblyId: "a", id: "huge", length: Number.MAX_SAFE_INTEGER });
  data.comparison.query.sequenceIds.push("huge");
  data.comparison.subject.sequenceIds.push("huge");
  const g = unwrap(
    c.layoutParallel(unwrap(c.prepareDataset(data)), { width: 232, height: 200, gap: 1000 }),
  );
  assert.equal(g.status, "ready");
  assert.equal(g.effectiveGap, 100);
  assert.ok(g.scale > 0 && Number.isFinite(g.scale));
  assert.ok(Math.abs(g.tracks[1].x + g.tracks[1].width - 216) < 1e-9);
});

test("empty and block-only scenes retain honest domains, tracks and unknown orientation", async () => {
  const c = await import("../dist/index.js"),
    data = tiny();
  data.features = [];
  data.anchorPairs = [];
  data.observations = [];
  data.memberships = [];
  data.sourceMappings[0].basis.observationIds = [];
  for (const block of data.blocks) block.membershipCoverage = "unavailable";
  let p = unwrap(c.prepareDataset(data));
  const summary = unwrap(c.summarizeDataset(p));
  assert.equal(summary.query[0].observedExtent, null);
  assert.deepEqual(summary.query[0].dataExtent, { start: 0, end: 14 });
  assert.equal(unwrap(c.layoutParallel(p, { width: 232, height: 200 })).ribbons.length, 2);
  data.blocks = [];
  data.sourceMappings = [];
  p = unwrap(c.prepareDataset(data));
  assert.equal(
    unwrap(c.layoutParallel(p, { width: 232, height: 200 })).emptyLabel,
    "No available extents",
  );
  assert.equal(unwrap(c.summarizeDataset(p)).query[0].displayDomain, null);
});

test("independent G2 literal clamps gaps only when requested gap space consumes the row", async () => {
  const c = await import("../dist/index.js"),
    data = tiny();
  data.features = [];
  data.anchorPairs = [];
  data.observations = [];
  data.memberships = [];
  data.blocks = [];
  data.sourceMappings = [];
  data.sequences = ["chr", "two", "three"].map((id) => ({ assemblyId: "a", id, length: 10 }));
  data.comparison.query.sequenceIds = ["chr", "two", "three"];
  const p = unwrap(c.prepareDataset(data));
  const below = unwrap(c.layoutParallel(p, { width: 132, height: 200, gap: 49 }));
  assert.equal(below.effectiveGap, 49);
  assert.ok(Math.abs(below.scale - 1 / 15) < 1e-14);
  const threshold = unwrap(c.layoutParallel(p, { width: 132, height: 200, gap: 50 }));
  assert.equal(threshold.effectiveGap, 25);
  assert.ok(Math.abs(threshold.scale - 5 / 3) < 1e-14);
  assert.ok(Math.abs(threshold.tracks[1].x - 173 / 3) < 1e-9);
});
