import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const packageDir = dirname(fileURLToPath(import.meta.url));

// Standalone HTML embeds this script without node_modules or the npm source map.
// tests/release.test.ts checks this list against the inputs to the built bundle.
const notices = [
  `SynVista\n${readFileSync(resolve(packageDir, "LICENSE"), "utf8").trim()}`,
  ...[
    "@noble/hashes",
    "@xmldom/xmldom",
    "colord",
    "earcut",
    "eventemitter3",
    "ismobilejs",
    "parse-svg-path",
    "pixi.js",
    "tiny-lru",
  ].map((module) => {
    const dir = resolve(packageDir, "../../node_modules", module);
    const { name, version, license } = JSON.parse(
      readFileSync(resolve(dir, "package.json"), "utf8"),
    );
    const file = module === "colord" ? "LICENSE.md" : "LICENSE";
    return `${name} ${version} (${license})\n${readFileSync(resolve(dir, file), "utf8").trim()}`;
  }),
];

export default defineConfig({
  root: packageDir,
  logLevel: "warn",
  plugins: [
    {
      name: "synvista-licenses",
      generateBundle(_options, bundle) {
        // Append after minification so comments survive without shifting map positions.
        const script = bundle["synvista-browser.js"];
        if (script?.type !== "chunk") throw new Error("Missing standalone browser bundle");
        script.code += `\n/*!\n${notices.join("\n\n")}\n*/\n`;
      },
    },
  ],
  build: {
    outDir: resolve(packageDir, "dist/bundle"),
    emptyOutDir: true,
    sourcemap: "hidden",
    minify: true,
    target: "es2022",
    lib: {
      entry: resolve(packageDir, "src/bundle-entry.ts"),
      name: "SynVistaBrowser",
      formats: ["iife"],
      fileName: () => "synvista-browser.js",
    },
    rolldownOptions: {
      output: {
        exports: "named",
      },
    },
  },
});
