import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import { convertMcscan } from "./convert.js";
import { parseAnchors, parseBed, parseChromSizes } from "./parsers.js";
import type {
  McscanConversionResult,
  McscanDiagnostic,
  McscanExplicitMapping,
  McscanRoleInput,
  McscanSourceInput,
  ParseAnchorsResult,
  ParseBedResult,
  ParseChromSizesResult,
  ScoreDefinitionInput,
  SequenceLengthInput,
} from "./types.js";

const fatalUtf8 = new TextDecoder("utf-8", { fatal: true });
const READ_CHUNK_BYTES = 64 * 1024;

export interface ReadFileOptions {
  readonly allowRoots?: readonly string[];
  readonly rejectSymlinks?: boolean;
  readonly maxBytes?: number;
  readonly id?: string;
  readonly label?: string;
}

export interface LoadedFileSource extends McscanSourceInput {
  readonly id: string;
  readonly kind: "file";
  readonly label: string;
  readonly uri: string;
  readonly sha256: string;
  readonly text: string;
}

export type ReadUtf8FileResult =
  | {
      readonly ok: true;
      readonly source: LoadedFileSource;
      readonly bytes: number;
      readonly realPath: string;
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly McscanDiagnostic[];
    };

export interface LoadMcscanRoleFilesInput {
  readonly bedPath: string;
  readonly assemblyId: string;
  readonly annotationSetId?: string;
  readonly assemblyLabel?: string;
  readonly assemblyAccession?: string | null;
  readonly annotationSetLabel?: string;
  readonly annotationSetVersion?: string | null;
  readonly featureKind?: string;
  readonly sequenceOrder?: readonly string[];
  readonly chromSizesPath?: string;
  readonly fullLengths?: Readonly<Record<string, number>> | readonly SequenceLengthInput[];
}

export interface LoadMcscanFilesInput {
  readonly datasetId: string;
  readonly revision?: string;
  readonly query: LoadMcscanRoleFilesInput;
  readonly subject: LoadMcscanRoleFilesInput;
  readonly seedPath: string;
  readonly liftedPaths?: readonly string[];
  /** When supplied, use this decoded input for a '-' path instead of opening a file. */
  readonly stdinText?: string;
  readonly minimumContainedFeaturesPerSide?: number;
  readonly scoreDefinition?: ScoreDefinitionInput;
  readonly explicitMappings?: readonly McscanExplicitMapping[];
  readonly mappingEvidencePath?: string;
  readonly allowRoots?: readonly string[];
  readonly rejectSymlinks?: boolean;
  readonly maxBytes?: number;
}

function ioError(path: string, message: string, field?: string): McscanDiagnostic {
  return {
    severity: "error",
    code: "io-error",
    message,
    path,
    ...(field !== undefined ? { field } : {}),
  };
}

