import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { tiny } from "../../core-ownership/test/fixtures.mjs";
import { decodeWire, encodeJson } from "../dist/src/wire.js";

const load = async () => {
  const api = await import("../dist/src/index.js");
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  return api.createCore(bytes);
};

const loadInstrumented = async () => {
  const api = await import("../dist/src/index.js");
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  return api.createCoreWithStats(bytes);
};

const unwrap = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};

test("Rust owns full validation and exact canonical fingerprinting", async () => {
  const core = await load();
  const canonical = {
    schemaVersion: "0.1.0",
    datasetId: "example",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "nq", sequenceIds: ["chr1"] },
      subject: { assemblyId: "as", annotationSetId: "ns", sequenceIds: ["chr1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "chr1", length: null },
      { assemblyId: "as", id: "chr1", length: null },
    ],
    annotationSets: [
      { id: "nq", assemblyId: "aq", version: null },
      { id: "ns", assemblyId: "as", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "manual",
        kind: "manual",
        label: "Hand supplied",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: {
      sourceIds: ["manual"],
      transformations: [
        {
          name: "x",
          version: null,
          inputSourceIds: [],
          options: {
            10: "ten",
            2: "two",
            lone: "\ud800",
            z: -0,
            reserved: { __synvistaNumber: "-0" },
            "𐀀": "𐀀",
            "": "é",
          },
          description: "unicode",
        },
      ],
    },
  };
  const expectedFingerprintInput = structuredClone(canonical);
  delete expectedFingerprintInput.provenance.transformations[0].options.reserved;
  const expected = unwrap(core.prepareDataset(expectedFingerprintInput));
  assert.equal(
    expected.fingerprint,
    "6e93886cce9931049ceffc22820202d3fdc8f123ad87dc93fb52c2b20bdcaa6e",
  );
  core.disposePrepared(expected);
  const prepared = unwrap(core.prepareDataset(canonical));
  assert.equal(/^[0-9a-f]{64}$/.test(prepared.fingerprint), true);
  const snapshot = unwrap(core.exportSnapshot(prepared));
  assert.equal(snapshot.provenance.transformations[0].options.lone, "\ud800");
  assert.equal(Object.is(snapshot.provenance.transformations[0].options.z, -0), true);
  assert.deepEqual(snapshot.provenance.transformations[0].options.reserved, {
    __synvistaNumber: "-0",
  });
  assert.equal(Object.isFrozen(snapshot.provenance.transformations[0].options), true);
  assert.equal(core.disposePrepared(prepared).ok, true);
});

test("shared ingress subtrees remain one Rust-owned DAG without changing public snapshots", async () => {
  const { core, memoryStats } = await loadInstrumented();
  const baselineInput = tiny();
  baselineInput.provenance.transformations[0].options = {
    first: { nested: [null, true, { 10: "ten", 2: "two" }] },
    second: { nested: [null, true, { 10: "ten", 2: "two" }] },
  };
  const baselinePrepared = unwrap(core.prepareDataset(baselineInput));
  const baseline = unwrap(memoryStats());
  core.disposePrepared(baselinePrepared);

  const input = tiny();
  const shared = { nested: [null, true, { 10: "ten", 2: "two" }] };
  input.provenance.transformations[0].options = { first: shared, second: shared };
  const prepared = unwrap(core.prepareDataset(input));
  const retained = unwrap(memoryStats());
  assert.equal(retained.liveCanonicalSharedContainerNodes > 0, true);
  assert.equal(retained.liveCanonicalReusedContainerReferences > 0, true);
  assert.equal(
    retained.liveCanonicalContainerReferences > retained.liveCanonicalUniqueContainerNodes,
    true,
  );
  assert.equal(
    retained.liveCanonicalUniqueContainerNodes < baseline.liveCanonicalUniqueContainerNodes,
    true,
  );
  assert.equal(retained.liveCanonicalWireBytes < baseline.liveCanonicalWireBytes, true);
  const snapshot = unwrap(core.exportSnapshot(prepared));
  assert.deepEqual(snapshot.provenance.transformations[0].options.first, shared);
  assert.deepEqual(snapshot.provenance.transformations[0].options.second, shared);
  assert.notStrictEqual(
    snapshot.provenance.transformations[0].options.first,
    snapshot.provenance.transformations[0].options.second,
  );
  assert.equal(Object.isFrozen(snapshot.provenance.transformations[0].options.first), true);
  core.disposePrepared(prepared);
  assert.equal(unwrap(memoryStats()).liveCanonicalUniqueContainerNodes, 0);
  assert.equal(unwrap(memoryStats()).liveCanonicalReusedContainerReferences, 0);
});

test("safe ingress never invokes accessors and Rust reports semantic diagnostics", async () => {
  const core = await load();
  let calls = 0;
  const getter = tiny();
  Object.defineProperty(getter.features[0], "label", {
    enumerable: true,
    get() {
      calls++;
      return "hidden";
    },
  });
  assert.equal(core.validateDataset(getter).ok, false);
  assert.equal(calls, 0);

  const invalid = tiny();
  invalid.features[0].start = 14;
  invalid.anchorPairs.push({ ...invalid.anchorPairs[0], id: "duplicate-endpoints" });
  invalid.memberships[0].observationIds = ["missing"];
  assert.deepEqual(
    core
      .validateDataset(invalid)
      .diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path]),
    [
      ["invalid-interval", ["features", 0, "end"]],
      ["duplicate-pair", ["anchorPairs", 3]],
      ["unresolved-reference", ["memberships", 0, "observationIds", 0]],
    ],
  );
});

