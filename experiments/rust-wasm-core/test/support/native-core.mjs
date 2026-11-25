import { spawn } from "node:child_process";
import { readSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { decodeWire, encodeJson } from "../../dist/src/wire.js";

const executable = fileURLToPath(
  new URL("../../target/release/native-core-check", import.meta.url),
);
const sleep = new Int32Array(new SharedArrayBuffer(4));

const freeze = (value) => {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) freeze(value[key]);
    Object.freeze(value);
  }
  return value;
};

const writeAll = (fd, bytes) => {
  let offset = 0;
  while (offset < bytes.byteLength) {
    try {
      offset += writeSync(fd, bytes, offset, bytes.byteLength - offset);
    } catch (error) {
      if (error?.code !== "EAGAIN") throw error;
      Atomics.wait(sleep, 0, 0, 1);
    }
  }
};

const readExact = (fd, length, stderr) => {
  const bytes = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    try {
      const count = readSync(fd, bytes, offset, length - offset, null);
      if (count === 0) throw new Error(`Native core closed its output.\n${stderr()}`);
      offset += count;
    } catch (error) {
      if (error?.code !== "EAGAIN") throw error;
      Atomics.wait(sleep, 0, 0, 1);
    }
  }
  return bytes;
};

export async function createNativeCore() {
  const child = spawn(executable, [], { stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const inputFd = child.stdin._handle?.fd;
  const outputFd = child.stdout._handle?.fd;
  if (!Number.isInteger(inputFd) || !Number.isInteger(outputFd)) {
    child.kill("SIGTERM");
    throw new Error("Native runner pipe descriptors are unavailable.");
  }
  child.stdout.pause();
  const request = (operation, value) => {
    const encoded = encodeJson(value);
    if (encoded.diagnostics.length) return freeze({ ok: false, diagnostics: encoded.diagnostics });
    const header = Buffer.allocUnsafe(8);
    header.writeUInt32LE(operation, 0);
    header.writeUInt32LE(encoded.bytes.byteLength, 4);
    writeAll(inputFd, header);
    writeAll(
      inputFd,
      Buffer.from(encoded.bytes.buffer, encoded.bytes.byteOffset, encoded.bytes.byteLength),
    );
    const length = readExact(outputFd, 4, () => stderr).readUInt32LE(0);
    return freeze(decodeWire(readExact(outputFd, length, () => stderr)));
  };

  const handles = new WeakMap();
  const known = new WeakSet();
  const selections = new WeakMap();
  const selectionKnown = new WeakSet();
  const failure = (code, message) =>
    freeze({ ok: false, diagnostics: [{ code, severity: "error", path: [], message }] });
  const prepared = (operation, handle, argument = null) => {
    const ordinal = handles.get(handle);
    return ordinal === undefined
      ? failure("invalid-prepared", "Handle is not a live prepared dataset.")
      : request(operation, { handle: ordinal, argument });
  };
  const selection = (operation, handle) => {
    const ordinal = selections.get(handle);
    return ordinal === undefined
      ? failure("invalid-selection", "Selection is unknown or disposed.")
      : request(operation, ordinal);
  };
  const acquire = (operation, handle, argument) => {
    const result = prepared(operation, handle, argument);
    if (!result.ok) return result;
    const value = Object.freeze({
      datasetId: result.value.datasetId,
      revision: result.value.revision,
    });
    selections.set(value, result.value.handle);
    selectionKnown.add(value);
    return freeze({ ok: true, value, diagnostics: [] });
  };

  const core = {
    validateDataset(input) {
      return request(0, input);
    },
    prepareDataset(input, options = {}) {
      const result = request(1, { input, options });
      if (!result.ok) return result;
      const value = Object.freeze({
        datasetId: result.value.datasetId,
        revision: result.value.revision,
        fingerprint: result.value.fingerprint,
      });
      handles.set(value, result.value.handle);
      known.add(value);
      return freeze({ ok: true, value, diagnostics: [] });
    },
    exportSnapshot(handle) {
      const ordinal = handles.get(handle);
      return ordinal === undefined
        ? failure("invalid-prepared", "Handle is not a live prepared dataset.")
        : request(2, ordinal);
    },
    lookupFeature(handle, value) {
      return prepared(4, handle, value);
    },
    summarizeDataset(handle) {
      return prepared(5, handle);
    },
    selectRegions(handle, value) {
      return prepared(6, handle, value);
    },
    countRegions(handle, value) {
      return prepared(7, handle, value);
    },
    selectBlock(handle, value) {
      return prepared(8, handle, value);
    },
    selectRegionHandle(handle, value) {
      return acquire(9, handle, value);
    },
    selectBlockHandle(handle, value) {
      return acquire(10, handle, value);
    },
    selectionCounts(handle) {
      return selection(11, handle);
    },
    materializeSelection(handle) {
      return selection(12, handle);
    },
    materializeBlockSelection(handle) {
      return selection(13, handle);
    },
    inspectSelection(handle) {
      return selection(15, handle);
    },
    buildRegionDetailTable(handle, value) {
      return prepared(16, handle, value);
    },
    layoutParallel(handle, value) {
      return prepared(17, handle, value);
    },
    allocationInventory(handle) {
      return prepared(18, handle);
    },
    disposePrepared(handle) {
      if (!known.has(handle)) return failure("invalid-prepared", "Handle is not known.");
      const ordinal = handles.get(handle);
      if (ordinal !== undefined) request(3, ordinal);
      handles.delete(handle);
      return freeze({ ok: true, value: null, diagnostics: [] });
    },
    disposeSelection(handle) {
      if (!selectionKnown.has(handle))
        return failure("invalid-selection", "Selection is unknown or disposed.");
      const ordinal = selections.get(handle);
      if (ordinal !== undefined) request(14, ordinal);
      selections.delete(handle);
      return freeze({ ok: true, value: null, diagnostics: [] });
    },
  };
  return {
    core,
    memoryStats() {
      return request(19, null);
    },
    close() {
      child.stdin.end();
      child.kill("SIGTERM");
    },
  };
}
