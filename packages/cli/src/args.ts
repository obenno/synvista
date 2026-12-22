import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { usageError } from "./types.js";

export interface ParsedCommandArgs {
  readonly values: Record<string, string | boolean | Array<string | boolean> | undefined>;
  readonly positionals: readonly string[];
}

export function parseCommandArgs(
  argv: readonly string[],
  options: ParseArgsOptionsConfig,
  command: string,
): ParsedCommandArgs {
  try {
    const parsed = parseArgs({
      args: [...argv],
      options,
      strict: true,
      allowPositionals: true,
    });
    return {
      values: parsed.values as Record<
        string,
        string | boolean | Array<string | boolean> | undefined
      >,
      positionals: parsed.positionals,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw usageError(message, command);
  }
}

export function getStringFlag(
  values: ParsedCommandArgs["values"],
  name: string,
): string | undefined {
  const v = values[name];
  return typeof v === "string" ? v : undefined;
}

export function getBoolFlag(values: ParsedCommandArgs["values"], name: string): boolean {
  return values[name] === true;
}

export function getStringArrayFlag(
  values: ParsedCommandArgs["values"],
  name: string,
): readonly string[] {
  const v = values[name];
  if (!Array.isArray(v)) return [];
  return v.filter((item): item is string => typeof item === "string");
}

export function requireStringFlag(
  values: ParsedCommandArgs["values"],
  name: string,
  command: string,
): string {
  const v = getStringFlag(values, name);
  if (v === undefined || v.length === 0) {
    throw usageError(`Missing required option --${name}.`, command);
  }
  return v;
}

export function parseNonNegativeInt(
  raw: string | undefined,
  flagName: string,
  command: string,
): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) {
    throw usageError(`Option --${flagName} must be a nonnegative integer (got "${raw}").`, command);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw usageError(`Option --${flagName} must be a nonnegative safe integer.`, command);
  }
  return n;
}

export function parsePositiveNumber(
  raw: string | undefined,
  flagName: string,
  command: string,
): number | undefined {
  if (raw === undefined) return undefined;
  if (raw.trim().length === 0) {
    throw usageError(`Option --${flagName} must be a positive number.`, command);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw usageError(
      `Option --${flagName} must be a positive finite number (got "${raw}").`,
      command,
    );
  }
  return n;
}

export function parseFiniteNumber(
  raw: string | undefined,
  flagName: string,
  command: string,
): number | undefined {
  if (raw === undefined) return undefined;
  if (raw.trim().length === 0) {
    throw usageError(`Option --${flagName} must be a finite number.`, command);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw usageError(`Option --${flagName} must be a finite number (got "${raw}").`, command);
  }
  return n;
}

export function parseEnumFlag<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  flagName: string,
  command: string,
): T | undefined {
  if (raw === undefined) return undefined;
  if ((allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  throw usageError(
    `Invalid value "${raw}" for --${flagName}. Expected one of: ${allowed.join(", ")}.`,
    command,
  );
}

export function resolveDatasetSource(
  positionals: readonly string[],
  inputFlag: string | undefined,
  command: string,
): string {
  if (positionals.length > 1) {
    throw usageError(
      `Unexpected extra positional arguments: ${positionals.slice(1).join(" ")}.`,
      command,
    );
  }
  const pos = positionals[0];
  if (pos !== undefined && inputFlag !== undefined) {
    throw usageError("Specify either a positional <file|-> input or --input, not both.", command);
  }
  const resolved = pos ?? inputFlag;
  if (resolved === undefined || resolved.length === 0) {
    throw usageError(
      "Missing dataset input path (provide <file>, - for stdin, or --input).",
      command,
    );
  }
  return resolved;
}

export function hasPrettyFlag(argv: readonly string[]): boolean {
  return argv.includes("--pretty");
}
