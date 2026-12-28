import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { TextDecoder } from "node:util";
import {
  prepareDataset,
  type PreparedDataset,
  type ReadonlyDataset,
} from "@axonflux/synvista-core";
import {
  domainError,
  ioError,
  type CliContext,
  type WritableLike,
  type WriteReceipt,
} from "./types.js";

const fatalUtf8 = new TextDecoder("utf-8", { fatal: true });

function formatErr(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function formatJson(value: unknown, pretty: boolean): string {
  return `${JSON.stringify(value, null, pretty ? 2 : undefined)}\n`;
}

export function writeOutput(stream: WritableLike, text: string): void {
  stream.write(text);
}

async function readStreamBytes(stream: NodeJS.ReadableStream): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<unknown>) {
    if (typeof chunk === "string") {
      chunks.push(Buffer.from(chunk, "utf8"));
    } else if (Buffer.isBuffer(chunk)) {
      chunks.push(chunk);
    } else if (chunk instanceof Uint8Array) {
      chunks.push(Buffer.from(chunk));
    } else {
      chunks.push(Buffer.from(String(chunk), "utf8"));
    }
  }
  return Buffer.concat(chunks);
}

export async function readUtf8Input(
  source: string,
  stdin: NodeJS.ReadableStream | string,
  command: string,
): Promise<string> {
  if (source === "-") {
    if (typeof stdin === "string") {
      return stdin;
    }
    let bytes: Uint8Array;
    try {
      bytes = await readStreamBytes(stdin);
    } catch (err) {
      throw ioError(`Failed to read stdin: ${formatErr(err)}`, command, "-");
    }
    try {
      return fatalUtf8.decode(bytes);
    } catch {
      throw ioError("Invalid UTF-8 encoding on stdin.", command, "-");
    }
  }

  let bytes: Uint8Array;
  try {
    bytes = await readFile(source);
  } catch (err) {
    throw ioError(`Cannot read file "${source}": ${formatErr(err)}`, command, source);
  }
  try {
    return fatalUtf8.decode(bytes);
  } catch {
    throw ioError(`Invalid UTF-8 encoding in file "${source}".`, command, source);
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function readJsonInput(
  source: string,
  stdin: NodeJS.ReadableStream | string,
  command: string,
  options?: { readonly unwrapValidationEnvelope?: boolean },
): Promise<unknown> {
  const text = await readUtf8Input(source, stdin, command);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw ioError(`Invalid JSON input (${source}): ${formatErr(err)}`, command, source);
  }

  if (
    options?.unwrapValidationEnvelope &&
    isPlainRecord(parsed) &&
    parsed["ok"] === true &&
    isPlainRecord(parsed["value"]) &&
    typeof parsed["value"]["schemaVersion"] === "string" &&
    Array.isArray(parsed["diagnostics"])
  ) {
    return parsed["value"];
  }

  return parsed;
}

export interface LoadedDataset {
  readonly dataset: ReadonlyDataset;
  readonly prepared: PreparedDataset;
}

export async function loadPreparedDataset(
  source: string,
  ctx: CliContext,
  command: string,
): Promise<LoadedDataset> {
  const raw = await readJsonInput(source, ctx.stdin, command, {
    unwrapValidationEnvelope: true,
  });
  const prep = prepareDataset(raw);
  if (!prep.ok) {
    throw domainError(
      "validation-failed",
      `Dataset validation failed with ${prep.diagnostics.length} diagnostic(s).`,
      prep.diagnostics,
      command,
    );
  }
  return {
    dataset: raw as ReadonlyDataset,
    prepared: prep.value,
  };
}

export async function writeArtifactFile(
  filePath: string,
  content: string,
  command: string,
): Promise<{ readonly path: string; readonly bytes: number; readonly sha256: string }> {
  const buf = Buffer.from(content, "utf8");
  try {
    await writeFile(filePath, buf);
  } catch (err) {
    throw ioError(`Cannot write output file "${filePath}": ${formatErr(err)}`, command, filePath);
  }
  const sha256 = createHash("sha256").update(buf).digest("hex");
  return {
    path: filePath,
    bytes: buf.byteLength,
    sha256,
  };
}

export async function emitJsonPayload(
  ctx: CliContext,
  command: string,
  payload: unknown,
  options: { readonly pretty: boolean; readonly out?: string },
): Promise<void> {
  const serialized = formatJson(payload, options.pretty);
  if (options.out !== undefined) {
    const written = await writeArtifactFile(options.out, serialized, command);
    const receipt: WriteReceipt = {
      ok: true,
      command,
      path: written.path,
      bytes: written.bytes,
      sha256: written.sha256,
    };
    writeOutput(ctx.stdout, formatJson(receipt, options.pretty));
    return;
  }
  writeOutput(ctx.stdout, serialized);
}