function isWithinRoot(rootReal: string, targetReal: string): boolean {
  if (targetReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  return targetReal.startsWith(prefix);
}

function isWithinAnyRoot(rootsReal: readonly string[], candidateReal: string): boolean {
  return rootsReal.some((root) => isWithinRoot(root, candidateReal));
}

async function resolveContainmentCandidate(rawPath: string): Promise<{
  readonly resolvedAncestor: boolean;
  readonly candidateReal: string;
  readonly deepestFailedPath: string | null;
}> {
  const absolute = resolve(rawPath);
  const remainingSegments: string[] = [];
  let current = absolute;
  let deepestFailedPath: string | null = null;

  while (true) {
    try {
      const existingReal = await realpath(current);
      const candidateReal =
        remainingSegments.length === 0
          ? existingReal
          : join(existingReal, ...remainingSegments.reverse());
      return { resolvedAncestor: true, candidateReal, deepestFailedPath };
    } catch {
      deepestFailedPath = current;
      const parent = dirname(current);
      if (parent === current) {
        return { resolvedAncestor: false, candidateReal: absolute, deepestFailedPath };
      }
      const segment = current.slice(parent.endsWith(sep) ? parent.length : parent.length + 1);
      remainingSegments.push(segment);
      current = parent;
    }
  }
}

async function isSymbolicLinkPath(targetPath: string | null): Promise<boolean> {
  if (targetPath === null) return false;
  try {
    const info = await lstat(targetPath);
    return info.isSymbolicLink();
  } catch {
    return false;
  }
}

async function checkNoSymlinksUnderRoot(
  rootReal: string,
  rawRoot: string,
  targetPath: string,
): Promise<boolean> {
  const baseForRelative = isWithinRoot(rawRoot, targetPath)
    ? rawRoot
    : isWithinRoot(rootReal, targetPath)
      ? rootReal
      : null;
  if (baseForRelative === null) {
    return false;
  }
  const rel = relative(baseForRelative, targetPath);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) {
    return false;
  }
  if (!rel) {
    const info = await lstat(targetPath);
    return !info.isSymbolicLink();
  }
  let current = rootReal;
  for (const part of rel.split(sep)) {
    current = join(current, part);
    const info = await lstat(current);
    if (info.isSymbolicLink()) return false;
  }
  return true;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export async function readUtf8File(
  filePath: string,
  options?: ReadFileOptions,
): Promise<ReadUtf8FileResult> {
  if (typeof filePath !== "string" || !filePath.trim()) {
    return {
      ok: false,
      diagnostics: [ioError(String(filePath ?? ""), "File path must be a nonempty string.")],
    };
  }

  if (
    options?.maxBytes !== undefined &&
    (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 0)
  ) {
    return {
      ok: false,
      diagnostics: [
        ioError(filePath, "Option maxBytes must be a nonnegative safe integer.", "maxBytes"),
      ],
    };
  }

  let resolvedRoots: { rawRoot: string; rootReal: string }[] | undefined;
  if (options?.allowRoots !== undefined) {
    if (options.allowRoots.length === 0) {
      return {
        ok: false,
        diagnostics: [
          ioError(filePath, "allowRoots cannot be empty when specified.", "allowRoots"),
        ],
      };
    }
    resolvedRoots = [];
    for (const root of options.allowRoots) {
      const rawRoot = resolve(root);
      try {
        const rootReal = await realpath(rawRoot);
        resolvedRoots.push({ rawRoot, rootReal });
      } catch {
        continue;
      }
    }
    if (resolvedRoots.length === 0) {
      return {
        ok: false,
        diagnostics: [
          ioError(filePath, `Path "${filePath}" escapes all permitted root directories.`),
        ],
      };
    }
  }

  const resolvedPath = resolve(filePath);

  let targetReal: string;
  try {
    targetReal = await realpath(resolvedPath);
  } catch (err) {
    if (resolvedRoots !== undefined) {
      const allowedRootsReal = resolvedRoots.map((root) => root.rootReal);
      const { resolvedAncestor, candidateReal, deepestFailedPath } =
        await resolveContainmentCandidate(resolvedPath);
      if (
        !resolvedAncestor ||
        !isWithinAnyRoot(allowedRootsReal, candidateReal) ||
        (await isSymbolicLinkPath(deepestFailedPath))
      ) {
        return {
          ok: false,
          diagnostics: [
            ioError(filePath, `Path "${filePath}" escapes all permitted root directories.`),
          ],
        };
      }
    }
    return {
      ok: false,
      diagnostics: [
        ioError(filePath, `Cannot access file "${filePath}": ${formatErrorMessage(err)}`),
      ],
    };
  }

  if (resolvedRoots !== undefined) {
    const matchedRoots = resolvedRoots.filter(({ rootReal }) => isWithinRoot(rootReal, targetReal));
    if (matchedRoots.length === 0) {
      return {
        ok: false,
        diagnostics: [
          ioError(filePath, `Path "${filePath}" escapes all permitted root directories.`),
        ],
      };
    }
    if (options?.rejectSymlinks) {
      try {
        let directSafe = false;
        for (const matched of matchedRoots) {
          if (await checkNoSymlinksUnderRoot(matched.rootReal, matched.rawRoot, resolvedPath)) {
            directSafe = true;
            break;
          }
        }
        if (!directSafe) {
          return {
            ok: false,
            diagnostics: [
              ioError(filePath, `Path "${filePath}" traverses or resolves through a symlink.`),
            ],
          };
        }
      } catch (err) {
        return {
          ok: false,
          diagnostics: [
            ioError(filePath, `Failed symlink check for "${filePath}": ${formatErrorMessage(err)}`),
          ],
        };
      }
    }
  } else if (options?.rejectSymlinks) {
    try {
      const info = await lstat(resolvedPath);
      if (info.isSymbolicLink() || resolvedPath !== targetReal) {
        return {
          ok: false,
          diagnostics: [
            ioError(filePath, `Path "${filePath}" traverses or resolves through a symlink.`),
          ],
        };
      }
    } catch (err) {
      return {
        ok: false,
        diagnostics: [
          ioError(filePath, `Cannot inspect file "${filePath}": ${formatErrorMessage(err)}`),
        ],
      };
    }
  }

  const openFlags =
    fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fh: Awaited<ReturnType<typeof open>> | undefined;
  let bytes: Uint8Array;
  try {
    fh = await open(targetReal, openFlags);
    const fileStat = await fh.stat();
    if (!fileStat.isFile()) {
      return {
        ok: false,
        diagnostics: [ioError(filePath, `Path "${filePath}" is not a regular file.`)],
      };
    }

    if (options?.maxBytes !== undefined && fileStat.size > options.maxBytes) {
      return {
        ok: false,
        diagnostics: [
          ioError(
            filePath,
            `File "${filePath}" (${fileStat.size} bytes) exceeds maxBytes limit (${options.maxBytes}).`,
          ),
        ],
      };
    }

    if (options?.maxBytes === undefined) {
      bytes = await fh.readFile();
    } else {
      const maxBytes = options.maxBytes;
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      const chunkSize = Math.min(READ_CHUNK_BYTES, Math.max(1, maxBytes + 1));
      const buf = Buffer.allocUnsafe(chunkSize);
      while (true) {
        const remainingAllowance = maxBytes - totalBytes + 1;
        const toRead = Math.min(buf.byteLength, remainingAllowance);
        const { bytesRead } = await fh.read(buf, 0, toRead, null);
        if (bytesRead === 0) break;
        totalBytes += bytesRead;
        if (totalBytes > maxBytes) {
          return {
            ok: false,
            diagnostics: [
              ioError(
                filePath,
                `File "${filePath}" (>${maxBytes} bytes) exceeds maxBytes limit (${maxBytes}).`,
              ),
            ],
          };
        }
        chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
      }
      bytes = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, totalBytes);
    }
  } catch (err) {
    const errCode =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
    if (errCode === "ELOOP") {
      return {
        ok: false,
        diagnostics: [ioError(filePath, `Path "${filePath}" resolved to a symlink during open.`)],
      };
    }
    if (errCode === "EISDIR") {
      return {
        ok: false,
        diagnostics: [ioError(filePath, `Path "${filePath}" is not a regular file.`)],
      };
    }
    return {
      ok: false,
      diagnostics: [
        ioError(filePath, `Cannot read file "${filePath}": ${formatErrorMessage(err)}`),
      ],
    };
  } finally {
    if (fh !== undefined) {
      await fh.close();
    }
  }

  let text: string;
  try {
    text = fatalUtf8.decode(bytes);
  } catch {
    return {
      ok: false,
      diagnostics: [ioError(filePath, `Invalid UTF-8 encoding in file "${filePath}".`, "encoding")],
    };
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const label = options?.label ?? basename(filePath);
  const id = options?.id ?? label;

  return {
    ok: true,
    source: {
      id,
      kind: "file",
      label,
      uri: filePath,
      sha256,
      text,
    },
    bytes: bytes.byteLength,
    realPath: targetReal,
  };
}

export async function loadBedFile(
  filePath: string,
  options?: ReadFileOptions,
): Promise<ParseBedResult> {
  const file = await readUtf8File(filePath, options);
  if (!file.ok) {
    return { ok: false, records: [], diagnostics: file.diagnostics };
  }
  return parseBed(file.source.text, { sourceId: file.source.id });
}

export async function loadAnchorsFile(
  filePath: string,
  options?: ReadFileOptions,
): Promise<ParseAnchorsResult> {
  const file = await readUtf8File(filePath, options);
  if (!file.ok) {
    return { ok: false, groups: [], diagnostics: file.diagnostics };
  }
  return parseAnchors(file.source.text, { sourceId: file.source.id });
}

export async function loadChromSizesFile(
  filePath: string,
  options?: ReadFileOptions,
): Promise<ParseChromSizesResult> {
  const file = await readUtf8File(filePath, options);
  if (!file.ok) {
    return { ok: false, lengths: [], diagnostics: file.diagnostics };
  }
  return parseChromSizes(file.source.text, {
    sourceId: file.source.id,
    sourceLabel: file.source.label,
  });
}

function buildRoleInput(
  role: LoadMcscanRoleFilesInput,
  bed: McscanSourceInput,
  chromSizes: McscanSourceInput | undefined,
): McscanRoleInput {
  return {
    bed,
    assemblyId: role.assemblyId,
    ...(role.annotationSetId !== undefined ? { annotationSetId: role.annotationSetId } : {}),
    ...(role.assemblyLabel !== undefined ? { assemblyLabel: role.assemblyLabel } : {}),
    ...(role.assemblyAccession !== undefined ? { assemblyAccession: role.assemblyAccession } : {}),
    ...(role.annotationSetLabel !== undefined
      ? { annotationSetLabel: role.annotationSetLabel }
      : {}),
    ...(role.annotationSetVersion !== undefined
      ? { annotationSetVersion: role.annotationSetVersion }
      : {}),
    ...(role.featureKind !== undefined ? { featureKind: role.featureKind } : {}),
    ...(role.sequenceOrder !== undefined ? { sequenceOrder: role.sequenceOrder } : {}),
    ...(chromSizes !== undefined ? { chromSizes } : {}),
    ...(role.fullLengths !== undefined ? { fullLengths: role.fullLengths } : {}),
  };
}

export async function loadMcscanFiles(
  input: LoadMcscanFilesInput,
): Promise<McscanConversionResult> {
  const readOpts: ReadFileOptions = {
    ...(input.allowRoots !== undefined ? { allowRoots: input.allowRoots } : {}),
    ...(input.rejectSymlinks !== undefined ? { rejectSymlinks: input.rejectSymlinks } : {}),
    ...(input.maxBytes !== undefined ? { maxBytes: input.maxBytes } : {}),
  };

  const diagnostics: McscanDiagnostic[] = [];

  const readSource = (path: string) =>
    path === "-" && input.stdinText !== undefined
      ? { ok: true as const, source: { id: "stdin", text: input.stdinText } }
      : readUtf8File(path, readOpts);

  const [queryBed, subjectBed, seed, querySizes, subjectSizes, mappingEvidence, ...liftedResults] =
    await Promise.all([
      readSource(input.query.bedPath),
      readSource(input.subject.bedPath),
      readSource(input.seedPath),
      input.query.chromSizesPath ? readSource(input.query.chromSizesPath) : undefined,
      input.subject.chromSizesPath ? readSource(input.subject.chromSizesPath) : undefined,
      input.mappingEvidencePath
        ? readUtf8File(input.mappingEvidencePath, readOpts)
        : Promise.resolve(undefined),
      ...(input.liftedPaths ?? []).map(readSource),
    ]);

  const collect = (
    res: Awaited<ReturnType<typeof readSource>> | undefined,
  ): McscanSourceInput | undefined => {
    if (res === undefined) return undefined;
    if (!res.ok) {
      for (const diag of res.diagnostics) diagnostics.push(diag);
      return undefined;
    }
    return res.source;
  };

  const qBedSource = collect(queryBed);
  const sBedSource = collect(subjectBed);
  const seedSource = collect(seed);
  const qSizesSource = collect(querySizes);
  const sSizesSource = collect(subjectSizes);
  const evidenceSource = collect(mappingEvidence);
  const liftedSources = liftedResults.map(collect).filter((s) => s !== undefined);

  if (diagnostics.length > 0 || !qBedSource || !sBedSource || !seedSource) {
    return { ok: false, diagnostics };
  }

  return convertMcscan({
    datasetId: input.datasetId,
    ...(input.revision !== undefined ? { revision: input.revision } : {}),
    query: buildRoleInput(input.query, qBedSource, qSizesSource),
    subject: buildRoleInput(input.subject, sBedSource, sSizesSource),
    seed: seedSource,
    ...(liftedSources.length > 0 ? { lifted: liftedSources } : {}),
    ...(input.minimumContainedFeaturesPerSide !== undefined
      ? { minimumContainedFeaturesPerSide: input.minimumContainedFeaturesPerSide }
      : {}),
    ...(input.scoreDefinition !== undefined ? { scoreDefinition: input.scoreDefinition } : {}),
    ...(input.explicitMappings !== undefined ? { explicitMappings: input.explicitMappings } : {}),
    ...(evidenceSource !== undefined ? { mappingEvidence: evidenceSource } : {}),
  });
}
