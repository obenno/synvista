import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { prepareFixture } from "../dist/index.js";
import { validate, columns, queryArgs } from "../dist/input.js";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
const backends = ["typescript", wasm];
const value = (r) => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.value;
};
const prepare = (d, b) => value(prepareFixture(d, b));

test("Wasm import-free module and expected exports", () => {
  assert.deepEqual(WebAssembly.Module.imports(wasm), []);
  for (const name of ["memory", "qb_input", "qb_prepare", "qb_query", "qb_output", "qb_dispose"])
    assert(WebAssembly.Module.exports(wasm).some((x) => x.name === name));
});
test("randomized indexed results match independent oracle in both backends", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const d = fixture(400 + seed * 20, seed);
    const handles = backends.map((b) => prepare(d, b));
    for (const kind of ["sparse", "medium", "broad"])
      for (const r of requests(d, kind, 20, seed + 99)) {
        const expected = oracle(d, r);
        for (const h of handles) assert.deepEqual(value(h.selectRegions(r)), expected);
      }
    for (const h of handles) h.dispose();
  }
});
test("half-open boundaries, long enclosing intervals, max-safe offsets, UTF16 ties and scoped keys", () => {
  const d = fixture(0);
  d.sequences.forEach((s) => {
    s.length = null;
  });
  const max = Number.MAX_SAFE_INTEGER;
  for (const side of ["query", "subject"])
    for (const [i, id] of ["\ue000", "😀", "\ud800", "\udfff", "__proto__", "a\nb"].entries()) {
      d.features.push({
        annotationSetId: side,
        id,
        sequence: { assemblyId: side, sequenceId: "c0" },
        start: max - 100,
        end: max - 99,
        kind: "gene",
        strand: "unknown",
      });
    }
  d.features.push({
    annotationSetId: "query",
    id: "long",
    sequence: { assemblyId: "query", sequenceId: "c0" },
    start: 0,
    end: max,
    kind: "gene",
    strand: "unknown",
  });
  d.anchorPairs = [
    {
      id: "p",
      query: { annotationSetId: "query", featureId: "\ud800" },
      subject: { annotationSetId: "subject", featureId: "\udfff" },
    },
  ];
  Object.defineProperty(d.options, "__proto__", {
    enumerable: true,
    value: { constructor: "value", 10: "ten", 2: "two" },
  });
  for (const b of backends) {
    const h = prepare(d, b);
    for (const offset of [101, 100, 99])
      for (const mode of ["contained", "overlap"]) {
        const r = {
          query: {
            sequence: { assemblyId: "query", sequenceId: "c0" },
            start: max - offset,
            end: max - offset + 1,
          },
          subject: {
            sequence: { assemblyId: "subject", sequenceId: "c0" },
            start: max - offset,
            end: max - offset + 1,
          },
          queryMode: mode,
          subjectMode: mode,
        };
        assert.deepEqual(value(h.selectRegions(r)), oracle(d, r));
      }
    assert.equal(
      value(h.lookupFeature({ annotationSetId: "query", featureId: "\ud800" })).id,
      "\ud800",
    );
    h.dispose();
  }
});
test("same-annotation self comparison retains exact and swapped ordered pairs", () => {
  const d = fixture(40);
  d.comparison.subject = {
    ...d.comparison.query,
    sequenceIds: [...d.comparison.query.sequenceIds].reverse(),
  };
  d.anchorPairs = [
    {
      id: "self",
      query: { annotationSetId: "query", featureId: "f1" },
      subject: { annotationSetId: "query", featureId: "f1" },
    },
    {
      id: "forward",
      query: { annotationSetId: "query", featureId: "f1" },
      subject: { annotationSetId: "query", featureId: "f5" },
    },
    {
      id: "reverse",
      query: { annotationSetId: "query", featureId: "f5" },
      subject: { annotationSetId: "query", featureId: "f1" },
    },
  ];
  const r = {
    query: { sequence: { assemblyId: "query", sequenceId: "c1" }, start: 0, end: 10000 },
    subject: { sequence: { assemblyId: "query", sequenceId: "c1" }, start: 0, end: 10000 },
  };
  for (const b of backends) {
    const h = prepare(d, b);
    assert.deepEqual(value(h.selectRegions(r)), oracle(d, r));
    h.dispose();
  }
});
test("literal tiny fixture preserves unmatched features and pair order", () => {
  const d = fixture(0);
  for (const side of ["query", "subject"])
    for (const [id, start, end] of [
      ["match", 0, 10],
      ["touch", 10, 20],
      ["unmatched", 2, 3],
    ])
      d.features.push({
        annotationSetId: side,
        id,
        sequence: { assemblyId: side, sequenceId: "c0" },
        start,
        end,
        kind: "gene",
        strand: "unknown",
      });
  d.anchorPairs = [
    {
      id: "matched",
      query: { annotationSetId: "query", featureId: "match" },
      subject: { annotationSetId: "subject", featureId: "match" },
    },
    {
      id: "touching",
      query: { annotationSetId: "query", featureId: "touch" },
      subject: { annotationSetId: "subject", featureId: "touch" },
    },
  ];
  const r = {
    query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: 10 },
    subject: { sequence: { assemblyId: "subject", sequenceId: "c0" }, start: 0, end: 10 },
    queryMode: "overlap",
    subjectMode: "contained",
  };
  for (const b of backends) {
    const h = prepare(d, b);
    const out = value(h.selectRegions(r));
    assert.deepEqual(
      out.queryFeatures.map((f) => f.id),
      ["match", "unmatched"],
    );
    assert.deepEqual(
      out.subjectFeatures.map((f) => f.id),
      ["match", "unmatched"],
    );
    assert.deepEqual(
      out.anchorPairs.map((p) => p.id),
      ["matched"],
    );
    h.dispose();
  }
});
test("negative zero ties use ID order and different-annotation self comparison", () => {
  const d = fixture(0);
  d.comparison.subject.assemblyId = "query";
  d.annotationSets[1].assemblyId = "query";
  d.features = [
    {
      annotationSetId: "query",
      id: "z",
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start: -0,
      end: 1,
      kind: "gene",
      strand: "unknown",
    },
    {
      annotationSetId: "query",
      id: "a",
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start: 0,
      end: 1,
      kind: "gene",
      strand: "unknown",
    },
    {
      annotationSetId: "subject",
      id: "a",
      sequence: { assemblyId: "query", sequenceId: "c0" },
      start: 0,
      end: 1,
      kind: "gene",
      strand: "unknown",
    },
  ];
  const r = {
    query: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: 1 },
    subject: { sequence: { assemblyId: "query", sequenceId: "c0" }, start: 0, end: 1 },
  };
  for (const b of backends) {
    const h = prepare(d, b);
    const out = value(h.selectRegions(r));
    assert.deepEqual(
      out.queryFeatures.map((f) => f.id),
      ["a", "z"],
    );
    assert.equal(Object.is(out.queryFeatures[1].start, -0), true);
    assert.deepEqual(
      out.subjectFeatures.map((f) => f.id),
      ["a"],
    );
    h.dispose();
  }
});
test("diagnostic code/path identify missing required metadata and duplicate pair", () => {
  const missing = fixture(0);
  delete missing.sequences[0].length;
  const duplicate = fixture(20);
  duplicate.anchorPairs.push({ ...duplicate.anchorPairs[0], id: "another" });
  for (const b of backends) {
    assert.deepEqual(prepareFixture(missing, b), {
      ok: false,
      diagnostics: [
        {
          code: "invalid-shape",
          severity: "error",
          path: ["sequences", 0, "length"],
          message: "invalid-shape",
        },
      ],
    });
    assert.equal(prepareFixture(duplicate, b).diagnostics[0].code, "duplicate-pair");
  }
});
test("snapshot and result ownership; independent handles; permanent idempotent disposal", () => {
  for (const b of backends) {
    const d = fixture(100);
    const r = requests(d, "broad", 1)[0];
    const expected = oracle(d, r);
    const a = prepare(d, b);
    const other = prepare(d, b);
    d.features.splice(0);
    d.anchorPairs.splice(0);
    const result = value(a.selectRegions(r));
    assert.deepEqual(result, expected);
    assert.throws(() => result.queryFeatures.push({}));
    if (result.queryFeatures.length)
      assert.throws(() => {
        result.queryFeatures[0].id = "changed";
      });
    a.dispose();
    a.dispose();
    assert.equal(a.selectRegions(r).diagnostics[0].code, "disposed-instance");
    assert.deepEqual(value(other.selectRegions(r)), expected);
    other.dispose();
  }
});
const invalid = [
  [
    "unknown key",
    (d) => {
      d.extra = 1;
    },
  ],
  [
    "nested unknown",
    (d) => {
      d.features[0].extra = 1;
    },
  ],
  [
    "required nullable absent",
    (d) => {
      delete d.sequences[0].length;
    },
  ],
  [
    "optional nonnullable null",
    (d) => {
      d.features[0].label = null;
    },
  ],
  [
    "undefined",
    (d) => {
      d.features[0].label = undefined;
    },
  ],
  [
    "function",
    (d) => {
      d.options.bad = () => 1;
    },
  ],
  [
    "infinite",
    (d) => {
      d.options.bad = Infinity;
    },
  ],
  [
    "cycle",
    (d) => {
      d.options.self = d.options;
    },
  ],
  [
    "unsafe coordinate",
    (d) => {
      d.features[0].end = 2 ** 53;
    },
  ],
  [
    "fractional",
    (d) => {
      d.features[0].start = 0.5;
    },
  ],
  [
    "zero interval",
    (d) => {
      d.features[0].end = d.features[0].start;
    },
  ],
  [
    "known bound",
    (d) => {
      d.features[0].end = Number.MAX_SAFE_INTEGER;
    },
  ],
  [
    "duplicate id",
    (d) => {
      d.features.push({ ...d.features[0] });
    },
  ],
  [
    "missing reference",
    (d) => {
      d.anchorPairs[0].query.featureId = "missing";
    },
  ],
  [
    "duplicate ordered pair",
    (d) => {
      d.anchorPairs.push({ ...d.anchorPairs[0], id: "other" });
    },
  ],
  [
    "role mismatch",
    (d) => {
      d.comparison.query.assemblyId = "subject";
    },
  ],
  [
    "unsupported version",
    (d) => {
      d.schemaVersion = "future";
    },
  ],
  [
    "wrong profile",
    (d) => {
      d.fixtureProfile = "future";
    },
  ],
  [
    "array extra key",
    (d) => {
      d.features.extra = 1;
    },
  ],
];
for (const [name, mutate] of invalid)
  test(`structured rejection: ${name}`, () => {
    const d = fixture(20);
    mutate(d);
    const a = prepareFixture(d, "typescript");
    const b = prepareFixture(d, wasm);
    assert.equal(a.ok, false);
    assert.deepEqual(a, b);
    assert.equal(a.diagnostics[0].severity, "error");
  });
