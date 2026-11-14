import { createHash } from "node:crypto";
// Same JSON bytes as JSON.stringify for admitted canonical records, but release
// one top-level row string at a time. Full outputs are still demanded and checked.
export function jsonIdentity(value) {
  const h = createHash("sha256");
  let bytes = 0;
  const emit = (text) => {
    h.update(text);
    bytes += Buffer.byteLength(text);
  };
  const object = value && typeof value === "object" && !Array.isArray(value);
  if (!object) emit(JSON.stringify(value));
  else {
    emit("{");
    let first = true;
    for (const [key, rows] of Object.entries(value)) {
      if (!first) emit(",");
      first = false;
      emit(JSON.stringify(key) + ":");
      if (!Array.isArray(rows)) emit(JSON.stringify(rows));
      else {
        emit("[");
        for (let i = 0; i < rows.length; i++) {
          if (i) emit(",");
          emit(JSON.stringify(rows[i]));
        }
        emit("]");
      }
    }
    emit("}");
  }
  return { sha256: h.digest("hex"), bytes };
}

// Independent Node-crypto canonical fingerprint: canonicalize one record at a
// time, not the candidate's noble/UTF-8 token encoder or a whole-input string.
export function independentFingerprint(input) {
  const canonical = (v) =>
    v === null || typeof v !== "object"
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? `[${v.map(canonical).join(",")}]`
        : `{${Object.keys(v)
            .sort()
            .map((k) => JSON.stringify(k) + ":" + canonical(v[k]))
            .join(",")}}`;
  const h = createHash("sha256");
  h.update("{");
  for (const [i, k] of Object.keys(input).sort().entries()) {
    if (i) h.update(",");
    h.update(JSON.stringify(k) + ":");
    const value = input[k];
    if (Array.isArray(value)) {
      h.update("[");
      for (let j = 0; j < value.length; j++) {
        if (j) h.update(",");
        h.update(canonical(value[j]));
      }
      h.update("]");
    } else h.update(canonical(value));
  }
  h.update("}");
  return h.digest("hex");
}
