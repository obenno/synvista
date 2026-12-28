import {
  listBlocks,
  lookupFeature,
  reduceOneBestHit,
  selectBlock,
  selectRegions,
  summarizeDataset,
  type OneBestHitDirection,
  type OneBestHitMissingScore,
  type OneBestHitRequest,
  type OneBestHitTies,
  type RegionMode,
  type RegionRequest,
} from "@axonflux/synvista-core";
import {
  getBoolFlag,
  getStringArrayFlag,
  getStringFlag,
  parseCommandArgs,
  parseEnumFlag,
  parseNonNegativeInt,
  requireStringFlag,
  resolveDatasetSource,
} from "../args.js";
import { subcommandHelpText } from "../help.js";
import { emitJsonPayload, loadPreparedDataset, writeOutput } from "../io.js";
import { domainError, EXIT_OK, usageError, type CliContext, type CliExitCode } from "../types.js";

export async function runSummarize(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "summarize";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const summary = summarizeDataset(prepared);
  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");

  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      dataset: {
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        schemaVersion: dataset.schemaVersion,
        fingerprint: prepared.fingerprint,
        coordinateSystem: dataset.coordinateSystem,
        comparison: dataset.comparison,
        scoreDefinitions: dataset.scoreDefinitions,
        sourceCount: dataset.sources.length,
      },
      summary,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}

