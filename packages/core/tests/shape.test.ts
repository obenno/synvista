import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { validateDataset } from "../src/index.js";
import { emptyDataset, evidenceDataset } from "./datasets.js";

test.each([
  [
    "symbol key",
    (o: Record<string | symbol, unknown>) => {
      o[Symbol("lost")] = 1;
    },
  ],
  [
    "undefined",
    (o: Record<string | symbol, unknown>) => {
      o.lost = undefined;
    },
  ],
  [
    "function",
    (o: Record<string | symbol, unknown>) => {
      o.lost = () => 1;
    },
  ],
  [
    "bigint",
    (o: Record<string | symbol, unknown>) => {
      o.lost = 1n;
    },
  ],
  [
    "date",
    (o: Record<string | symbol, unknown>) => {
      o.lost = new Date(0);
    },
  ],
  [
    "map",
    (o: Record<string | symbol, unknown>) => {
      o.lost = new Map();
    },
  ],
  [
    "nonfinite",
    (o: Record<string | symbol, unknown>) => {
      o.lost = Infinity;
    },
  ],
  [
    "cycle",
    (o: Record<string | symbol, unknown>) => {
      o.lost = o;
    },
  ],
  [
    "hidden",
    (o: Record<string | symbol, unknown>) => {
      Object.defineProperty(o, "lost", { value: 1 });
    },
  ],
  [
    "custom prototype",
    (o: Record<string | symbol, unknown>) => {
      Object.setPrototypeOf(o, { inherited: 1 });
    },
  ],
  [
    "sparse",
    (o: Record<string | symbol, unknown>) => {
      o.lost = new Array(2);
    },
  ],
  [
    "array property",
    (o: Record<string | symbol, unknown>) => {
      o.lost = Object.assign([1], { extra: 2 });
    },
  ],
])("non-JSON %s returns a diagnostic without silent loss", (_name, mutate) => {
  const input = emptyDataset();
  const options = {};
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options,
    description: "x",
  });
  mutate(options);
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics[0]).toMatchObject({ code: "invalid-shape", severity: "error" });
  expect(result.diagnostics[0]!.path.slice(0, 4)).toEqual([
    "provenance",
    "transformations",
    0,
    "options",
  ]);
});

test.each([-1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
  "invalid coordinate %s is rejected, not rounded",
  (start) => {
    const input = evidenceDataset();
    input.features[0]!.start = start;
    const result = validateDataset(input);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ path: ["features", 0, "start"] }),
    );
  },
);

test("null is explicit, omission is not repaired and IDs/labels are not normalized", () => {
  const input = emptyDataset();
  input.datasetId = "  Case|𐀀  ";
  input.assemblies[0]!.label = "";
  const good = validateDataset(input);
  if (!good.ok) throw new Error("valid dataset rejected");
  expect(good.value.datasetId).toBe("  Case|𐀀  ");
  expect(Object.hasOwn(good.value.assemblies[1]!, "label")).toBe(false);
  expect(
    validateDataset({ ...input, assemblies: [{ ...input.assemblies[0]!, label: undefined }] }),
  ).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: ["assemblies", 0, "label"] }],
  });
  Reflect.deleteProperty(input.assemblies[0]!, "accession");
  expect(validateDataset(input).ok).toBe(false);
});

test("JSON extension keys including __proto__ are retained, detached and frozen", () => {
  const input = emptyDataset();
  const options = JSON.parse(
    '{"__proto__":{"nested":[1,{"x":2}]},"constructor":"data","prototype":null}',
  );
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options,
    description: "x",
  });
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid JSON extension rejected");
  const actual = result.value.provenance.transformations[0]!.options;
  expect<unknown>(actual).toEqual(options);
  expect(Object.hasOwn(actual, "__proto__")).toBe(true);
  expect(Object.getPrototypeOf(actual)).toBe(Object.prototype);
  const nested = actual["__proto__"];
  if (nested === null || typeof nested !== "object") throw new Error("JSON key lost");
  expect(() => Object.assign(nested, { nested: [] })).toThrow(TypeError);
  options["__proto__"].nested[1].x = 20;
  expect<unknown>(actual["__proto__"]).toEqual({ nested: [1, { x: 2 }] });
});

test("a dataset parsed in another realm retains ordinary rows and nested JSON options", () => {
  const input = evidenceDataset();
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options: { items: [1, { constructor: "data", nested: [true, null] }] },
    description: "foreign JSON",
  });
  const foreign: unknown = runInNewContext("JSON.parse(json)", { json: JSON.stringify(input) });
  const result = validateDataset(foreign);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  expect(result.value).toEqual(input);
  expect(result.value).not.toBe(foreign);
  expect(Object.isFrozen(result.value.provenance.transformations[0]!.options.items)).toBe(true);
});

test.each([
  ["custom record", "new (class Object { x = 1 })()", []],
  ["array subclass", "new (class extends Array {})(1, 2)", []],
  ["sparse array", "[, 1]", []],
  ["cyclic record", "const row = {}; row.self = row; row", ["self"]],
] as const)("a foreign %s is still invalid JSON input", (_kind, expression, path) => {
  const input = emptyDataset();
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options: { value: runInNewContext(expression) },
    description: "foreign non-JSON value",
  });
  expect(validateDataset(input)).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code: "invalid-shape",
        path: ["provenance", "transformations", 0, "options", "value", ...path],
      },
    ],
  });
});

test("checking a foreign prototype and own properties never reads caller getters", () => {
  let calls = 0;
  const hit = () => ++calls;
  const withCustomPrototype: unknown = runInNewContext(
    "Object.create(Object.defineProperty(Object.create(null), 'constructor', { get: hit }))",
    { hit },
  );
  const withAccessor: unknown = runInNewContext("({ get datasetId() { return hit() } })", { hit });
  expect(validateDataset(withCustomPrototype)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: [] }],
  });
  expect(validateDataset(withAccessor)).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalid-shape", path: ["datasetId"] }],
  });
  expect(calls).toBe(0);
});

