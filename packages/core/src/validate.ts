import { schemaVersion } from "./generated.js";
import { detachJson } from "./input.js";
import { diagnostic, failure, success } from "./ownership.js";
import { validateSemantics, type SemanticIndexes } from "./semantics.js";
import { structuralDiagnostics } from "./structure.js";
import type { OperationFailure, ReadonlyDataset, ValidationResult } from "./types.js";

type CheckedDataset =
  | { readonly ok: true; readonly data: ReadonlyDataset; readonly indexes: SemanticIndexes }
  | OperationFailure;

/** Shared validation path: the semantic pass builds the reference indexes once. */
export function checkDataset(input: unknown): CheckedDataset {
  const detached = detachJson(input);
  const version =
    detached.value !== null && typeof detached.value === "object"
      ? Object.getOwnPropertyDescriptor(detached.value, "schemaVersion")?.value
      : undefined;
  if (typeof version === "string" && version !== schemaVersion)
    return failure([
      diagnostic(
        detached.value,
        "unsupported-schema",
        ["schemaVersion"],
        `Supported schemaVersion is ${schemaVersion}.`,
      ),
    ]);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const shape = structuralDiagnostics(detached.value, "SyntenyDataset");
  if (shape.length) return failure(shape);
  // The interpreter consumes the generated schema; the authoring build proves
  // that the generated row types agree with the same source declarations.
  const data = detached.value as ReadonlyDataset;
  const semantic = validateSemantics(data);
  if (semantic.diagnostics.length) return failure(semantic.diagnostics);
  return { ok: true, data, indexes: semantic.indexes };
}

export function validateDataset(input: unknown): ValidationResult {
  const checked = checkDataset(input);
  return checked.ok ? success(checked.data) : checked;
}