export async function runBlocks(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "blocks";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      orientation: { type: "string" },
      "query-seq": { type: "string" },
      "subject-seq": { type: "string" },
      limit: { type: "string" },
      offset: { type: "string" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const orientation = parseEnumFlag(
    getStringFlag(parsed.values, "orientation"),
    ["forward", "reverse", "unknown"] as const,
    "orientation",
    command,
  );
  const querySeq = getStringFlag(parsed.values, "query-seq");
  const subjectSeq = getStringFlag(parsed.values, "subject-seq");
  const offset =
    parseNonNegativeInt(getStringFlag(parsed.values, "offset"), "offset", command) ?? 0;
  const limit = parseNonNegativeInt(getStringFlag(parsed.values, "limit"), "limit", command);

  const { prepared } = await loadPreparedDataset(source, ctx, command);
  const allBlocks = listBlocks(prepared);
  const filteredBlocks = allBlocks.filter((block) => {
    if (orientation !== undefined && block.orientation !== orientation) return false;
    if (querySeq !== undefined && block.query.sequence.sequenceId !== querySeq) return false;
    if (subjectSeq !== undefined && block.subject.sequence.sequenceId !== subjectSeq) return false;
    return true;
  });

  const end = limit !== undefined ? offset + limit : undefined;
  const page = filteredBlocks.slice(offset, end);
  const hasMore = offset + page.length < filteredBlocks.length;

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");

  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      total: allBlocks.length,
      filtered: filteredBlocks.length,
      offset,
      limit: limit ?? null,
      returned: page.length,
      hasMore,
      blocks: page,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}

export async function runLookup(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "lookup";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      feature: { type: "string" },
      "feature-id": { type: "string" },
      "annotation-set": { type: "string" },
      "annotation-set-id": { type: "string" },
      side: { type: "string" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const featureFlag = getStringFlag(parsed.values, "feature");
  const featureIdAlias = getStringFlag(parsed.values, "feature-id");
  if (featureFlag !== undefined && featureIdAlias !== undefined && featureFlag !== featureIdAlias) {
    throw usageError("Conflicting values for --feature and --feature-id.", command);
  }
  const featureId = featureFlag ?? featureIdAlias;
  if (featureId === undefined || featureId.length === 0) {
    throw usageError("Missing required option --feature.", command);
  }

  const annFlag = getStringFlag(parsed.values, "annotation-set");
  const annAlias = getStringFlag(parsed.values, "annotation-set-id");
  if (annFlag !== undefined && annAlias !== undefined && annFlag !== annAlias) {
    throw usageError("Conflicting values for --annotation-set and --annotation-set-id.", command);
  }
  const explicitAnnSet = annFlag ?? annAlias;
  const side = parseEnumFlag(
    getStringFlag(parsed.values, "side"),
    ["query", "subject"] as const,
    "side",
    command,
  );
  if (explicitAnnSet !== undefined && side !== undefined) {
    throw usageError("Specify either --annotation-set or --side, not both.", command);
  }
  if (explicitAnnSet === undefined && side === undefined) {
    throw usageError("Specify --annotation-set <id> or --side <query|subject>.", command);
  }

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const annotationSetId =
    explicitAnnSet ??
    (side === "query"
      ? dataset.comparison.query.annotationSetId
      : dataset.comparison.subject.annotationSetId);

  const result = lookupFeature(prepared, { annotationSetId, featureId });
  if (!result.ok) {
    throw domainError(
      result.diagnostics[0]?.code ?? "lookup-failed",
      result.diagnostics[0]?.message ?? "Feature lookup failed.",
      result.diagnostics,
      command,
    );
  }

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");
  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      feature: result.value,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}

async function runSelectBlock(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "select block";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      block: { type: "string" },
      "block-id": { type: "string" },
      limit: { type: "string" },
      "summary-only": { type: "boolean" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("select")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const blockFlag = getStringFlag(parsed.values, "block");
  const blockAlias = getStringFlag(parsed.values, "block-id");
  if (blockFlag !== undefined && blockAlias !== undefined && blockFlag !== blockAlias) {
    throw usageError("Conflicting values for --block and --block-id.", command);
  }
  const blockId = blockFlag ?? blockAlias;
  if (blockId === undefined || blockId.length === 0) {
    throw usageError("Missing required option --block.", command);
  }

  const limit = parseNonNegativeInt(getStringFlag(parsed.values, "limit"), "limit", command);
  const summaryOnly = getBoolFlag(parsed.values, "summary-only");

  const { prepared } = await loadPreparedDataset(source, ctx, command);
  const result = selectBlock(prepared, blockId);
  if (!result.ok) {
    throw domainError(
      result.diagnostics[0]?.code ?? "select-block-failed",
      result.diagnostics[0]?.message ?? "Block selection failed.",
      result.diagnostics,
      command,
    );
  }

  const sel = result.value;
  const counts = {
    memberships: sel.memberships.length,
    pairs: sel.pairs.length,
    observations: sel.observations.length,
    queryFeatures: sel.queryFeatures.length,
    subjectFeatures: sel.subjectFeatures.length,
    relations: sel.relations.length,
  };

  const truncated =
    !summaryOnly &&
    limit !== undefined &&
    (sel.memberships.length > limit ||
      sel.pairs.length > limit ||
      sel.observations.length > limit ||
      sel.queryFeatures.length > limit ||
      sel.subjectFeatures.length > limit ||
      sel.relations.length > limit);

  const selection = summaryOnly
    ? {
        datasetId: sel.datasetId,
        revision: sel.revision,
        block: sel.block,
        membershipCoverage: sel.membershipCoverage,
      }
    : limit !== undefined
      ? {
          datasetId: sel.datasetId,
          revision: sel.revision,
          block: sel.block,
          membershipCoverage: sel.membershipCoverage,
          memberships: sel.memberships.slice(0, limit),
          pairs: sel.pairs.slice(0, limit),
          observations: sel.observations.slice(0, limit),
          queryFeatures: sel.queryFeatures.slice(0, limit),
          subjectFeatures: sel.subjectFeatures.slice(0, limit),
          relations: sel.relations.slice(0, limit),
        }
      : sel;

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");
  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      summaryOnly,
      limit: limit ?? null,
      truncated,
      counts,
      selection,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}

async function runSelectRegions(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "select regions";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      "query-assembly": { type: "string" },
      "query-seq": { type: "string" },
      "query-start": { type: "string" },
      "query-end": { type: "string" },
      "subject-assembly": { type: "string" },
      "subject-seq": { type: "string" },
      "subject-start": { type: "string" },
      "subject-end": { type: "string" },
      "query-mode": { type: "string" },
      "subject-mode": { type: "string" },
      limit: { type: "string" },
      "summary-only": { type: "boolean" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText("select")!);
    return EXIT_OK;
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const querySeq = requireStringFlag(parsed.values, "query-seq", command);
  const queryStart = parseNonNegativeInt(
    requireStringFlag(parsed.values, "query-start", command),
    "query-start",
    command,
  )!;
  const queryEnd = parseNonNegativeInt(
    requireStringFlag(parsed.values, "query-end", command),
    "query-end",
    command,
  )!;
  const subjectSeq = requireStringFlag(parsed.values, "subject-seq", command);
  const subjectStart = parseNonNegativeInt(
    requireStringFlag(parsed.values, "subject-start", command),
    "subject-start",
    command,
  )!;
  const subjectEnd = parseNonNegativeInt(
    requireStringFlag(parsed.values, "subject-end", command),
    "subject-end",
    command,
  )!;

  const queryMode: RegionMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "query-mode"),
    ["contained", "overlap"] as const,
    "query-mode",
    command,
  );
  const subjectMode: RegionMode | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "subject-mode"),
    ["contained", "overlap"] as const,
    "subject-mode",
    command,
  );
  const limit = parseNonNegativeInt(getStringFlag(parsed.values, "limit"), "limit", command);
  const summaryOnly = getBoolFlag(parsed.values, "summary-only");

  const { dataset, prepared } = await loadPreparedDataset(source, ctx, command);
  const queryAssembly =
    getStringFlag(parsed.values, "query-assembly") ?? dataset.comparison.query.assemblyId;
  const subjectAssembly =
    getStringFlag(parsed.values, "subject-assembly") ?? dataset.comparison.subject.assemblyId;

  const request: RegionRequest = {
    query: {
      sequence: { assemblyId: queryAssembly, sequenceId: querySeq },
      start: queryStart,
      end: queryEnd,
    },
    subject: {
      sequence: { assemblyId: subjectAssembly, sequenceId: subjectSeq },
      start: subjectStart,
      end: subjectEnd,
    },
    ...(queryMode !== undefined ? { queryMode } : {}),
    ...(subjectMode !== undefined ? { subjectMode } : {}),
  };

  const result = selectRegions(prepared, request);
  if (!result.ok) {
    throw domainError(
      result.diagnostics[0]?.code ?? "select-regions-failed",
      result.diagnostics[0]?.message ?? "Region selection failed.",
      result.diagnostics,
      command,
    );
  }

  const sel = result.value;
  const counts = {
    queryFeatures: sel.queryFeatures.length,
    subjectFeatures: sel.subjectFeatures.length,
    pairs: sel.pairs.length,
    observations: sel.observations.length,
  };

  const truncated =
    !summaryOnly &&
    limit !== undefined &&
    (sel.queryFeatures.length > limit ||
      sel.subjectFeatures.length > limit ||
      sel.pairs.length > limit ||
      sel.observations.length > limit);

  const selection = summaryOnly
    ? {
        datasetId: sel.datasetId,
        revision: sel.revision,
        queryMode: sel.queryMode,
        subjectMode: sel.subjectMode,
      }
    : limit !== undefined
      ? {
          datasetId: sel.datasetId,
          revision: sel.revision,
          queryMode: sel.queryMode,
          subjectMode: sel.subjectMode,
          queryFeatures: sel.queryFeatures.slice(0, limit),
          subjectFeatures: sel.subjectFeatures.slice(0, limit),
          pairs: sel.pairs.slice(0, limit),
          observations: sel.observations.slice(0, limit),
        }
      : sel;

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");
  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      summaryOnly,
      limit: limit ?? null,
      truncated,
      counts,
      selection,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}

