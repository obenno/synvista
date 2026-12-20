import { spawnSync } from "node:child_process";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { format, resolveConfig } from "prettier";
import { z } from "zod";
import { authorities as canonical } from "../src/schema/dataset.ts";
import { dotplotAuthorities } from "../src/schema/dotplot.ts";
import { microAuthorities } from "../src/schema/micro.ts";
import { operationAuthorities } from "../src/schema/operations.ts";
import { resultAuthorities } from "../src/schema/results.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const [mode, ...extra] = process.argv.slice(2);
if (extra.length || !["--write", "--check"].includes(mode)) {
  console.error("Usage: node scripts/schema.mjs --check | --write (regeneration is explicit)");
  process.exit(1);
}
const require = createRequire(import.meta.url);
function assertInferredTypes() {
  const run = spawnSync(
    process.execPath,
    [
      resolve(dirname(require.resolve("typescript/package.json")), "bin/tsc"),
      "-p",
      resolve(root, "tsconfig.authoring.json"),
    ],
    { stdio: "inherit" },
  );
  if (run.error) throw run.error;
  if (run.status !== 0)
    throw new Error("Generated types do not compile against the authoring contract");
}
const authorities = {
  ...canonical,
  ...resultAuthorities,
  ...operationAuthorities,
  ...microAuthorities,
  ...dotplotAuthorities,
};
const runtimeNames = new Set([
  "SyntenyDataset",
  "FeatureRef",
  "RegionRequest",
  "BlockId",
  "OneBestHitRequest",
  "LayoutOptions",
  "CircularLayoutOptions",
  "DensityLayoutOptions",
  "MicroLayoutOptions",
  "DotplotLayoutOptions",
]);
const names = new Map(Object.entries(authorities).map(([name, value]) => [value, name]));
// These are the properties of the pinned Zod nodes we know how to translate.
// In particular, a pipe, exclusive union, default, coercion or custom parser
// must not pass merely because one view of its JSON Schema is representable.
const nodeFields = new Map([
  ["string", []],
  ["number", []],
  ["boolean", []],
  ["null", []],
  ["never", []],
  ["literal", ["values"]],
  ["enum", ["entries"]],
  ["object", ["shape", "catchall"]],
  ["array", ["element"]],
  ["record", ["keyType", "valueType"]],
  ["union", ["options"]],
  ["nullable", ["innerType"]],
  ["optional", ["innerType"]],
  ["lazy", ["getter", "_cachedInner"]],
]);

// Locked Zod checks can lack def.type and can disappear entirely during export.
// Admit only the check/parameter combinations implemented by our interpreter.
const defaultLengthWhen = z.minLength(0)._zod.def.when;
function guardCheck(check, type) {
  const def = check._zod.def;
  let supported = false;
  switch (def.check) {
    case "min_length":
      supported =
        (type === "array" || type === "string") &&
        Number.isSafeInteger(def.minimum) &&
        def.minimum >= 0;
      break;
    case "greater_than":
    case "less_than":
      supported = type === "number" && def.inclusive === true && Number.isFinite(def.value);
      break;
    case "number_format":
      supported = type === "number" && def.format === "safeint";
      break;
    case "string_format":
      supported =
        type === "string" &&
        def.format === "regex" &&
        def.pattern instanceof RegExp &&
        def.pattern.flags === "";
      break;
  }
  if (
    !supported ||
    (def.when !== undefined && !(def.check === "min_length" && def.when === defaultLengthWhen))
  )
    throw new Error(`Unrepresentable authority check: ${def.check} on ${type}`);
}
function guard(schema, seen = new Set()) {
  if (seen.has(schema)) return;
  seen.add(schema);
  const def = schema._zod.def;
  const fields = nodeFields.get(def.type);
  if (!fields || Object.keys(def).some((key) => !["type", "checks", ...fields].includes(key)))
    throw new Error(`Unrepresentable authority construct: ${def.type}`);
  for (const check of def.checks ?? []) guardCheck(check, def.type);
  switch (def.type) {
    case "object":
      if (def.catchall?._zod.def.type !== "never")
        throw new Error("Canonical objects must be strict");
      guard(def.catchall, seen);
      for (const field of Object.values(def.shape)) guard(field, seen);
      break;
    case "record":
      if (def.keyType._zod.def.type !== "string")
        throw new Error("Canonical JSON record keys must be strings");
      guard(def.keyType, seen);
      guard(def.valueType, seen);
      break;
    case "array":
      guard(def.element, seen);
      break;
    case "nullable":
    case "optional":
      guard(def.innerType, seen);
      break;
    case "union":
      for (const option of def.options) guard(option, seen);
      break;
    case "lazy":
      guard(def._cachedInner ?? def.getter(), seen);
      break;
  }
}

