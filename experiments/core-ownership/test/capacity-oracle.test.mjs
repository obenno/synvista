import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as core from "../dist/index.js";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";
import { fixedSeeds } from "../consumers/benchmark-input.mjs";
import {
  verifyRetained,
  verifyCapacityGeometry,
  verifyCapacitySummaryCounts,
} from "../consumers/capacity-oracle.mjs";
import { jsonIdentity, independentFingerprint } from "../scripts/json-identity.mjs";
import { oracleRegions } from "./oracle.mjs";
import { unwrap } from "./fixtures.mjs";

const input = generateDataset({ features: 200, profile: "evidence-heavy" });
const request = generateRequests(input)[3];
const freeze = (v) => {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
};
for (const [name, mutate] of [
  [
    "revision",
    (r) => {
      r.revision = "later";
    },
  ],
  [
    "evidence raw score",
    (r) => {
      r.observations[0].scores[0].raw = "altered";
    },
  ],
  [
    "source group metadata",
    (r) => {
      r.observations[0].sourceGroup.groupId = "invented";
    },
  ],
  [
    "evidence order",
    (r) => {
      r.observations.reverse();
    },
  ],
  [
    "feature order",
    (r) => {
      r.queryFeatures.reverse();
    },
  ],
  [
    "pair endpoint",
    (r) => {
      r.pairs[0].subject.annotationSetId = "q";
    },
  ],
  [
    "mode",
    (r) => {
      r.queryMode = "overlap";
    },
  ],
])
  test(`retained oracle rejects same-count corruption: ${name}`, () => {
    const r = structuredClone(oracleRegions(input, request));
    mutate(r);
    assert.throws(() => verifyRetained(freeze(r), input, request), /retained/);
  });

test("retained complete result survives prepared and selection disposal against original input", () => {
  const p = unwrap(core.prepareDataset(input));
  const s = unwrap(core.selectRegionHandle(p, request));
  unwrap(core.disposePrepared(p));
  const r = unwrap(core.materializeSelection(s));
  assert.equal(verifyRetained(r, input, request).fullEquality, true);
  unwrap(core.disposeSelection(s));
  assert.equal(verifyRetained(r, input, request).deeplyFrozen, true);
});
test("equal but mutable retained content fails the immutability gate", () => {
  assert.throws(
    () => verifyRetained(structuredClone(oracleRegions(input, request)), input, request),
    /immutable/,
  );
});
test("independent fingerprint preserves sorted numeric keys, surrogate escapes and negative-zero rules", () => {
  const data = structuredClone(input);
  data.provenance.transformations[0].options = JSON.parse(
    '{"10":"ten","2":"two","z":0,"lone":"\\ud800","😀":"é"}',
  );
  data.provenance.transformations[0].options.z = -0;
  const p = unwrap(core.prepareDataset(data));
  assert.equal(independentFingerprint(data), p.fingerprint);
  data.provenance.transformations[0].options["2"] = "changed";
  assert.notEqual(independentFingerprint(data), p.fingerprint);
  core.disposePrepared(p);
});
const viewport = { width: 1024, height: 400 },
  ids = input.blocks.map((b) => b.id);
function scene() {
  const p = unwrap(core.prepareDataset(input));
  const r = unwrap(core.layoutParallel(p, { ...viewport, visibleBlockIds: ids }));
  core.disposePrepared(p);
  return r;
}
for (const [name, mutate] of [
  [
    "coordinate",
    (r) => {
      r.ribbons[0].commands[1][2] += 0.01;
    },
  ],
  [
    "command topology",
    (r) => {
      r.ribbons[0].commands[0][0] = "L";
    },
  ],
  [
    "opacity",
    (r) => {
      r.ribbons[0].opacity = 0.5;
    },
  ],
  [
    "fill rule",
    (r) => {
      r.ribbons[0].fillRule = "evenodd";
    },
  ],
  [
    "unknown style",
    (r) => {
      r.ribbons[2].dashed = false;
    },
  ],
  [
    "orientation",
    (r) => {
      r.ribbons[1].orientation = "forward";
    },
  ],
  [
    "order",
    (r) => {
      r.ribbons.reverse();
    },
  ],
  [
    "domain",
    (r) => {
      r.tracks[0].domain.end--;
    },
  ],
  [
    "identity",
    (r) => {
      r.tracks[0].sequence.assemblyId = "wrong";
    },
  ],
  [
    "scale",
    (r) => {
      r.scale *= 1.000001;
    },
  ],
])
  test(`full geometry oracle rejects same-count corruption: ${name}`, () => {
    const r = structuredClone(scene());
    mutate(r);
    assert.throws(() => verifyCapacityGeometry(r, input, viewport, ids), /geometry|scale/);
  });
test("geometry permits contract pixel rounding but checks complete DTO", () => {
  const r = structuredClone(scene());
  r.ribbons[0].commands[1][2] += 1e-10;
  assert.equal(verifyCapacityGeometry(r, input, viewport, ids).commands, 20);
});
test("summary and every count result are independently checked", () => {
  const p = unwrap(core.prepareDataset(input)),
    requests = generateRequests(input);
  const summary = unwrap(core.summarizeDataset(p)),
    counts = requests.map((r) => unwrap(core.countRegions(p, r)));
  assert.equal(verifyCapacitySummaryCounts(summary, counts, input, requests).countRequests, 120);
  counts[119] = { ...counts[119], observations: counts[119].observations + 1 };
  assert.throws(() => verifyCapacitySummaryCounts(summary, counts, input, requests), /counts 119/);
  core.disposePrepared(p);
});
test("bounded JSON identity preserves full canonical JSON byte identity", () => {
  const s = JSON.stringify(input);
  assert.deepEqual(jsonIdentity(input), {
    sha256: createHash("sha256").update(s).digest("hex"),
    bytes: Buffer.byteLength(s),
  });
});
test("fixed seeds reproduce and materially vary feature coordinates, not only labels", () => {
  const realized = [];
  for (const seed of fixedSeeds) {
    const d = generateDataset({ features: 200, seed });
    assert.deepEqual(d, generateDataset({ features: 200, seed }));
    realized.push(JSON.stringify(d.features.map((f) => [f.start, f.end])));
  }
  assert.equal(new Set(realized).size, 5);
  for (const seed of [0, 12, NaN, 11.1, 4294967307])
    assert.throws(() => generateDataset({ features: 200, seed }), /fixed seed/);
});
for (const [features, profile, seed, error] of [
  [200, "balanced", 11, /required/],
  [10000, "other", 11, /profile/],
  [10000, "balanced", 12, /fixed seed/],
  [200001, "balanced", 11, /200000/],
]) {
  test(`capacity worker rejects unsupported input before generation: ${features}/${profile}/${seed}`, () => {
    const r = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("../scripts/qualify-capacity.mjs", import.meta.url)),
        "--worker",
        String(features),
        profile,
        "TS-reference",
        String(seed),
      ],
      { encoding: "utf8" },
    );
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, error);
    assert.equal(r.stdout, "");
  });
}
