import { Worker } from "node:worker_threads";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const mode = process.argv[2];
if (mode === "child") {
  const bytes = Buffer.alloc(32 * 1024 ** 2, 7);
  console.log(JSON.stringify({ child: process.pid, touched: bytes.length }));
  setInterval(() => {
    if (bytes[0] !== 7) throw new Error("touch");
  }, 100);
} else {
  const bytes = Buffer.alloc(32 * 1024 ** 2, 3);
  const worker = new Worker(
    `const {parentPort}=require('node:worker_threads');const b=Buffer.alloc(32*1024**2,5);parentPort.postMessage(b.length);setInterval(()=>b[0],100);`,
    { eval: true },
  );
  await new Promise((r) => worker.once("message", r));
  const child = spawn(process.execPath, [import.meta.filename, "child"], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  child.stdout.pipe(process.stdout);
  console.log(JSON.stringify({ parent: process.pid, workerThread: true, touched: bytes.length }));
  const until = performance.now() + 250;
  while (performance.now() < until) Math.sqrt(Math.random());
  await delay(500);
  if (mode === "exit") {
    child.kill();
    await worker.terminate();
  } else setInterval(() => bytes[0], 100);
}
