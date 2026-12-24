import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { copyFileSync } from "node:fs";
import assert from "node:assert/strict";
import { withConsumer, read } from "../../docs/site/consumer.mjs";

const dist = `docs/site/dist/synvista/v${process.env.SYNVISTA_DOCS_VERSION ?? "0.1.0"}`;
await withConsumer(async (cwd) => {
  if (process.env.SYNVISTA_DOCS_ARCHIVES) {
    const expected = process.env.SYNVISTA_DOCS_VERSION ?? "0.1.0";
    for (const pkg of ["core", "browser", "cli", "shiny", "mcscan", "mcp"]) {
      assert.equal(
        JSON.parse(read(join(cwd, "node_modules/@synvista", pkg, "package.json"))).version,
        expected,
      );
    }
    console.log(`PASS all six installed ${expected} rehearsal archives`);
  }
  const run = (command, args) =>
    execFileSync(command, args, { cwd, encoding: "utf8", timeout: 30000 });
  for (const file of ["comparison.json", "pipeline.sh"])
    copyFileSync(join(dist, file), join(cwd, file));
  const receipts = run("sh", ["pipeline.sh"]);
  assert.match(receipts, /"ok":\s*true/);
  assert.match(read(join(cwd, "figure.svg")), /<svg/);
  console.log("PASS CLI pipeline and SVG");
  copyFileSync(join(dist, "client.mjs"), join(cwd, "client.mjs"));
  assert.match(run(process.execPath, ["client.mjs"]), /3 blocks/);
  console.log("PASS local stdio MCP tools");
  copyFileSync(join(dist, "browser.ts"), join(cwd, "browser.ts"));
  run(join(process.cwd(), "node_modules/.bin/tsc"), [
    "--noEmit",
    "--strict",
    "--module",
    "ESNext",
    "--moduleResolution",
    "bundler",
    "--target",
    "ES2022",
    "browser.ts",
  ]);
  console.log("PASS TypeScript");
  for (const file of ["counts.mjs", "reference-scores.json"])
    copyFileSync(join(dist, file), join(cwd, file));
  assert.equal(run(process.execPath, ["counts.mjs"]).trim(), "Declared 8 11\nContained 7 10");
  console.log("PASS declared vs. contained example");
  const html = read(join(dist, "reference.html"));
  for (const name of ["core", "browser", "mcscan", "mcscan/node", "cli", "mcp", "shiny", "R"]) {
    const entries = [...html.matchAll(/<h3 data-api="([^"]+)" id="([^"]+)">/g)]
      .filter(([, key]) => key === name)
      .map(([, , id]) => id);
    const exports =
      name === "R"
        ? [...read("r/NAMESPACE").matchAll(/^export\((\w+)\)$/gm)].map(([, id]) => id)
        : JSON.parse(
            run(process.execPath, [
              "--input-type=module",
              "-e",
              `console.log(JSON.stringify(Object.keys(await import("@synvista/${name}"))))`,
            ]),
          );
    assert.deepEqual(entries.sort(), exports.sort(), `API coverage: ${name}`);
    console.log(`PASS ${entries.length} ${name} exports`);
  }
});