test("safe ingress detects descriptor mutation between inspection and encoding", async () => {
  const core = await load();
  const input = tiny();
  const original = Object.getOwnPropertyDescriptor;
  let featuresReads = 0;
  Object.getOwnPropertyDescriptor = (object, key) => {
    const descriptor = original(object, key);
    if (object === input && key === "features" && ++featuresReads === 2) {
      Object.defineProperty(input, "features", {
        get() {
          return descriptor.value;
        },
        enumerable: true,
        configurable: true,
      });
    }
    return descriptor;
  };
  try {
    const result = core.validateDataset(input);
    assert.equal(result.ok, false);
    assert.equal(result.diagnostics[0].code, "invalid-shape");
    assert.match(result.diagnostics[0].message, /changed during lossless encoding/);
  } finally {
    Object.getOwnPropertyDescriptor = original;
  }
});

test("qualification preparation rejects revisions above 200,000 total features before Rust allocation", async () => {
  const core = await load();
  const input = tiny();
  input.features = new Array(200_001);
  const result = core.prepareDataset(input);
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "resource-limit");
  assert.match(result.diagnostics[0].message, /200000 total canonical features/);
});

test("Rust preparation accepts only the selected row-optimized storage configuration", async () => {
  const core = await load();
  const selected = core.prepareDataset(tiny(), {
    construction: "dense",
    ownership: "rows",
    stores: {
      coordinates: "typed",
      indexes: "typed",
      adjacency: "typed",
      selections: "typed",
    },
  });
  assert.equal(selected.ok, true);
  core.disposePrepared(selected.value);

  for (const options of [
    { construction: "descriptor" },
    { ownership: "compact" },
    { stores: { coordinates: "ordinary" } },
    { detail: { coordinates: "rows", keys: "serialized" } },
  ]) {
    const result = core.prepareDataset(tiny(), options);
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.equal(
      result.diagnostics.some((diagnostic) => diagnostic.code === "invalid-options"),
      true,
    );
  }
});

