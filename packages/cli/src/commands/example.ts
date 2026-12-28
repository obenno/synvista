import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { getBoolFlag, getStringArrayFlag, parseCommandArgs } from "../args.js";
import { subcommandHelpText } from "../help.js";
import { formatJson, writeOutput } from "../io.js";
import { EXIT_OK, ioError, usageError, type CliContext, type CliExitCode } from "../types.js";

const require = createRequire(import.meta.url);

export interface BundledExampleSpec {
  readonly name: string;
  readonly kind: "canonical-json" | "mcscan-bed" | "mcscan-anchors";
  readonly description: string;
}

export const BUNDLED_EXAMPLES: readonly BundledExampleSpec[] = [
  {
    name: "mixed-orientations.json",
    kind: "canonical-json",
    description: "Three synthetic blocks (forward, reverse, unknown) with 5 anchor pairs",
  },
  {
    name: "declared-vs-contained.json",
    kind: "canonical-json",
    description: "Overlap boundary dataset: 8 declared / 11 observations vs 7 contained / 10",
  },
  {
    name: "linked-inversion.json",
    kind: "canonical-json",
    description: "Three-panel linked dataset (gap, inversion, flank) with 299 anchor pairs",
  },
  {
    name: "mcscan-query.bed",
    kind: "mcscan-bed",
    description: "Six query features on sequence Q for MCscan conversion quick start",
  },
  {
    name: "mcscan-subject.bed",
    kind: "mcscan-bed",
    description: "Six subject features on sequence S for MCscan conversion quick start",
  },
  {
    name: "mcscan-seed.anchors",
    kind: "mcscan-anchors",
    description: "Two seed anchor groups (one forward, one reverse) matching mcscan-*.bed",
  },
];

const EXAMPLE_BY_NAME = new Map<string, BundledExampleSpec>(
  BUNDLED_EXAMPLES.map((entry) => [entry.name, entry]),
);

function resolveExamplePath(name: string, command: string): string {
  if (!EXAMPLE_BY_NAME.has(name)) {
    const valid = BUNDLED_EXAMPLES.map((e) => e.name).join(", ");
    throw usageError(`Unknown example "${name}". Available examples: ${valid}.`, command);
  }
  try {
    return require.resolve(`@axonflux/synvista-core/examples/${name}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw ioError(`Bundled example "${name}" could not be resolved: ${message}`, command, name);
  }
}

export async function runExample(argv: readonly string[], ctx: CliContext): Promise<CliExitCode> {
  const command = "example";
  const first = argv[0];
  if (first === undefined || first === "-h" || first === "--help") {
    writeOutput(ctx.stdout, subcommandHelpText(command) ?? "");
    return EXIT_OK;
  }

  const sub = first;
  const rest = argv.slice(1);

  if (sub === "list") {
    const parsed = parseCommandArgs(
      rest,
      {
        help: { type: "boolean", short: "h" },
        pretty: { type: "boolean" },
      },
      command,
    );
    if (getBoolFlag(parsed.values, "help")) {
      writeOutput(ctx.stdout, subcommandHelpText(command) ?? "");
      return EXIT_OK;
    }
    if (parsed.positionals.length > 0) {
      throw usageError(
        `Unexpected argument "${parsed.positionals[0]}" for "example list".`,
        command,
      );
    }
    const pretty = getBoolFlag(parsed.values, "pretty");
    const examples = await Promise.all(
      BUNDLED_EXAMPLES.map(async (entry) => {
        const path = resolveExamplePath(entry.name, command);
        const info = await stat(path);
        return {
          name: entry.name,
          kind: entry.kind,
          description: entry.description,
          bytes: info.size,
          path,
        };
      }),
    );
    writeOutput(ctx.stdout, formatJson({ ok: true, command, examples }, pretty));
    return EXIT_OK;
  }

  if (sub === "path") {
    const parsed = parseCommandArgs(
      rest,
      {
        help: { type: "boolean", short: "h" },
      },
      command,
    );
    if (getBoolFlag(parsed.values, "help")) {
      writeOutput(ctx.stdout, subcommandHelpText(command) ?? "");
      return EXIT_OK;
    }
    if (parsed.positionals.length !== 1) {
      throw usageError("Usage: synvista example path <name>", command);
    }
    const resolved = resolveExamplePath(parsed.positionals[0]!, command);
    writeOutput(ctx.stdout, `${resolved}\n`);
    return EXIT_OK;
  }

  if (sub === "copy") {
    const parsed = parseCommandArgs(
      rest,
      {
        help: { type: "boolean", short: "h" },
        pretty: { type: "boolean" },
        force: { type: "boolean" },
        file: { type: "string", multiple: true },
      },
      command,
    );
    if (getBoolFlag(parsed.values, "help")) {
      writeOutput(ctx.stdout, subcommandHelpText(command) ?? "");
      return EXIT_OK;
    }
    if (parsed.positionals.length > 1) {
      throw usageError(
        `Unexpected argument "${parsed.positionals[1]}" for "example copy".`,
        command,
      );
    }
    const pretty = getBoolFlag(parsed.values, "pretty");
    const force = getBoolFlag(parsed.values, "force");
    const requested = getStringArrayFlag(parsed.values, "file");
    const names =
      requested.length > 0 ? [...new Set(requested)] : BUNDLED_EXAMPLES.map((entry) => entry.name);
    const sources = names.map((name) => ({ name, src: resolveExamplePath(name, command) }));

    const targetDir = resolve(parsed.positionals[0] ?? ".");
    try {
      await mkdir(targetDir, { recursive: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw ioError(`Cannot create directory "${targetDir}": ${message}`, command, targetDir);
    }

    const files: Array<{
      readonly name: string;
      readonly path: string;
      readonly bytes: number;
      readonly sha256: string;
    }> = [];

    for (const { name, src } of sources) {
      const dest = join(targetDir, name);
      let bytes: Buffer;
      try {
        bytes = await readFile(src);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw ioError(`Cannot read bundled example "${name}": ${message}`, command, src);
      }
      try {
        await writeFile(dest, bytes, { flag: force ? "w" : "wx" });
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === "EEXIST") {
          throw ioError(
            `Target file already exists: "${dest}". Pass --force to overwrite.`,
            command,
            dest,
          );
        }
        const message = err instanceof Error ? err.message : String(err);
        throw ioError(`Cannot write example file "${dest}": ${message}`, command, dest);
      }
      files.push({
        name,
        path: dest,
        bytes: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    }

    writeOutput(ctx.stdout, formatJson({ ok: true, command, directory: targetDir, files }, pretty));
    return EXIT_OK;
  }

  throw usageError(
    `Unknown example subcommand "${sub}". Expected "list", "path", or "copy".`,
    command,
  );
}
