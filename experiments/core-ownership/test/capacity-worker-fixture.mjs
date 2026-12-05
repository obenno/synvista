import { writeSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createPhaseTimer } from "../scripts/capacity-timing.mjs";

const timer = createPhaseTimer((event) => writeSync(3, JSON.stringify(event) + "\n"));
await timer.phase("completed", "overhead", () => delay(25));
const mode = process.argv[2];
await timer.phase("operation", "processing", async () => {
  if (mode === "reject") throw new Error("fixture operation rejected");
  if (mode === "heap-abort") {
    const retained = [];
    for (;;) retained.push(new Array(10000).fill("retained heap fixture"));
  }
  if (mode === "rss") {
    const retained = Buffer.alloc(128 * 1024 ** 2, 1);
    await delay(10000);
    return retained[0];
  }
  await delay(mode === "timeout" ? 10000 : 30);
});
console.log(JSON.stringify({ ok: true, timing: timer.finish() }));
