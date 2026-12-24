import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";

const client = new Client({ name: "comparison", version: "1.0.0" });
try {
  await client.connect(
    new StdioClientTransport({
      command: resolve("node_modules/.bin/synvista-mcp"),
      args: ["--allow-root", process.cwd()],
    }),
  );
  const result = await client.callTool({
    name: "summarize_dataset",
    arguments: { datasetPath: resolve("comparison.json") },
  });
  if (result.isError) throw new Error(JSON.stringify(result.content));
  console.log(result.structuredContent.summary.counts.blocks, "blocks");
} finally {
  await client.close();
}
