import {
  createArrowOPFSCandidate,
  createParquetOPFSCandidate,
} from "@synvista-experiment/core-ownership/storage-browser";
import { tiny, broad } from "../test/fixtures.mjs";
import { equal, unwrap, check } from "./assert.mjs";
import { oracleRegions } from "../test/oracle.mjs";
import { qualifyLiteralsAsync } from "./literals-async.mjs";
import { verifyRetained } from "./capacity-oracle.mjs";
import { verifyCompletedSession } from "./completed-replay.mjs";
import { browserTimer } from "./browser-timing.mjs";
import { browserCapacity } from "./browser-capacity.mjs";
import { browserControl } from "./browser-controls.mjs";
const rootEntries = async () => {
  const root = await navigator.storage.getDirectory();
  const entries = [];
  for await (const name of root.keys()) entries.push(name);
  return entries.sort();
};
self.onmessage = async ({ data: spec }) => {
  const started = performance.now(),
    receipts = [];
  const progress = (stage) => self.postMessage({ progress: stage });
  progress("worker-loaded");
  const timer = browserTimer((event) => self.postMessage({ progress: "telemetry", event }));
  try {
    const candidate =
      spec.format === "arrow"
        ? createArrowOPFSCandidate({ onStage: (e) => timer.detail(e) })
        : createParquetOPFSCandidate({ onStage: (e) => timer.detail(e) });
    if (spec.mode === "fixture") {
      const rawMaterialize = candidate.materializeSelection,
        rawDisposeSelection = candidate.disposeSelection;
      let call = 0;
      for (const name of [
        "prepareDataset",
        "persistFiles",
        "loadFiles",
        "exportSnapshot",
        "selectRegionHandle",
        "selectBlockHandle",
        "materializeSelection",
        "materializeBlockSelection",
        "disposePrepared",
        "disposeSelection",
        "allocationInventory",
        "summarizeDataset",
        "countRegions",
        "selectRegions",
        "selectBlock",
        "layoutParallel",
        "inspectSelection",
        "selectionCounts",
        "lookupFeature",
        "buildRegionDetailTable",
      ]) {
        const operation = candidate[name];
        if (operation)
          candidate[name] = (...args) =>
            timer.phase(`${++call}-${name}`, "processing", () => operation(...args));
      }
      const operation = candidate.prepareDataset.bind(candidate);
      let prepares = 0;
      candidate.prepareDataset = async (...args) => {
        progress(`prepare-${++prepares}-start`);
        const result = await operation(...args);
        progress(`prepare-${prepares}-complete`);
        return result;
      };
      await qualifyLiteralsAsync(candidate);
      progress("literals-complete");
      const input = tiny();
      input.features[0].label = "\ud800😀";
      input.features[1].start = -0;
      const m = unwrap(await candidate.persistFiles(input));
      const p = unwrap(await candidate.loadFiles(m));
      equal(unwrap(await candidate.exportSnapshot(p)), input, "OPFS borrowed snapshot");
      const s = unwrap(await candidate.selectRegionHandle(p, broad));
      const inv = unwrap(await candidate.allocationInventory(p));
      const root = await navigator.storage.getDirectory();
      const certificateChanged = structuredClone(m);
      certificateChanged.certificate.validatorVersion = "wrong";
      let rejected = false;
      try {
        await candidate.loadFiles(certificateChanged);
      } catch (e) {
        rejected = /(certificate|validator|indexVersion)/i.test(String(e));
      }
      check(rejected, "invalid persisted certificate rejection");
      // Borrowed source remains; changed bytes with the original delivery hash
      // must reject and clean the new owned directory.
      const dir = await root.getDirectoryHandle(m.directory);
      const handle = await (
        await dir.getFileHandle(`features.${spec.format}`)
      ).createSyncAccessHandle();
      handle.truncate(16);
      handle.flush();
      handle.close();
      equal(
        unwrap(await candidate.exportSnapshot(p)),
        input,
        "borrowed mutation cannot change owned prepared snapshot",
      );
      await candidate.disposePrepared(p);
      const retained = await timer.phase(
        "accepted-materialization-disposal",
        "processing",
        async () => {
          const pending = rawMaterialize(s);
          await rawDisposeSelection(s);
          return unwrap(await pending);
        },
      );
      await timer.phase("retained-disposal-oracle", "oracle", () =>
        verifyRetained(retained, input, broad),
      );
      rejected = false;
      try {
        await candidate.loadFiles(m);
      } catch (e) {
        rejected = /identity/.test(String(e));
      }
      check(rejected, "corrupt borrowed identity rejection");
      equal(
        (await rootEntries()).filter((n) => n.startsWith("synvista-")),
        [m.directory],
        "failed-owned cleanup, borrowed preservation",
      );
      const bytes = new Uint8Array(
        await (await (await dir.getFileHandle(`features.${spec.format}`)).getFile()).arrayBuffer(),
      );
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const changed = structuredClone(m),
        file = changed.files.find((f) => f.name === "features");
      file.byteLength = bytes.length;
      file.sha256 = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
        "",
      );
      rejected = false;
      try {
        await candidate.loadFiles(changed);
      } catch {
        rejected = true;
      }
      check(rejected, "malformed format with valid delivery identity rejects");
      equal(
        (await rootEntries()).filter((n) => n.startsWith("synvista-")),
        [m.directory],
        "malformed-format owned cleanup",
      );
      await root.removeEntry(m.directory, { recursive: true });
      const replay = await verifyCompletedSession(
        candidate,
        tiny(),
        [broad],
        "Revisions10-retained",
        {},
        broad,
        true,
        (name, operation) => timer.phase(name, "oracle", operation),
      );
      receipts.push({
        inventory: inv,
        retained: oracleRegions(input, broad).observations.length,
        replay,
        literals: true,
      });
    } else if (spec.mode === "control") receipts.push(await browserControl(candidate, spec, timer));
    else receipts.push(await browserCapacity(candidate, spec, timer));
    for (const { inventory } of receipts) {
      if (!inventory) continue;
      const s = inventory.storage;
      check(s.adapterIO.readCalls > 0 && s.adapterIO.readBytes > 0, "actual OPFS reads");
      check(
        s.adapterIO.maxReadBytes <= 65536 && s.adapterIO.maxWriteBytes <= 65536,
        "bounded adapter IO calls",
      );
      if (spec.format === "parquet") {
        check(
          s.databaseIO.reads.some((f) => f.totalFileReadsCold > 0),
          "actual DuckDB filesystem reads",
        );
        if (spec.mode === "capacity")
          check(
            s.databaseIO.writes.some((f) => f.totalFileWrites > 0),
            "actual DuckDB filesystem writes",
          );
      } else check(s.adapterIO.writeBytes > 0, "actual OPFS writes");
    }
    equal(
      (await rootEntries()).filter((n) => n.startsWith("synvista-")),
      [],
      "OPFS all owned roots released",
    );
    self.postMessage({
      ok: true,
      spec,
      receipts,
      elapsedMs: performance.now() - started,
      cleanup: true,
      timing: timer.finish(),
    });
  } catch (e) {
    self.postMessage({
      ok: false,
      spec,
      error: String(e),
      stack: e.stack,
      receipts,
      elapsedMs: performance.now() - started,
    });
  }
};
