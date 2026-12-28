import type { Diagnostic } from "@axonflux/synvista-core";
import type { McscanDiagnostic } from "@axonflux/synvista-mcscan";

export const CLI_VERSION = "0.2.1";

export const EXIT_OK = 0;
export const EXIT_DOMAIN_ERROR = 1;
export const EXIT_USAGE_OR_IO_ERROR = 2;

export type CliExitCode = typeof EXIT_OK | typeof EXIT_DOMAIN_ERROR | typeof EXIT_USAGE_OR_IO_ERROR;

export type CliDiagnostic =
  | Diagnostic
  | McscanDiagnostic
  | {
      readonly severity: "error" | "warning";
      readonly code: string;
      readonly message: string;
      readonly path?: string;
    };

export interface WritableLike {
  write(chunk: string): boolean | void;
}

export interface RunCliOptions {
  readonly stdin?: NodeJS.ReadableStream | string;
  readonly stdout?: WritableLike;
  readonly stderr?: WritableLike;
  readonly version?: string;
}

export interface CliContext {
  readonly stdin: NodeJS.ReadableStream | string;
  readonly stdout: WritableLike;
  readonly stderr: WritableLike;
  readonly version: string;
}

export interface CliErrorEnvelope {
  readonly ok: false;
  readonly command: string | null;
  readonly exitCode: typeof EXIT_DOMAIN_ERROR | typeof EXIT_USAGE_OR_IO_ERROR;
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
  readonly diagnostics: readonly CliDiagnostic[];
}

export interface WriteReceipt {
  readonly ok: true;
  readonly command: string;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ConvertReceipt extends WriteReceipt {
  readonly command: "convert";
  readonly datasetId: string;
  readonly revision: string;
  readonly schemaVersion: string;
  readonly warnings: readonly McscanDiagnostic[];
}

export type RenderFormat = "svg" | "html";
export type RenderView = "parallel" | "circular" | "density" | "micro" | "dotplot" | "linked";

export interface RenderReceipt {
  readonly ok: true;
  readonly format: RenderFormat;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly view: RenderView;
  readonly width: number;
  readonly height: number;
  readonly warnings: readonly Diagnostic[];
  readonly totalPoints?: number;
  readonly emittedPoints?: number;
  readonly truncated?: boolean;
}

export class CliFailure extends Error {
  readonly exitCode: typeof EXIT_DOMAIN_ERROR | typeof EXIT_USAGE_OR_IO_ERROR;
  readonly code: string;
  readonly command: string | null;
  readonly diagnostics: readonly CliDiagnostic[];

  constructor(options: {
    exitCode: typeof EXIT_DOMAIN_ERROR | typeof EXIT_USAGE_OR_IO_ERROR;
    code: string;
    message: string;
    command?: string | null;
    diagnostics?: readonly CliDiagnostic[];
  }) {
    super(options.message);
    this.name = "CliFailure";
    this.exitCode = options.exitCode;
    this.code = options.code;
    this.command = options.command ?? null;
    this.diagnostics = options.diagnostics ?? [];
  }
}

export function usageError(message: string, command: string | null = null): CliFailure {
  return new CliFailure({
    exitCode: EXIT_USAGE_OR_IO_ERROR,
    code: "usage-error",
    message,
    command,
    diagnostics: [{ severity: "error", code: "usage-error", message }],
  });
}

export function ioError(message: string, command: string | null = null, path?: string): CliFailure {
  return new CliFailure({
    exitCode: EXIT_USAGE_OR_IO_ERROR,
    code: "io-error",
    message,
    command,
    diagnostics: [
      {
        severity: "error",
        code: "io-error",
        message,
        ...(path !== undefined ? { path } : {}),
      },
    ],
  });
}

export function domainError(
  code: string,
  message: string,
  diagnostics: readonly CliDiagnostic[],
  command: string | null = null,
): CliFailure {
  return new CliFailure({
    exitCode: EXIT_DOMAIN_ERROR,
    code,
    message,
    command,
    diagnostics,
  });
}