test.each([0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])(
  "known length/ordinal %s is not a positive safe integer",
  (value) => {
    const input = emptyDataset();
    input.sequences[0]!.length = value;
    input.sourceGroups.push({ sourceId: "manual", id: "g", rawHeader: null, ordinal: value });
    const result = validateDataset(input);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ path: ["sequences", 0, "length"] }),
    );
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ path: ["sourceGroups", 0, "ordinal"] }),
    );
  },
);

test("deep finite JSON options validate and detach without a benchmark depth limit", () => {
  const input = emptyDataset();
  const depth = 12_000;
  let options = { nested: {} };
  for (let i = 1; i < depth; i++) options = { nested: options };
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options,
    description: "deep",
  });
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid JSON rejected");
  let copy = result.value.provenance.transformations[0]!.options;
  for (let i = 0; i < depth; i++) copy = copy.nested as typeof copy;
  expect(copy).toEqual({});
  expect(Object.isFrozen(copy)).toBe(true);
});

test.each(["score", "metric"])("nonfinite %s values fail at their precise field", (kind) => {
  const input = evidenceDataset();
  if (kind === "score") input.observations[0]!.scores[0]!.numericValue = Infinity;
  else input.blocks[0]!.metrics.push({ name: "m", value: NaN, description: "m", sourceIds: [] });
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({
      code: "invalid-shape",
      path:
        kind === "score"
          ? ["observations", 0, "scores", 0, "numericValue"]
          : ["blocks", 0, "metrics", 0, "value"],
    }),
  );
});

test.each(["incomplete", "g", "0".repeat(63), "0".repeat(65)])(
  "invalid source hash %s fails without reading a source file",
  (sha256) => {
    const input = emptyDataset();
    input.sources[0]!.sha256 = sha256;
    const result = validateDataset(input);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "invalid-shape", path: ["sources", 0, "sha256"] }),
    );
  },
);

test("SHA-256 hex case and explicit null metadata are preserved, not normalized", () => {
  const input = emptyDataset();
  input.sources[0]!.sha256 = "ABCDEF".repeat(10) + "1234";
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid hex rejected");
  expect(result.value.sources[0]!.sha256).toBe(input.sources[0]!.sha256);
});

test.each(["observations", "blocks", "memberships", "sourceMappings", "provenance"] as const)(
  "required %s evidence fields cannot be omitted or emptied",
  (kind) => {
    const input = evidenceDataset();
    if (kind === "observations") Reflect.deleteProperty(input.observations[0]!, "sourceGroup");
    else if (kind === "blocks") input.blocks[0]!.sourceIds = [];
    else if (kind === "memberships") input.memberships[0]!.observationIds = [];
    else if (kind === "sourceMappings")
      input.sourceMappings.push({
        id: "m",
        sourceGroup: { sourceId: "manual", groupId: "g" },
        blockIds: [],
        basis: { kind: "explicit", observationIds: [], description: "manual" },
      });
    else input.provenance.sourceIds = [];
    expect(validateDataset(input).ok).toBe(false);
  },
);

test("JSON aliases are detached, null-prototype objects accepted and input is not frozen", () => {
  const input = emptyDataset();
  const shared = { v: [1] };
  const options = Object.assign(Object.create(null), { first: shared, second: shared });
  input.provenance.transformations.push({
    name: "x",
    version: null,
    inputSourceIds: [],
    options,
    description: "x",
  });
  const result = validateDataset(input);
  if (!result.ok) throw new Error("valid JSON tree rejected");
  expect(Object.isFrozen(shared)).toBe(false);
  shared.v.push(2);
  expect<unknown>(result.value.provenance.transformations[0]!.options).toEqual({
    first: { v: [1] },
    second: { v: [1] },
  });
});

test("uninspectable proxies return diagnostics instead of escaping exceptions", () => {
  const input = new Proxy(
    {},
    {
      getPrototypeOf() {
        throw new Error("cannot inspect");
      },
    },
  );
  const result = validateDataset(input);
  expect(result.ok).toBe(false);
  expect(result.diagnostics[0]).toMatchObject({ code: "invalid-shape", path: [] });
});

test("diagnostic order depends on array position and key code units, not object insertion order", () => {
  const input = emptyDataset();
  const row = input.assemblies[0]!;
  const a = validateDataset({ ...input, assemblies: [{ ...row, "𐀀": 1n, "\uE000": 2n }] });
  const b = validateDataset({ ...input, assemblies: [{ ...row, "\uE000": 2n, "𐀀": 1n }] });
  expect(a.diagnostics).toEqual(b.diagnostics);
  expect(a.diagnostics.map(({ path }) => path)).toEqual([
    ["assemblies", 0, "𐀀"],
    ["assemblies", 0, "\uE000"],
  ]);
});

test("an invalid JSON value shared by two keys is diagnosed consistently", () => {
  const input = emptyDataset();
  const invalid = { member: 1n };
  const transformation = { name: "x", version: null, inputSourceIds: [], description: "aliases" };
  const withOptions = (options: unknown) => ({
    ...input,
    provenance: { ...input.provenance, transformations: [{ ...transformation, options }] },
  });
  const a = validateDataset(withOptions({ first: invalid, second: invalid }));
  const b = validateDataset(withOptions({ second: invalid, first: invalid }));
  expect(a.diagnostics).toEqual(b.diagnostics);
  expect(a.diagnostics.map(({ path }) => path.slice(-2))).toEqual([
    ["first", "member"],
    ["second", "member"],
  ]);
});