// Emit plain TS from Zod nodes. The generated agreement checks it against
// Zod input/output inference with JSON omission semantics.
function typeOf(schema, defining, ancestors = new Set()) {
  if (names.has(schema) && names.get(schema) !== defining) return names.get(schema);
  const def = schema._zod.def;
  if (ancestors.has(schema)) {
    if (names.has(schema)) return names.get(schema);
    throw new Error("Unnamed recursion must be made explicit in authority");
  }
  const next = new Set(ancestors).add(schema);
  const child = (s) => typeOf(s, undefined, next);
  switch (def.type) {
    case "string":
    case "number":
    case "boolean":
    case "null":
    case "never":
      return def.type;
    case "literal":
      return def.values.map((v) => JSON.stringify(v)).join(" | ");
    case "enum":
      return Object.values(def.entries)
        .map((v) => JSON.stringify(v))
        .join(" | ");
    case "optional":
      throw new Error("Optional authority nodes must be direct object fields");
    case "nullable":
      return `(${child(def.innerType)} | null)`;
    case "array":
      return `Array<${child(def.element)}>`;
    case "record":
      return `{ [key: string]: ${child(def.valueType)} }`;
    case "union":
      return `(${def.options.map(child).join(" | ")})`;
    case "lazy":
      return typeOf(def._cachedInner ?? def.getter(), defining, next);
    case "object":
      return `{ ${Object.entries(def.shape)
        .map(([key, value]) => {
          const field = value._zod.def;
          const optional = value._zod.optout === "optional";
          if (optional !== (field.type === "optional"))
            throw new Error(`Unrepresentable JSON omission for field: ${key}`);
          return `${JSON.stringify(key)}${optional ? "?" : ""}: ${child(optional ? field.innerType : value)}`;
        })
        .join("; ")} }`;
    default:
      throw new Error(`No precise type generator for ${def.type}`);
  }
}

