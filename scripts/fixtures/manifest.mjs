import * as z from "zod";

const text = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, "Must not be blank");
const localPath = text.refine(
  (value) =>
    !/[\\:\x00-\x1f]/.test(value) &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..") &&
    value !== "manifest.json",
  "Use a contained, slash-separated relative artifact path without empty, dot, parent, drive or backslash components.",
);
const capture = z.strictObject({
  capturedAt: z.iso.datetime(),
  mode: z.enum(["app-session", "controlled-harness"]),
  commands: z.array(text).min(1),
  instrumentation: z.strictObject({ artifactId: text, description: text }),
  environment: z.strictObject({
    platform: text,
    pixiVersion: text,
    pixiLockArtifactId: text,
    rVersion: text,
    rPackages: z.array(z.strictObject({ name: text, version: text })).min(1),
    sessionInfoArtifactId: text,
    browser: z.strictObject({ name: text, version: text }),
    assets: z
      .array(
        z.strictObject({
          role: z.enum(["served", "readable"]),
          artifactId: text,
          version: text.nullable(),
        }),
      )
      .min(2),
  }),
  rawMessagesArtifactId: text,
  rawResultsArtifactId: text,
  actionLogArtifactId: text,
  serialization: text,
  transportNormalization: z.strictObject({ description: text, removedFields: z.array(text) }),
});
const role = z.strictObject({
  assemblyId: text,
  assemblyAccession: text.nullable(),
  annotationSetId: text,
  sequenceIds: z.array(text),
});
const context = z.strictObject({
  query: role,
  subject: role,
  inputScope: z.enum(["full", "subset"]),
  options: z.record(z.string(), z.json()),
  witnesses: z.array(
    z.strictObject({
      artifactId: text,
      rows: z.array(z.int().positive()),
      groups: z.array(text),
      description: text,
    }),
  ),
});
const artifact = z.strictObject({
  id: text,
  kind: z.enum([
    "input",
    "expected",
    "source",
    "instrumentation",
    "environment-lock",
    "session-info",
    "raw-messages",
    "raw-results",
    "action-log",
    "canonical",
    "diagnostics",
    "correction-ledger",
    "screenshot",
  ]),
  format: z.enum(["text", "json", "binary"]),
  path: localPath,
  sha256: z.string().regex(/^[a-f0-9]{64}$/, "Expected lowercase SHA-256 hex (64 characters)"),
  attribution: text,
  producer: z.strictObject({ name: text.nullable(), version: text.nullable() }),
  retrieval: z
    .strictObject({ required: z.boolean(), command: text, uri: text.nullable() })
    .nullable(),
});

