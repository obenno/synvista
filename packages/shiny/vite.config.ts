import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const packageDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: packageDir,
  logLevel: "warn",
  build: {
    outDir: resolve(packageDir, "dist/bundle"),
    emptyOutDir: true,
    sourcemap: true,
    minify: true,
    target: "es2022",
    lib: {
      entry: resolve(packageDir, "src/bundle-entry.ts"),
      name: "SynVistaShiny",
      formats: ["iife"],
      fileName: () => "synvista-shiny.js",
    },
    rolldownOptions: {
      output: {
        exports: "named",
      },
    },
  },
});
