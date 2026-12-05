// Tagged JSON: every node is tagged, so user keys/values cannot collide with tags.
// JSON escaping preserves UTF-16 (including lone surrogates); -0 has its own tag.
export function encode(value) {
  const node = (v) => {
    if (v === null) return "[0]";
    if (typeof v === "boolean") return v ? "[1,true]" : "[1,false]";
    if (typeof v === "number") return Object.is(v, -0) ? "[2]" : `[3,${JSON.stringify(v)}]`;
    if (typeof v === "string") return `[4,${JSON.stringify(v)}]`;
    if (Array.isArray(v)) {
      let result = "[5,[";
      for (let i = 0; i < v.length; i++) {
        if (i) result += ",";
        result += node(v[i]);
      }
      return result + "]]";
    }
    let result = "[6,[",
      first = true;
    for (const key in v) {
      if (!Object.hasOwn(v, key)) continue;
      if (!first) result += ",";
      first = false;
      result += `[${JSON.stringify(key)},${node(v[key])}]`;
    }
    return result + "]]";
  };
  return node(value);
}
// Compare the exact tagged-JSON representation without allocating the complete
// intermediate tag tree or a second full payload string. This follows encode()
// byte-for-byte and is used only when the persisted payload string already
// exists and must be checked against a validated canonical value.
export function matchesEncoded(value, text) {
  let offset = 0,
    matches = true;
  const write = (fragment) => {
    if (!matches) return;
    if (!text.startsWith(fragment, offset)) matches = false;
    else offset += fragment.length;
  };
  const node = (item) => {
    if (!matches) return;
    if (item === null) write("[0]");
    else if (typeof item === "boolean") write(item ? "[1,true]" : "[1,false]");
    else if (typeof item === "number") {
      if (Object.is(item, -0)) write("[2]");
      else {
        write("[3,");
        write(JSON.stringify(item));
        write("]");
      }
    } else if (typeof item === "string") {
      write("[4,");
      write(JSON.stringify(item));
      write("]");
    } else if (Array.isArray(item)) {
      write("[5,[");
      for (let i = 0; i < item.length; i++) {
        if (i) write(",");
        node(item[i]);
      }
      write("]]");
    } else {
      write("[6,[");
      let first = true;
      for (const key in item) {
        if (!Object.hasOwn(item, key)) continue;
        if (!first) write(",");
        first = false;
        write("[");
        write(JSON.stringify(key));
        write(",");
        node(item[key]);
        write("]");
      }
      write("]]");
    }
  };
  node(value);
  return matches && offset === text.length;
}
// Byte-level counterpart for persisted Utf8 vectors. This avoids materializing
// the already-owned Arrow bytes as a second full JavaScript string while still
// comparing the exact encode() grammar, including JSON's UTF-16 escaping.
export function matchesEncodedBytes(value, bytes) {
  let offset = 0,
    matches = true;
  const hex = "0123456789abcdef";
  const byte = (expected) => {
    if (!matches) return;
    if (offset >= bytes.length || bytes[offset] !== expected) matches = false;
    else offset++;
  };
  const write = (fragment) => {
    for (let i = 0; matches && i < fragment.length; i++) {
      let code = fragment.charCodeAt(i);
      if (code < 0x80) byte(code);
      else if (code < 0x800) {
        byte(0xc0 | (code >> 6));
        byte(0x80 | (code & 0x3f));
      } else {
        if (code >= 0xd800 && code <= 0xdbff) {
          const low = fragment.charCodeAt(i + 1);
          if (low >= 0xdc00 && low <= 0xdfff) {
            code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
            i++;
          } else code = 0xfffd;
        } else if (code >= 0xdc00 && code <= 0xdfff) code = 0xfffd;
        if (code < 0x10000) {
          byte(0xe0 | (code >> 12));
          byte(0x80 | ((code >> 6) & 0x3f));
          byte(0x80 | (code & 0x3f));
        } else {
          byte(0xf0 | (code >> 18));
          byte(0x80 | ((code >> 12) & 0x3f));
          byte(0x80 | ((code >> 6) & 0x3f));
          byte(0x80 | (code & 0x3f));
        }
      }
    }
  };
  const jsonString = (value) => {
    byte(0x22);
    for (let i = 0; matches && i < value.length; i++) {
      let code = value.charCodeAt(i);
      if (code === 0x22 || code === 0x5c) {
        byte(0x5c);
        byte(code);
      } else if (code === 0x08) write("\\b");
      else if (code === 0x09) write("\\t");
      else if (code === 0x0a) write("\\n");
      else if (code === 0x0c) write("\\f");
      else if (code === 0x0d) write("\\r");
      else if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) {
        if (code >= 0xd800 && code <= 0xdbff) {
          const low = value.charCodeAt(i + 1);
          if (low >= 0xdc00 && low <= 0xdfff) {
            code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
            i++;
            byte(0xf0 | (code >> 18));
            byte(0x80 | ((code >> 12) & 0x3f));
            byte(0x80 | ((code >> 6) & 0x3f));
            byte(0x80 | (code & 0x3f));
            continue;
          }
        }
        byte(0x5c);
        byte(0x75);
        byte(hex.charCodeAt((code >> 12) & 0xf));
        byte(hex.charCodeAt((code >> 8) & 0xf));
        byte(hex.charCodeAt((code >> 4) & 0xf));
        byte(hex.charCodeAt(code & 0xf));
      } else if (code < 0x80) byte(code);
      else if (code < 0x800) {
        byte(0xc0 | (code >> 6));
        byte(0x80 | (code & 0x3f));
      } else {
        byte(0xe0 | (code >> 12));
        byte(0x80 | ((code >> 6) & 0x3f));
        byte(0x80 | (code & 0x3f));
      }
    }
    byte(0x22);
  };
  const node = (item) => {
    if (!matches) return;
    if (item === null) write("[0]");
    else if (typeof item === "boolean") write(item ? "[1,true]" : "[1,false]");
    else if (typeof item === "number") {
      if (Object.is(item, -0)) write("[2]");
      else {
        write("[3,");
        write(JSON.stringify(item));
        write("]");
      }
    } else if (typeof item === "string") {
      write("[4,");
      jsonString(item);
      write("]");
    } else if (Array.isArray(item)) {
      write("[5,[");
      for (let i = 0; i < item.length; i++) {
        if (i) write(",");
        node(item[i]);
      }
      write("]]");
    } else {
      write("[6,[");
      let first = true;
      for (const key in item) {
        if (!Object.hasOwn(item, key)) continue;
        if (!first) write(",");
        first = false;
        write("[");
        jsonString(key);
        write(",");
        node(item[key]);
        write("]");
      }
      write("]]");
    }
  };
  node(value);
  return matches && offset === bytes.length;
}
export function decode(text) {
  let offset = 0;
  const invalid = () => {
    throw new Error("Invalid lossless encoding");
  };
  const whitespace = () => {
    while (
      text.charCodeAt(offset) === 0x20 ||
      text.charCodeAt(offset) === 0x09 ||
      text.charCodeAt(offset) === 0x0a ||
      text.charCodeAt(offset) === 0x0d
    )
      offset++;
  };
  const character = (expected) => {
    whitespace();
    if (text.charCodeAt(offset++) !== expected) invalid();
  };
  const literal = (expected, value) => {
    whitespace();
    if (!text.startsWith(expected, offset)) invalid();
    offset += expected.length;
    return value;
  };
  const string = () => {
    whitespace();
    if (text.charCodeAt(offset++) !== 0x22) invalid();
    const start = offset;
    let result = "",
      chunk = start;
    while (offset < text.length) {
      const code = text.charCodeAt(offset++);
      if (code === 0x22) return result + text.slice(chunk, offset - 1);
      if (code < 0x20) invalid();
      if (code !== 0x5c) continue;
      result += text.slice(chunk, offset - 1);
      if (offset >= text.length) invalid();
      const escaped = text.charCodeAt(offset++);
      if (escaped === 0x22 || escaped === 0x5c || escaped === 0x2f)
        result += String.fromCharCode(escaped);
      else if (escaped === 0x62) result += "\b";
      else if (escaped === 0x66) result += "\f";
      else if (escaped === 0x6e) result += "\n";
      else if (escaped === 0x72) result += "\r";
      else if (escaped === 0x74) result += "\t";
      else if (escaped === 0x75) {
        if (offset + 4 > text.length) invalid();
        let value = 0;
        for (let i = 0; i < 4; i++) {
          const digit = text.charCodeAt(offset++);
          if (digit >= 0x30 && digit <= 0x39) value = value * 16 + digit - 0x30;
          else if (digit >= 0x41 && digit <= 0x46) value = value * 16 + digit - 0x41 + 10;
          else if (digit >= 0x61 && digit <= 0x66) value = value * 16 + digit - 0x61 + 10;
          else invalid();
        }
        result += String.fromCharCode(value);
      } else invalid();
      chunk = offset;
    }
    invalid();
  };
  const number = () => {
    whitespace();
    const start = offset;
    if (text.charCodeAt(offset) === 0x2d) offset++;
    if (text.charCodeAt(offset) === 0x30) offset++;
    else {
      const first = text.charCodeAt(offset);
      if (first < 0x31 || first > 0x39) invalid();
      do offset++;
      while (text.charCodeAt(offset) >= 0x30 && text.charCodeAt(offset) <= 0x39);
    }
    if (text.charCodeAt(offset) === 0x2e) {
      offset++;
      if (text.charCodeAt(offset) < 0x30 || text.charCodeAt(offset) > 0x39) invalid();
      do offset++;
      while (text.charCodeAt(offset) >= 0x30 && text.charCodeAt(offset) <= 0x39);
    }
    const exponent = text.charCodeAt(offset);
    if (exponent === 0x65 || exponent === 0x45) {
      offset++;
      const sign = text.charCodeAt(offset);
      if (sign === 0x2b || sign === 0x2d) offset++;
      if (text.charCodeAt(offset) < 0x30 || text.charCodeAt(offset) > 0x39) invalid();
      do offset++;
      while (text.charCodeAt(offset) >= 0x30 && text.charCodeAt(offset) <= 0x39);
    }
    return Number(text.slice(start, offset));
  };
  const node = () => {
    character(0x5b);
    whitespace();
    const tag = text.charCodeAt(offset++) - 0x30;
    if (tag === 0) {
      character(0x5d);
      return null;
    }
    if (tag === 2) {
      character(0x5d);
      return -0;
    }
    character(0x2c);
    if (tag === 1) {
      whitespace();
      const value = text.startsWith("true", offset)
        ? literal("true", true)
        : literal("false", false);
      character(0x5d);
      return value;
    }
    if (tag === 3) {
      const value = number();
      character(0x5d);
      return value;
    }
    if (tag === 4) {
      const value = string();
      character(0x5d);
      return value;
    }
    if (tag === 5) {
      character(0x5b);
      const value = [];
      whitespace();
      if (text.charCodeAt(offset) !== 0x5d)
        for (;;) {
          value.push(node());
          whitespace();
          if (text.charCodeAt(offset) !== 0x2c) break;
          offset++;
        }
      character(0x5d);
      character(0x5d);
      return value;
    }
    if (tag === 6) {
      character(0x5b);
      const value = {};
      whitespace();
      if (text.charCodeAt(offset) !== 0x5d)
        for (;;) {
          character(0x5b);
          const key = string();
          character(0x2c);
          const child = node();
          character(0x5d);
          if (key === "__proto__")
            Object.defineProperty(value, key, {
              value: child,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          else value[key] = child;
          whitespace();
          if (text.charCodeAt(offset) !== 0x2c) break;
          offset++;
        }
      character(0x5d);
      character(0x5d);
      return value;
    }
    throw new Error("Invalid lossless encoding tag");
  };
  const value = node();
  whitespace();
  if (offset !== text.length) invalid();
  return value;
}
const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
class ByteDecoder {
  constructor(bytes, omitRootKeys) {
    this.bytes = bytes;
    this.offset = 0;
    this.omitRootKeys = omitRootKeys;
  }
  invalid() {
    throw new Error("Invalid lossless encoding");
  }
  whitespace() {
    const bytes = this.bytes;
    while (
      bytes[this.offset] === 0x20 ||
      bytes[this.offset] === 0x09 ||
      bytes[this.offset] === 0x0a ||
      bytes[this.offset] === 0x0d
    )
      this.offset++;
  }
  character(expected) {
    this.whitespace();
    if (this.bytes[this.offset++] !== expected) this.invalid();
  }
  literal(expected, value) {
    this.whitespace();
    for (let i = 0; i < expected.length; i++)
      if (this.bytes[this.offset++] !== expected.charCodeAt(i)) this.invalid();
    return value;
  }
  string() {
    const bytes = this.bytes;
    this.whitespace();
    if (bytes[this.offset++] !== 0x22) this.invalid();
    const start = this.offset;
    let result = "",
      chunk = start;
    while (this.offset < bytes.length) {
      const code = bytes[this.offset++];
      if (code === 0x22) return result + utf8Decoder.decode(bytes.subarray(chunk, this.offset - 1));
      if (code < 0x20) this.invalid();
      if (code !== 0x5c) continue;
      result += utf8Decoder.decode(bytes.subarray(chunk, this.offset - 1));
      if (this.offset >= bytes.length) this.invalid();
      const escaped = bytes[this.offset++];
      if (escaped === 0x22 || escaped === 0x5c || escaped === 0x2f)
        result += String.fromCharCode(escaped);
      else if (escaped === 0x62) result += "\b";
      else if (escaped === 0x66) result += "\f";
      else if (escaped === 0x6e) result += "\n";
      else if (escaped === 0x72) result += "\r";
      else if (escaped === 0x74) result += "\t";
      else if (escaped === 0x75) {
        if (this.offset + 4 > bytes.length) this.invalid();
        let value = 0;
        for (let i = 0; i < 4; i++) {
          const digit = bytes[this.offset++];
          if (digit >= 0x30 && digit <= 0x39) value = value * 16 + digit - 0x30;
          else if (digit >= 0x41 && digit <= 0x46) value = value * 16 + digit - 0x41 + 10;
          else if (digit >= 0x61 && digit <= 0x66) value = value * 16 + digit - 0x61 + 10;
          else this.invalid();
        }
        result += String.fromCharCode(value);
      } else this.invalid();
      chunk = this.offset;
    }
    this.invalid();
  }
  number() {
    const bytes = this.bytes;
    this.whitespace();
    const start = this.offset;
    if (bytes[this.offset] === 0x2d) this.offset++;
    if (bytes[this.offset] === 0x30) this.offset++;
    else {
      const first = bytes[this.offset];
      if (first < 0x31 || first > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
    if (bytes[this.offset] === 0x2e) {
      this.offset++;
      if (bytes[this.offset] < 0x30 || bytes[this.offset] > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
    if (bytes[this.offset] === 0x65 || bytes[this.offset] === 0x45) {
      this.offset++;
      if (bytes[this.offset] === 0x2b || bytes[this.offset] === 0x2d) this.offset++;
      if (bytes[this.offset] < 0x30 || bytes[this.offset] > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
    return Number(utf8Decoder.decode(bytes.subarray(start, this.offset)));
  }
  skipString() {
    const bytes = this.bytes;
    this.whitespace();
    if (bytes[this.offset++] !== 0x22) this.invalid();
    while (this.offset < bytes.length) {
      const code = bytes[this.offset++];
      if (code === 0x22) return;
      if (code < 0x20) this.invalid();
      if (code !== 0x5c) continue;
      const escaped = bytes[this.offset++];
      if (escaped === 0x75) {
        for (let i = 0; i < 4; i++) {
          const digit = bytes[this.offset++];
          if (!(
            (digit >= 0x30 && digit <= 0x39) ||
            (digit >= 0x41 && digit <= 0x46) ||
            (digit >= 0x61 && digit <= 0x66)
          ))
            this.invalid();
        }
      } else if (![0x22, 0x5c, 0x2f, 0x62, 0x66, 0x6e, 0x72, 0x74].includes(escaped))
        this.invalid();
    }
    this.invalid();
  }
  skipNumber() {
    const bytes = this.bytes;
    this.whitespace();
    if (bytes[this.offset] === 0x2d) this.offset++;
    if (bytes[this.offset] === 0x30) this.offset++;
    else {
      if (bytes[this.offset] < 0x31 || bytes[this.offset] > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
    if (bytes[this.offset] === 0x2e) {
      this.offset++;
      if (bytes[this.offset] < 0x30 || bytes[this.offset] > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
    if (bytes[this.offset] === 0x65 || bytes[this.offset] === 0x45) {
      this.offset++;
      if (bytes[this.offset] === 0x2b || bytes[this.offset] === 0x2d) this.offset++;
      if (bytes[this.offset] < 0x30 || bytes[this.offset] > 0x39) this.invalid();
      do this.offset++;
      while (bytes[this.offset] >= 0x30 && bytes[this.offset] <= 0x39);
    }
  }
  skipNode() {
    const bytes = this.bytes;
    this.character(0x5b);
    this.whitespace();
    const tag = bytes[this.offset++] - 0x30;
    if (tag === 0 || tag === 2) {
      this.character(0x5d);
      return;
    }
    this.character(0x2c);
    if (tag === 1) {
      this.whitespace();
      if (bytes[this.offset] === 0x74) this.literal("true", true);
      else this.literal("false", false);
    } else if (tag === 3) this.skipNumber();
    else if (tag === 4) this.skipString();
    else if (tag === 5) {
      this.character(0x5b);
      this.whitespace();
      if (bytes[this.offset] !== 0x5d)
        for (;;) {
          this.skipNode();
          this.whitespace();
          if (bytes[this.offset] !== 0x2c) break;
          this.offset++;
        }
      this.character(0x5d);
    } else if (tag === 6) {
      this.character(0x5b);
      this.whitespace();
      if (bytes[this.offset] !== 0x5d)
        for (;;) {
          this.character(0x5b);
          this.skipString();
          this.character(0x2c);
          this.skipNode();
          this.character(0x5d);
          this.whitespace();
          if (bytes[this.offset] !== 0x2c) break;
          this.offset++;
        }
      this.character(0x5d);
    } else throw new Error("Invalid lossless encoding tag");
    this.character(0x5d);
  }
  node(root = false) {
    const bytes = this.bytes;
    this.character(0x5b);
    this.whitespace();
    const tag = bytes[this.offset++] - 0x30;
    if (tag === 0) {
      this.character(0x5d);
      return null;
    }
    if (tag === 2) {
      this.character(0x5d);
      return -0;
    }
    this.character(0x2c);
    if (tag === 1) {
      this.whitespace();
      const value =
        bytes[this.offset] === 0x74 ? this.literal("true", true) : this.literal("false", false);
      this.character(0x5d);
      return value;
    }
    if (tag === 3) {
      const value = this.number();
      this.character(0x5d);
      return value;
    }
    if (tag === 4) {
      const value = this.string();
      this.character(0x5d);
      return value;
    }
    if (tag === 5) {
      this.character(0x5b);
      const value = [];
      this.whitespace();
      if (bytes[this.offset] !== 0x5d)
        for (;;) {
          value.push(this.node());
          this.whitespace();
          if (bytes[this.offset] !== 0x2c) break;
          this.offset++;
        }
      this.character(0x5d);
      this.character(0x5d);
      return value;
    }
    if (tag === 6) {
      this.character(0x5b);
      const value = {};
      this.whitespace();
      if (bytes[this.offset] !== 0x5d)
        for (;;) {
          this.character(0x5b);
          const key = this.string();
          this.character(0x2c);
          const omitted = root && this.omitRootKeys?.has(key),
            child = omitted ? (this.skipNode(), undefined) : this.node();
          this.character(0x5d);
          if (key === "__proto__")
            Object.defineProperty(value, key, {
              value: omitted ? undefined : child,
              writable: true,
              enumerable: true,
              configurable: true,
            });
          else value[key] = omitted ? undefined : child;
          this.whitespace();
          if (bytes[this.offset] !== 0x2c) break;
          this.offset++;
        }
      this.character(0x5d);
      this.character(0x5d);
      return value;
    }
    throw new Error("Invalid lossless encoding tag");
  }
  decode() {
    const value = this.node(true);
    this.whitespace();
    if (this.offset !== this.bytes.length) this.invalid();
    return value;
  }
}
export function decodeBytes(bytes, omitRootKeys) {
  const decoder = new ByteDecoder(bytes, omitRootKeys),
    value = decoder.decode();
  return value;
}
export function orderKey(value) {
  let out = "";
  for (let i = 0; i < value.length; i++) out += value.charCodeAt(i).toString(16).padStart(4, "0");
  return out;
}
export const sequenceKey = ({ assemblyId, sequenceId }) => encode([assemblyId, sequenceId]);
export function arrayView(length, get) {
  return new Proxy(new Array(length), {
    has: (a, k) =>
      typeof k === "string" && /^(0|[1-9][0-9]*)$/.test(k) ? Number(k) < length : Reflect.has(a, k),
    get: (a, k, r) =>
      typeof k === "string" && /^(0|[1-9][0-9]*)$/.test(k)
        ? Number(k) < length
          ? get(Number(k))
          : undefined
        : Reflect.get(a, k, r),
  });
}
