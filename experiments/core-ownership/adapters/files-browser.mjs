// Dedicated-worker host adapter. OPFS is browser-managed persistent storage, not
// an in-memory filesystem. Files are never retained as whole Uint8Arrays.
import { sha256 } from "@noble/hashes/sha2.js";
import { admitArtifacts, artifactByteCap } from "../consumers/benchmark-input.mjs";
export const chunkBytes = 65536;
export async function directory() {
  if (
    typeof globalThis.navigator?.storage?.getDirectory !== "function" ||
    typeof FileSystemFileHandle === "undefined" ||
    !FileSystemFileHandle.prototype.createSyncAccessHandle
  )
    throw new Error(
      "OPFS sync-access capability required in a dedicated worker; no buffer fallback",
    );
  const root = await navigator.storage.getDirectory(),
    name = `synvista-${crypto.randomUUID()}`;
  return {
    root,
    name,
    handle: await root.getDirectoryHandle(name, { create: true }),
    io: {
      readBytes: 0,
      writeBytes: 0,
      readCalls: 0,
      writeCalls: 0,
      maxReadBytes: 0,
      maxWriteBytes: 0,
    },
  };
}
export const remove = (dir) => dir.root.removeEntry(dir.name, { recursive: true });
export async function open(dir, name, create = false) {
  const file = await dir.handle.getFileHandle(name, { create });
  const raw = await file.createSyncAccessHandle(),
    io = dir.io;
  // Read handles hold an exclusive lock. Cache one page plus immutable size;
  // footer/message validation otherwise makes hundreds of tiny native calls.
  const size = create ? null : raw.getSize();
  const page = create ? null : new Uint8Array(chunkBytes);
  let pageStart = -1,
    pageLength = 0;
  const nativeRead = (b, opts) => {
    const n = raw.read(b, opts);
    if (io) {
      io.readBytes += n;
      io.readCalls++;
      io.maxReadBytes = Math.max(io.maxReadBytes, b.byteLength);
    }
    return n;
  };
  const h = {
    getSize: () => size ?? raw.getSize(),
    truncate: (n) => raw.truncate(n),
    flush: () => raw.flush(),
    close: () => raw.close(),
    read: (b, opts) => {
      if (!page) return nativeRead(b, opts);
      let copied = 0;
      while (copied < b.length && opts.at + copied < size) {
        const at = opts.at + copied;
        if (at < pageStart || at >= pageStart + pageLength) {
          pageStart = Math.floor(at / chunkBytes) * chunkBytes;
          pageLength = 0;
          const want = Math.min(chunkBytes, size - pageStart);
          while (pageLength < want) {
            const n = nativeRead(page.subarray(pageLength, want), { at: pageStart + pageLength });
            if (!n) break;
            pageLength += n;
          }
          if (!pageLength) break;
        }
        const offset = at - pageStart,
          n = Math.min(b.length - copied, pageLength - offset);
        if (n <= 0) break;
        b.set(page.subarray(offset, offset + n), copied);
        copied += n;
      }
      return copied;
    },
    write: (b, opts) => {
      const n = raw.write(b, opts);
      if (io) {
        io.writeBytes += n;
        io.writeCalls++;
        io.maxWriteBytes = Math.max(io.maxWriteBytes, b.byteLength);
      }
      return n;
    },
  };
  return { file, h };
}
export function readAt(h, offset, length) {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > h.getSize()
  )
    throw new Error("Invalid OPFS read bounds");
  const b = new Uint8Array(length);
  for (let at = 0; at < length;) {
    const n = h.read(b.subarray(at, Math.min(length, at + chunkBytes)), { at: offset + at });
    if (!n) throw new Error("Truncated OPFS file");
    at += n;
  }
  return b;
}
export function identity(h) {
  const digest = sha256.create(),
    byteLength = h.getSize();
  for (let at = 0; at < byteLength; at += chunkBytes)
    digest.update(readAt(h, at, Math.min(chunkBytes, byteLength - at)));
  return {
    byteLength,
    sha256: Array.from(digest.digest(), (b) => b.toString(16).padStart(2, "0")).join(""),
  };
}
export async function fileIdentity(dir, name) {
  const { h } = await open(dir, name);
  try {
    return identity(h);
  } finally {
    h.close();
  }
}
export async function writer(dir, name) {
  const { h } = await open(dir, name, true);
  // IPC emits many tiny alignment/metadata chunks. Coalesce only one bounded
  // page; sync-access calls can cross browser process boundaries.
  const page = new Uint8Array(chunkBytes);
  let offset = 0,
    used = 0;
  const flush = () => {
    for (let at = 0; at < used;) {
      const n = h.write(page.subarray(at, used), { at: offset });
      if (!n) throw new Error("Incomplete OPFS write");
      at += n;
      offset += n;
    }
    used = 0;
  };
  return {
    write(b) {
      for (let at = 0; at < b.length;) {
        const n = Math.min(chunkBytes - used, b.length - at);
        page.set(b.subarray(at, at + n), used);
        used += n;
        at += n;
        if (used === chunkBytes) flush();
      }
    },
    close() {
      try {
        flush();
        h.flush();
      } finally {
        h.close();
      }
    },
  };
}
export async function arrowHandle(dir, name) {
  const { h } = await open(dir, name);
  return {
    fd: 0, // Arrow's structural FileHandle discriminator; NOT an OS descriptor.
    stat: async () => ({ size: h.getSize() }),
    close: async () => h.close(),
    read: async (buffer, offset, length, position) => {
      buffer.set(readAt(h, position, length), offset);
      return { bytesRead: length, buffer };
    },
  };
}
export function manifest(format, dir, files, certificate) {
  return { version: 1, format, directory: dir.name, files, certificate };
}
export async function borrow(input, format, stage = async (_name, operation) => operation()) {
  if (
    input?.version !== 1 ||
    input.format !== format ||
    !/^synvista-[a-f0-9-]+$/.test(input.directory)
  )
    throw new Error("Invalid OPFS manifest");
  // Capture scalar metadata synchronously before the first await. Copy under
  // exclusive access handles and verify delivery hashes; concurrent mutation
  // before lock acquisition rejects instead of publishing changed content.
  const files = input.files.map(({ name, rows, collection, auxiliary, byteLength, sha256 }) => ({
    name,
    rows,
    collection,
    auxiliary,
    byteLength,
    sha256,
  }));
  admitArtifacts(files.map((f) => ({ ...f, bytes: new Uint8Array() })));
  if (
    files.some(
      (f) =>
        !Number.isSafeInteger(f.byteLength) || f.byteLength < 1 || !/^[a-f0-9]{64}$/.test(f.sha256),
    ) ||
    files.reduce((n, f) => n + f.byteLength, 0) > artifactByteCap
  )
    throw new Error("Invalid OPFS file identity");
  const name = input.directory,
    owned = await directory();
  try {
    const source = { handle: await owned.root.getDirectoryHandle(name), io: owned.io };
    for (const f of files) {
      await stage(
        "table-borrow-copy-hash",
        async () => {
          const filename = `${f.name}.${format}`,
            { h } = await open(source, filename);
          let out;
          try {
            out = await writer(owned, filename);
            const id = identity(h);
            if (id.byteLength !== f.byteLength || id.sha256 !== f.sha256)
              throw new Error("OPFS borrowed identity mismatch");
            for (let at = 0; at < f.byteLength; at += chunkBytes)
              out.write(readAt(h, at, Math.min(chunkBytes, f.byteLength - at)));
          } finally {
            try {
              out?.close();
            } finally {
              h.close();
            }
          }
        },
        f.name,
      );
    }
    return {
      version: input.version,
      format,
      dir: owned,
      files,
      certificate: structuredClone(input.certificate),
    };
  } catch (e) {
    await stage("file-cleanup", () => remove(owned));
    throw e;
  }
}