const schemas = {};
const types = [];
const supportedKeywords = new Set([
  "$schema",
  "$defs",
  "$ref",
  "type",
  "const",
  "enum",
  "anyOf",
  "properties",
  "required",
  "additionalProperties",
  "propertyNames",
  "items",
  "minItems",
  "minimum",
  "maximum",
  "minLength",
  "pattern",
]);
function qualifyKeywords(schema, runtime = false) {
  for (const [key, value] of Object.entries(schema)) {
    if (!supportedKeywords.has(key))
      throw new Error(`Structural interpreter does not implement ${key}`);
    if (["properties", "$defs"].includes(key))
      for (const child of Object.values(value)) qualifyKeywords(child, runtime);
    else if (key === "anyOf") {
      const branchTypes = new Set();
      for (const child of value) {
        if (runtime) {
          const types = Array.isArray(child.type) ? child.type : [child.type];
          for (const branchType of types) {
            const primitive = branchType === "integer" ? "number" : branchType;
            if (!primitive || branchTypes.has(primitive))
              throw new Error("Runtime structural unions require disjoint JSON types");
            branchTypes.add(primitive);
          }
        }
        qualifyKeywords(child, runtime);
      }
    } else if (
      ["items", "additionalProperties", "propertyNames"].includes(key) &&
      value &&
      typeof value === "object"
    )
      qualifyKeywords(value, runtime);
    if (key === "propertyNames" && JSON.stringify(value) !== '{"type":"string"}')
      throw new Error("Constrained record keys need explicit runtime support");
    if (
      key === "$ref" &&
      (typeof value !== "string" || !(runtime ? /^#\/\$defs\/[^/]+$/ : /^#(\/.*)?$/).test(value))
    )
      throw new Error("Unsupported structural JSON pointer");
  }
  const branchKey = schema.$ref ? "$ref" : schema.anyOf ? "anyOf" : undefined;
  if (
    branchKey &&
    Object.keys(schema).some((key) => ![branchKey, "$schema", "$defs"].includes(key))
  )
    throw new Error("A structural $ref or union cannot have sibling constraints");
}
for (const [name, schema] of Object.entries(authorities)) {
  guard(schema);
  const options = {
    target: "draft-2020-12",
    unrepresentable: "throw",
    metadata: z.registry(), // Metadata must not override generated structural keywords.
  };
  schemas[name] = z.toJSONSchema(schema, { ...options, io: "input" });
  if (JSON.stringify(schemas[name]) !== JSON.stringify(z.toJSONSchema(schema, options)))
    throw new Error(`Input/output shape drift: ${name}`);
  qualifyKeywords(schemas[name], runtimeNames.has(name));
  types.push(`export type ${name} = ${typeOf(schema, name)};`);
}
const { SyntenyDataset: dataset } = schemas;
const version = dataset.properties?.schemaVersion?.const;
if (typeof version !== "string") throw new Error("Expected a single supported schema version");
const runtimeShapes = Object.fromEntries([...runtimeNames].map((name) => [name, schemas[name]]));
const generated = `// Generated from src/schema. Do not edit.\n${types.join("\n")}\nexport const schemaVersion = ${JSON.stringify(version)};\nexport const shapes = ${JSON.stringify(runtimeShapes)} as const;\n`;
const agreement = `// Generated bidirectional checks against Zod inference at the JSON boundary.
import type { z } from "zod";
import type { authorities } from "./dataset.ts";
import type { dotplotAuthorities } from "./dotplot.ts";
import type { resultAuthorities } from "./results.ts";
import type { operationAuthorities } from "./operations.ts";
import type { microAuthorities } from "./micro.ts";
import type * as Public from "../index.js";
import type * as Generated from "../generated.js";
type Assert<T extends true> = T;
type Equal<A,B> = [A] extends [B] ? [B] extends [A] ? true : false : false;
// Preserve optional keys, removing undefined from their values. The recursive
// JSON-value authority has no optional fields; don't expand it indefinitely.
type JsonValue = z.infer<typeof authorities.JsonValue>;
type JsonBoundary<T> = DefinedJson<Exclude<T, undefined>>;
type DefinedJson<T> = [JsonValue] extends [T] ? T : T extends object ? {
  [K in keyof T]: JsonBoundary<T[K]>;
} : T;
type Matches<P, S extends z.ZodType> = Equal<P, JsonBoundary<z.infer<S>>> extends true
  ? Equal<P, JsonBoundary<z.input<S>>> : false;
${Object.keys(authorities)
  .map((name) => {
    const isCanonical = Object.hasOwn(canonical, name);
    const plain = `${isCanonical ? "Public" : "Generated"}.${name}`;
    const group = isCanonical
      ? "authorities"
      : Object.hasOwn(resultAuthorities, name)
        ? "resultAuthorities"
        : Object.hasOwn(microAuthorities, name)
          ? "microAuthorities"
          : Object.hasOwn(dotplotAuthorities, name)
            ? "dotplotAuthorities"
            : "operationAuthorities";
    const declaration = `typeof ${group}.${name}`;
    return `type ${name}Matches = Assert<Matches<${plain}, ${declaration}>>;`;
  })
  .join("\n")}\n`;
const assets = {
  dataset,
  diagnostic: schemas.DiagnosticRecord,
  "dataset-reference": schemas.DatasetReferenceData,
  "validation-result": schemas.ValidationResult,
  "feature-ref": schemas.FeatureRef,
  "annotation-feature": schemas.AnnotationFeature,
  "dataset-summary": schemas.DatasetSummary,
  "region-request": schemas.RegionRequest,
  "region-selection": schemas.RegionSelection,
  "block-id": schemas.BlockId,
  "block-selection": schemas.BlockSelection,
  "one-best-hit-request": schemas.OneBestHitRequest,
  "one-best-hit-reduction": schemas.OneBestHitReduction,
  "layout-options": schemas.LayoutOptions,
  "parallel-geometry": schemas.ParallelGeometry,
  "circular-layout-options": schemas.CircularLayoutOptions,
  "circular-geometry": schemas.CircularGeometry,
  "density-layout-options": schemas.DensityLayoutOptions,
  "density-geometry": schemas.DensityGeometry,
  "micro-layout-options": schemas.MicroLayoutOptions,
  "micro-geometry": schemas.MicroGeometry,
  "dotplot-layout-options": schemas.DotplotLayoutOptions,
  "dotplot-geometry": schemas.DotplotGeometry,
};
const schemaOutputs = Object.entries(assets).map(([name, schema]) => [
  `schemas/${name}.schema.json`,
  JSON.stringify(schema),
  "json",
]);
// npm packs the whole directory. Check every entry, including subdirectories
// and symlinks, before reading or writing any generated output.
const pending = new Set(schemaOutputs.map(([path]) => path));
const schemaDirectory = resolve(root, "schemas");
if (mode === "--write") await mkdir(schemaDirectory, { recursive: true });
if (!(await lstat(schemaDirectory)).isDirectory())
  throw new Error("Expected a real schema directory: schemas");
for (const entry of await readdir(schemaDirectory, { withFileTypes: true })) {
  const path = `schemas/${entry.name}`;
  if (!entry.isFile() || !pending.delete(path)) throw new Error(`Unexpected schema asset: ${path}`);
}
if (mode === "--check" && pending.size)
  throw new Error(`Missing schema asset: ${[...pending].join(", ")}`);

const outputs = [
  ["src/generated.ts", generated, "typescript"],
  ["src/schema/agreement.ts", agreement, "typescript"],
  ...schemaOutputs,
];
for (const [path, content, parser] of outputs) {
  const destination = resolve(root, path);
  const formatted = await format(content, { ...(await resolveConfig(destination)), parser });
  if (mode === "--write") {
    await mkdir(resolve(destination, ".."), { recursive: true });
    await writeFile(destination, formatted);
  } else if ((await readFile(destination, "utf8")) !== formatted)
    throw new Error(`Generated drift: ${path}`);
}
assertInferredTypes();
console.log(
  `Zod authority ${mode}: plain types and ${Object.keys(assets).length} structural Draft 2020-12 schemas`,
);