export async function runSelect(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const sub = argv[0];
  if (sub === undefined || sub === "-h" || sub === "--help") {
    writeOutput(ctx.stdout, subcommandHelpText("select")!);
    return EXIT_OK;
  }
  const rest = argv.slice(1);
  if (sub === "block") {
    return runSelectBlock(rest, ctx);
  }
  if (sub === "regions") {
    return runSelectRegions(rest, ctx);
  }
  throw usageError(`Unknown select subcommand "${sub}". Expected "block" or "regions".`, "select");
}

export async function runReduce(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "reduce";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      "score-definition": { type: "string" },
      direction: { type: "string" },
      source: { type: "string" },
      "missing-score": { type: "string" },
      ties: { type: "string" },
      "pair-id": { type: "string", multiple: true },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  const inputSource = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const scoreDefinitionId = requireStringFlag(parsed.values, "score-definition", command);
  const direction: OneBestHitDirection | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "direction"),
    ["higher-is-better", "lower-is-better"] as const,
    "direction",
    command,
  );
  const sourceId = getStringFlag(parsed.values, "source");
  const missingScore: OneBestHitMissingScore | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "missing-score"),
    ["rank-last", "exclude"] as const,
    "missing-score",
    command,
  );
  const ties: OneBestHitTies | undefined = parseEnumFlag(
    getStringFlag(parsed.values, "ties"),
    ["canonical-first", "keep-all-ties"] as const,
    "ties",
    command,
  );
  const pairIds = getStringArrayFlag(parsed.values, "pair-id");

  const { prepared } = await loadPreparedDataset(inputSource, ctx, command);
  const request: OneBestHitRequest = {
    scoreDefinitionId,
    ...(pairIds.length > 0 ? { pairIds: [...pairIds] } : {}),
    ...(sourceId !== undefined ? { sourceId } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(missingScore !== undefined ? { missingScore } : {}),
    ...(ties !== undefined ? { ties } : {}),
  };

  const result = reduceOneBestHit(prepared, request);
  if (!result.ok) {
    throw domainError(
      result.diagnostics[0]?.code ?? "reduce-failed",
      result.diagnostics[0]?.message ?? "One-best-hit reduction failed.",
      result.diagnostics,
      command,
    );
  }

  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");
  await emitJsonPayload(
    ctx,
    command,
    {
      ok: true,
      command,
      datasetId: prepared.datasetId,
      revision: prepared.revision,
      reduction: result.value,
    },
    { pretty, ...(out !== undefined ? { out } : {}) },
  );

  return EXIT_OK;
}
