// Derived from reviewed T04 fingerprint.ts, MIT. Streaming avoids a second whole JSON string/byte mirror.
import { sha256 } from "@noble/hashes/sha2.js";

export interface FingerprintWriter {
  readonly write: (text: string) => void;
  readonly value: (value: unknown) => void;
  readonly digest: () => string;
}

export function createFingerprintWriter(): FingerprintWriter {
  const hash = sha256.create();
  const bytes = new Uint8Array(64 * 1024);
  let byteLength = 0;
  const flush = () => {
    if (!byteLength) return;
    hash.update(bytes.subarray(0, byteLength));
    byteLength = 0;
  };
  const write = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      let cp = unit;
      if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
        const low = text.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          cp = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
          i++;
        }
      }
      if (byteLength > bytes.length - 4) flush();
      if (cp < 128) bytes[byteLength++] = cp;
      else if (cp < 2048) {
        bytes[byteLength++] = 192 | (cp >> 6);
        bytes[byteLength++] = 128 | (cp & 63);
      } else if (cp < 65536) {
        bytes[byteLength++] = 224 | (cp >> 12);
        bytes[byteLength++] = 128 | ((cp >> 6) & 63);
        bytes[byteLength++] = 128 | (cp & 63);
      } else {
        bytes[byteLength++] = 240 | (cp >> 18);
        bytes[byteLength++] = 128 | ((cp >> 12) & 63);
        bytes[byteLength++] = 128 | ((cp >> 6) & 63);
        bytes[byteLength++] = 128 | (cp & 63);
      }
    }
  };
  const writeString = (value: string) => {
    write('"');
    let start = 0;
    const escaped = (escape: string, at: number) => {
      if (start < at) write(value.slice(start, at));
      write(escape);
      start = at + 1;
    };
    for (let i = 0; i < value.length; i++) {
      const unit = value.charCodeAt(i);
      if (unit === 0x22) escaped('\\"', i);
      else if (unit === 0x5c) escaped("\\\\", i);
      else if (unit === 0x08) escaped("\\b", i);
      else if (unit === 0x0c) escaped("\\f", i);
      else if (unit === 0x0a) escaped("\\n", i);
      else if (unit === 0x0d) escaped("\\r", i);
      else if (unit === 0x09) escaped("\\t", i);
      else if (unit < 0x20 || (unit >= 0xd800 && unit <= 0xdfff)) {
        if (
          unit >= 0xd800 &&
          unit <= 0xdbff &&
          i + 1 < value.length &&
          value.charCodeAt(i + 1) >= 0xdc00 &&
          value.charCodeAt(i + 1) <= 0xdfff
        ) {
          i++;
          continue;
        }
        escaped(`\\u${unit.toString(16).padStart(4, "0")}`, i);
      }
    }
    if (start < value.length) write(value.slice(start));
    write('"');
  };
  const writePrimitive = (item: unknown) => {
    if (typeof item === "string") {
      writeString(item);
      return;
    }
    if (item === null) write("null");
    else if (typeof item === "boolean") write(item ? "true" : "false");
    else if (typeof item === "number") write(Object.is(item, -0) ? "0" : String(item));
    else write(JSON.stringify(item) as string);
  };
  function visit(item: unknown) {
    if (item === null || typeof item !== "object") {
      writePrimitive(item);
      return;
    }
    if (Array.isArray(item)) {
      write("[");
      item.forEach((v, i) => {
        if (i) write(",");
        visit(v);
      });
      write("]");
      return;
    }
    write("{");
    Object.keys(item)
      .sort()
      .forEach((key, i) => {
        if (i) write(",");
        writeString(key);
        write(":");
        visit((item as Record<string, unknown>)[key]);
      });
    write("}");
  }
  let finished = false;
  return {
    write(text) {
      if (finished) throw new Error("Fingerprint writer is finished.");
      write(text);
    },
    value(value) {
      if (finished) throw new Error("Fingerprint writer is finished.");
      visit(value);
    },
    digest() {
      if (finished) throw new Error("Fingerprint writer is finished.");
      finished = true;
      flush();
      return Array.from(hash.digest(), (b) => b.toString(16).padStart(2, "0")).join("");
    },
  };
}

export function fingerprint(value: unknown): string {
  const writer = createFingerprintWriter();
  writer.value(value);
  return writer.digest();
}
