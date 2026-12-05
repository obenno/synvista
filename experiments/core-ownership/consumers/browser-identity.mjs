// Qualification oracle only. Independent of candidate noble SHA256/token encoder.
// A 64-byte block and 64-word schedule; UTF-8 scratch never exceeds 64 KiB.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotate = (x, n) => (x >>> n) | (x << (32 - n));
export function incrementalSHA256() {
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const block = new Uint8Array(64),
    words = new Uint32Array(64);
  let used = 0,
    length = 0,
    finished = false;
  function compress(bytes, at) {
    for (let i = 0; i < 16; i++) {
      const p = at + i * 4;
      words[i] = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = words[i - 15],
        y = words[i - 2];
      words[i] =
        words[i - 16] +
        (rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3)) +
        words[i - 7] +
        (rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const t =
        (h +
          (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) +
          ((e & f) ^ (~e & g)) +
          K[i] +
          words[i]) |
        0;
      const u =
        ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t) | 0;
      d = c;
      c = b;
      b = a;
      a = (t + u) | 0;
    }
    for (const [i, v] of [a, b, c, d, e, f, g, h].entries()) state[i] += v;
  }
  return {
    update(bytes) {
      if (finished || !(bytes instanceof Uint8Array)) throw new Error("Invalid SHA256 update");
      length += bytes.length;
      let at = 0;
      if (used) {
        const n = Math.min(64 - used, bytes.length);
        block.set(bytes.subarray(0, n), used);
        used += n;
        at += n;
        if (used === 64) {
          compress(block, 0);
          used = 0;
        }
      }
      while (at + 64 <= bytes.length) {
        compress(bytes, at);
        at += 64;
      }
      if (at < bytes.length) {
        block.set(bytes.subarray(at), 0);
        used = bytes.length - at;
      }
      return this;
    },
    digest() {
      if (finished) throw new Error("SHA256 already finished");
      finished = true;
      block[used++] = 128;
      if (used > 56) {
        block.fill(0, used);
        compress(block, 0);
        used = 0;
      }
      block.fill(0, used);
      const bits = BigInt(length) * 8n;
      new DataView(block.buffer).setBigUint64(56, bits, false);
      compress(block, 0);
      return Array.from(state, (n) => n.toString(16).padStart(8, "0")).join("");
    },
  };
}
const canonicalRow = (v) =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map(canonicalRow).join(",")}]`
      : `{${Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonicalRow(v[k]))
          .join(",")}}`;

export function browserIdentity(value, canonical = false) {
  const hash = incrementalSHA256(),
    encoder = new TextEncoder(),
    buffer = new Uint8Array(65536);
  let bytes = 0;
  const emit = (text) => {
    for (let at = 0; at < text.length;) {
      const { read, written } = encoder.encodeInto(text.slice(at), buffer);
      hash.update(buffer.subarray(0, written));
      bytes += written;
      at += read;
    }
  };
  const row = canonical ? canonicalRow : JSON.stringify;
  const rows = (v) => {
    if (!Array.isArray(v)) return emit(row(v));
    emit("[");
    for (let i = 0; i < v.length; i++) {
      if (i) emit(",");
      emit(row(v[i]));
    }
    emit("]");
  };
  if (value === null || typeof value !== "object" || Array.isArray(value)) rows(value);
  else {
    emit("{");
    const keys = Object.keys(value);
    if (canonical) keys.sort();
    for (const [i, key] of keys.entries()) {
      if (i) emit(",");
      emit(JSON.stringify(key) + ":");
      rows(value[key]);
    }
    emit("}");
  }
  return { sha256: hash.digest(), bytes };
}

export async function verifyBrowserHash() {
  const encoder = new TextEncoder();
  const vectors = [
    "",
    "abc",
    "a".repeat(55),
    "b".repeat(56),
    "c".repeat(64),
    "d".repeat(65),
    "😀\ud800é".repeat(30000),
  ];
  let partitions = 0;
  for (const text of vectors) {
    const bytes = encoder.encode(text);
    const expected = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    for (const size of [1, 7, 63, 64, 65, 65536]) {
      const hash = incrementalSHA256();
      for (let i = 0; i < bytes.length; i += size) hash.update(bytes.subarray(i, i + size));
      if (hash.digest() !== expected)
        throw new Error("Independent browser SHA256 calibration failed");
      partitions++;
    }
  }
  return {
    webCrypto: true,
    vectors: vectors.length,
    partitions,
    scratchBytes: 65536,
    independentOfCandidate: true,
  };
}
