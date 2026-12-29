import { createHash } from "node:crypto";
import { basename } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  layoutCircular,
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  layoutParallel,
  listBlocks,
  lookupFeature,
  prepareDataset,
  reduceOneBestHit,
  schemaVersion,
  selectBlock,
  selectRegions,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeDotplotSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  summarizeDataset,
  type CircularLayoutOptions,
  type CircularSvgOptions,
  type DensityLayoutOptions,
  type DensitySvgOptions,
  type Diagnostic,
  type DotplotLayoutOptions,
  type DotplotSvgOptions,
  type LayoutOptions,
  type MicroLayoutOptions,
  type MicroSvgOptions,
  type OneBestHitRequest,
  type ParallelSvgOptions,
  type PreparedDataset,
  type Region,
  type RegionRequest,
} from "@axonflux/synvista-core";
import {
  convertMcscan,
  type McscanDiagnostic,
  type McscanExplicitMapping,
  type McscanRoleInput,
  type McscanSourceInput,
  type ScoreDefinitionInput,
} from "@axonflux/synvista-mcscan";
import { z } from "zod";
import { DatasetCache, type CachedInputFile } from "./cache.js";
import {
  buildInteractionInstructions,
  serializeStandaloneHtml,
  type StandaloneHtmlView,
} from "./html.js";
import { MCP_APP_MIME_TYPE, MCP_APP_RESOURCE_URI, serializeMcpAppViewerHtml } from "./mcp-app.js";
import {
  anchorObservationOutputSchema,
  anchorPairOutputSchema,
  annotationFeatureOutputSchema,
  datasetCountsSchema,
  datasetRefInputSchema,
  datasetRefOutputSchema,
  datasetSourceInputShape,
  datasetSummaryOutputSchema,
  diagnosticOutputSchema,
  endpointRelationOutputSchema,
  membershipOutputSchema,
  paginateArray,
  paginationInputShape,
  paginationMetaSchema,
  regionSchema,
  resolvePagination,
  syntenyBlockOutputSchema,
  writtenFileReceiptSchema,
} from "./schemas.js";
import {
  createFilesystemPolicy,
  readUtf8WithinPolicy,
  writeUtf8WithinPolicy,
  type ResolvedFilesystemPolicy,
} from "./security.js";
import {
  DEFAULT_MAX_CACHE_ENTRIES,
  SERVER_NAME,
  SERVER_VERSION,
  type SynvistaMcpServerHandle,
  type SynvistaMcpServerOptions,
} from "./types.js";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  idempotentHint: true,
  destructiveHint: false,
  openWorldHint: false,
} as const;

type ToolErrorResult = {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
};

type ToolSuccessResult<T extends Record<string, unknown>> = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent: T;
};

function toolError(
  code: string,
  message: string,
  details?: Record<string, unknown>,
): ToolErrorResult {
  const payload = {
    error: {
      code,
      message,
      ...(details !== undefined ? details : {}),
    },
  };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
}

function toolOk<T extends Record<string, unknown>>(
  summaryText: string,
  structuredContent: T,
): ToolSuccessResult<T> {
  return {
    content: [{ type: "text", text: summaryText }],
    structuredContent,
  };
}

function mapCoreDiagnostics(diagnostics: readonly Diagnostic[]) {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    message: d.message,
    path: [...d.path],
    ...(d.record !== undefined
      ? {
          record: {
            collection: d.record.collection,
            index: d.record.index,
            ...(d.record.id !== undefined ? { id: d.record.id } : {}),
          },
        }
      : {}),
  }));
}

function mapMcscanDiagnostics(diagnostics: readonly McscanDiagnostic[]) {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    message: d.message,
    ...(d.sourceId !== undefined ? { sourceId: d.sourceId } : {}),
    ...(d.row !== undefined ? { row: d.row } : {}),
    ...(d.field !== undefined ? { field: d.field } : {}),
  }));
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const DEFAULT_HTML_DIMENSIONS: Readonly<
  Record<StandaloneHtmlView, { readonly width: number; readonly height: number }>
> = {
  parallel: { width: 1200, height: 640 },
  circular: { width: 900, height: 900 },
  density: { width: 1000, height: 240 },
  micro: { width: 1200, height: 480 },
  dotplot: { width: 900, height: 900 },
  linked: { width: 1200, height: 760 },
};

const interactiveViewSchema = z.enum([
  "parallel",
  "circular",
  "density",
  "micro",
  "dotplot",
  "linked",
]);

const viewerDescriptorSchema = z.object({
  view: interactiveViewSchema,
  width: z.number(),
  height: z.number(),
  title: z.string().optional(),
  description: z.string().optional(),
  backend: z.enum(["auto", "canvas"]),
  options: z.record(z.string(), z.unknown()),
});

function deriveDefaultMicroQueryRegion(prepared: PreparedDataset): Region | null {
  const summary = summarizeDataset(prepared);
  for (const seq of summary.query) {
    if (seq.displayDomain && seq.displayDomain.end > seq.displayDomain.start) {
      return {
        sequence: { ...seq.sequence },
        start: seq.displayDomain.start,
        end: seq.displayDomain.end,
      };
    }
  }
  return null;
}

