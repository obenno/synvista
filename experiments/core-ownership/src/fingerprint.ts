// Derived from reviewed T04 fingerprint.ts, MIT. Streaming avoids a second whole JSON string/byte mirror.
import { sha256 } from "@noble/hashes/sha2.js";
export function fingerprint(value: unknown): string {
  const hash = sha256.create();
  const write = (text: string) => {
    const bytes: number[] = [];
    for (const char of text) {
      const cp = char.codePointAt(0)!;
      if (cp < 128) bytes.push(cp);
      else if (cp < 2048) bytes.push(192 | (cp >> 6), 128 | (cp & 63));
      else if (cp < 65536) bytes.push(224 | (cp >> 12), 128 | ((cp >> 6) & 63), 128 | (cp & 63));
      else
        bytes.push(
          240 | (cp >> 18),
          128 | ((cp >> 12) & 63),
          128 | ((cp >> 6) & 63),
          128 | (cp & 63),
        );
    }
    hash.update(new Uint8Array(bytes));
  };
  function visit(item: unknown) {
    if (item === null || typeof item !== "object") {
      write(JSON.stringify(item) as string);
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
        write(JSON.stringify(key));
        write(":");
        visit((item as Record<string, unknown>)[key]);
      });
    write("}");
  }
  visit(value);
  return Array.from(hash.digest(), (b) => b.toString(16).padStart(2, "0")).join("");
}
