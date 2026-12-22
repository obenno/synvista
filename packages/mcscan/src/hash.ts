import { sha256 } from "@noble/hashes/sha2.js";

/** Compute lowercase hex SHA-256 over UTF-8 bytes without Node or DOM globals. */
export function sha256Utf8(text: string): string {
  const hash = sha256.create();
  const buf = new Uint8Array(64 * 1024);
  let len = 0;
  const flush = () => {
    if (!len) return;
    hash.update(buf.subarray(0, len));
    len = 0;
  };
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      if (i + 1 < text.length) {
        const low = text.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
          i++;
        } else {
          cp = 0xfffd;
        }
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (len > buf.length - 4) flush();
    if (cp < 0x80) {
      buf[len++] = cp;
    } else if (cp < 0x800) {
      buf[len++] = 0xc0 | (cp >> 6);
      buf[len++] = 0x80 | (cp & 0x3f);
    } else if (cp < 0x10000) {
      buf[len++] = 0xe0 | (cp >> 12);
      buf[len++] = 0x80 | ((cp >> 6) & 0x3f);
      buf[len++] = 0x80 | (cp & 0x3f);
    } else {
      buf[len++] = 0xf0 | (cp >> 18);
      buf[len++] = 0x80 | ((cp >> 12) & 0x3f);
      buf[len++] = 0x80 | ((cp >> 6) & 0x3f);
      buf[len++] = 0x80 | (cp & 0x3f);
    }
  }
  flush();
  return Array.from(hash.digest(), (b) => b.toString(16).padStart(2, "0")).join("");
}