function validateInteractiveView(
  prepared: PreparedDataset,
  args: {
    readonly view: StandaloneHtmlView;
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly options?: Readonly<Record<string, unknown>> | undefined;
  },
):
  | {
      readonly ok: true;
      readonly width: number;
      readonly height: number;
      readonly options: Record<string, unknown>;
      readonly warnings: Diagnostic[];
    }
  | { readonly ok: false; readonly error: ToolErrorResult } {
  const rawOptions: Record<string, unknown> = args.options ? { ...args.options } : {};
  const defaults = DEFAULT_HTML_DIMENSIONS[args.view];
  const rawWidth = args.width ?? rawOptions.width ?? defaults.width;
  const rawHeight = args.height ?? rawOptions.height ?? defaults.height;
  if (typeof rawWidth !== "number" || !Number.isFinite(rawWidth) || rawWidth <= 0) {
    return {
      ok: false,
      error: toolError("invalid-option", "width must be a positive finite number."),
    };
  }
  if (typeof rawHeight !== "number" || !Number.isFinite(rawHeight) || rawHeight <= 0) {
    return {
      ok: false,
      error: toolError("invalid-option", "height must be a positive finite number."),
    };
  }
  const width = rawWidth;
  const height = rawHeight;
  const warnings: Diagnostic[] = [];

  if (rawOptions.showControls !== undefined && typeof rawOptions.showControls !== "boolean") {
    return {
      ok: false,
      error: toolError("invalid-option", "options.showControls must be a boolean."),
    };
  }
  if (rawOptions.showControls === undefined) {
    rawOptions.showControls = false;
  }
  if (rawOptions.showSummary !== undefined && typeof rawOptions.showSummary !== "boolean") {
    return {
      ok: false,
      error: toolError("invalid-option", "options.showSummary must be a boolean."),
    };
  }
  if (rawOptions.showExtentBasis !== undefined && typeof rawOptions.showExtentBasis !== "boolean") {
    return {
      ok: false,
      error: toolError("invalid-option", "options.showExtentBasis must be a boolean."),
    };
  }
  if (
    rawOptions.labelRotation !== undefined &&
    rawOptions.labelRotation !== "auto" &&
    rawOptions.labelRotation !== "none"
  ) {
    return {
      ok: false,
      error: toolError("invalid-option", 'options.labelRotation must be "auto" or "none".'),
    };
  }

  if (
    (args.view === "parallel" || args.view === "circular" || args.view === "linked") &&
    rawOptions.selectedBlockId !== undefined
  ) {
    if (typeof rawOptions.selectedBlockId !== "string" || rawOptions.selectedBlockId.length === 0) {
      return {
        ok: false,
        error: toolError("invalid-option", "options.selectedBlockId must be a non-empty string."),
      };
    }
    const sel = selectBlock(prepared, rawOptions.selectedBlockId);
    if (!sel.ok) {
      return {
        ok: false,
        error: toolError(
          sel.diagnostics[0]?.code ?? "select-block-failed",
          sel.diagnostics[0]?.message ?? "Selected block not found.",
          { diagnostics: mapCoreDiagnostics(sel.diagnostics) },
        ),
      };
    }
  }

  const coreOptions: Record<string, unknown> = { ...rawOptions };
  delete coreOptions.showControls;
  delete coreOptions.showSummary;
  delete coreOptions.showExtentBasis;
  delete coreOptions.labelRotation;
  delete coreOptions.selectedBlockId;

  switch (args.view) {
    case "parallel": {
      const geo = layoutParallel(prepared, {
        ...coreOptions,
        width,
        height,
      } as LayoutOptions);
      if (!geo.ok) {
        return {
          ok: false,
          error: toolError(
            geo.diagnostics[0]?.code ?? "layout-failed",
            geo.diagnostics[0]?.message ?? "Parallel layout failed.",
            { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
          ),
        };
      }
      warnings.push(...geo.diagnostics);
      break;
    }
    case "circular": {
      const geo = layoutCircular(prepared, {
        ...coreOptions,
        width,
        height,
      } as CircularLayoutOptions);
      if (!geo.ok) {
        return {
          ok: false,
          error: toolError(
            geo.diagnostics[0]?.code ?? "layout-failed",
            geo.diagnostics[0]?.message ?? "Circular layout failed.",
            { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
          ),
        };
      }
      warnings.push(...geo.diagnostics);
      break;
    }
    case "density": {
      const geo = layoutDensity(prepared, {
        ...coreOptions,
        width,
        height,
      } as DensityLayoutOptions);
      if (!geo.ok) {
        return {
          ok: false,
          error: toolError(
            geo.diagnostics[0]?.code ?? "layout-failed",
            geo.diagnostics[0]?.message ?? "Density layout failed.",
            { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
          ),
        };
      }
      warnings.push(...geo.diagnostics);
      break;
    }
    case "micro": {
      if (rawOptions.queryRegion === undefined) {
        const derived = deriveDefaultMicroQueryRegion(prepared);
        if (!derived) {
          return {
            ok: false,
            error: toolError(
              "invalid-option",
              "Dataset has no query sequence with a positive displayDomain; specify options.queryRegion.",
            ),
          };
        }
        rawOptions.queryRegion = derived;
        coreOptions.queryRegion = derived;
      }
      const geo = layoutMicro(prepared, {
        ...coreOptions,
        width,
        height,
      } as MicroLayoutOptions);
      if (!geo.ok) {
        return {
          ok: false,
          error: toolError(
            geo.diagnostics[0]?.code ?? "layout-failed",
            geo.diagnostics[0]?.message ?? "Micro layout failed.",
            { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
          ),
        };
      }
      warnings.push(...geo.diagnostics);
      break;
    }
    case "dotplot": {
      const geo = layoutDotplot(prepared, {
        ...coreOptions,
        width,
        height,
      } as DotplotLayoutOptions);
      if (!geo.ok) {
        return {
          ok: false,
          error: toolError(
            geo.diagnostics[0]?.code ?? "layout-failed",
            geo.diagnostics[0]?.message ?? "Dotplot layout failed.",
            { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
          ),
        };
      }
      warnings.push(...geo.diagnostics);
      break;
    }
    case "linked": {
      const macroGeo = layoutParallel(prepared, {
        width,
        height: 320,
        ...(rawOptions.opacity !== undefined ? { opacity: rawOptions.opacity } : {}),
        ...(rawOptions.visibleBlockIds !== undefined
          ? { visibleBlockIds: rawOptions.visibleBlockIds }
          : {}),
      } as LayoutOptions);
      if (!macroGeo.ok) {
        return {
          ok: false,
          error: toolError(
            macroGeo.diagnostics[0]?.code ?? "layout-failed",
            macroGeo.diagnostics[0]?.message ?? "Linked parallel layout failed.",
            { diagnostics: mapCoreDiagnostics(macroGeo.diagnostics) },
          ),
        };
      }
      const densityGeo = layoutDensity(prepared, {
        width,
        height: 120,
        ...(rawOptions.side !== undefined ? { side: rawOptions.side } : {}),
        ...(rawOptions.metric !== undefined ? { metric: rawOptions.metric } : {}),
        ...(rawOptions.displayMode !== undefined ? { displayMode: rawOptions.displayMode } : {}),
        ...(rawOptions.binning !== undefined ? { binning: rawOptions.binning } : {}),
      } as DensityLayoutOptions);
      if (!densityGeo.ok) {
        return {
          ok: false,
          error: toolError(
            densityGeo.diagnostics[0]?.code ?? "layout-failed",
            densityGeo.diagnostics[0]?.message ?? "Linked density layout failed.",
            { diagnostics: mapCoreDiagnostics(densityGeo.diagnostics) },
          ),
        };
      }
      const hasMicroRegion =
        listBlocks(prepared).length > 0 || deriveDefaultMicroQueryRegion(prepared) !== null;
      if (!hasMicroRegion) {
        return {
          ok: false,
          error: toolError(
            "invalid-option",
            "Dataset has no blocks or query sequence with a positive displayDomain for linked view.",
          ),
        };
      }
      warnings.push(...macroGeo.diagnostics, ...densityGeo.diagnostics);
      break;
    }
  }

  return { ok: true, width, height, options: rawOptions, warnings };
}

async function readMcscanSource(
  policy: ResolvedFilesystemPolicy,
  filePath: string,
): Promise<
  | { readonly ok: true; readonly source: McscanSourceInput; readonly file: CachedInputFile }
  | { readonly ok: false; readonly code: string; readonly message: string }
> {
  const res = await readUtf8WithinPolicy(policy, filePath);
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message };
  }
  const label = basename(filePath);
  return {
    ok: true,
    file: { realPath: res.realPath, sha256: res.sha256 },
    source: {
      id: label,
      kind: "file",
      label,
      uri: filePath,
      sha256: res.sha256,
      text: res.text,
    },
  };
}

export function createSynvistaMcpServer(
  options?: SynvistaMcpServerOptions,
): SynvistaMcpServerHandle {
  const policy = createFilesystemPolicy(options);
  const cache = new DatasetCache(options?.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES);

  const server = new McpServer({
    name: options?.name ?? SERVER_NAME,
    version: options?.version ?? SERVER_VERSION,
  });

  // Static MCP Apps (SEP-1865) interactive viewer resource
  server.registerResource(
    "synvista-viewer",
    MCP_APP_RESOURCE_URI,
    {
      title: "SynVista Interactive Viewer",
      description:
        "Self-contained offline interactive SynVista viewer (SEP-1865 MCP App) supporting parallel, circular, density, micro, dotplot, and linked views.",
      mimeType: MCP_APP_MIME_TYPE,
      _meta: {
        ui: {
          csp: {},
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: MCP_APP_RESOURCE_URI,
          mimeType: MCP_APP_MIME_TYPE,
          text: serializeMcpAppViewerHtml(),
          _meta: {
            ui: {
              csp: {},
            },
          },
        },
      ],
    }),
  );

  const writeCapableAnnotations = {
    readOnlyHint: !policy.canWrite,
    idempotentHint: !policy.canWrite,
    destructiveHint: policy.canWrite,
    openWorldHint: false,
  } as const;

  const resolveDatasetOrError = async (args: {
    datasetPath?: string | undefined;
    datasetRef?: string | { refId: string } | undefined;
  }) => {
    const resolved = await cache.resolve(policy, args);
    if (!resolved.ok) {
      return {
        ok: false as const,
        error: toolError(resolved.code, resolved.message, {
          ...(resolved.diagnostics !== undefined
            ? { diagnostics: mapCoreDiagnostics(resolved.diagnostics) }
            : {}),
        }),
      };
    }
    return { ok: true as const, entry: resolved.entry, cacheHit: resolved.cacheHit };
  };

  // 1. load_dataset
  server.registerTool(
    "load_dataset",
    {
      title: "Load Canonical Dataset",
      description:
        "Read, validate, prepare, and cache a canonical 0.1.0 JSON synteny dataset within --allow-root, returning a reusable datasetRef.",
      inputSchema: {
        datasetPath: z
          .string()
          .min(1)
          .describe("Path to a canonical 0.1.0 JSON dataset file within --allow-root"),
      },
      outputSchema: {
        schemaVersion: z.string(),
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        counts: datasetCountsSchema,
        diagnostics: z.array(diagnosticOutputSchema),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await cache.resolveFromFile(policy, args.datasetPath);
      if (!resolved.ok) {
        return toolError(resolved.code, resolved.message, {
          ...(resolved.diagnostics !== undefined
            ? { diagnostics: mapCoreDiagnostics(resolved.diagnostics) }
            : {}),
        });
      }
      const summary = summarizeDataset(resolved.entry.prepared);
      const data = {
        schemaVersion,
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        counts: { ...summary.counts },
        diagnostics: mapCoreDiagnostics(resolved.entry.diagnostics),
      };
      return toolOk(
        `Loaded dataset "${data.datasetRef.datasetId}" (${data.datasetRef.refId}, cacheHit=${data.cacheHit}): ${summary.counts.blocks} blocks, ${summary.counts.pairs} pairs, ${summary.counts.features} features.`,
        data,
      );
    },
  );

  // 2. convert_mcscan
  server.registerTool(
    "convert_mcscan",
    {
      title: "Convert MCscan Files",
      description:
        "Convert MCscan BED, seed .anchors, optional .lifted.anchors, and optional .chrom.sizes/.fai files into a validated, cached canonical 0.1.0 dataset.",
      inputSchema: {
        datasetId: z.string().min(1).describe("Canonical dataset identifier"),
        revision: z.string().min(1).optional().describe("Optional dataset revision identifier"),
        queryBedPath: z.string().min(1).describe("Query BED file path within --allow-root"),
        subjectBedPath: z.string().min(1).describe("Subject BED file path within --allow-root"),
        seedAnchorsPath: z
          .string()
          .min(1)
          .describe("Seed MCscan .anchors file path within --allow-root"),
        liftedAnchorsPaths: z
          .array(z.string().min(1))
          .optional()
          .describe("Optional .lifted.anchors file paths within --allow-root"),
        queryAssemblyId: z.string().min(1).describe("Query genome assembly ID"),
        subjectAssemblyId: z.string().min(1).describe("Subject genome assembly ID"),
        queryAnnotationSetId: z.string().min(1).optional(),
        subjectAnnotationSetId: z.string().min(1).optional(),
        queryChromSizesPath: z.string().min(1).optional(),
        subjectChromSizesPath: z.string().min(1).optional(),
        querySequenceOrder: z.array(z.string().min(1)).optional(),
        subjectSequenceOrder: z.array(z.string().min(1)).optional(),
        minimumContainedFeaturesPerSide: z.number().int().min(0).optional(),
        scoreDefinition: z
          .object({
            id: z.string().min(1),
            direction: z.enum(["higher", "lower", "unspecified"]),
            name: z.string().optional(),
            description: z.string().optional(),
            units: z.string().nullable().optional(),
          })
          .optional()
          .describe("Opt-in score definition to parse numeric anchor scores"),
        explicitMappings: z
          .array(
            z.object({
              artifactId: z.string().optional(),
              liftedIndex: z.number().int().min(0).optional(),
              liftedOrdinal: z.number().int().min(1),
              seedOrdinal: z.number().int().min(1),
              justification: z.string().min(1),
              evidenceLine: z.number().int().min(1).optional(),
            }),
          )
          .optional(),
        mappingEvidencePath: z.string().min(1).optional(),
        outputPath: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional output path to write canonical JSON (requires --output-dir or --allow-write)",
          ),
        overwrite: z
          .boolean()
          .optional()
          .describe("Allow overwriting an existing outputPath (default false)"),
      },
      outputSchema: {
        schemaVersion: z.string(),
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        counts: datasetCountsSchema,
        diagnostics: z.array(diagnosticOutputSchema),
        writtenFile: writtenFileReceiptSchema.nullable(),
      },
      annotations: writeCapableAnnotations,
    },
    async (args) => {
      const [qBedRes, sBedRes, seedRes, qSizesRes, sSizesRes, evidenceRes, ...liftedResList] =
        await Promise.all([
          readMcscanSource(policy, args.queryBedPath),
          readMcscanSource(policy, args.subjectBedPath),
          readMcscanSource(policy, args.seedAnchorsPath),
          args.queryChromSizesPath !== undefined
            ? readMcscanSource(policy, args.queryChromSizesPath)
            : Promise.resolve(undefined),
          args.subjectChromSizesPath !== undefined
            ? readMcscanSource(policy, args.subjectChromSizesPath)
            : Promise.resolve(undefined),
          args.mappingEvidencePath !== undefined
            ? readMcscanSource(policy, args.mappingEvidencePath)
            : Promise.resolve(undefined),
          ...(args.liftedAnchorsPaths ?? []).map((p) => readMcscanSource(policy, p)),
        ]);

      const inputFiles: CachedInputFile[] = [];
      for (const r of [
        qBedRes,
        sBedRes,
        seedRes,
        qSizesRes,
        sSizesRes,
        evidenceRes,
        ...liftedResList,
      ]) {
        if (r === undefined) continue;
        if (!r.ok) return toolError(r.code, r.message);
        inputFiles.push(r.file);
      }

      const queryRole: McscanRoleInput = {
        bed: (qBedRes as { ok: true; source: McscanSourceInput }).source,
        assemblyId: args.queryAssemblyId,
        ...(args.queryAnnotationSetId !== undefined
          ? { annotationSetId: args.queryAnnotationSetId }
          : {}),
        ...(args.querySequenceOrder !== undefined
          ? { sequenceOrder: args.querySequenceOrder }
          : {}),
        ...(qSizesRes !== undefined && qSizesRes.ok ? { chromSizes: qSizesRes.source } : {}),
      };

      const subjectRole: McscanRoleInput = {
        bed: (sBedRes as { ok: true; source: McscanSourceInput }).source,
        assemblyId: args.subjectAssemblyId,
        ...(args.subjectAnnotationSetId !== undefined
          ? { annotationSetId: args.subjectAnnotationSetId }
          : {}),
        ...(args.subjectSequenceOrder !== undefined
          ? { sequenceOrder: args.subjectSequenceOrder }
          : {}),
        ...(sSizesRes !== undefined && sSizesRes.ok ? { chromSizes: sSizesRes.source } : {}),
      };

      const scoreDef: ScoreDefinitionInput | undefined =
        args.scoreDefinition !== undefined
          ? {
              id: args.scoreDefinition.id,
              direction: args.scoreDefinition.direction,
              ...(args.scoreDefinition.name !== undefined
                ? { name: args.scoreDefinition.name }
                : {}),
              ...(args.scoreDefinition.description !== undefined
                ? { description: args.scoreDefinition.description }
                : {}),
              ...(args.scoreDefinition.units !== undefined
                ? { units: args.scoreDefinition.units }
                : {}),
            }
          : undefined;

      const explicitMappings: McscanExplicitMapping[] | undefined =
        args.explicitMappings !== undefined
          ? args.explicitMappings.map((m) => ({
              liftedOrdinal: m.liftedOrdinal,
              seedOrdinal: m.seedOrdinal,
              justification: m.justification,
              ...(m.artifactId !== undefined ? { artifactId: m.artifactId } : {}),
              ...(m.liftedIndex !== undefined ? { liftedIndex: m.liftedIndex } : {}),
              ...(m.evidenceLine !== undefined ? { evidenceLine: m.evidenceLine } : {}),
            }))
          : undefined;

      const liftedSources = liftedResList.filter((r) => r.ok).map((r) => r.source);

      const converted = convertMcscan({
        datasetId: args.datasetId,
        ...(args.revision !== undefined ? { revision: args.revision } : {}),
        query: queryRole,
        subject: subjectRole,
        seed: (seedRes as { ok: true; source: McscanSourceInput }).source,
        ...(liftedSources.length > 0 ? { lifted: liftedSources } : {}),
        ...(args.minimumContainedFeaturesPerSide !== undefined
          ? { minimumContainedFeaturesPerSide: args.minimumContainedFeaturesPerSide }
          : {}),
        ...(scoreDef !== undefined ? { scoreDefinition: scoreDef } : {}),
        ...(explicitMappings !== undefined ? { explicitMappings } : {}),
        ...(evidenceRes !== undefined && evidenceRes.ok
          ? { mappingEvidence: evidenceRes.source }
          : {}),
      });

      if (!converted.ok) {
        return toolError(
          "mcscan-conversion-failed",
          `MCscan conversion failed with ${converted.diagnostics.length} diagnostic(s).`,
          { diagnostics: mapMcscanDiagnostics(converted.diagnostics) },
        );
      }

      const prepared = prepareDataset(converted.dataset);
      if (!prepared.ok) {
        return toolError(
          "validation-failed",
          "Converted MCscan dataset failed canonical validation.",
          {
            diagnostics: mapCoreDiagnostics(prepared.diagnostics),
          },
        );
      }

      let writtenFile: { path: string; bytes: number; sha256: string } | null = null;
      if (args.outputPath !== undefined) {
        const writeRes = await writeUtf8WithinPolicy(
          policy,
          args.outputPath,
          `${JSON.stringify(converted.dataset, null, 2)}\n`,
          args.overwrite === true,
        );
        if (!writeRes.ok) {
          return toolError(writeRes.code, writeRes.message);
        }
        writtenFile = { ...writeRes.receipt };
      }

      const cached = cache.putMcscanDataset(
        prepared.value,
        converted.dataset,
        prepared.diagnostics,
        converted.dataset.revision,
        inputFiles,
      );
      const summary = summarizeDataset(cached.entry.prepared);

      const data = {
        schemaVersion,
        datasetRef: { ...cached.entry.datasetRef },
        cacheHit: cached.cacheHit,
        counts: { ...summary.counts },
        diagnostics: mapMcscanDiagnostics(converted.diagnostics),
        writtenFile,
      };
      return toolOk(
        `Converted MCscan dataset "${data.datasetRef.datasetId}" (${data.datasetRef.refId}): ${summary.counts.blocks} blocks, ${summary.counts.pairs} pairs, ${summary.counts.features} features${writtenFile ? ` (wrote ${writtenFile.bytes} bytes to ${writtenFile.path})` : ""}.`,
        data,
      );
    },
  );

  // 3. validate_dataset
  server.registerTool(
    "validate_dataset",
    {
      title: "Validate Canonical Dataset",
      description:
        "Validate a canonical 0.1.0 synteny dataset by datasetPath or cached datasetRef and report structured diagnostics.",
      inputSchema: {
        ...datasetSourceInputShape,
      },
      outputSchema: {
        valid: z.boolean(),
        schemaVersion: z.string().nullable(),
        datasetRef: datasetRefOutputSchema.nullable(),
        cacheHit: z.boolean(),
        diagnostics: z.array(diagnosticOutputSchema),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await cache.resolve(policy, args);
      if (!resolved.ok) {
        if (resolved.code === "validation-failed") {
          const diags = resolved.diagnostics ? mapCoreDiagnostics(resolved.diagnostics) : [];
          const data = {
            valid: false,
            schemaVersion: null,
            datasetRef: null,
            cacheHit: false,
            diagnostics: diags,
          };
          return toolOk(`Dataset validation failed with ${diags.length} diagnostic(s).`, data);
        }
        return toolError(resolved.code, resolved.message);
      }

      const data = {
        valid: true,
        schemaVersion,
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        diagnostics: mapCoreDiagnostics(resolved.entry.diagnostics),
      };
      return toolOk(
        `Dataset "${data.datasetRef.datasetId}" (${data.datasetRef.refId}) is valid canonical ${schemaVersion} (${data.diagnostics.length} diagnostic(s)).`,
        data,
      );
    },
  );

  // 4. summarize_dataset
  server.registerTool(
    "summarize_dataset",
    {
      title: "Summarize Dataset",
      description:
        "Return high-level counts, orientation/coverage totals, and bounded sequence summaries for a canonical dataset.",
      inputSchema: {
        ...datasetSourceInputShape,
        ...paginationInputShape,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        summary: datasetSummaryOutputSchema,
        limit: z.number().int().min(1),
        offset: z.number().int().min(0),
        totalCount: z.number().int().min(0),
        truncated: z.boolean(),
        sequencePagination: z.object({
          query: paginationMetaSchema,
          subject: paginationMetaSchema,
        }),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const { limit, offset } = resolvePagination(args.limit, args.offset);
      const rawSummary = summarizeDataset(resolved.entry.prepared);
      const queryPage = paginateArray(rawSummary.query, limit, offset);
      const subjectPage = paginateArray(rawSummary.subject, limit, offset);
      const totalSequences = rawSummary.query.length + rawSummary.subject.length;
      const truncated = queryPage.pagination.truncated || subjectPage.pagination.truncated;

      const summary = {
        datasetId: rawSummary.datasetId,
        revision: rawSummary.revision,
        counts: { ...rawSummary.counts },
        orientationCounts: { ...rawSummary.orientationCounts },
        coverageCounts: { ...rawSummary.coverageCounts },
        query: cloneJson(queryPage.items),
        subject: cloneJson(subjectPage.items),
      };

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        summary,
        limit,
        offset,
        totalCount: totalSequences,
        truncated,
        sequencePagination: {
          query: queryPage.pagination,
          subject: subjectPage.pagination,
        },
      };

      return toolOk(
        `Dataset "${summary.datasetId}" (${data.datasetRef.refId}): ${summary.counts.blocks} blocks, ${summary.counts.pairs} pairs, ${summary.counts.features} features, ${rawSummary.query.length} query / ${rawSummary.subject.length} subject sequences.`,
        data,
      );
    },
  );

  // 5. list_blocks
  server.registerTool(
    "list_blocks",
    {
      title: "List Synteny Blocks",
      description:
        "List synteny blocks with optional orientation, coverage, and sequence filters and bounded pagination.",
      inputSchema: {
        ...datasetSourceInputShape,
        orientation: z.enum(["forward", "reverse", "unknown"]).optional(),
        membershipCoverage: z.enum(["complete", "partial", "unavailable"]).optional(),
        querySequenceId: z.string().min(1).optional(),
        subjectSequenceId: z.string().min(1).optional(),
        ...paginationInputShape,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        blocks: z.array(syntenyBlockOutputSchema),
        limit: z.number().int().min(1),
        offset: z.number().int().min(0),
        totalCount: z.number().int().min(0),
        truncated: z.boolean(),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const { limit, offset } = resolvePagination(args.limit, args.offset);
      const filtered = listBlocks(resolved.entry.prepared).filter((b) => {
        if (args.orientation !== undefined && b.orientation !== args.orientation) return false;
        if (
          args.membershipCoverage !== undefined &&
          b.membershipCoverage !== args.membershipCoverage
        ) {
          return false;
        }
        if (
          args.querySequenceId !== undefined &&
          b.query.sequence.sequenceId !== args.querySequenceId
        ) {
          return false;
        }
        if (
          args.subjectSequenceId !== undefined &&
          b.subject.sequence.sequenceId !== args.subjectSequenceId
        ) {
          return false;
        }
        return true;
      });

      const page = paginateArray(filtered, limit, offset);
      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        blocks: cloneJson(page.items),
        ...page.pagination,
      };
      return toolOk(
        `Returned ${data.blocks.length} of ${data.totalCount} block(s) (offset=${offset}, truncated=${data.truncated}).`,
        data,
      );
    },
  );

  // 6. lookup_feature
  server.registerTool(
    "lookup_feature",
    {
      title: "Lookup Annotation Feature",
      description:
        "Look up a single annotation feature by qualified (annotationSetId, featureId) reference.",
      inputSchema: {
        ...datasetSourceInputShape,
        annotationSetId: z.string().min(1).describe("Annotation set ID containing the feature"),
        featureId: z.string().min(1).describe("Feature ID within the annotation set"),
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        feature: annotationFeatureOutputSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const result = lookupFeature(resolved.entry.prepared, {
        annotationSetId: args.annotationSetId,
        featureId: args.featureId,
      });
      if (!result.ok) {
        return toolError(
          result.diagnostics[0]?.code ?? "lookup-failed",
          result.diagnostics[0]?.message ?? "Feature lookup failed.",
          { diagnostics: mapCoreDiagnostics(result.diagnostics) },
        );
      }

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        feature: cloneJson(result.value),
      };
      return toolOk(
        `Found feature "${data.feature.id}" in ${data.feature.annotationSetId} on ${data.feature.sequence.sequenceId}:${data.feature.start}-${data.feature.end} (${data.feature.strand}).`,
        data,
      );
    },
  );

  // 7. select_block
  server.registerTool(
    "select_block",
    {
      title: "Select Synteny Block",
      description:
        "Select a synteny block and its declared memberships, pairs, observations, features, and endpoint relations with bounded pagination.",
      inputSchema: {
        ...datasetSourceInputShape,
        blockId: z.string().min(1).describe("Synteny block ID"),
        summaryOnly: z
          .boolean()
          .optional()
          .describe("When true, omit detail arrays and return block + counts only (default false)"),
        ...paginationInputShape,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        block: syntenyBlockOutputSchema,
        membershipCoverage: z.enum(["complete", "partial", "unavailable"]),
        counts: z.object({
          memberships: z.number().int().min(0),
          pairs: z.number().int().min(0),
          observations: z.number().int().min(0),
          queryFeatures: z.number().int().min(0),
          subjectFeatures: z.number().int().min(0),
          relations: z.number().int().min(0),
        }),
        memberships: z.array(membershipOutputSchema),
        pairs: z.array(anchorPairOutputSchema),
        observations: z.array(anchorObservationOutputSchema),
        queryFeatures: z.array(annotationFeatureOutputSchema),
        subjectFeatures: z.array(annotationFeatureOutputSchema),
        relations: z.array(endpointRelationOutputSchema),
        limit: z.number().int().min(1),
        offset: z.number().int().min(0),
        totalCount: z.number().int().min(0),
        truncated: z.boolean(),
        pagination: z.object({
          memberships: paginationMetaSchema,
          pairs: paginationMetaSchema,
          observations: paginationMetaSchema,
          queryFeatures: paginationMetaSchema,
          subjectFeatures: paginationMetaSchema,
          relations: paginationMetaSchema,
        }),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const sel = selectBlock(resolved.entry.prepared, args.blockId);
      if (!sel.ok) {
        return toolError(
          sel.diagnostics[0]?.code ?? "select-block-failed",
          sel.diagnostics[0]?.message ?? "Block selection failed.",
          { diagnostics: mapCoreDiagnostics(sel.diagnostics) },
        );
      }

      const { limit, offset } = resolvePagination(args.limit, args.offset);
      const summaryOnly = args.summaryOnly === true;

      const sliceOrEmpty = <T>(arr: readonly T[]) => {
        if (summaryOnly) {
          return {
            items: [] as T[],
            pagination: {
              limit,
              offset,
              totalCount: arr.length,
              truncated: arr.length > 0,
            },
          };
        }
        return paginateArray(arr, limit, offset);
      };

      const membershipsPage = sliceOrEmpty(sel.value.memberships);
      const pairsPage = sliceOrEmpty(sel.value.pairs);
      const observationsPage = sliceOrEmpty(sel.value.observations);
      const queryFeaturesPage = sliceOrEmpty(sel.value.queryFeatures);
      const subjectFeaturesPage = sliceOrEmpty(sel.value.subjectFeatures);
      const relationsPage = sliceOrEmpty(sel.value.relations);

      const truncated =
        membershipsPage.pagination.truncated ||
        pairsPage.pagination.truncated ||
        observationsPage.pagination.truncated ||
        queryFeaturesPage.pagination.truncated ||
        subjectFeaturesPage.pagination.truncated ||
        relationsPage.pagination.truncated;

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        block: cloneJson(sel.value.block),
        membershipCoverage: sel.value.membershipCoverage,
        counts: {
          memberships: sel.value.memberships.length,
          pairs: sel.value.pairs.length,
          observations: sel.value.observations.length,
          queryFeatures: sel.value.queryFeatures.length,
          subjectFeatures: sel.value.subjectFeatures.length,
          relations: sel.value.relations.length,
        },
        memberships: cloneJson(membershipsPage.items),
        pairs: cloneJson(pairsPage.items),
        observations: cloneJson(observationsPage.items),
        queryFeatures: cloneJson(queryFeaturesPage.items),
        subjectFeatures: cloneJson(subjectFeaturesPage.items),
        relations: cloneJson(relationsPage.items),
        limit,
        offset,
        totalCount: sel.value.pairs.length,
        truncated,
        pagination: {
          memberships: membershipsPage.pagination,
          pairs: pairsPage.pagination,
          observations: observationsPage.pagination,
          queryFeatures: queryFeaturesPage.pagination,
          subjectFeatures: subjectFeaturesPage.pagination,
          relations: relationsPage.pagination,
        },
      };

      return toolOk(
        `Selected block "${data.block.id}" (${data.block.orientation}, coverage=${data.membershipCoverage}): ${data.counts.pairs} pairs, ${data.counts.observations} observations (truncated=${truncated}).`,
        data,
      );
    },
  );

  // 8. select_regions
  server.registerTool(
    "select_regions",
    {
      title: "Select Coordinate Regions",
      description:
        "Select features, anchor pairs, and observations within paired query and subject genomic intervals with bounded pagination.",
      inputSchema: {
        ...datasetSourceInputShape,
        query: regionSchema.describe("Query genomic interval [start, end)"),
        subject: regionSchema.describe("Subject genomic interval [start, end)"),
        queryMode: z.enum(["contained", "overlap"]).optional(),
        subjectMode: z.enum(["contained", "overlap"]).optional(),
        summaryOnly: z.boolean().optional(),
        ...paginationInputShape,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        queryMode: z.enum(["contained", "overlap"]),
        subjectMode: z.enum(["contained", "overlap"]),
        counts: z.object({
          queryFeatures: z.number().int().min(0),
          subjectFeatures: z.number().int().min(0),
          pairs: z.number().int().min(0),
          observations: z.number().int().min(0),
        }),
        queryFeatures: z.array(annotationFeatureOutputSchema),
        subjectFeatures: z.array(annotationFeatureOutputSchema),
        pairs: z.array(anchorPairOutputSchema),
        observations: z.array(anchorObservationOutputSchema),
        limit: z.number().int().min(1),
        offset: z.number().int().min(0),
        totalCount: z.number().int().min(0),
        truncated: z.boolean(),
        pagination: z.object({
          queryFeatures: paginationMetaSchema,
          subjectFeatures: paginationMetaSchema,
          pairs: paginationMetaSchema,
          observations: paginationMetaSchema,
        }),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const request: RegionRequest = {
        query: args.query,
        subject: args.subject,
        ...(args.queryMode !== undefined ? { queryMode: args.queryMode } : {}),
        ...(args.subjectMode !== undefined ? { subjectMode: args.subjectMode } : {}),
      };
      const sel = selectRegions(resolved.entry.prepared, request);
      if (!sel.ok) {
        return toolError(
          sel.diagnostics[0]?.code ?? "select-regions-failed",
          sel.diagnostics[0]?.message ?? "Region selection failed.",
          { diagnostics: mapCoreDiagnostics(sel.diagnostics) },
        );
      }

      const { limit, offset } = resolvePagination(args.limit, args.offset);
      const summaryOnly = args.summaryOnly === true;
      const sliceOrEmpty = <T>(arr: readonly T[]) => {
        if (summaryOnly) {
          return {
            items: [] as T[],
            pagination: {
              limit,
              offset,
              totalCount: arr.length,
              truncated: arr.length > 0,
            },
          };
        }
        return paginateArray(arr, limit, offset);
      };

      const qfPage = sliceOrEmpty(sel.value.queryFeatures);
      const sfPage = sliceOrEmpty(sel.value.subjectFeatures);
      const pairsPage = sliceOrEmpty(sel.value.pairs);
      const obsPage = sliceOrEmpty(sel.value.observations);

      const truncated =
        qfPage.pagination.truncated ||
        sfPage.pagination.truncated ||
        pairsPage.pagination.truncated ||
        obsPage.pagination.truncated;

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        queryMode: sel.value.queryMode,
        subjectMode: sel.value.subjectMode,
        counts: {
          queryFeatures: sel.value.queryFeatures.length,
          subjectFeatures: sel.value.subjectFeatures.length,
          pairs: sel.value.pairs.length,
          observations: sel.value.observations.length,
        },
        queryFeatures: cloneJson(qfPage.items),
        subjectFeatures: cloneJson(sfPage.items),
        pairs: cloneJson(pairsPage.items),
        observations: cloneJson(obsPage.items),
        limit,
        offset,
        totalCount: sel.value.pairs.length,
        truncated,
        pagination: {
          queryFeatures: qfPage.pagination,
          subjectFeatures: sfPage.pagination,
          pairs: pairsPage.pagination,
          observations: obsPage.pagination,
        },
      };

      return toolOk(
        `Selected regions (${sel.value.queryMode}/${sel.value.subjectMode}): ${data.counts.pairs} pairs, ${data.counts.queryFeatures} query features, ${data.counts.subjectFeatures} subject features (truncated=${truncated}).`,
        data,
      );
    },
  );

  // 9. reduce_one_best_hit
  server.registerTool(
    "reduce_one_best_hit",
    {
      title: "Reduce One Best Hit",
      description:
        "Reduce anchor pairs to the best-scoring hit per query feature using an explicit score definition, with bounded pagination.",
      inputSchema: {
        ...datasetSourceInputShape,
        scoreDefinitionId: z.string().min(1).describe("Score definition ID present in the dataset"),
        pairIds: z.array(z.string().min(1)).optional(),
        sourceId: z.string().min(1).optional(),
        direction: z.enum(["higher-is-better", "lower-is-better"]).optional(),
        missingScore: z.enum(["rank-last", "exclude"]).optional(),
        ties: z.enum(["canonical-first", "keep-all-ties"]).optional(),
        includeDroppedPairIds: z.boolean().optional(),
        ...paginationInputShape,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        scoreDefinitionId: z.string(),
        sourceId: z.string().nullable(),
        direction: z.enum(["higher-is-better", "lower-is-better"]),
        missingScore: z.enum(["rank-last", "exclude"]),
        ties: z.enum(["canonical-first", "keep-all-ties"]),
        counts: z.object({
          inputPairs: z.number().int().min(0),
          retainedPairs: z.number().int().min(0),
          droppedPairs: z.number().int().min(0),
          queryFeatures: z.number().int().min(0),
          tiedQueries: z.number().int().min(0),
          unscoredPairs: z.number().int().min(0),
          excludedUnscoredPairs: z.number().int().min(0),
        }),
        retainedPairIds: z.array(z.string()),
        droppedPairIds: z.array(z.string()),
        limit: z.number().int().min(1),
        offset: z.number().int().min(0),
        totalCount: z.number().int().min(0),
        truncated: z.boolean(),
        droppedPagination: paginationMetaSchema,
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const request: OneBestHitRequest = {
        scoreDefinitionId: args.scoreDefinitionId,
        ...(args.pairIds !== undefined ? { pairIds: args.pairIds } : {}),
        ...(args.sourceId !== undefined ? { sourceId: args.sourceId } : {}),
        ...(args.direction !== undefined ? { direction: args.direction } : {}),
        ...(args.missingScore !== undefined ? { missingScore: args.missingScore } : {}),
        ...(args.ties !== undefined ? { ties: args.ties } : {}),
      };
      const red = reduceOneBestHit(resolved.entry.prepared, request);
      if (!red.ok) {
        return toolError(
          red.diagnostics[0]?.code ?? "reduce-failed",
          red.diagnostics[0]?.message ?? "One-best-hit reduction failed.",
          { diagnostics: mapCoreDiagnostics(red.diagnostics) },
        );
      }

      const { limit, offset } = resolvePagination(args.limit, args.offset);
      const retainedPage = paginateArray(red.value.retainedPairIds, limit, offset);
      const includeDropped = args.includeDroppedPairIds === true;
      const droppedPage = includeDropped
        ? paginateArray(red.value.droppedPairIds, limit, offset)
        : {
            items: [] as string[],
            pagination: {
              limit,
              offset,
              totalCount: red.value.droppedPairIds.length,
              truncated: red.value.droppedPairIds.length > 0,
            },
          };

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        scoreDefinitionId: red.value.scoreDefinitionId,
        sourceId: red.value.sourceId,
        direction: red.value.direction,
        missingScore: red.value.missingScore,
        ties: red.value.ties,
        counts: { ...red.value.counts },
        retainedPairIds: retainedPage.items,
        droppedPairIds: droppedPage.items,
        ...retainedPage.pagination,
        droppedPagination: droppedPage.pagination,
      };

      return toolOk(
        `One-best-hit reduction (${data.scoreDefinitionId}, ${data.direction}): retained ${data.counts.retainedPairs}/${data.counts.inputPairs} pairs (returned ${data.retainedPairIds.length}, truncated=${data.truncated}).`,
        data,
      );
    },
  );

  // 10. render_svg
  server.registerTool(
    "render_svg",
    {
      title: "Render Pure Vector SVG",
      description:
        "Render a pure-vector SVG for parallel, circular, density, micro, or dotplot views. Returns bounded inline SVG unless writes are enabled and outputPath is supplied.",
      inputSchema: {
        ...datasetSourceInputShape,
        view: z
          .enum(["parallel", "circular", "density", "micro", "dotplot"])
          .describe("SynVista chart view to render"),
        width: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport width in px (default 1200)"),
        height: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport height in px (default 600)"),
        layoutOptions: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "View-specific layout options (e.g., queryRegion for micro, side/metric for density)",
          ),
        svgOptions: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "View-specific SVG serializer options (e.g., title, background, colors, maxVectorPoints, overflowPolicy)",
          ),
        maxVectorPoints: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Dotplot vector point budget override"),
        overflowPolicy: z
          .enum(["error", "truncate", "allow"])
          .optional()
          .describe("Dotplot point overflow policy"),
        outputPath: z
          .string()
          .min(1)
          .optional()
          .describe("Optional SVG file path; ignored when disk writes are disabled"),
        overwrite: z
          .boolean()
          .optional()
          .describe("Allow overwriting an existing outputPath (default false)"),
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        mode: z.enum(["inline", "file"]),
        svg: z.string().nullable(),
        artifact: z.object({
          path: z.string().nullable(),
          bytes: z.number().int().min(0),
          sha256: z.string().min(1),
          view: z.enum(["parallel", "circular", "density", "micro", "dotplot"]),
          width: z.number(),
          height: z.number(),
          warnings: z.array(diagnosticOutputSchema),
          dotplot: z
            .object({
              totalPoints: z.number().int().min(0),
              emittedPoints: z.number().int().min(0),
              truncated: z.boolean(),
            })
            .optional(),
        }),
      },
      annotations: writeCapableAnnotations,
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const layoutExtras = args.layoutOptions ?? {};
      const width = args.width ?? layoutExtras.width ?? 1200;
      const height = args.height ?? layoutExtras.height ?? 600;
      const svgExtras = args.svgOptions ?? {};
      const warnings: Diagnostic[] = [];

      let svg: string;
      let outWidth: number;
      let outHeight: number;
      let dotplotMeta:
        { totalPoints: number; emittedPoints: number; truncated: boolean } | undefined;

      const prepared = resolved.entry.prepared;

      switch (args.view) {
        case "parallel": {
          const geo = layoutParallel(prepared, {
            ...layoutExtras,
            width,
            height,
          } as LayoutOptions);
          if (!geo.ok) {
            return toolError(
              geo.diagnostics[0]?.code ?? "layout-failed",
              geo.diagnostics[0]?.message ?? "Parallel layout failed.",
              { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
            );
          }
          warnings.push(...geo.diagnostics);
          const ser = serializeParallelSvg(geo.value, svgExtras as ParallelSvgOptions);
          if (!ser.ok) {
            return toolError(
              ser.diagnostics[0]?.code ?? "serialize-failed",
              ser.diagnostics[0]?.message ?? "Parallel SVG serialization failed.",
              { diagnostics: mapCoreDiagnostics(ser.diagnostics) },
            );
          }
          warnings.push(...ser.diagnostics);
          svg = ser.value.svg;
          outWidth = ser.value.width;
          outHeight = ser.value.height;
          break;
        }
        case "circular": {
          const geo = layoutCircular(prepared, {
            ...layoutExtras,
            width,
            height,
          } as CircularLayoutOptions);
          if (!geo.ok) {
            return toolError(
              geo.diagnostics[0]?.code ?? "layout-failed",
              geo.diagnostics[0]?.message ?? "Circular layout failed.",
              { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
            );
          }
          warnings.push(...geo.diagnostics);
          const ser = serializeCircularSvg(geo.value, svgExtras as CircularSvgOptions);
          if (!ser.ok) {
            return toolError(
              ser.diagnostics[0]?.code ?? "serialize-failed",
              ser.diagnostics[0]?.message ?? "Circular SVG serialization failed.",
              { diagnostics: mapCoreDiagnostics(ser.diagnostics) },
            );
          }
          warnings.push(...ser.diagnostics);
          svg = ser.value.svg;
          outWidth = ser.value.width;
          outHeight = ser.value.height;
          break;
        }
        case "density": {
          const geo = layoutDensity(prepared, {
            ...layoutExtras,
            width,
            height,
          } as DensityLayoutOptions);
          if (!geo.ok) {
            return toolError(
              geo.diagnostics[0]?.code ?? "layout-failed",
              geo.diagnostics[0]?.message ?? "Density layout failed.",
              { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
            );
          }
          warnings.push(...geo.diagnostics);
          const ser = serializeDensitySvg(geo.value, svgExtras as DensitySvgOptions);
          if (!ser.ok) {
            return toolError(
              ser.diagnostics[0]?.code ?? "serialize-failed",
              ser.diagnostics[0]?.message ?? "Density SVG serialization failed.",
              { diagnostics: mapCoreDiagnostics(ser.diagnostics) },
            );
          }
          warnings.push(...ser.diagnostics);
          svg = ser.value.svg;
          outWidth = ser.value.width;
          outHeight = ser.value.height;
          break;
        }
        case "micro": {
          const geo = layoutMicro(prepared, {
            ...layoutExtras,
            width,
            height,
          } as MicroLayoutOptions);
          if (!geo.ok) {
            return toolError(
              geo.diagnostics[0]?.code ?? "layout-failed",
              geo.diagnostics[0]?.message ?? "Micro layout failed.",
              { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
            );
          }
          warnings.push(...geo.diagnostics);
          const ser = serializeMicroSvg(geo.value, svgExtras as MicroSvgOptions);
          if (!ser.ok) {
            return toolError(
              ser.diagnostics[0]?.code ?? "serialize-failed",
              ser.diagnostics[0]?.message ?? "Micro SVG serialization failed.",
              { diagnostics: mapCoreDiagnostics(ser.diagnostics) },
            );
          }
          warnings.push(...ser.diagnostics);
          svg = ser.value.svg;
          outWidth = ser.value.width;
          outHeight = ser.value.height;
          break;
        }
        case "dotplot": {
          const geo = layoutDotplot(prepared, {
            ...layoutExtras,
            width,
            height,
          } as DotplotLayoutOptions);
          if (!geo.ok) {
            return toolError(
              geo.diagnostics[0]?.code ?? "layout-failed",
              geo.diagnostics[0]?.message ?? "Dotplot layout failed.",
              { diagnostics: mapCoreDiagnostics(geo.diagnostics) },
            );
          }
          warnings.push(...geo.diagnostics);
          const mergedDotplotSvgOptions: DotplotSvgOptions = {
            ...(svgExtras as DotplotSvgOptions),
            ...(args.maxVectorPoints !== undefined
              ? { maxVectorPoints: args.maxVectorPoints }
              : {}),
            ...(args.overflowPolicy !== undefined ? { overflowPolicy: args.overflowPolicy } : {}),
          };
          const ser = serializeDotplotSvg(geo.value, mergedDotplotSvgOptions);
          if (!ser.ok) {
            return toolError(
              ser.diagnostics[0]?.code ?? "serialize-failed",
              ser.diagnostics[0]?.message ?? "Dotplot SVG serialization failed.",
              { diagnostics: mapCoreDiagnostics(ser.diagnostics) },
            );
          }
          warnings.push(...ser.diagnostics);
          svg = ser.value.svg;
          outWidth = ser.value.width;
          outHeight = ser.value.height;
          dotplotMeta = {
            totalPoints: ser.value.totalPoints,
            emittedPoints: ser.value.emittedPoints,
            truncated: ser.value.truncated,
          };
          break;
        }
      }

      const encoded = Buffer.from(svg, "utf8");
      const bytes = encoded.byteLength;
      const sha256 = createHash("sha256").update(encoded).digest("hex");
      const mappedWarnings = mapCoreDiagnostics(warnings);

      if (policy.canWrite && args.outputPath !== undefined) {
        const writeRes = await writeUtf8WithinPolicy(
          policy,
          args.outputPath,
          svg,
          args.overwrite === true,
        );
        if (!writeRes.ok) {
          return toolError(writeRes.code, writeRes.message);
        }

        const data = {
          datasetRef: { ...resolved.entry.datasetRef },
          cacheHit: resolved.cacheHit,
          mode: "file" as const,
          svg: null,
          artifact: {
            path: writeRes.receipt.path,
            bytes: writeRes.receipt.bytes,
            sha256: writeRes.receipt.sha256,
            view: args.view,
            width: outWidth,
            height: outHeight,
            warnings: mappedWarnings,
            ...(dotplotMeta !== undefined ? { dotplot: dotplotMeta } : {}),
          },
        };
        return toolOk(
          `Rendered ${args.view} SVG (${outWidth}x${outHeight}, ${writeRes.receipt.bytes} bytes, sha256=${writeRes.receipt.sha256.slice(0, 12)}) to ${writeRes.receipt.path}.`,
          data,
        );
      }

      if (bytes > policy.maxInlineSvgBytes) {
        return toolError(
          "svg-inline-limit-exceeded",
          `Rendered ${args.view} SVG (${bytes} bytes) exceeds the inline cap of ${policy.maxInlineSvgBytes} bytes. Narrow the region/filters, reduce dotplot maxVectorPoints, or start synvista-mcp with --output-dir <dir> and pass outputPath.`,
          {
            view: args.view,
            bytes,
            maxInlineSvgBytes: policy.maxInlineSvgBytes,
            sha256,
            width: outWidth,
            height: outHeight,
          },
        );
      }

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        mode: "inline" as const,
        svg,
        artifact: {
          path: null,
          bytes,
          sha256,
          view: args.view,
          width: outWidth,
          height: outHeight,
          warnings: mappedWarnings,
          ...(dotplotMeta !== undefined ? { dotplot: dotplotMeta } : {}),
        },
      };
      return toolOk(
        `Rendered inline ${args.view} SVG (${outWidth}x${outHeight}, ${bytes} bytes, sha256=${sha256.slice(0, 12)}).`,
        data,
      );
    },
  );

  // 11. render_html
  server.registerTool(
    "render_html",
    {
      title: "Render Standalone Interactive HTML",
      description:
        "Render a self-contained offline interactive HTML visualization (parallel, circular, density, micro, dotplot, or linked) to disk via outputPath (requires --output-dir or --allow-write). Chart control widgets default to hidden (options.showControls=false) with clear view-specific interactive operation instructions returned in text and shown in the viewer. MCP Apps hosts can also display it inline.",
      inputSchema: {
        ...datasetSourceInputShape,
        view: interactiveViewSchema.describe("SynVista chart view to render interactively"),
        width: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport width in px (defaults by view)"),
        height: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport height in px (defaults by view)"),
        title: z.string().optional().describe("HTML title and heading"),
        description: z.string().optional().describe("Optional figure subtitle/description"),
        backend: z
          .enum(["auto", "canvas"])
          .optional()
          .describe("Preferred browser rendering backend (default auto)"),
        options: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "View-specific options (e.g., selectedBlockId, arcAllocation, metric, displayMode, queryRegion, colorBy, showControls [default false in MCP], showSummary)",
          ),
        outputPath: z
          .string()
          .min(1)
          .describe("Destination HTML file path within --output-dir or --allow-write (required)"),
        overwrite: z
          .boolean()
          .optional()
          .describe("Allow overwriting an existing outputPath (default false)"),
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        mode: z.literal("file"),
        artifact: z.object({
          path: z.string().min(1),
          bytes: z.number().int().min(0),
          sha256: z.string().min(1),
          format: z.literal("html"),
          view: interactiveViewSchema,
          width: z.number(),
          height: z.number(),
          warnings: z.array(diagnosticOutputSchema),
        }),
        viewer: viewerDescriptorSchema,
        interactionInstructions: z.string(),
      },
      annotations: writeCapableAnnotations,
      _meta: {
        ui: {
          resourceUri: MCP_APP_RESOURCE_URI,
        },
      },
    },
    async (args) => {
      if (!policy.canWrite) {
        return toolError(
          "write-disabled",
          "Disk writes are disabled. Start synvista-mcp with --output-dir <dir> or --allow-write to render standalone HTML files.",
        );
      }

      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const validated = validateInteractiveView(resolved.entry.prepared, args);
      if (!validated.ok) return validated.error;

      const { width, height, options: rawOptions, warnings } = validated;
      const backend = args.backend ?? "auto";

      const html = serializeStandaloneHtml({
        dataset: resolved.entry.dataset,
        view: args.view,
        width,
        height,
        ...(args.title !== undefined ? { title: args.title } : {}),
        ...(args.description !== undefined ? { description: args.description } : {}),
        backend,
        options: rawOptions,
        svgOptions: {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.description !== undefined ? { description: args.description } : {}),
        },
      });

      const writeRes = await writeUtf8WithinPolicy(
        policy,
        args.outputPath,
        html,
        args.overwrite === true,
      );
      if (!writeRes.ok) {
        return toolError(writeRes.code, writeRes.message);
      }

      const showControls = rawOptions.showControls === true;
      const interactionInstructions = buildInteractionInstructions(args.view, showControls);
      const controlsNote = showControls
        ? "Inline chart control widgets are enabled (showControls=true)."
        : "Chart control widgets are hidden by default (showControls=false; pass options.showControls=true to show them).";

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        mode: "file" as const,
        artifact: {
          path: writeRes.receipt.path,
          bytes: writeRes.receipt.bytes,
          sha256: writeRes.receipt.sha256,
          format: "html" as const,
          view: args.view,
          width,
          height,
          warnings: mapCoreDiagnostics(warnings),
        },
        viewer: {
          view: args.view,
          width,
          height,
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.description !== undefined ? { description: args.description } : {}),
          backend,
          options: cloneJson(rawOptions),
        },
        interactionInstructions,
      };
      return toolOk(
        `Rendered ${args.view} interactive HTML (${width}x${height}, ${writeRes.receipt.bytes} bytes, sha256=${writeRes.receipt.sha256.slice(0, 12)}) to ${writeRes.receipt.path}. ${controlsNote} ${interactionInstructions}`,
        data,
      );
    },
  );

  // 12. show_plot
  server.registerTool(
    "show_plot",
    {
      title: "Show Interactive Plot (Inline MCP App)",
      description:
        "Validate and prepare an interactive SynVista chart (parallel, circular, density, micro, dotplot, or linked) for inline MCP Apps rendering in read-only mode without writing files to disk. Chart control widgets default to hidden (options.showControls=false) with clear view-specific interactive operation instructions returned in text and shown in the viewer.",
      inputSchema: {
        ...datasetSourceInputShape,
        view: interactiveViewSchema.describe("SynVista chart view to display interactively"),
        width: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport width in px (defaults by view)"),
        height: z
          .number()
          .finite()
          .positive()
          .optional()
          .describe("Viewport height in px (defaults by view)"),
        title: z.string().optional().describe("Viewer title and heading"),
        description: z.string().optional().describe("Optional figure subtitle/description"),
        backend: z
          .enum(["auto", "canvas"])
          .optional()
          .describe("Preferred browser rendering backend (default auto)"),
        options: z
          .record(z.string(), z.unknown())
          .optional()
          .describe(
            "View-specific options (e.g., selectedBlockId, arcAllocation, metric, displayMode, queryRegion, colorBy, showControls [default false in MCP], showSummary)",
          ),
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        mode: z.literal("inline-ui"),
        view: interactiveViewSchema,
        width: z.number(),
        height: z.number(),
        title: z.string().optional(),
        description: z.string().optional(),
        backend: z.enum(["auto", "canvas"]),
        options: z.record(z.string(), z.unknown()),
        interactionInstructions: z.string(),
        warnings: z.array(diagnosticOutputSchema),
      },
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: {
          resourceUri: MCP_APP_RESOURCE_URI,
          visibility: ["model", "app"],
        },
      },
    },
    async (args) => {
      const resolved = await resolveDatasetOrError(args);
      if (!resolved.ok) return resolved.error;

      const validated = validateInteractiveView(resolved.entry.prepared, args);
      if (!validated.ok) return validated.error;

      const { width, height, options: rawOptions, warnings } = validated;
      const backend = args.backend ?? "auto";
      const showControls = rawOptions.showControls === true;
      const interactionInstructions = buildInteractionInstructions(args.view, showControls);
      const controlsNote = showControls
        ? "Inline chart control widgets are enabled (showControls=true)."
        : "Chart control widgets are hidden by default (showControls=false; pass options.showControls=true to show them).";

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        mode: "inline-ui" as const,
        view: args.view,
        width,
        height,
        ...(args.title !== undefined ? { title: args.title } : {}),
        ...(args.description !== undefined ? { description: args.description } : {}),
        backend,
        options: cloneJson(rawOptions),
        interactionInstructions,
        warnings: mapCoreDiagnostics(warnings),
      };

      return toolOk(
        `Prepared inline interactive ${args.view} chart (${width}x${height}) for dataset "${data.datasetRef.datasetId}" (${data.datasetRef.refId}). ${controlsNote} ${interactionInstructions} Selections and viewport changes in the inline viewer sync back to the assistant. If your MCP client does not support inline MCP Apps UI, use render_html (with --output-dir) for a standalone HTML file or render_svg for vector SVG.`,
        data,
      );
    },
  );

  // 13. fetch_app_dataset
  server.registerTool(
    "fetch_app_dataset",
    {
      title: "Fetch Cached Dataset for MCP App Viewer",
      description:
        "App-only tool invoked by the ui://synvista/viewer.html MCP App iframe to retrieve a cached canonical dataset by datasetRef after re-verifying file SHA-256 hashes and byte caps.",
      inputSchema: {
        datasetRef: datasetRefInputSchema,
      },
      outputSchema: {
        datasetRef: datasetRefOutputSchema,
        cacheHit: z.boolean(),
        bytes: z.number().int().min(0),
        dataset: z.record(z.string(), z.unknown()),
      },
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: {
          resourceUri: MCP_APP_RESOURCE_URI,
          visibility: ["app"],
        },
      },
    },
    async (args) => {
      const resolved = await cache.resolveFromRef(policy, args.datasetRef);
      if (!resolved.ok) {
        return toolError(resolved.code, resolved.message, {
          ...(resolved.diagnostics !== undefined
            ? { diagnostics: mapCoreDiagnostics(resolved.diagnostics) }
            : {}),
        });
      }

      const serialized = JSON.stringify(resolved.entry.dataset);
      const bytes = Buffer.byteLength(serialized, "utf8");
      if (bytes > policy.maxAppDatasetBytes) {
        return toolError(
          "app-dataset-limit-exceeded",
          `Cached dataset "${resolved.entry.datasetRef.datasetId}" (${bytes} bytes) exceeds maxAppDatasetBytes (${policy.maxAppDatasetBytes}). Restart synvista-mcp with a larger --max-app-dataset-bytes value or use render_html.`,
          {
            bytes,
            maxAppDatasetBytes: policy.maxAppDatasetBytes,
            datasetRef: { ...resolved.entry.datasetRef },
          },
        );
      }

      const data = {
        datasetRef: { ...resolved.entry.datasetRef },
        cacheHit: resolved.cacheHit,
        bytes,
        dataset: JSON.parse(serialized) as Record<string, unknown>,
      };

      return toolOk(
        `Served cached dataset "${data.datasetRef.datasetId}" (${data.datasetRef.refId}, ${bytes} bytes) to MCP App viewer.`,
        data,
      );
    },
  );

  return {
    server,
    getCacheStats: () => cache.getStats(),
  };
}
