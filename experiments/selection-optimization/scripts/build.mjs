import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
const run = (cmd, args) => {
  const p = spawnSync(cmd, args, { stdio: "inherit" });
  if (p.error) throw p.error;
  if (p.status !== 0) process.exit(p.status ?? 1);
};
run("python3", ["generate-contract.py"]);
run("tsc", ["-p", "tsconfig.json"]);
run("tsc", ["-p", "tsconfig.tests.json"]);
run("cargo", ["build", "--offline", "--release", "--target", "wasm32-unknown-unknown", "--lib"]);
run("cargo", ["build", "--offline", "--release", "--bin", "native-bench"]);
mkdirSync("dist", { recursive: true });
copyFileSync("target/wasm32-unknown-unknown/release/query_benchmark.wasm", "dist/kernel.wasm");
