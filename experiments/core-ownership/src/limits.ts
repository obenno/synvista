import type { Diagnostic } from "./types.js";
export const resourceLimits = Object.freeze({
  depth: 128,
  nodes: 300_000_000,
  stringCodeUnits: 2_000_000_000,
  collectionRows: 8_000_000,
  totalRecords: 16_000_000,
  losslessValueBytes: 8_000_000_000,
  diagnostics: 1000,
  ordinal: 0xffff_fffe,
});
export function boundedDiagnostics(errors: Diagnostic[]): Diagnostic[] {
  return errors.length <= resourceLimits.diagnostics
    ? errors
    : [
        ...errors.slice(0, resourceLimits.diagnostics - 1),
        {
          code: "resource-limit",
          severity: "error",
          path: [],
          message: "Diagnostic count exceeds the explicit limit.",
        },
      ];
}
