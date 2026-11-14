import { runBounded, resourcePolicy } from "./capacity-process.mjs";
import { cgroupCapability } from "./resource-observer.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { qualificationSource } from "./qualification-source.mjs";
const dest = resolve(process.argv[2]);
await mkdir(dest);
await writeFile(join(dest, "source.json"), JSON.stringify(await qualificationSource(), null, 2));
const runs = [];
for (const runtime of ["node", "bun"])
  for (const mode of ["exit", "timeout"]) {
    const r = await runBounded(
      [fileURLToPath(new URL("../test/resource-tree-fixture.mjs", import.meta.url)), mode],
      { executable: runtime, policy: { ...resourcePolicy, timeoutMs: 2000 } },
    );
    runs.push({
      runtime,
      mode,
      knownTouchedBytes: {
        parent: 32 * 1024 ** 2,
        workerThread: 32 * 1024 ** 2,
        child: 32 * 1024 ** 2,
      },
      ...r,
    });
  }
await writeFile(
  join(dest, "receipt.json"),
  JSON.stringify(
    {
      runs,
      cgroup: await cgroupCapability(),
      scope:
        "calibration: touched pages main/thread/child, failure CPU and cadence; process-tree RSS can double-count shared pages; no exact peak or allocator-retention claim",
    },
    null,
    2,
  ),
);
