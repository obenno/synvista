import { execFileSync } from "node:child_process";
import { cpSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "./pages.mjs";
import { datasets } from "./datasets.mjs";
import { build } from "vite";
import { getDemoSceneById } from "../../demo/src/scenes.ts";
import { withConsumer, version } from "./consumer.mjs";

const project = join(import.meta.dirname, "dist/synvista");
const out = join(project, `v${version}`);
rmSync(project, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync("docs/site/style.css", join(out, "style.css"));
copyFileSync("docs/site/mark.svg", join(out, "mark.svg"));
copyFileSync("LICENSE", join(out, "license.txt"));
copyFileSync("docs/site/gallery.js", join(out, "gallery-source.js"));
for (const [view, generate] of Object.entries(datasets)) {
  writeFileSync(join(out, `${view}.json`), JSON.stringify(generate()));
}
cpSync("docs/site/examples", out, { recursive: true });
copyFileSync("docs/site/examples/index.html", join(out, "starter.html"));
writeFileSync(
  join(out, "comparison.json"),
  JSON.stringify(getDemoSceneById("synthetic-mixed").dataset),
);
writeFileSync(
  join(out, "reference-scores.json"),
  JSON.stringify(getDemoSceneById("reference-scores").dataset),
);
await withConsumer(async (root) => {
  copyFileSync(join(out, "comparison.json"), join(root, "comparison.json"));
  writeFileSync(
    join(out, "cover.svg"),
    execFileSync(
      join(root, "node_modules/.bin/synvista"),
      [
        "render",
        "circular",
        "comparison.json",
        "--width",
        "560",
        "--height",
        "560",
        "--selected-block",
        "syn-block-reverse",
        "--background",
        "transparent",
      ],
      { cwd: root },
    ),
  );
  copyFileSync("docs/site/gallery.js", join(root, "gallery.js"));
  copyFileSync("docs/site/examples/browser.ts", join(root, "browser.ts"));
  await build({
    root,
    configFile: false,
    base: "./",
    build: {
      outDir: out,
      emptyOutDir: false,
      license: { fileName: "third-party.md" },
      rolldownOptions: {
        input: { gallery: join(root, "gallery.js"), browser: join(root, "browser.ts") },
        output: { entryFileNames: "[name].js" },
      },
    },
  });
});
for (const [name, html] of Object.entries(render(version))) writeFileSync(join(out, name), html);
writeFileSync(
  join(project, "index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="refresh" content="0;url=v${version}/"><title>SynVista research guide</title>
<link rel="icon" type="image/svg+xml" href="v${version}/mark.svg">
<a href="v${version}/">SynVista research guide · Preview ${version}</a></html>`,
);
