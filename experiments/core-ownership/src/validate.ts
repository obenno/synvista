import type { Diagnostic, ReadonlyDataset, Result, SyntenyDataset } from "./types.js";
import { detachJson } from "./input.js";
import { deepFreeze, failure, success } from "./ownership.js";
import { structuralDiagnostics } from "./structure.js";
import {
  validateSemantics,
  validateSemanticsForPreparation,
  type SemanticIndexes,
} from "./semantics.js";

type ValidationFailure = { ok: false; diagnostics: readonly Diagnostic[] };
type DetachedDataset = { ok: true; data: ReadonlyDataset } | ValidationFailure;
type PreparationValidation =
  { ok: true; data: ReadonlyDataset; indexes: SemanticIndexes } | ValidationFailure;

function detachAndStructure(input: unknown, construction: "descriptor" | "dense"): DetachedDataset {
  if (construction !== "descriptor" && construction !== "dense")
    return failure("invalid-options", "Unknown snapshot construction.") as ValidationFailure;
  const detached = detachJson(input, construction);
  if (detached.diagnostics.length)
    return deepFreeze({ ok: false as const, diagnostics: detached.diagnostics });
  const version =
    detached.value && typeof detached.value === "object"
      ? Object.getOwnPropertyDescriptor(detached.value, "schemaVersion")?.value
      : undefined;
  if (typeof version === "string" && version !== "0.1.0")
    return failure("unsupported-schema", "Only schemaVersion 0.1.0 is supported.", [
      "schemaVersion",
    ]) as ValidationFailure;
  const structural = structuralDiagnostics(detached.value, "SyntenyDataset");
  if (structural.length) return deepFreeze({ ok: false as const, diagnostics: structural });
  return { ok: true as const, data: detached.value as ReadonlyDataset };
}

export function validateDataset(
  input: unknown,
  construction: "descriptor" | "dense" = "descriptor",
): Result<ReadonlyDataset> {
  const checked = detachAndStructure(input, construction);
  if (!checked.ok) return checked;
  const semantic = validateSemantics(checked.data as SyntenyDataset);
  if (semantic.length) return deepFreeze({ ok: false, diagnostics: semantic });
  return success(checked.data);
}

export function validateDatasetForPreparation(
  input: unknown,
  construction: "descriptor" | "dense" = "descriptor",
): PreparationValidation {
  const checked = detachAndStructure(input, construction);
  if (!checked.ok) return checked;
  const semantic = validateSemanticsForPreparation(checked.data as SyntenyDataset);
  if (semantic.diagnostics.length)
    return deepFreeze({ ok: false, diagnostics: semantic.diagnostics });
  return { ok: true, data: checked.data, indexes: semantic.indexes };
}
