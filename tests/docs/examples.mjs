import { execFileSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { readdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { withConsumer, read, packages, version } from "../../docs/site/consumer.mjs";
import { guide } from "../../docs/site/paths.mjs";

const dist = `docs/site/dist${guide}`;
const release = JSON.parse(read("packages/browser/package.json")).version;
const label = `v${process.env.SYNVISTA_DOCS_VERSION ?? release}`;
const redirect = read(join(dist, "..", "index.html"));
assert(redirect.includes(`href="${label}/"`));
assert(redirect.includes(`SynVista ${label}`));
// Keep artwork URLs such as brush-preview.svg and the interactive brush API.
const temporary =
  /\b(?:preview(?!\.svg)|pre[- ]?release|staging|rehearsal|approval|pending|unpublished|release candidate|internal build|local builds?)\b/i;
for (const file of ["../index.html", ...readdirSync(dist)]) {
  if (!/\.(html|md|txt)$/.test(file) || file === "third-party.md" || file === "license.txt")
    continue;
  const match = read(join(dist, file)).match(temporary);
  assert(!match, `${file} contains temporary release wording: ${match?.[0]}`);
}
const index = read(join(dist, "llms.txt"));
assert(index.startsWith(`# SynVista ${label}\n`));
assert(index.includes(`(${guide}reference.md)`));
assert(read(join(dist, "export.md")).includes(`version ${version}`));
for (const file of readdirSync(dist).filter((name) => name.endsWith(".html"))) {
  const page = read(join(dist, file));
  assert(page.includes(`SynVista ${label}</title>`), file);
  if (file === "404.html") continue;
  const mirror = file.replace(/\.html$/, ".md");
  assert(page.includes(`href="${guide}${mirror}"`), file);
  assert(read(join(dist, mirror)).includes(`SynVista ${label}`), mirror);
}
console.log(`PASS ${label} redirect, metadata, Markdown and API index`);

const setup = read(join(dist, "setup.md"));
const pins = setup.match(/@axonflux\/synvista-[a-z]+@[^\s]+/g) ?? [];
const { workspaces } = JSON.parse(read("package.json"));
const expected = workspaces.map((path) => JSON.parse(read(`${path}/package.json`)).name);
assert.deepEqual(pins.sort(), expected.map((name) => `${name}@${version}`).sort());
assert.match(setup, /npm install --save-exact/);
assert.match(setup, /npm ls --depth=0/);
const r = read(join(dist, "r.md"));
assert(r.includes('"https://obenno.r-universe.dev"'));
assert(r.includes(`packages["synvista", "Version"] == "${version}"`));
assert(r.includes("pak::repo_add(obenno = repo)"));
assert(r.includes('pak::pkg_install("synvista")'));
assert(r.includes(`as.character(packageVersion("synvista")) == "${version}"`));

await withConsumer(async (cwd) => {
  if (process.env.SYNVISTA_DOCS_ARCHIVES) {
    for (const pkg of packages) {
      assert.equal(
        JSON.parse(read(join(cwd, "node_modules/@axonflux", `synvista-${pkg}`, "package.json")))
          .version,
        version,
      );
    }
    console.log(`PASS all six installed ${version} rehearsal archives`);
  }
  const env = {
    ...process.env,
    PATH: `${join(cwd, "node_modules/.bin")}${delimiter}${process.env.PATH ?? ""}`,
  };
  const run = (command, args) =>
    execFileSync(command, args, { cwd, env, encoding: "utf8", timeout: 30000 });
  const installed = run("npm", ["ls", "--depth=0"]);
  for (const name of expected) assert(installed.includes(`${name}@${release}`), name);
  const schema = run(process.execPath, [
    "--input-type=module",
    "-e",
    'import { schemaVersion } from "@axonflux/synvista-core"; console.log(schemaVersion)',
  ]).trim();
  assert.equal(JSON.parse(read(join(dist, "mixed-orientations.json"))).schemaVersion, schema);
  assert(read(join(dist, "inputs.md")).includes(`\`schemaVersion\` set to \`${schema}\``));
  console.log("PASS npm install targets and local version check");
  const quickStartsMd = read(join(dist, "quick-starts.md"));
  const shBlocks = [...quickStartsMd.matchAll(/```sh\n([\s\S]*?)\n```/g)].map(([, code]) => code);
  assert.equal(shBlocks.length, 3, "quick-starts.md should contain 3 inline sh command blocks");
  const [convertCmd, pipelineCmd, htmlCmd] = shBlocks;
  run("sh", ["-eu", "-c", convertCmd]);
  const converted = JSON.parse(read(join(cwd, "blocks.json")));
  assert.deepEqual(converted.blocks.map((b) => b.orientation).sort(), ["forward", "reverse"]);
  assert.equal(converted.anchorPairs.length, 6);
  assert.match(read(join(cwd, "blocks.svg")), /<svg/);
  console.log("PASS bundled MCscan examples to canonical JSON and SVG");
  const receipts = run("sh", ["-eu", "-c", pipelineCmd]);
  assert.match(receipts, /"ok":\s*true/);
  assert.match(read(join(cwd, "figure.svg")), /<svg/);
  console.log("PASS CLI pipeline and SVG");
  const htmlReceipt = JSON.parse(run("sh", ["-eu", "-c", htmlCmd]));
  assert.equal(htmlReceipt.ok, true);
  assert.equal(htmlReceipt.format, "html");
  assert.match(read(join(cwd, "synteny-report.html")), /SynVistaBrowser/);
  console.log("PASS standalone interactive HTML CLI command");
  const codeBlocks = (file, lang) =>
    [
      ...read(join(dist, file)).matchAll(new RegExp("```" + lang + "\\n([\\s\\S]*?)\\n```", "g")),
    ].map(([, code]) => code);
  const [clientCode] = codeBlocks("mcp.md", "js");
  assert(clientCode?.includes("summarize_dataset"), "mcp.md should embed client.mjs snippet");
  writeFileSync(join(cwd, "client.mjs"), `${clientCode}\n`);
  assert.match(run(process.execPath, ["client.mjs"]), /3 blocks/);
  console.log("PASS local stdio MCP tools");
  const [htmlCode] = codeBlocks("typescript.md", "html");
  const [tsCode] = codeBlocks("typescript.md", "ts");
  assert(htmlCode?.includes('src="./browser.ts"'));
  assert(tsCode?.includes("@axonflux/synvista-core/examples/mixed-orientations.json"));
  writeFileSync(join(cwd, "browser.ts"), `${tsCode}\n`);
  run(join(process.cwd(), "node_modules/.bin/tsc"), [
    "--noEmit",
    "--strict",
    "--module",
    "ESNext",
    "--moduleResolution",
    "bundler",
    "--resolveJsonModule",
    "--target",
    "ES2022",
    "browser.ts",
  ]);
  console.log("PASS TypeScript");
  const [countsCode] = codeBlocks("counts.md", "js");
  assert(countsCode?.includes("selectRegions"), "counts.md should embed counts.mjs snippet");
  writeFileSync(join(cwd, "counts.mjs"), `${countsCode}\n`);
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
              `console.log(JSON.stringify(Object.keys(await import("@axonflux/synvista-${name}"))))`,
            ]),
          );
    assert.deepEqual(entries.sort(), exports.sort(), `API coverage: ${name}`);
    console.log(`PASS ${entries.length} ${name} exports`);
  }
});
