import { z } from "zod";
import { coordinateSchema, datasetSchema, idSchema } from "./dataset.ts";

export const datasetReferenceSchema = z.strictObject({ datasetId: idSchema, revision: idSchema });
const diagnostic = z.strictObject({
  code: z.enum([
    "unsupported-schema",
    "invalid-prepared",
    "invalid-shape",
    "duplicate-id",
    "duplicate-pair",
    "unresolved-reference",
    "role-mismatch",
    "invalid-interval",
    "out-of-bounds",
    "invalid-membership",
    "invalid-score",
    "invalid-mapping",
    "insufficient-size",
    "resource-limit",
  ]),
  severity: z.enum(["error", "warning"]),
  path: z.array(z.union([z.string(), coordinateSchema])),
  record: z
    .strictObject({ collection: z.string(), index: coordinateSchema, id: z.string().optional() })
    .optional(),
  message: z.string(),
});
const failure = z.strictObject({ ok: z.literal(false), diagnostics: z.array(diagnostic) });
const success = z.strictObject({
  ok: z.literal(true),
  value: datasetSchema,
  diagnostics: z.array(diagnostic),
});

export const resultAuthorities = {
  DatasetReferenceData: datasetReferenceSchema,
  DiagnosticRecord: diagnostic,
  OperationFailure: failure,
  ValidationSuccess: success,
  ValidationResult: z.union([success, failure]),
};
