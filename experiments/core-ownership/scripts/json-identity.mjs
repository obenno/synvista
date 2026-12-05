import { createHash } from "node:crypto";

function createUtf8Hash() {
  const hash = createHash("sha256"),
    buffer = new Uint8Array(64 * 1024);
  let length = 0,
    byteLength = 0;
  const flush = () => {
    if (!length) return;
    hash.update(buffer.subarray(0, length));
    length = 0;
  };
  return {
    write(text) {
      for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        let point = unit;
        if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
          const low = text.charCodeAt(i + 1);
          if (low >= 0xdc00 && low <= 0xdfff) {
            point = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
            i++;
          }
        }
        if (length > buffer.length - 4) flush();
        if (point < 0x80) {
          buffer[length++] = point;
          byteLength++;
        } else if (point < 0x800) {
          buffer[length++] = 0xc0 | (point >> 6);
          buffer[length++] = 0x80 | (point & 0x3f);
          byteLength += 2;
        } else if (point < 0x10000) {
          buffer[length++] = 0xe0 | (point >> 12);
          buffer[length++] = 0x80 | ((point >> 6) & 0x3f);
          buffer[length++] = 0x80 | (point & 0x3f);
          byteLength += 3;
        } else {
          buffer[length++] = 0xf0 | (point >> 18);
          buffer[length++] = 0x80 | ((point >> 12) & 0x3f);
          buffer[length++] = 0x80 | ((point >> 6) & 0x3f);
          buffer[length++] = 0x80 | (point & 0x3f);
          byteLength += 4;
        }
      }
    },
    get bytes() {
      return byteLength;
    },
    digest() {
      flush();
      return hash.digest("hex");
    },
  };
}

function writeJsonString(writer, value) {
  writer.write('"');
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    let escaped;
    if (unit === 0x22) escaped = '\\"';
    else if (unit === 0x5c) escaped = "\\\\";
    else if (unit === 0x08) escaped = "\\b";
    else if (unit === 0x0c) escaped = "\\f";
    else if (unit === 0x0a) escaped = "\\n";
    else if (unit === 0x0d) escaped = "\\r";
    else if (unit === 0x09) escaped = "\\t";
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
      escaped = `\\u${unit.toString(16).padStart(4, "0")}`;
    }
    if (escaped === undefined) continue;
    if (start < i) writer.write(value.slice(start, i));
    writer.write(escaped);
    start = i + 1;
  }
  if (start < value.length) writer.write(value.slice(start));
  writer.write('"');
}

function writePrimitive(writer, value) {
  if (typeof value === "string") writeJsonString(writer, value);
  else if (value === null) writer.write("null");
  else if (typeof value === "boolean") writer.write(value ? "true" : "false");
  else if (typeof value === "number") writer.write(Object.is(value, -0) ? "0" : String(value));
  else writer.write(JSON.stringify(value));
}

// Same JSON bytes as JSON.stringify for admitted canonical records, but release
// one top-level row string at a time. Full outputs are still demanded and checked.
export function jsonIdentity(value) {
  const writer = createUtf8Hash();
  const visit = (item) => {
    if (item === null || typeof item !== "object") {
      writePrimitive(writer, item);
      return;
    }
    if (Array.isArray(item)) {
      writer.write("[");
      for (let i = 0; i < item.length; i++) {
        if (i) writer.write(",");
        visit(item[i]);
      }
      writer.write("]");
      return;
    }
    writer.write("{");
    let first = true;
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      if (!first) writer.write(",");
      first = false;
      writeJsonString(writer, key);
      writer.write(":");
      visit(item[key]);
    }
    writer.write("}");
  };
  visit(value);
  return { sha256: writer.digest(), bytes: writer.bytes };
}

// Independent Node-crypto canonical fingerprint: canonicalize one record at a
// time, not the candidate's noble/UTF-8 token encoder or a whole-input string.
export function independentFingerprint(input) {
  const writer = createUtf8Hash(),
    keyStack = [];
  const canonical = (value, depth = 0) => {
    if (value === null || typeof value !== "object") {
      writePrimitive(writer, value);
      return;
    }
    if (Array.isArray(value)) {
      writer.write("[");
      for (let j = 0; j < value.length; j++) {
        if (j) writer.write(",");
        canonical(value[j], depth + 1);
      }
      writer.write("]");
      return;
    }
    writer.write("{");
    const keys = keyStack[depth] ?? (keyStack[depth] = []);
    for (const key in value) if (Object.hasOwn(value, key)) keys.push(key);
    keys.sort();
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (i) writer.write(",");
      writeJsonString(writer, key);
      writer.write(":");
      canonical(value[key], depth + 1);
    }
    keys.length = 0;
    writer.write("}");
  };
  canonical(input);
  return writer.digest();
}