test("Rust enforces the complete S1 semantic namespaces in deterministic phase order", async () => {
  const core = await load();
  const unsupported = tiny();
  unsupported.schemaVersion = "0.2.0";
  assert.deepEqual(core.validateDataset(unsupported).diagnostics[0], {
    code: "unsupported-schema",
    severity: "error",
    path: ["schemaVersion"],
    message: "Only schemaVersion 0.1.0 is supported.",
  });

  const cases = [
    [
      "comparison",
      (d) => {
        d.assemblies.push({ id: "other", accession: null });
        d.annotationSets[0].assemblyId = "other";
      },
      "role-mismatch",
    ],
    [
      "features",
      (d) => {
        d.assemblies.push({ id: "other", accession: null });
        d.sequences.push({ assemblyId: "other", id: "chr", length: null });
        d.features[0].sequence.assemblyId = "other";
      },
      "role-mismatch",
    ],
    [
      "features",
      (d) => {
        d.sequences.push({ assemblyId: "a", id: "other", length: null });
        d.features[0].sequence.sequenceId = "other";
      },
      "role-mismatch",
    ],
    ["blocks", (d) => (d.blocks[0].sourceIds = ["absent"]), "unresolved-reference"],
    [
      "blocks",
      (d) => {
        d.sequences.push({ assemblyId: "a", id: "other", length: null });
        d.blocks[0].subject.sequence.sequenceId = "other";
      },
      "role-mismatch",
    ],
    ["anchorPairs", (d) => (d.anchorPairs[0].query.annotationSetId = "s"), "role-mismatch"],
    [
      "observations",
      (d) => (d.observations[0].sourceGroup.sourceId = "lift"),
      "invalid-membership",
    ],
    ["provenance", (d) => (d.provenance.sourceIds = ["absent"]), "unresolved-reference"],
    [
      "provenance",
      (d) => (d.provenance.transformations[0].inputSourceIds = ["absent"]),
      "unresolved-reference",
    ],
    ["sourceMappings", (d) => (d.sourceMappings[0].blockIds = ["absent"]), "unresolved-reference"],
    [
      "sourceMappings",
      (d) => (d.sourceMappings[0].basis.observationIds = ["absent"]),
      "unresolved-reference",
    ],
    ["memberships", (d) => (d.blocks[0].membershipCoverage = "unavailable"), "invalid-membership"],
    [
      "memberships",
      (d) => (d.memberships[0].observationIds = ["alternative"]),
      "invalid-membership",
    ],
    ["features", (d) => (d.sequences[0].length = 5), "out-of-bounds"],
  ];
  for (const [collection, mutate, code] of cases) {
    const input = tiny();
    mutate(input);
    const result = core.validateDataset(input);
    assert.equal(result.ok, false, `${collection} unexpectedly passed`);
    assert.equal(
      result.diagnostics.some(
        (diagnostic) => diagnostic.code === code && diagnostic.path[0] === collection,
      ),
      true,
      JSON.stringify(result),
    );
  }
});

test("Rust fingerprints use ECMAScript Number string formatting across notation boundaries", async () => {
  const core = await load();
  const input = tiny();
  input.provenance.transformations[0].options = {
    integer: 1,
    fixedHigh: 1e20,
    exponentialHigh: 1e21,
    fixedLow: 1e-6,
    exponentialLow: 1e-7,
    roundedInteger: 1000000000000000100,
    smallest: 5e-324,
    negativeZero: -0,
  };
  const prepared = unwrap(core.prepareDataset(input));
  assert.equal(
    prepared.fingerprint,
    "07a2299380a1f646811a504918a69ecb67f76a4bc1032c09a33ba662fb5c3d36",
  );
  core.disposePrepared(prepared);
});

test("Rust region requests enforce safe-integer and known-length bounds", async () => {
  const core = await load();
  const input = tiny();
  input.sequences[0].length = 50;
  const prepared = unwrap(core.prepareDataset(input));
  const unsafe = core.selectRegions(prepared, {
    query: {
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 0,
      end: Number.MAX_SAFE_INTEGER + 1,
    },
    subject: {
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 20,
      end: 40,
    },
  });
  assert.equal(unsafe.ok, false);
  assert.equal(unsafe.diagnostics[0].code, "invalid-shape");

  const beyondLength = core.selectRegions(prepared, {
    query: {
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 0,
      end: 51,
    },
    subject: {
      sequence: { assemblyId: "a", sequenceId: "chr" },
      start: 20,
      end: 40,
    },
  });
  assert.equal(beyondLength.ok, false);
  assert.deepEqual(beyondLength.diagnostics[0], {
    code: "out-of-bounds",
    severity: "error",
    path: ["query", "end"],
    message: "Region exceeds known length.",
  });
  core.disposePrepared(prepared);
});

