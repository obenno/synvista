import { copyFile, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run(process.execPath, ["scripts/sync-contract.mjs", "--check"]);
run("cargo", ["build", "--offline", "--release", "--target", "wasm32-unknown-unknown", "--lib"]);
run("cargo", ["build", "--offline", "--release", "--bin", "native-core-check"]);
run(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"]);
await mkdir("dist", { recursive: true });
await copyFile(
  "target/wasm32-unknown-unknown/release/synvista_rust_wasm_core.wasm",
  "dist/core.wasm",
);