test("getters not invoked; excessive nesting reported as resource exhaustion", () => {
  const d = fixture(20);
  let called = 0;
  Object.defineProperty(d.features[0], "label", {
    enumerable: true,
    get() {
      called++;
      return "bad";
    },
  });
  for (const b of backends) assert.equal(prepareFixture(d, b).ok, false);
  assert.equal(called, 0);
  const nested = fixture(0);
  let p = nested.options;
  for (let i = 0; i < 70; i++) {
    p.next = {};
    p = p.next;
  }
  assert.equal(prepareFixture(nested, wasm).diagnostics[0].code, "resource-limit");
});
test("invalid query and missing lookup preserve usable state; empty data", () => {
  for (const b of backends) {
    const d = fixture(0);
    const h = prepare(d, b);
    const r = requests(d, "sparse", 1)[0];
    assert.deepEqual(value(h.selectRegions(r)), oracle(d, r));
    for (const bad of [
      { ...r, queryMode: "bad" },
      { ...r, query: { ...r.query, start: r.query.end } },
      { ...r, extra: 1 },
    ])
      assert.equal(h.selectRegions(bad).ok, false);
    assert.equal(h.lookupFeature({ annotationSetId: "query", featureId: "missing" }).ok, false);
    assert.deepEqual(value(h.selectRegions(r)), oracle(d, r));
    h.dispose();
  }
});
test("native Rust same bytes produce exactly the oracle-selected ordinals", () => {
  const d = fixture(800, 991);
  const c = validate(d);
  const data = columns(c);
  const reqs = ["sparse", "medium", "broad"].flatMap((k) => requests(d, k, 10));
  const dir = mkdtempSync("/data/tmp/opencode/synvista-native-parity-");
  try {
    writeFileSync(`${dir}/data.bin`, Buffer.from(data.buffer));
    writeFileSync(
      `${dir}/queries.bin`,
      Buffer.from(new Float64Array(reqs.flatMap((r) => queryArgs(c, r))).buffer),
    );
    const run = spawnSync(
      new URL("../target/release/native-bench", import.meta.url).pathname,
      [
        `${dir}/data.bin`,
        String(d.features.length),
        String(d.anchorPairs.length),
        String(c.groupCount),
        `${dir}/queries.bin`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).queryMs.length, reqs.length);
    const dump = spawnSync(
      new URL("../target/release/native-bench", import.meta.url).pathname,
      [
        `${dir}/data.bin`,
        String(d.features.length),
        String(d.anchorPairs.length),
        String(c.groupCount),
        `${dir}/queries.bin`,
        "--dump",
      ],
      { encoding: "utf8" },
    );
    assert.equal(dump.status, 0, dump.stderr);
    const expected = reqs.map((r) => {
      const out = oracle(d, r);
      return [
        out.queryFeatures.length,
        out.subjectFeatures.length,
        out.anchorPairs.length,
        ...out.queryFeatures.map((f) => d.features.indexOf(f)),
        ...out.subjectFeatures.map((f) => d.features.indexOf(f)),
        ...out.anchorPairs.map((p) => d.anchorPairs.indexOf(p)),
      ];
    });
    assert.deepEqual(JSON.parse(dump.stdout), expected);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
