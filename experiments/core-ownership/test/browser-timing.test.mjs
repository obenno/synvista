import test from "node:test";
import assert from "node:assert/strict";
import { browserTimer } from "../consumers/browser-timing.mjs";
import { storageStages } from "../adapters/storage-stages.mjs";
test("browser raw telemetry preserves rejected operations, nested stages and later accepted work", async () => {
  const events = [],
    timer = browserTimer((e) => events.push(e)),
    stage = storageStages({ onStage: (e) => timer.detail(e) });
  await assert.rejects(
    () =>
      timer.phase("invalid-borrow", "processing", () =>
        stage(
          "copy",
          () => {
            throw new Error("delivery mismatch");
          },
          "features",
        ),
      ),
    /delivery mismatch/,
  );
  await timer.phase("cleanup", "processing", () => stage("remove", () => 42));
  await timer.phase("oracle", "oracle", () => true);
  const result = timer.finish();
  assert.equal(result.rejectedPhases.length, 1);
  assert.equal(result.phases.length, 2);
  assert.deepEqual(
    events.map((e) => e.sequence),
    Array.from({ length: events.length }, (_, i) => i),
  );
  const files = events.filter((e) => e.type.startsWith("file-"));
  assert.deepEqual(
    files.map((e) => [e.type, e.parentPhase, e.table]),
    [
      ["file-start", "invalid-borrow", "features"],
      ["file-error", "invalid-borrow", "features"],
      ["file-start", "cleanup", null],
      ["file-complete", "cleanup", null],
    ],
  );
  assert.equal(result.totalProcessingSeconds, result.phases[0].wallSeconds);
});
test("storage observer exceptions cannot prevent cleanup or replace an operation failure", async () => {
  const stage = storageStages({
    onStage() {
      throw new Error("observer");
    },
  });
  let cleaned = false;
  assert.equal(
    await stage("cleanup", () => {
      cleaned = true;
      return 42;
    }),
    42,
  );
  assert.ok(cleaned);
  await assert.rejects(
    () =>
      stage("copy", () => {
        throw new Error("original failure");
      }),
    /original failure/,
  );
});
