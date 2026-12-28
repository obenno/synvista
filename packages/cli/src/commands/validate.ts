import { validateDataset } from "@axonflux/synvista-core";
import { getBoolFlag, getStringFlag, parseCommandArgs, resolveDatasetSource } from "../args.js";
import { subcommandHelpText } from "../help.js";
import { emitJsonPayload, readJsonInput, writeOutput } from "../io.js";
import { domainError, EXIT_OK, usageError, type CliContext, type CliExitCode } from "../types.js";

export async function runValidate(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "validate";
  const parsed = parseCommandArgs(
    argv,
    {
      help: { type: "boolean", short: "h" },
      input: { type: "string" },
      out: { type: "string", short: "o" },
      pretty: { type: "boolean" },
      "pass-through": { type: "boolean" },
      "summary-only": { type: "boolean" },
    },
    command,
  );

  if (getBoolFlag(parsed.values, "help")) {
    writeOutput(ctx.stdout, subcommandHelpText(command)!);
    return EXIT_OK;
  }

  const passThrough = getBoolFlag(parsed.values, "pass-through");
  const summaryOnly = getBoolFlag(parsed.values, "summary-only");
  if (passThrough && summaryOnly) {
    throw usageError("Cannot combine --pass-through and --summary-only.", command);
  }

  const source = resolveDatasetSource(
    parsed.positionals,
    getStringFlag(parsed.values, "input"),
    command,
  );
  const pretty = getBoolFlag(parsed.values, "pretty");
  const out = getStringFlag(parsed.values, "out");

  const raw = await readJsonInput(source, ctx.stdin, command, {
    unwrapValidationEnvelope: false,
  });

  const result = validateDataset(raw);
  if (!result.ok) {
    throw domainError(
      "validation-failed",
      `Dataset validation failed with ${result.diagnostics.length} diagnostic(s).`,
      result.diagnostics,
      command,
    );
  }

  const payload = passThrough
    ? result.value
    : summaryOnly
      ? {
          ok: true,
          datasetId: result.value.datasetId,
          revision: result.value.revision,
          schemaVersion: result.value.schemaVersion,
          diagnostics: result.diagnostics,
        }
      : result;

  await emitJsonPayload(ctx, command, payload, {
    pretty,
    ...(out !== undefined ? { out } : {}),
  });

  return EXIT_OK;
}
