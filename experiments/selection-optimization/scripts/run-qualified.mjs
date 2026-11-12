import assert from "node:assert/strict";
import { existsSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--help"))
  console.log(
    "SO09 installed final runner: --protocol FROZEN_JSON --out NEW_DIRECTORY [--resume]. Exclusive, hash-verified, serial. Use shared flock.",
  );
else {
  const path = args[args.indexOf("--protocol") + 1];
  assert(args.includes("--protocol") && path && existsSync(path), "Frozen protocol required");
  await (await import("./qualification/final-runner.mjs")).run(args);
}
