import { shapes } from "./generated.js";
import { diagnostic } from "./ownership.js";
import { resourceLimits, boundedDiagnostics } from "./limits.js";
import type { Diagnostic } from "./types.js";

type Shape = { readonly [key: string]: unknown };
// This interpreter consumes only generated Zod JSON Schema, never a handwritten biological schema.
export function structuralDiagnostics(input: unknown, name: keyof typeof shapes): Diagnostic[] {
  const root: Shape = shapes[name];
  function visit(value: unknown, schema: Shape, path: (string | number)[]): Diagnostic[] {
    const bad = (message: string) => [diagnostic(input, "invalid-shape", path, message)];
    if (typeof schema.$ref === "string") {
      let target: unknown = root;
      if (schema.$ref !== "#")
        for (const token of schema.$ref.slice(2).split("/"))
          target = (target as Shape)[token.replace(/~1/g, "/").replace(/~0/g, "~")];
      return visit(value, target as Shape, path);
    }
    if (Array.isArray(schema.anyOf)) {
      for (const branch of schema.anyOf)
        if (visit(value, branch as Shape, path).length === 0) return [];
      return bad("Value does not match an allowed shape.");
    }
    if (Object.hasOwn(schema, "const") && value !== schema.const) return bad("Unexpected literal.");
    if (Array.isArray(schema.enum) && !schema.enum.includes(value))
      return bad("Unexpected enum value.");
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    if (
      schema.type &&
      !types.includes(type) &&
      !(type === "number" && types.includes("integer") && Number.isInteger(value))
    )
      return bad("Unexpected value type.");
    if (typeof value === "number") {
      if (
        !Number.isFinite(value) ||
        (typeof schema.minimum === "number" && value < schema.minimum) ||
        (typeof schema.maximum === "number" && value > schema.maximum)
      )
        return bad("Number outside allowed bounds.");
    }
    if (typeof value === "string") {
      if (
        (typeof schema.minLength === "number" && value.length < schema.minLength) ||
        (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value))
      )
        return bad("String does not satisfy its constraints.");
    }
    const errors: Diagnostic[] = [];
    if (Array.isArray(value)) {
      if (typeof schema.minItems === "number" && value.length < schema.minItems)
        return bad("Array has too few members.");
      if (typeof schema.maxItems === "number" && value.length > schema.maxItems)
        return bad("Array has too many members.");
      if (Array.isArray(schema.prefixItems))
        for (let i = 0; i < Math.min(schema.prefixItems.length, value.length); i++)
          errors.push(...visit(value[i], schema.prefixItems[i] as Shape, [...path, i]));
      if (schema.items)
        for (let i = 0; i < value.length && errors.length <= resourceLimits.diagnostics; i++)
          errors.push(...visit(value[i], schema.items as Shape, [...path, i]));
    } else if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const properties = (schema.properties ?? {}) as Record<string, Shape>;
      for (const key of (schema.required ?? []) as string[])
        if (!Object.hasOwn(record, key))
          errors.push(
            diagnostic(input, "invalid-shape", [...path, key], "Required field is absent."),
          );
      for (const key of Object.keys(record).sort()) {
        if (errors.length > resourceLimits.diagnostics) break;
        if (Object.hasOwn(properties, key))
          errors.push(...visit(record[key], properties[key]!, [...path, key]));
        else if (schema.additionalProperties === false)
          errors.push(diagnostic(input, "invalid-shape", [...path, key], "Unknown field."));
        else if (typeof schema.additionalProperties === "object")
          errors.push(...visit(record[key], schema.additionalProperties as Shape, [...path, key]));
      }
    }
    return errors.slice(0, resourceLimits.diagnostics + 1);
  }
  return boundedDiagnostics(visit(input, root, []));
}
