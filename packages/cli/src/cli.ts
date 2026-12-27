import { hasPrettyFlag } from "./args.js";
import { runConvert } from "./commands/convert.js";
import { runExample } from "./commands/example.js";
import { runBlocks, runLookup, runReduce, runSelect, runSummarize } from "./commands/query.js";
import { runRender } from "./commands/render.js";
import { runValidate } from "./commands/validate.js";
import { rootHelpText } from "./help.js";
import { formatJson, writeOutput } from "./io.js";
import {
  CLI_VERSION,
  CliFailure,
  EXIT_OK,
  EXIT_USAGE_OR_IO_ERROR,
  usageError,
  type CliContext,
  type CliErrorEnvelope,
  type CliExitCode,
  type RunCliOptions,
} from "./types.js";

function emitError(ctx: CliContext, err: CliFailure, pretty: boolean): CliExitCode {
  const envelope: CliErrorEnvelope = {
    ok: false,
    command: err.command,
    exitCode: err.exitCode,
    error: {
      code: err.code,
      message: err.message,
    },
    diagnostics: err.diagnostics,
  };
  writeOutput(ctx.stderr, formatJson(envelope, pretty));
  return err.exitCode;
}

export async function runCli(
  argv: readonly string[],
  options?: RunCliOptions,
): Promise<CliExitCode> {
  const ctx: CliContext = {
    stdin: options?.stdin ?? process.stdin,
    stdout: options?.stdout ?? process.stdout,
    stderr: options?.stderr ?? process.stderr,
    version: options?.version ?? CLI_VERSION,
  };
  const pretty = hasPrettyFlag(argv);

  try {
    const first = argv[0];
    if (first === undefined || first === "-h" || first === "--help" || first === "help") {
      writeOutput(ctx.stdout, rootHelpText(ctx.version));
      return EXIT_OK;
    }
    if (first === "-v" || first === "--version") {
      writeOutput(ctx.stdout, `synvista ${ctx.version}\n`);
      return EXIT_OK;
    }

    const rest = argv.slice(1);
    switch (first) {
      case "convert":
        return await runConvert(rest, ctx);
      case "validate":
        return await runValidate(rest, ctx);
      case "summarize":
        return await runSummarize(rest, ctx);
      case "blocks":
        return await runBlocks(rest, ctx);
      case "lookup":
        return await runLookup(rest, ctx);
      case "select":
        return await runSelect(rest, ctx);
      case "reduce":
        return await runReduce(rest, ctx);
      case "render":
        return await runRender(rest, ctx);
      case "example":
        return await runExample(rest, ctx);
      default:
        throw usageError(`Unknown command "${first}". Run "synvista --help" for usage.`, null);
    }
  } catch (err) {
    if (err instanceof CliFailure) {
      return emitError(ctx, err, pretty);
    }
    const message = err instanceof Error ? err.message : String(err);
    return emitError(
      ctx,
      new CliFailure({
        exitCode: EXIT_USAGE_OR_IO_ERROR,
        code: "internal-error",
        message,
        command: null,
        diagnostics: [{ severity: "error", code: "internal-error", message }],
      }),
      pretty,
    );
  }
}
