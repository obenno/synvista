#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { formatCliHelp, parseCliArgs } from "./cli.js";
import { createSynvistaMcpServer } from "./server.js";
import { SERVER_NAME, SERVER_VERSION } from "./types.js";

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${SERVER_NAME}: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
    return;
  }

  if (parsed.help) {
    process.stderr.write(formatCliHelp());
    return;
  }

  if (parsed.version) {
    process.stderr.write(`${SERVER_NAME} ${SERVER_VERSION}\n`);
    return;
  }

  const handle = createSynvistaMcpServer(parsed.options);
  const transport = new StdioServerTransport();
  await handle.server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(
    `${SERVER_NAME}: fatal error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`,
  );
  process.exitCode = 1;
});
