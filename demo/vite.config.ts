import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const demoDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(demoDir, "..");

export default defineConfig({
  root: demoDir,
  base: "./",
  server: {
    host: "127.0.0.1",
    port: 5173,
    fs: {
      allow: [repoRoot],
    },
  },
  build: {
    outDir: resolve(demoDir, "dist"),
    emptyOutDir: true,
    sourcemap: true,
  },
});
