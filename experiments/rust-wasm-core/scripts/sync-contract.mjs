import { cp, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const repository = resolve(root, "../..");
const mode = process.argv[2];
if (!new Set(["--check", "--write"]).has(mode)) throw new Error("Expected --check or --write");

const files = [
  ["experiments/core-ownership/src/generated.ts", "contract/generated.ts"],
  ["experiments/core-ownership/schemas/authority.json", "contract/authority.json"],
];

for (const [sourcePath, destinationPath] of files) {
  const source = resolve(repository, sourcePath);
  const destination = resolve(root, destinationPath);
  if (mode === "--write") {
    await mkdir(dirname(destination), { recursive: true });
    await cp(source, destination);
  } else if ((await readFile(source)).compare(await readFile(destination)) !== 0) {
    throw new Error(`Contract drift: ${destinationPath}`);
  }
}

console.log(`CO-B contract ${mode}: ${files.length} files`);
