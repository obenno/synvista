import { detachJson } from "./input.js";
import { diagnostic, failure } from "./ownership.js";
import { getPreparedState, type PreparedDataset, type PreparedState } from "./prepare.js";
import { structuralDiagnostics } from "./structure.js";
import type { BlockId, Diagnostic, FeatureRef, LayoutOptions, RegionRequest } from "./types.js";

export const handleMessage = "Expected a handle from prepareDataset.";

export const operationError = (
  code: Diagnostic["code"],
  path: readonly (string | number)[],
  message: string,
) => failure([diagnostic(undefined, code, path, message)]);

export const invalidPrepared = () => operationError("invalid-prepared", [], handleMessage);

export type OperationArguments = {
  BlockId: BlockId;
  FeatureRef: FeatureRef;
  RegionRequest: RegionRequest;
  LayoutOptions: LayoutOptions;
};

export function checkPreparedOperation<Name extends keyof OperationArguments>(
  handle: PreparedDataset,
  input: unknown,
  schema: Name,
):
  | {
      readonly ok: true;
      readonly state: PreparedState;
      readonly value: OperationArguments[Name];
    }
  | ReturnType<typeof failure> {
  const state = getPreparedState(handle);
  if (!state) return invalidPrepared();
  const detached = detachJson(input);
  if (detached.diagnostics.length) return failure(detached.diagnostics);
  const errors = structuralDiagnostics(detached.value, schema);
  if (errors.length) return failure(errors);
  return { ok: true, state, value: detached.value as OperationArguments[Name] };
}
