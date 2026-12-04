// Derived from CO-A's streaming canonical fingerprint (MIT).
import { sha256 } from "@noble/hashes/sha2.js";
import type { ReadonlyDataset } from "./types.js";

/** Stream canonical JSON bytes without a second full string or byte buffer. */
export function fingerprint(value: ReadonlyDataset): string {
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
  type Frame =
    | { array: unknown[]; next: number }
    | { row: Record<string, unknown>; keys: string[]; next: number };
  const stack: Frame[] = [];
  let item: unknown = value;
  for (;;) {
    if (typeof item === "string") writeString(item);
    else if (item === null || typeof item === "boolean" || typeof item === "number")
      write(String(item)); // Finite numbers; String(-0) is the JSON encoding "0".
    else if (Array.isArray(item)) {
      write("[");
      stack.push({ array: item, next: 0 });
    } else if (item !== null && typeof item === "object") {
      write("{");
      stack.push({ row: item as Record<string, unknown>, keys: Object.keys(item).sort(), next: 0 });
    } else {
      throw new Error("A canonical snapshot contains a non-JSON value.");
    }

    for (;;) {
      const frame = stack[stack.length - 1];
      if (!frame) {
        flush();
        return Array.from(hash.digest(), (b) => b.toString(16).padStart(2, "0")).join("");
      }
      const isArray = "array" in frame;
      const length = isArray ? frame.array.length : frame.keys.length;
      if (frame.next === length) {
        write(isArray ? "]" : "}");
        stack.pop();
        continue;
      }
      if (frame.next > 0) write(",");
      if (isArray) item = frame.array[frame.next++];
      else {
        const key = frame.keys[frame.next++]!;
        writeString(key);
        write(":");
        item = frame.row[key];
      }
      break;
    }
  }
}
