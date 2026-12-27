import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { lstat, mkdir, open, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import {
  DEFAULT_MAX_APP_DATASET_BYTES,
  DEFAULT_MAX_INLINE_SVG_BYTES,
  DEFAULT_MAX_READ_BYTES,
  type SynvistaMcpServerOptions,
  type WrittenFileReceipt,
} from "./types.js";

const fatalUtf8 = new TextDecoder("utf-8", { fatal: true });
const READ_CHUNK_BYTES = 64 * 1024;

export type PolicyErrorCode =
  | "invalid-path"
  | "path-not-allowed"
  | "symlink-not-allowed"
  | "write-disabled"
  | "file-exists"
  | "file-not-found"
  | "file-too-large"
  | "invalid-utf8"
  | "io-error";

export interface PolicyError {
  readonly ok: false;
  readonly code: PolicyErrorCode;
  readonly message: string;
  readonly path?: string;
}

export interface ReadTextSuccess {
  readonly ok: true;
  readonly realPath: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly text: string;
}

export type ReadTextResult = ReadTextSuccess | PolicyError;

export interface WriteTextSuccess {
  readonly ok: true;
  readonly receipt: WrittenFileReceipt;
}

export type WriteTextResult = WriteTextSuccess | PolicyError;

export interface ResolvedFilesystemPolicy {
  readonly allowRootsRaw: readonly string[];
  readonly outputDirRaw: string | undefined;
  readonly allowWrite: boolean;
  readonly canWrite: boolean;
  readonly maxReadBytes: number;
  readonly maxInlineSvgBytes: number;
  readonly maxAppDatasetBytes: number;
}

function isErrnoCode(err: unknown, code: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === code
  );
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  if (candidateReal === rootReal) return true;
  const prefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`;
  return candidateReal.startsWith(prefix);
}

function isWithinAnyRoot(rootsReal: readonly string[], candidateReal: string): boolean {
  return rootsReal.some((root) => isWithinRoot(root, candidateReal));
}

class DanglingSymlinkError extends Error {
  constructor(public readonly symlinkPath: string) {
    super(`Path traverses a dangling symbolic link "${symlinkPath}".`);
  }
}

async function resolveContainmentCandidate(
  rawPath: string,
): Promise<{ readonly candidateReal: string; readonly deepestFailedPath: string | null }> {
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
      return { candidateReal, deepestFailedPath };
    } catch {
      deepestFailedPath = current;
      const parent = dirname(current);
      if (parent === current) {
        return { candidateReal: absolute, deepestFailedPath };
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

async function resolveVirtualRealPath(rawPath: string): Promise<string> {
  const absolute = resolve(rawPath);
  const missingSegments: string[] = [];
  let current = absolute;

  while (true) {
    try {
      const existingReal = await realpath(current);
      return missingSegments.length === 0
        ? existingReal
        : join(existingReal, ...missingSegments.reverse());
    } catch (err) {
      if (!isErrnoCode(err, "ENOENT")) {
        throw err;
      }
      // Distinguish truly missing paths from dangling symbolic links.
      try {
        const info = await lstat(current);
        if (info.isSymbolicLink()) {
          throw new DanglingSymlinkError(current);
        }
      } catch (lstatErr) {
        if (lstatErr instanceof DanglingSymlinkError) {
          throw lstatErr;
        }
        if (!isErrnoCode(lstatErr, "ENOENT")) {
          throw lstatErr;
        }
      }
      const parent = dirname(current);
      if (parent === current) {
        return absolute;
      }
      const segment = current.slice(parent.endsWith(sep) ? parent.length : parent.length + 1);
      missingSegments.push(segment);
      current = parent;
    }
  }
}

async function resolveExistingRoots(rawRoots: readonly string[]): Promise<string[]> {
  const resolved: string[] = [];
  for (const root of rawRoots) {
    try {
      const r = await realpath(resolve(root));
      if (!resolved.includes(r)) resolved.push(r);
    } catch {
      // Skip non-existent roots for read checks.
    }
  }
  return resolved;
}

async function resolveWriteRoots(policy: ResolvedFilesystemPolicy): Promise<string[]> {
  const roots: string[] = [];
  if (policy.outputDirRaw !== undefined) {
    const outReal = await resolveVirtualRealPath(policy.outputDirRaw);
    roots.push(outReal);
  }
  if (policy.allowWrite) {
    for (const root of policy.allowRootsRaw) {
      const r = await resolveVirtualRealPath(root);
      if (!roots.includes(r)) roots.push(r);
    }
  }
  return roots;
}

export function createFilesystemPolicy(
  options?: SynvistaMcpServerOptions,
): ResolvedFilesystemPolicy {
  const allowRootsRaw =
    options?.allowRoots && options.allowRoots.length > 0
      ? options.allowRoots.map((r) => resolve(r))
      : [resolve(process.cwd())];
  const outputDirRaw = options?.outputDir !== undefined ? resolve(options.outputDir) : undefined;
  const allowWrite = options?.allowWrite === true;
  const maxReadBytes = options?.maxReadBytes ?? DEFAULT_MAX_READ_BYTES;
  const maxInlineSvgBytes = options?.maxInlineSvgBytes ?? DEFAULT_MAX_INLINE_SVG_BYTES;
  const maxAppDatasetBytes = options?.maxAppDatasetBytes ?? DEFAULT_MAX_APP_DATASET_BYTES;

  if (!Number.isSafeInteger(maxReadBytes) || maxReadBytes <= 0) {
    throw new RangeError("maxReadBytes must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(maxInlineSvgBytes) || maxInlineSvgBytes <= 0) {
    throw new RangeError("maxInlineSvgBytes must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(maxAppDatasetBytes) || maxAppDatasetBytes <= 0) {
    throw new RangeError("maxAppDatasetBytes must be a positive safe integer.");
  }

  return {
    allowRootsRaw,
    outputDirRaw,
    allowWrite,
    canWrite: allowWrite || outputDirRaw !== undefined,
    maxReadBytes,
    maxInlineSvgBytes,
    maxAppDatasetBytes,
  };
}

async function readRegularFileBounded(
  targetReal: string,
  displayPath: string,
  maxReadBytes: number,
  isCached: boolean,
): Promise<{ readonly ok: true; readonly bytes: Uint8Array } | PolicyError> {
  const openFlags =
    fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fh: Awaited<ReturnType<typeof open>> | undefined;
  try {
    fh = await open(targetReal, openFlags);
    const fileStat = await fh.stat();
    if (!fileStat.isFile()) {
      return {
        ok: false,
        code: "invalid-path",
        message: isCached
          ? `Cached path "${displayPath}" is no longer a regular file.`
          : `Path "${displayPath}" is not a regular file.`,
        path: displayPath,
      };
    }
    if (fileStat.size > maxReadBytes) {
      return {
        ok: false,
        code: "file-too-large",
        message: isCached
          ? `Cached file "${displayPath}" (${fileStat.size} bytes) now exceeds maxReadBytes (${maxReadBytes}).`
          : `File "${displayPath}" (${fileStat.size} bytes) exceeds maxReadBytes (${maxReadBytes}).`,
        path: displayPath,
      };
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const chunkSize = Math.min(READ_CHUNK_BYTES, Math.max(1, maxReadBytes + 1));
    const buf = Buffer.allocUnsafe(chunkSize);
    while (true) {
      const remainingAllowance = maxReadBytes - totalBytes + 1;
      const toRead = Math.min(buf.byteLength, remainingAllowance);
      const { bytesRead } = await fh.read(buf, 0, toRead, null);
      if (bytesRead === 0) break;
      totalBytes += bytesRead;
      if (totalBytes > maxReadBytes) {
        return {
          ok: false,
          code: "file-too-large",
          message: isCached
            ? `Cached file "${displayPath}" (>${maxReadBytes} bytes) now exceeds maxReadBytes (${maxReadBytes}).`
            : `File "${displayPath}" (>${maxReadBytes} bytes) exceeds maxReadBytes (${maxReadBytes}).`,
          path: displayPath,
        };
      }
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
    const rawBytes = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, totalBytes);
    return { ok: true, bytes: rawBytes };
  } catch (err) {
    if (isErrnoCode(err, "ELOOP")) {
      return {
        ok: false,
        code: "path-not-allowed",
        message: isCached
          ? `Cached path "${displayPath}" resolved to a symbolic link during open.`
          : `Path "${displayPath}" resolved to a symbolic link during open.`,
        path: displayPath,
      };
    }
    if (isErrnoCode(err, "EISDIR")) {
      return {
        ok: false,
        code: "invalid-path",
        message: isCached
          ? `Cached path "${displayPath}" is no longer a regular file.`
          : `Path "${displayPath}" is not a regular file.`,
        path: displayPath,
      };
    }
    if (isErrnoCode(err, "ENOENT")) {
      return {
        ok: false,
        code: "file-not-found",
        message: isCached
          ? `Cached file "${displayPath}" is no longer accessible: ${formatError(err)}`
          : `File "${displayPath}" does not exist.`,
        path: displayPath,
      };
    }
    return {
      ok: false,
      code: "io-error",
      message: isCached
        ? `Cannot re-verify cached file "${displayPath}": ${formatError(err)}`
        : `Cannot read file "${displayPath}": ${formatError(err)}`,
      path: displayPath,
    };
  } finally {
    if (fh !== undefined) {
      await fh.close();
    }
  }
}

export async function readUtf8WithinPolicy(
  policy: ResolvedFilesystemPolicy,
  filePath: string,
): Promise<ReadTextResult> {
  if (typeof filePath !== "string" || filePath.trim().length === 0 || filePath.includes("\0")) {
    return {
      ok: false,
      code: "invalid-path",
      message: "File path must be a nonempty UTF-8 string without null bytes.",
      path: String(filePath ?? ""),
    };
  }

  const allowedRootsReal = await resolveExistingRoots(policy.allowRootsRaw);
  if (allowedRootsReal.length === 0) {
    return {
      ok: false,
      code: "path-not-allowed",
      message: "No permitted --allow-root directories exist on disk.",
      path: filePath,
    };
  }

  const resolvedPath = resolve(filePath);
  let targetReal: string;
  try {
    targetReal = await realpath(resolvedPath);
  } catch (err) {
    // Always verify containment before disclosing any OS error (ENOENT, ENOTDIR, EACCES, ELOOP, etc.).
    const { candidateReal, deepestFailedPath } = await resolveContainmentCandidate(resolvedPath);
    if (!isWithinAnyRoot(allowedRootsReal, candidateReal)) {
      return {
        ok: false,
        code: "path-not-allowed",
        message: `Path "${filePath}" is outside all permitted --allow-root directories.`,
        path: filePath,
      };
    }
    if (isErrnoCode(err, "ENOENT")) {
      // Distinguish genuinely missing files inside allowRoots from dangling symlinks.
      try {
        const virtualReal = await resolveVirtualRealPath(resolvedPath);
        if (!isWithinAnyRoot(allowedRootsReal, virtualReal)) {
          return {
            ok: false,
            code: "path-not-allowed",
            message: `Path "${filePath}" is outside all permitted --allow-root directories.`,
            path: filePath,
          };
        }
      } catch {
        return {
          ok: false,
          code: "path-not-allowed",
          message: `Path "${filePath}" cannot be resolved within permitted --allow-root directories.`,
          path: filePath,
        };
      }
      return {
        ok: false,
        code: "file-not-found",
        message: `File "${filePath}" does not exist.`,
        path: filePath,
      };
    }
    if (await isSymbolicLinkPath(deepestFailedPath)) {
      return {
        ok: false,
        code: "path-not-allowed",
        message: `Path "${filePath}" cannot be resolved within permitted --allow-root directories.`,
        path: filePath,
      };
    }
    return {
      ok: false,
      code: "io-error",
      message: `Cannot access file "${filePath}": ${formatError(err)}`,
      path: filePath,
    };
  }

  if (!isWithinAnyRoot(allowedRootsReal, targetReal)) {
    return {
      ok: false,
      code: "path-not-allowed",
      message: `Path "${filePath}" resolves outside all permitted --allow-root directories.`,
      path: filePath,
    };
  }

  const readRes = await readRegularFileBounded(targetReal, filePath, policy.maxReadBytes, false);
  if (!readRes.ok) {
    return readRes;
  }
  const rawBytes = readRes.bytes;

  let text: string;
  try {
    text = fatalUtf8.decode(rawBytes);
  } catch {
    return {
      ok: false,
      code: "invalid-utf8",
      message: `File "${filePath}" is not valid UTF-8.`,
      path: filePath,
    };
  }

  const sha256 = createHash("sha256").update(rawBytes).digest("hex");
  return {
    ok: true,
    realPath: targetReal,
    sha256,
    bytes: rawBytes.byteLength,
    text,
  };
}

export async function statAndHashWithinPolicy(
  policy: ResolvedFilesystemPolicy,
  realPath: string,
): Promise<{ ok: true; sha256: string } | PolicyError> {
  const allowedRootsReal = await resolveExistingRoots(policy.allowRootsRaw);
  if (!isWithinAnyRoot(allowedRootsReal, realPath)) {
    return {
      ok: false,
      code: "path-not-allowed",
      message: `Cached path "${realPath}" is no longer within permitted --allow-root directories.`,
      path: realPath,
    };
  }

  let currentReal: string;
  try {
    currentReal = await realpath(realPath);
  } catch (err) {
    return {
      ok: false,
      code: isErrnoCode(err, "ENOENT") ? "file-not-found" : "io-error",
      message: `Cached file "${realPath}" is no longer accessible: ${formatError(err)}`,
      path: realPath,
    };
  }

  if (!isWithinAnyRoot(allowedRootsReal, currentReal)) {
    return {
      ok: false,
      code: "path-not-allowed",
      message: `Cached path "${realPath}" now resolves outside permitted --allow-root directories.`,
      path: realPath,
    };
  }

  const readRes = await readRegularFileBounded(currentReal, realPath, policy.maxReadBytes, true);
  if (!readRes.ok) {
    return readRes;
  }
  const sha256 = createHash("sha256").update(readRes.bytes).digest("hex");
  return { ok: true, sha256 };
}

export async function writeUtf8WithinPolicy(
  policy: ResolvedFilesystemPolicy,
  outputPath: string,
  content: string,
  overwrite: boolean = false,
): Promise<WriteTextResult> {
  if (!policy.canWrite) {
    return {
      ok: false,
      code: "write-disabled",
      message:
        "Disk writes are disabled. Start synvista-mcp with --output-dir <dir> or --allow-write to write files.",
      path: outputPath,
    };
  }

  if (
    typeof outputPath !== "string" ||
    outputPath.trim().length === 0 ||
    outputPath.includes("\0")
  ) {
    return {
      ok: false,
      code: "invalid-path",
      message: "outputPath must be a nonempty UTF-8 string without null bytes.",
      path: String(outputPath ?? ""),
    };
  }

  let permittedWriteRootsReal: string[];
  try {
    permittedWriteRootsReal = await resolveWriteRoots(policy);
  } catch (err) {
    if (err instanceof DanglingSymlinkError) {
      return {
        ok: false,
        code: "symlink-not-allowed",
        message: `Configured write root traverses a dangling symbolic link: ${formatError(err)}`,
        path: outputPath,
      };
    }
    return {
      ok: false,
      code: "io-error",
      message: `Cannot resolve permitted write directories: ${formatError(err)}`,
      path: outputPath,
    };
  }
  if (permittedWriteRootsReal.length === 0) {
    return {
      ok: false,
      code: "write-disabled",
      message: "No permitted write directories are configured.",
      path: outputPath,
    };
  }

  // Relative outputPath resolves against explicit --output-dir when configured, otherwise cwd.
  const targetResolved = isAbsolute(outputPath)
    ? resolve(outputPath)
    : policy.outputDirRaw !== undefined
      ? resolve(policy.outputDirRaw, outputPath)
      : resolve(outputPath);

  // Resolve virtual realpath and verify write-root containment BEFORE any lstat disclosure
  // so paths outside permitted write roots cannot reveal existence, type, or symlink status.
  let targetRealCandidate: string;
  try {
    targetRealCandidate = await resolveVirtualRealPath(targetResolved);
  } catch (err) {
    if (err instanceof DanglingSymlinkError) {
      let danglingInsideWriteRoot = false;
      try {
        const danglingParentReal = await resolveVirtualRealPath(dirname(err.symlinkPath));
        danglingInsideWriteRoot = isWithinAnyRoot(permittedWriteRootsReal, danglingParentReal);
      } catch {
        danglingInsideWriteRoot = false;
      }
      if (!danglingInsideWriteRoot) {
        return {
          ok: false,
          code: "path-not-allowed",
          message: `Output path "${outputPath}" escapes all permitted write directories.`,
          path: outputPath,
        };
      }
      return {
        ok: false,
        code: "symlink-not-allowed",
        message: `Refusing to write through dangling symbolic link in "${outputPath}".`,
        path: outputPath,
      };
    }
    // Verify containment before disclosing any OS error (ENOTDIR, EACCES, ELOOP, etc.).
    const { candidateReal, deepestFailedPath } = await resolveContainmentCandidate(targetResolved);
    if (!isWithinAnyRoot(permittedWriteRootsReal, candidateReal)) {
      return {
        ok: false,
        code: "path-not-allowed",
        message: `Output path "${outputPath}" escapes all permitted write directories.`,
        path: outputPath,
      };
    }
    if (await isSymbolicLinkPath(deepestFailedPath)) {
      return {
        ok: false,
        code: "symlink-not-allowed",
        message: `Refusing to write through symbolic link in "${outputPath}".`,
        path: outputPath,
      };
    }
    return {
      ok: false,
      code: "io-error",
      message: `Cannot resolve output path "${outputPath}": ${formatError(err)}`,
      path: outputPath,
    };
  }

  if (!isWithinAnyRoot(permittedWriteRootsReal, targetRealCandidate)) {
    // Only if the lexical parent itself is inside a permitted write root may we report
    // that the leaf entry inside the write root is a symlink escaping the root.
    try {
      const parentReal = await resolveVirtualRealPath(dirname(targetResolved));
      if (isWithinAnyRoot(permittedWriteRootsReal, parentReal)) {
        const info = await lstat(targetResolved);
        if (info.isSymbolicLink()) {
          return {
            ok: false,
            code: "symlink-not-allowed",
            message: `Refusing to write to symbolic link "${outputPath}".`,
            path: outputPath,
          };
        }
      }
    } catch {
      // Fall through to uniform path-not-allowed.
    }
    return {
      ok: false,
      code: "path-not-allowed",
      message: `Output path "${outputPath}" escapes all permitted write directories.`,
      path: outputPath,
    };
  }

  // Ensure target is not the write root directory itself.
  if (permittedWriteRootsReal.includes(targetRealCandidate)) {
    return {
      ok: false,
      code: "invalid-path",
      message: `Output path "${outputPath}" resolves to a directory root, not a file.`,
      path: outputPath,
    };
  }

  // Now that target is verified inside permitted write roots, reject existing symlinks or non-files.
  let targetExists = false;
  try {
    const info = await lstat(targetResolved);
    targetExists = true;
    if (info.isSymbolicLink()) {
      return {
        ok: false,
        code: "symlink-not-allowed",
        message: `Refusing to write to symbolic link "${outputPath}".`,
        path: outputPath,
      };
    }
    if (!info.isFile()) {
      return {
        ok: false,
        code: "invalid-path",
        message: `Target path "${outputPath}" exists and is not a regular file.`,
        path: outputPath,
      };
    }
  } catch (err) {
    if (!isErrnoCode(err, "ENOENT")) {
      return {
        ok: false,
        code: "io-error",
        message: `Cannot inspect output path "${outputPath}": ${formatError(err)}`,
        path: outputPath,
      };
    }
  }

  if (targetExists && !overwrite) {
    return {
      ok: false,
      code: "file-exists",
      message: `Output file "${outputPath}" already exists. Pass overwrite: true to replace it.`,
      path: outputPath,
    };
  }

  const parentDir = dirname(targetRealCandidate);
  try {
    await mkdir(parentDir, { recursive: true });
    const verifiedParentReal = await realpath(parentDir);
    if (!isWithinAnyRoot(permittedWriteRootsReal, verifiedParentReal)) {
      return {
        ok: false,
        code: "path-not-allowed",
        message: `Output parent directory for "${outputPath}" escapes permitted write directories.`,
        path: outputPath,
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: "io-error",
      message: `Cannot prepare output directory for "${outputPath}": ${formatError(err)}`,
      path: outputPath,
    };
  }

  const encoded = Buffer.from(content, "utf8");
  try {
    if (!overwrite) {
      await writeFile(targetRealCandidate, encoded, { flag: "wx" });
    } else {
      const openFlags =
        fsConstants.O_WRONLY |
        fsConstants.O_CREAT |
        (fsConstants.O_NOFOLLOW ?? 0) |
        (fsConstants.O_NONBLOCK ?? 0);
      let fh: Awaited<ReturnType<typeof open>> | undefined;
      try {
        fh = await open(targetRealCandidate, openFlags);
        const fhStat = await fh.stat();
        if (!fhStat.isFile()) {
          return {
            ok: false,
            code: "invalid-path",
            message: `Target path "${outputPath}" exists and is not a regular file.`,
            path: outputPath,
          };
        }
        await fh.truncate(0);
        await fh.writeFile(encoded);
      } finally {
        if (fh !== undefined) {
          await fh.close();
        }
      }
    }
  } catch (err) {
    if (isErrnoCode(err, "ELOOP")) {
      return {
        ok: false,
        code: "symlink-not-allowed",
        message: `Refusing to overwrite symbolic link "${outputPath}".`,
        path: outputPath,
      };
    }
    if (isErrnoCode(err, "EISDIR") || isErrnoCode(err, "ENXIO")) {
      return {
        ok: false,
        code: "invalid-path",
        message: `Target path "${outputPath}" exists and is not a regular file.`,
        path: outputPath,
      };
    }
    if (isErrnoCode(err, "EEXIST")) {
      return {
        ok: false,
        code: "file-exists",
        message: `Output file "${outputPath}" already exists. Pass overwrite: true to replace it.`,
        path: outputPath,
      };
    }
    return {
      ok: false,
      code: "io-error",
      message: `Failed to write file "${outputPath}": ${formatError(err)}`,
      path: outputPath,
    };
  }

  let finalRealPath: string;
  try {
    finalRealPath = await realpath(targetRealCandidate);
  } catch (err) {
    return {
      ok: false,
      code: "io-error",
      message: `Failed to verify written file "${outputPath}": ${formatError(err)}`,
      path: outputPath,
    };
  }
  const sha256 = createHash("sha256").update(encoded).digest("hex");
  return {
    ok: true,
    receipt: {
      path: finalRealPath,
      bytes: encoded.byteLength,
      sha256,
    },
  };
}
