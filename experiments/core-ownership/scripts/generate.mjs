import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { format } from "prettier";
import { z } from "zod";
import { authorities } from "../authoring/operations.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const mode = process.argv[2];
if (!["--write", "--check"].includes(mode)) throw new Error("Expected --write or --check");
const names = new Map(Object.entries(authorities).map(([name, value]) => [value, name]));
const primitives = new Set([
  "string",
  "number",
  "boolean",
  "null",
  "literal",
  "enum",
  "object",
  "array",
  "record",
  "union",
  "nullable",
  "optional",
  "lazy",
  "never",
  "tuple",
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
        (type === "array" || (type === "string" && def.minimum <= 1)) &&
        Number.isSafeInteger(def.minimum) &&
        def.minimum >= 0;
      // Zod 4.6.7 counts string code points; UTF-16 length is equivalent only
      // for the currently used nonempty-string constraint (0/1).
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
  if (!primitives.has(def.type) || def.coerce)
    throw new Error(`Unrepresentable authority construct: ${def.type}`);
  if (def.check) guardCheck(schema, def.type);
  for (const check of def.checks ?? []) guardCheck(check, def.type);
  if (def.type === "object" && def.catchall?._zod.def.type !== "never")
    throw new Error("Biological objects must be strict");
  for (const value of Object.values(def)) {
    if (value?._zod?.def.type) guard(value, seen);
    else if (Array.isArray(value))
      for (const item of value) if (item?._zod?.def.type) guard(item, seen);
  }
  if (def.type === "object") for (const field of Object.values(def.shape)) guard(field, seen);
  if (def.type === "lazy") guard(def.getter(), seen);
}

// Derive types from Zod nodes, preserving optional undefined (JSON Schema alone cannot).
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
      return `(${child(def.innerType)} | undefined)`;
    case "nullable":
      return `(${child(def.innerType)} | null)`;
    case "array":
      return `Array<${child(def.element)}>`;
    case "tuple":
      if (def.rest) throw new Error("Unqualified variadic tuple");
      return `[${def.items.map(child).join(", ")}]`;
    case "record":
      return `{ [key: string]: ${child(def.valueType)} }`;
    case "union":
      return `(${def.options.map(child).join(" | ")})`;
    case "lazy":
      return typeOf(def.getter(), defining, next);
    case "object":
      return `{ ${Object.entries(def.shape)
        .map(
          ([key, value]) =>
            `${JSON.stringify(key)}${value._zod.def.type === "optional" ? "?" : ""}: ${child(value)}`,
        )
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
  "prefixItems",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "minLength",
  "pattern",
]);
function qualifyKeywords(schema) {
  for (const [key, value] of Object.entries(schema)) {
    if (!supportedKeywords.has(key))
      throw new Error(`Structural interpreter does not implement ${key}`);
    if (["properties", "$defs"].includes(key))
      for (const child of Object.values(value)) qualifyKeywords(child);
    else if (["anyOf", "prefixItems"].includes(key))
      for (const child of value) qualifyKeywords(child);
    else if (
      ["items", "additionalProperties", "propertyNames"].includes(key) &&
      value &&
      typeof value === "object"
    )
      qualifyKeywords(value);
    if (key === "propertyNames" && JSON.stringify(value) !== '{"type":"string"}')
      throw new Error("Constrained record keys need explicit runtime support");
  }
}
for (const [name, schema] of Object.entries(authorities)) {
  guard(schema);
  schemas[name] = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "throw",
  });
  qualifyKeywords(schemas[name]);
  types.push(`export type ${name} = ${typeOf(schema, name)};`);
}
const generated = `// Generated from authoring/dataset.ts. Do not edit.\n${types.join("\n")}\nexport const shapes = ${JSON.stringify(schemas)} as const;\n`;
const agreement = `// Generated bidirectional checks against Zod inference.\nimport { z } from "zod";\nimport { authorities } from "./operations.js";\nimport type * as Generated from "../src/generated.js";\ntype Assert<T extends true> = T;\n${Object.keys(
  authorities,
)
  .map(
    (name) =>
      `type ${name}Forward = Assert<[Generated.${name}] extends [z.infer<typeof authorities.${name}>] ? true : false>;\ntype ${name}Reverse = Assert<[z.infer<typeof authorities.${name}>] extends [Generated.${name}] ? true : false>;`,
  )
  .join("\n")}\n`;
for (const [path, content, parser] of [
  ["src/generated.ts", generated, "typescript"],
  ["authoring/agreement.ts", agreement, "typescript"],
  ["schemas/authority.json", JSON.stringify(schemas), "json"],
]) {
  const formatted = await format(content, { parser, printWidth: 100 });
  const destination = resolve(root, path);
  if (mode === "--write") {
    await mkdir(resolve(destination, ".."), { recursive: true });
    await writeFile(destination, formatted);
  } else if ((await readFile(destination, "utf8")) !== formatted)
    throw new Error(`Generated drift: ${path}`);
}
console.log(`Zod authority ${mode}: ${Object.keys(authorities).length} precise records/shapes`);