// Tooling-only contract: deliberately separate from the future biological schema.
export const fixtureManifest = z
  .strictObject({
    manifestVersion: z.literal(1),
    fixtureId: text,
    purpose: text,
    evidenceClass: z.enum(["synthetic", "source-inspection", "executed-reference"]),
    recordedAt: z.iso.datetime(),
    provenance: z.strictObject({
      description: text,
      source: z
        .strictObject({
          repository: text,
          revision: z.string().regex(/^[a-f0-9]{40}$/, "Pin the complete source commit SHA"),
          files: z.array(z.strictObject({ path: localPath, artifactId: text })).min(1),
        })
        .nullable(),
      capture: capture.nullable(),
    }),
    context: context.nullable(),
    conversion: z
      .strictObject({
        name: text,
        version: text,
        commands: z.array(text).min(1),
        options: z.record(z.string(), z.json()),
        canonicalArtifactId: text,
        diagnosticsArtifactId: text,
        correctionLedgerArtifactId: text,
      })
      .nullable(),
    artifacts: z.array(artifact).min(1),
    expectations: z
      .array(
        z.strictObject({
          artifactId: text,
          basis: z.enum(["hand-authored", "source-inspection", "executed-reference"]),
          description: text,
          evidenceArtifactIds: z.array(text).optional(),
        }),
      )
      .min(1),
  })
  .superRefine((manifest, ctx) => {
    if (manifest.evidenceClass !== "synthetic" && manifest.provenance.source === null) {
      ctx.addIssue({
        code: "custom",
        path: ["provenance", "source"],
        message: `${manifest.evidenceClass} requires pinned source provenance, not a synthetic reconstruction.`,
      });
    }
    if (manifest.evidenceClass === "executed-reference" && manifest.provenance.capture === null) {
      ctx.addIssue({
        code: "custom",
        path: ["provenance", "capture"],
        message: "executed-reference requires an actual locked execution capture.",
      });
    }
    const ids = new Map();
    const paths = new Set();
    for (const [index, artifact] of manifest.artifacts.entries()) {
      if (ids.has(artifact.id))
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index, "id"],
          message: "Artifact IDs must be unique.",
        });
      ids.set(artifact.id, artifact);
      if (paths.has(artifact.path))
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index, "path"],
          message:
            "Artifacts must have distinct paths; an input cannot also validate itself as expected output.",
        });
      paths.add(artifact.path);
      if (artifact.path.split("/").slice(1).includes(".external"))
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index, "path"],
          message:
            "The reserved .external directory is allowed only at the fixture root with retrieval metadata; nested aliases can hide required artifacts from review.",
        });
      if (
        artifact.retrieval &&
        (artifact.kind === "expected" || !artifact.path.startsWith(`.external/${artifact.sha256}/`))
      )
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index, "retrieval"],
          message:
            "External artifacts use .external/<sha256>/<name>; reviewed expected outputs must remain local and required.",
        });
      if (!artifact.retrieval && artifact.path.startsWith(".external/"))
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index, "retrieval"],
          message: "External artifacts require explicit retrieval instructions/status policy.",
        });
    }
    const sourcePaths = new Set();
    for (const [index, file] of (manifest.provenance.source?.files ?? []).entries()) {
      if (sourcePaths.has(file.path))
        ctx.addIssue({
          code: "custom",
          path: ["provenance", "source", "files", index, "path"],
          message: "Pinned source paths must be unique within one repository revision.",
        });
      sourcePaths.add(file.path);
      if (ids.get(file.artifactId)?.kind !== "source")
        ctx.addIssue({
          code: "custom",
          path: ["provenance", "source", "files", index, "artifactId"],
          message: "Source files must reference hashed source artifacts.",
        });
    }
    if (manifest.evidenceClass !== "executed-reference" && manifest.provenance.capture !== null)
      ctx.addIssue({
        code: "custom",
        path: ["provenance", "capture"],
        message:
          "Only executed-reference can carry capture provenance; do not mix evidence classes.",
      });
    if (manifest.evidenceClass === "executed-reference") {
      if (manifest.context === null)
        ctx.addIssue({
          code: "custom",
          path: ["context"],
          message: "Capture must describe roles, order, input scope, options and witnesses.",
        });
      const capture = manifest.provenance.capture;
      if (capture) {
        const requireKind = (id, kind, path) => {
          if (ids.get(id)?.kind !== kind)
            ctx.addIssue({
              code: "custom",
              path: ["provenance", "capture", ...path],
              message: `Must cite a hashed ${kind} artifact.`,
            });
        };
        requireKind(capture.instrumentation.artifactId, "instrumentation", [
          "instrumentation",
          "artifactId",
        ]);
        requireKind(capture.environment.pixiLockArtifactId, "environment-lock", [
          "environment",
          "pixiLockArtifactId",
        ]);
        requireKind(capture.environment.sessionInfoArtifactId, "session-info", [
          "environment",
          "sessionInfoArtifactId",
        ]);
        requireKind(capture.rawMessagesArtifactId, "raw-messages", ["rawMessagesArtifactId"]);
        requireKind(capture.rawResultsArtifactId, "raw-results", ["rawResultsArtifactId"]);
        requireKind(capture.actionLogArtifactId, "action-log", ["actionLogArtifactId"]);
        for (const [index, asset] of capture.environment.assets.entries())
          requireKind(asset.artifactId, "source", ["environment", "assets", index, "artifactId"]);
        if (
          !["served", "readable"].every((role) =>
            capture.environment.assets.some((asset) => asset.role === role),
          )
        )
          ctx.addIssue({
            code: "custom",
            path: ["provenance", "capture", "environment", "assets"],
            message: "Record both the served and readable asset hashes.",
          });
        if (
          !capture.commands.some(
            (command) => /\bpixi\s+run\b/.test(command) && /(?:^|\s)--locked(?:\s|$)/.test(command),
          )
        )
          ctx.addIssue({
            code: "custom",
            path: ["provenance", "capture", "commands"],
            message: "Record the actual pixi run --locked capture command.",
          });
      }
    }
    if (manifest.conversion) {
      for (const [field, kind] of [
        ["canonicalArtifactId", "canonical"],
        ["diagnosticsArtifactId", "diagnostics"],
        ["correctionLedgerArtifactId", "correction-ledger"],
      ]) {
        if (ids.get(manifest.conversion[field])?.kind !== kind)
          ctx.addIssue({
            code: "custom",
            path: ["conversion", field],
            message: `Must reference a hashed ${kind} artifact.`,
          });
      }
    }
    if (manifest.context) {
      for (const side of ["query", "subject"]) {
        const order = manifest.context[side].sequenceIds;
        if (new Set(order).size !== order.length)
          ctx.addIssue({
            code: "custom",
            path: ["context", side, "sequenceIds"],
            message: "Role sequence order cannot contain duplicate identities.",
          });
      }
      for (const [index, witness] of manifest.context.witnesses.entries()) {
        if (
          ids.get(witness.artifactId)?.kind !== "input" &&
          ids.get(witness.artifactId)?.kind !== "source"
        )
          ctx.addIssue({
            code: "custom",
            path: ["context", "witnesses", index, "artifactId"],
            message:
              "Witness must reference an input/source artifact, not missing or derived output.",
          });
      }
    }
    const expectedIds = new Set();
    for (const [index, expectation] of manifest.expectations.entries()) {
      if (
        ids.get(expectation.artifactId)?.kind !== "expected" ||
        expectedIds.has(expectation.artifactId)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["expectations", index, "artifactId"],
          message:
            "Must reference a distinct expected artifact, never an input or missing artifact.",
        });
      }
      expectedIds.add(expectation.artifactId);
      const citations = expectation.evidenceArtifactIds ?? [];
      const allowedKinds =
        expectation.basis === "executed-reference" ? ["raw-messages", "raw-results"] : ["source"];
      if (
        expectation.basis !== "hand-authored" &&
        (expectation.basis !== manifest.evidenceClass || !citations.length)
      )
        ctx.addIssue({
          code: "custom",
          path: ["expectations", index],
          message:
            "Evidence basis must match the fixture class and cite raw/source artifacts independent of expected output.",
        });
      if (citations.some((id) => !allowedKinds.includes(ids.get(id)?.kind)))
        ctx.addIssue({
          code: "custom",
          path: ["expectations", index, "evidenceArtifactIds"],
          message:
            "Expected outputs cannot cite themselves, inputs, missing or unrelated artifacts as evidence.",
        });
    }
    for (const [index, artifact] of manifest.artifacts.entries()) {
      if (artifact.kind === "expected" && !expectedIds.has(artifact.id))
        ctx.addIssue({
          code: "custom",
          path: ["artifacts", index],
          message: "Every expected artifact requires its reviewed expectation basis.",
        });
    }
  });
