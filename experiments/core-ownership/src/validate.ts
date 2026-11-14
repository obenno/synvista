import type { ReadonlyDataset, Result, SyntenyDataset } from "./types.js";
import { detachJson } from "./input.js";
import { deepFreeze, failure, success } from "./ownership.js";
import { structuralDiagnostics } from "./structure.js";
import { validateSemantics } from "./semantics.js";

export function validateDataset(
  input: unknown,
  construction: "descriptor" | "dense" = "descriptor",
): Result<ReadonlyDataset> {
  if (construction !== "descriptor" && construction !== "dense")
    return failure("invalid-options", "Unknown snapshot construction.");
  const detached = detachJson(input, construction);
  if (detached.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: detached.diagnostics });
  const version =
    detached.value && typeof detached.value === "object"
      ? Object.getOwnPropertyDescriptor(detached.value, "schemaVersion")?.value
      : undefined;
  if (typeof version === "string" && version !== "0.1.0")
    return failure("unsupported-schema", "Only schemaVersion 0.1.0 is supported.", [
      "schemaVersion",
    ]);
  const structural = structuralDiagnostics(detached.value, "SyntenyDataset");
  if (structural.length) return deepFreeze({ ok: false, diagnostics: structural });
  const semantic = validateSemantics(detached.value as SyntenyDataset);
  if (semantic.length) return deepFreeze({ ok: false, diagnostics: semantic });
  return success(detached.value as ReadonlyDataset);
}
