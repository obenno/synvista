import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { base, icon, title, version } from "./paths.mjs";
import { datasets } from "./datasets.mjs";
import { build } from "vite";
import { withConsumer } from "./consumer.mjs";
import { renderCoverArt } from "./cover-art.mjs";

// Stage the external consumer artifacts as Astro public files. Astro owns all guide pages.
const dist = join(import.meta.dirname, "dist");
const project = join(dist, base);
const out = join(import.meta.dirname, ".astro/examples");
rmSync(dist, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(project, { recursive: true });
mkdirSync(out, { recursive: true });
copyFileSync("demo/mark.svg", join(out, "mark.svg"));
copyFileSync("LICENSE", join(out, "license.txt"));
copyFileSync("docs/site/gallery.js", join(out, "gallery-source.js"));
for (const [view, generate] of Object.entries(datasets)) {
  writeFileSync(join(out, `${view}.json`), JSON.stringify(generate()));
}
for (const file of readdirSync("packages/core/examples")) {
  copyFileSync(join("packages/core/examples", file), join(out, file));
}
await withConsumer(async (root) => {
  renderCoverArt(root, out);
  copyFileSync(join(out, "mixed-orientations.json"), join(root, "mixed-orientations.json"));
  writeFileSync(
    join(out, "cover.svg"),
    execFileSync(
      join(root, "node_modules/.bin/synvista"),
      [
        "render",
        "circular",
        "mixed-orientations.json",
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
  copyFileSync("docs/site/retry.ts", join(root, "browser.ts"));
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
writeFileSync(
  join(project, "index.html"),
  `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${title} research guide</title>
<script>location.replace("v${version}/" + location.search + location.hash)</script>
<noscript><meta http-equiv="refresh" content="0;url=v${version}/"></noscript>
<link rel="icon" type="image/svg+xml" href="v${version}/${icon}">
<a href="v${version}/">${title} research guide</a></html>`,
);