test("Rust public operation inputs use the generated structural authority before semantics", async () => {
  const core = await load();
  const prepared = unwrap(core.prepareDataset(tiny()));
  const cases = [
    [
      () => core.lookupFeature(prepared, { annotationSetId: "", featureId: "a" }),
      ["annotationSetId"],
      "String does not satisfy its constraints.",
    ],
    [
      () =>
        core.lookupFeature(prepared, {
          annotationSetId: "q",
          featureId: "a",
          nested: true,
        }),
      ["nested"],
      "Unknown field.",
    ],
    [
      () =>
        core.selectRegions(prepared, {
          query: { start: 0, end: 10 },
          subject: {
            sequence: { assemblyId: "a", sequenceId: "chr" },
            start: 20,
            end: 40,
          },
        }),
      ["query", "sequence"],
      "Required field is absent.",
    ],
    [
      () =>
        core.selectRegions(prepared, {
          query: {
            sequence: { assemblyId: "a", sequenceId: "chr", nested: true },
            start: 0,
            end: 10,
          },
          subject: {
            sequence: { assemblyId: "a", sequenceId: "chr" },
            start: 20,
            end: 40,
          },
        }),
      ["query", "sequence", "nested"],
      "Unknown field.",
    ],
    [
      () =>
        core.layoutParallel(prepared, {
          width: 100,
          height: 100,
          gap: "12",
        }),
      ["gap"],
      "Unexpected value type.",
    ],
    [
      () =>
        core.layoutParallel(prepared, {
          width: 100,
          height: 100,
          visibleBlockIds: [""],
        }),
      ["visibleBlockIds"],
      "Value does not match an allowed shape.",
    ],
  ];
  for (const [operation, path, message] of cases) {
    const result = operation();
    assert.equal(result.ok, false);
    assert.deepEqual(result.diagnostics[0], {
      code: "invalid-shape",
      severity: "error",
      path,
      message,
    });
  }
  core.disposePrepared(prepared);
});

test("selected TypeScript, Wasm and native release reject public inputs identically", async (context) => {
  const selected = await import("../../core-ownership/dist/index.js");
  const { createNativeCore } = await import("./support/native-core.mjs");
  const native = await createNativeCore();
  const wasm = await load();
  const options = {
    construction: "dense",
    ownership: "rows",
    stores: {
      coordinates: "typed",
      indexes: "typed",
      adjacency: "typed",
      selections: "typed",
    },
  };
  const selectedPrepared = unwrap(selected.prepareDataset(tiny(), options));
  const wasmPrepared = unwrap(wasm.prepareDataset(tiny(), options));
  const nativePrepared = unwrap(native.core.prepareDataset(tiny(), options));
  context.after(() => {
    selected.disposePrepared(selectedPrepared);
    wasm.disposePrepared(wasmPrepared);
    native.core.disposePrepared(nativePrepared);
    native.close();
  });

  const cases = [
    ["lookupFeature", { annotationSetId: "", featureId: "a" }],
    ["lookupFeature", { annotationSetId: "q", featureId: "a", nested: true }],
    [
      "selectRegions",
      {
        query: { start: 0, end: 10 },
        subject: {
          sequence: { assemblyId: "a", sequenceId: "chr" },
          start: 20,
          end: 40,
        },
      },
    ],
    [
      "selectRegions",
      {
        query: {
          sequence: { assemblyId: "a", sequenceId: "chr", nested: true },
          start: 0,
          end: 10,
        },
        subject: {
          sequence: { assemblyId: "a", sequenceId: "chr" },
          start: 20,
          end: 40,
        },
      },
    ],
    ["selectRegions", { ["\udfff"]: true }],
    ["layoutParallel", { width: 100, height: 100, gap: "12" }],
    ["layoutParallel", { width: 100, height: 100, visibleBlockIds: [""] }],
  ];

  for (const [operation, argument] of cases) {
    const expected = selected[operation](selectedPrepared, argument);
    const wasmResult = wasm[operation](wasmPrepared, argument);
    const nativeResult = native.core[operation](nativePrepared, argument);
    assert.equal(expected.ok, false, `${operation} selected TypeScript unexpectedly passed`);
    assert.deepEqual(wasmResult, expected, `${operation} Wasm diagnostics diverged`);
    assert.deepEqual(nativeResult, expected, `${operation} native diagnostics diverged`);
  }
});

