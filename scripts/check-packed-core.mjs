import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const consumer = await mkdtemp(join(tmpdir(), "synvista-packed-core-"));
try {
  const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8" });
  const [pack] = JSON.parse(
    npm(["pack", "--workspace=@synvista/core", "--pack-destination", consumer, "--json"], root),
  );
  // Authoring source and test/tooling assets have no production route.
  if (
    pack.files.some(
      ({ path }) =>
        !/^(dist\/|src\/(?!schema\/)|schemas\/|package\.json$|README\.md$|LICENSE$)/.test(path),
    )
  )
    throw new Error("Unexpected file in the packed production graph");
  await cp(join(root, "scripts/core-consumer"), consumer, { recursive: true });
  await writeFile(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  npm(
    [
      "install",
      "--ignore-scripts",
      "--omit=dev",
      "--workspaces=false",
      "--no-audit",
      "--no-fund",
      "--save-exact",
      join(consumer, pack.filename),
    ],
    consumer,
  );
  const node = (args) => execFileSync(process.execPath, args, { cwd: consumer, stdio: "inherit" });
  node([join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.json"]);
  node(["runtime.mjs"]);
  console.log(
    "Packed @synvista/core passed strict ES2022/types-empty declarations and host-free runtime.",
  );
} finally {
  await rm(consumer, { recursive: true, force: true });
}
