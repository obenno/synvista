import { basename } from "node:path";
import type { ScoreDefinitionInput } from "@axonflux/synvista-mcscan";
import { loadMcscanFiles, type LoadMcscanRoleFilesInput } from "@axonflux/synvista-mcscan/node";
import {
  getBoolFlag,
  getStringArrayFlag,
  getStringFlag,
  parseCommandArgs,
  parseEnumFlag,
  parseNonNegativeInt,
  requireStringFlag,
} from "../args.js";
import { subcommandHelpText } from "../help.js";
import { formatJson, readUtf8Input, writeArtifactFile, writeOutput } from "../io.js";
import {
  CliFailure,
  domainError,
  EXIT_OK,
  EXIT_USAGE_OR_IO_ERROR,
  usageError,
  type CliContext,
  type CliExitCode,
  type ConvertReceipt,
} from "../types.js";

function deriveAssemblyId(bedPath: string, fallback: string): string {
  if (bedPath === "-") return fallback;
  const stem = basename(bedPath)
    .replace(/\.bed$/i, "")
    .trim();
  return stem.length > 0 ? stem : fallback;
}

export async function runConvert(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "convert";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      "query-bed": { type: "string" },
      "subject-bed": { type: "string" },
      seed: { type: "string" },
      lifted: { type: "string", multiple: true },
      "query-chrom-sizes": { type: "string" },
      "subject-chrom-sizes": { type: "string" },
      "dataset-id": { type: "string" },
      revision: { type: "string" },
      "query-assembly": { type: "string" },
      "subject-assembly": { type: "string" },
      "query-annotation-set": { type: "string" },
      "subject-annotation-set": { type: "string" },
      "query-feature-kind": { type: "string" },
      "subject-feature-kind": { type: "string" },
      "min-contained": { type: "string" },
      "score-definition": { type: "string" },
      "score-direction": { type: "string" },
      "score-name": { type: "string" },
      "score-description": { type: "string" },
      "score-units": { type: "string" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  if (parsed.positionals.length > 0) {
    throw usageError(
      `Unexpected positional arguments for convert: ${parsed.positionals.join(" ")}.`,
      command,
    );
  }

  const queryBedPath = requireStringFlag(parsed.values, "query-bed", command);
  const subjectBedPath = requireStringFlag(parsed.values, "subject-bed", command);
  const seedPath = requireStringFlag(parsed.values, "seed", command);
  const liftedPaths = getStringArrayFlag(parsed.values, "lifted");

  const queryAssembly =
    getStringFlag(parsed.values, "query-assembly") ?? deriveAssemblyId(queryBedPath, "query");
  const subjectAssembly =
    getStringFlag(parsed.values, "subject-assembly") ?? deriveAssemblyId(subjectBedPath, "subject");
  const datasetId =
    getStringFlag(parsed.values, "dataset-id") ?? `${queryAssembly}-vs-${subjectAssembly}`;
  const revision = getStringFlag(parsed.values, "revision");
  const queryAnnotationSet = getStringFlag(parsed.values, "query-annotation-set");
  const subjectAnnotationSet = getStringFlag(parsed.values, "subject-annotation-set");
  const queryFeatureKind = getStringFlag(parsed.values, "query-feature-kind");
  const subjectFeatureKind = getStringFlag(parsed.values, "subject-feature-kind");
  const queryChromSizes = getStringFlag(parsed.values, "query-chrom-sizes");
  const subjectChromSizes = getStringFlag(parsed.values, "subject-chrom-sizes");
  const minContained = parseNonNegativeInt(
    getStringFlag(parsed.values, "min-contained"),
    "min-contained",
    command,
  );

  const scoreDefId = getStringFlag(parsed.values, "score-definition");
  const scoreDirection = parseEnumFlag(
    getStringFlag(parsed.values, "score-direction"),
    ["higher", "lower", "unspecified"] as const,
    "score-direction",
    command,
  );
  const scoreName = getStringFlag(parsed.values, "score-name");
  const scoreDescription = getStringFlag(parsed.values, "score-description");
  const scoreUnits = getStringFlag(parsed.values, "score-units");

  if (
    scoreDefId === undefined &&
    (scoreDirection !== undefined ||
      scoreName !== undefined ||
      scoreDescription !== undefined ||
      scoreUnits !== undefined)
  ) {
    throw usageError(
      "Options --score-direction/--score-name/--score-description/--score-units require --score-definition.",
      command,
    );
  }

  const scoreDefinition: ScoreDefinitionInput | undefined =
    scoreDefId !== undefined
      ? {
          id: scoreDefId,
          direction: scoreDirection ?? "unspecified",
          ...(scoreName !== undefined ? { name: scoreName } : {}),
          ...(scoreDescription !== undefined ? { description: scoreDescription } : {}),
          ...(scoreUnits !== undefined ? { units: scoreUnits } : {}),
        }
      : undefined;

  const queryRole: LoadMcscanRoleFilesInput = {
    bedPath: queryBedPath,
    assemblyId: queryAssembly,
    ...(queryAnnotationSet !== undefined ? { annotationSetId: queryAnnotationSet } : {}),
    ...(queryFeatureKind !== undefined ? { featureKind: queryFeatureKind } : {}),
    ...(queryChromSizes !== undefined ? { chromSizesPath: queryChromSizes } : {}),
  };

  const subjectRole: LoadMcscanRoleFilesInput = {
    bedPath: subjectBedPath,
    assemblyId: subjectAssembly,
    ...(subjectAnnotationSet !== undefined ? { annotationSetId: subjectAnnotationSet } : {}),
    ...(subjectFeatureKind !== undefined ? { featureKind: subjectFeatureKind } : {}),
    ...(subjectChromSizes !== undefined ? { chromSizesPath: subjectChromSizes } : {}),
  };

  const stdinCount = [
    queryBedPath,
    subjectBedPath,
    seedPath,
    queryChromSizes,
    subjectChromSizes,
    ...liftedPaths,
  ].filter((path) => path === "-").length;
  if (stdinCount > 1) {
    throw usageError("Only one convert input may use '-' for stdin.", command);
  }

  const result = await loadMcscanFiles({
    datasetId,
    ...(stdinCount === 1 ? { stdinText: await readUtf8Input("-", ctx.stdin, command) } : {}),
    ...(revision !== undefined ? { revision } : {}),
    query: queryRole,
    subject: subjectRole,
    seedPath,
    ...(liftedPaths.length > 0 ? { liftedPaths } : {}),
    ...(minContained !== undefined ? { minimumContainedFeaturesPerSide: minContained } : {}),
    ...(scoreDefinition !== undefined ? { scoreDefinition } : {}),
  });

  if (!result.ok) {
    const errors = result.diagnostics.filter((d) => d.severity === "error");
    const isIoOnly = errors.length > 0 && errors.every((d) => d.code === "io-error");
    if (isIoOnly) {
      throw new CliFailure({
        exitCode: EXIT_USAGE_OR_IO_ERROR,
        code: "io-error",
        message: errors[0]?.message ?? "Failed to read MCscan input files.",
        command,
        diagnostics: result.diagnostics,
      });
    }
    throw domainError(
      "conversion-failed",
      `MCscan conversion failed with ${errors.length || result.diagnostics.length} error(s).`,
      result.diagnostics,
      command,
    );
  }

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");
  const serialized = formatJson(result.dataset, pretty);

  if (out !== undefined) {
    const written = await writeArtifactFile(out, serialized, command);
    const warnings = result.diagnostics.filter((d) => d.severity !== "error");
    const receipt: ConvertReceipt = {
      ok: true,
      command: "convert",
      path: written.path,
      bytes: written.bytes,
      sha256: written.sha256,
      datasetId: result.dataset.datasetId,
      revision: result.dataset.revision,
      schemaVersion: result.dataset.schemaVersion,
      warnings,
    };
    writeOutput(ctx.stdout, formatJson(receipt, pretty));
    return EXIT_OK;
  }

  writeOutput(ctx.stdout, serialized);
  return EXIT_OK;
}