test("all Rust response paths preserve lone UTF-16 surrogates", async () => {
  const core = await load();
  const invalid = tiny();
  invalid.features[0].unexpected = "\ud800";
  const failure = core.validateDataset(invalid);
  assert.equal(failure.ok, false);
  assert.equal(failure.diagnostics[0].path.at(-1), "unexpected");

  const invalidOption = core.prepareDataset(tiny(), { ["\ud800"]: true });
  assert.equal(invalidOption.ok, false);
  assert.equal(invalidOption.diagnostics[0].path[0], "\ud800");

  const preparedTiny = unwrap(core.prepareDataset(tiny()));
  const invalidRequest = core.selectRegions(preparedTiny, {
    ["\udfff"]: true,
  });
  assert.equal(invalidRequest.ok, false);
  assert.equal(
    invalidRequest.diagnostics.some((diagnostic) => diagnostic.path[0] === "\udfff"),
    true,
  );
  core.disposePrepared(preparedTiny);

  const input = tiny();
  input.datasetId = "dataset-\ud800";
  input.revision = "revision-\udfff";
  const prepared = unwrap(core.prepareDataset(input));
  assert.equal(prepared.datasetId, "dataset-\ud800");
  assert.equal(prepared.revision, "revision-\udfff");
  core.disposePrepared(prepared);
});

test("direct Wasm admission enforces feature caps and rejects malformed wire without trapping", async () => {
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const { alloc, commit_staged, dealloc, execute, memory, release_response, stage } =
    instance.exports;
  const call = (operation, input) => {
    const pointer = alloc(input.byteLength);
    new Uint8Array(memory.buffer, pointer, input.byteLength).set(input);
    let stagedHandle;
    try {
      stagedHandle = stage(pointer, input.byteLength);
    } finally {
      dealloc(pointer, input.byteLength);
    }
    assert.notEqual(stagedHandle, 0);
    let packed;
    packed = execute(operation, stagedHandle);
    const outputPointer = Number(packed >> 32n);
    const outputLength = Number(packed & 0xffff_ffffn);
    const output = new Uint8Array(outputLength);
    output.set(new Uint8Array(memory.buffer, outputPointer, outputLength));
    assert.equal(release_response(outputPointer, outputLength), 1);
    assert.equal(commit_staged(stagedHandle), 1);
    return decodeWire(output);
  };

  for (const malformed of [
    Uint8Array.of(255),
    Uint8Array.of(7, 0, 0, 0, 0),
    Uint8Array.of(0, 0),
    Uint8Array.of(5, 255, 255, 255, 255),
  ]) {
    const result = call(0, malformed);
    assert.equal(result.ok, false);
    assert.equal(["invalid-shape", "resource-limit"].includes(result.diagnostics[0].code), true);
  }

  const oversized = tiny();
  oversized.features = new Array(200_001).fill(oversized.features[0]);
  const encoded = encodeJson({ input: oversized, options: {} });
  assert.equal(encoded.diagnostics.length, 0);
  const result = call(1, encoded.bytes);
  assert.equal(result.ok, false);
  assert.equal(result.diagnostics[0].code, "resource-limit");
  assert.match(result.diagnostics[0].message, /200000 total canonical features/);

  const aliasedOversized = tiny();
  const sharedOversizedFeatures = new Array(200_001).fill(aliasedOversized.features[0]);
  const aliasedInput = {
    alias: sharedOversizedFeatures,
    ...aliasedOversized,
    features: sharedOversizedFeatures,
  };
  const aliasedEncoded = encodeJson({ input: aliasedInput, options: {} });
  assert.equal(aliasedEncoded.diagnostics.length, 0);
  const aliasedResult = call(1, aliasedEncoded.bytes);
  assert.equal(aliasedResult.ok, false);
  assert.equal(aliasedResult.diagnostics[0].code, "resource-limit");
  assert.match(aliasedResult.diagnostics[0].message, /200000 total canonical features/);

  const repeatedCollection = new Array(4_000_001).fill(null);
  const repeatedTotal = encodeJson({
    assemblies: repeatedCollection,
    sequences: repeatedCollection,
    annotationSets: repeatedCollection,
    observations: repeatedCollection,
  });
  assert.equal(repeatedTotal.bytes, undefined);
  assert.equal(repeatedTotal.diagnostics[0].code, "resource-limit");
  assert.match(repeatedTotal.diagnostics[0].message, /Canonical collection\/total record limit/);

  const diamondDataset = tiny();
  let diamond = [0];
  for (let level = 0; level < 32; level++) diamond = [diamond, diamond];
  diamondDataset.provenance.transformations[0].options = { diamond };
  const diamondEncoded = encodeJson(diamondDataset);
  assert.equal(diamondEncoded.diagnostics.length, 0);
  const diamondValidate = call(0, diamondEncoded.bytes);
  assert.equal(diamondValidate.ok, false);
  assert.equal(diamondValidate.diagnostics[0].code, "resource-limit");
  const diamondPrepare = call(1, encodeJson({ input: diamondDataset, options: {} }).bytes);
  assert.equal(diamondPrepare.ok, false);
  assert.equal(diamondPrepare.diagnostics[0].code, "resource-limit");
});

