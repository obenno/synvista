import {
  openSync,
  readSync,
  writeSync,
  closeSync,
  fstatSync,
  statSync,
  lstatSync,
  statfsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  copyFileSync,
  constants,
  fsyncSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { admitArtifacts, artifactByteCap } from "../consumers/benchmark-input.mjs";
import { deepFreeze } from "../dist/ownership.js";

export const ioChunkBytes = 64 * 1024;
export function directory(root, destination) {
  if (destination) {
    mkdirSync(destination);
    return resolve(destination);
  }
  return mkdtempSync(
    join(root ?? process.env.CO_STORAGE_TEMP_ROOT ?? tmpdir(), "synvista-storage-"),
  );
}
export const remove = (path) => rmSync(path, { recursive: true, force: true });
export function fileWriter(path) {
  const fd = openSync(path, "wx", 0o600);
  let closed = false;
  return {
    write(bytes) {
      for (let at = 0; at < bytes.length;) {
        const count = writeSync(fd, bytes, at, Math.min(ioChunkBytes, bytes.length - at));
        if (!count) throw new Error("Incomplete file write");
        at += count;
      }
    },
    close() {
      if (!closed) {
        closed = true;
        try {
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
      }
    },
  };
}
export function withWriter(path, operation) {
  const writer = fileWriter(path);
  try {
    return operation(writer.write);
  } finally {
    writer.close();
  }
}
export function withReader(path, operation) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const size = fstatSync(fd).size;
    return operation((offset, length) => {
      if (
        !Number.isSafeInteger(offset) ||
        !Number.isSafeInteger(length) ||
        offset < 0 ||
        length < 0 ||
        offset + length > size
      )
        throw new Error("Truncated or invalid file read");
      const bytes = new Uint8Array(length);
      for (let at = 0; at < length;) {
        const count = readSync(fd, bytes, at, Math.min(ioChunkBytes, length - at), offset + at);
        if (!count) throw new Error("Truncated file read");
        at += count;
      }
      return bytes;
    }, size);
  } finally {
    closeSync(fd);
  }
}
export function identity(path) {
  return withReader(path, (read, size) => {
    const hash = createHash("sha256");
    for (let at = 0; at < size; at += ioChunkBytes)
      hash.update(read(at, Math.min(ioChunkBytes, size - at)));
    const s = statSync(path),
      fs = statfsSync(path);
    if (!s.isFile()) throw new Error("Expected regular OS file");
    return {
      path: resolve(path),
      byteLength: size,
      sha256: hash.digest("hex"),
      device: s.dev,
      inode: s.ino,
      filesystemType: fs.type,
    };
  });
}
export function manifest(format, files, certificate) {
  return deepFreeze({ version: 1, format, files, certificate });
}
export function admitFiles(input, format) {
  if (input?.version !== 1 || input.format !== format || !Array.isArray(input.files))
    throw new Error("Invalid file manifest");
  // Capture only scalar contract fields. Caller-supplied nested annotations must
  // neither remain aliased nor be frozen by the private inventory.
  const files = input.files.map((f) => ({
    name: f.name,
    rows: f.rows,
    collection: f.collection,
    auxiliary: f.auxiliary,
    path: f.path,
    byteLength: f.byteLength,
    sha256: f.sha256,
  }));
  admitArtifacts(files.map((f) => ({ ...f, bytes: new Uint8Array() })));
  let total = 0;
  for (const f of files) {
    if (
      typeof f.path !== "string" ||
      !isAbsolute(f.path) ||
      !Number.isSafeInteger(f.byteLength) ||
      f.byteLength < 1 ||
      !/^[a-f0-9]{64}$/.test(f.sha256)
    )
      throw new Error("Invalid file metadata");
    total += f.byteLength;
  }
  if (total > artifactByteCap) throw new Error("Persisted files exceed 1 GiB ceiling");
  return files;
}
// Borrowed inputs are copied with the OS copy primitive, never readFile. The
// private copy provides immutable ownership even if the caller overwrites source.
export function borrow(input, format, root) {
  const files = admitFiles(input, format),
    dir = directory(root);
  try {
    const copies = files.map((f) => {
      const source = lstatSync(f.path);
      if (!source.isFile() || source.size !== f.byteLength)
        throw new Error("File identity mismatch");
      const path = join(dir, `${f.name}.${format}`);
      copyFileSync(f.path, path, constants.COPYFILE_EXCL);
      const id = identity(path);
      if (id.byteLength !== f.byteLength || id.sha256 !== f.sha256)
        throw new Error("File identity mismatch");
      return { ...f, ...id };
    });
    return {
      version: input.version,
      format,
      dir,
      files: copies,
      certificate: structuredClone(input.certificate),
    };
  } catch (e) {
    remove(dir);
    throw e;
  }
}
// Arrow's async positional reader needs complete reads and errors on premature
// EOF; wrapping FileHandle also caps individual OS calls without readFile().
export async function arrowHandle(path) {
  const h = await open(path, "r");
  return {
    fd: h.fd,
    stat: () => h.stat(),
    close: () => h.close(),
    read: async (buffer, offset, length, position) => {
      let read = 0;
      while (read < length) {
        const r = await h.read(
          buffer,
          offset + read,
          Math.min(ioChunkBytes, length - read),
          position + read,
        );
        if (!r.bytesRead) throw new Error("Truncated Arrow file");
        read += r.bytesRead;
      }
      return { bytesRead: read, buffer };
    },
  };
}
export function storageInventory(format, files, details = {}) {
  return deepFreeze({
    type: "os-files",
    format,
    files,
    retainedSerializedBytes: 0,
    canonicalRowMirror: false,
    adapterIOChunkBytes: ioChunkBytes,
    cache: "OS page cache uncontrolled; no cold-I/O claim",
    ...details,
  });
}