test("direct handles are generation checked after slot reuse", async () => {
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const {
    alloc,
    commit_staged,
    dealloc,
    discard_staged,
    execute,
    memory,
    release_response,
    stage,
  } = instance.exports;
  const call = (operation, value) => {
    const encoded = encodeJson(value);
    assert.equal(encoded.diagnostics.length, 0);
    const pointer = alloc(encoded.bytes.byteLength);
    new Uint8Array(memory.buffer, pointer, encoded.bytes.byteLength).set(encoded.bytes);
    let stagedHandle;
    try {
      stagedHandle = stage(pointer, encoded.bytes.byteLength);
    } finally {
      dealloc(pointer, encoded.bytes.byteLength);
    }
    assert.notEqual(stagedHandle, 0);
    let packed;
    packed = execute(operation, stagedHandle);
    const outputPointer = Number(packed >> 32n);
    const outputLength = Number(packed & 0xffff_ffffn);
    const output = new Uint8Array(outputLength);
    output.set(new Uint8Array(memory.buffer, outputPointer, outputLength));
    assert.equal(release_response(outputPointer, outputLength), 1);
    assert.equal(commit_staged(stagedHandle), 1);
    return decodeWire(output);
  };

  const first = call(1, { input: tiny(), options: {} });
  assert.equal(first.ok, true);
  assert.equal(call(3, first.value.handle).ok, true);
  const second = call(1, { input: tiny(), options: {} });
  assert.equal(second.ok, true);
  assert.notEqual(second.value.handle, first.value.handle);
  assert.equal(call(2, first.value.handle).diagnostics[0].code, "invalid-prepared");
  assert.equal(call(2, second.value.handle).ok, true);

  const replay = encodeJson(second.value.handle);
  const pointer = alloc(replay.bytes.byteLength);
  new Uint8Array(memory.buffer, pointer, replay.bytes.byteLength).set(replay.bytes);
  const stagedHandle = stage(pointer, replay.bytes.byteLength);
  dealloc(pointer, replay.bytes.byteLength);
  const packed = execute(2, stagedHandle);
  assert.notEqual(packed, 0n);
  const replayPacked = execute(2, stagedHandle);
  assert.notEqual(replayPacked, 0n);
  const replayPointer = Number(replayPacked >> 32n);
  const replayLength = Number(replayPacked & 0xffff_ffffn);
  const replayOutput = new Uint8Array(replayLength);
  replayOutput.set(new Uint8Array(memory.buffer, replayPointer, replayLength));
  const replayResult = decodeWire(replayOutput);
  assert.equal(replayResult.ok, false);
  assert.match(replayResult.diagnostics[0].message, /already executed/);
  assert.equal(release_response(replayPointer, replayLength), 1);
  const outputPointer = Number(packed >> 32n);
  const outputLength = Number(packed & 0xffff_ffffn);
  assert.equal(commit_staged(stagedHandle), 0);
  assert.equal(discard_staged(stagedHandle), 1);
  assert.equal(release_response(outputPointer, outputLength), 0);
  assert.equal(discard_staged(stagedHandle), 0);
});
