// Tagged JSON: every node is tagged, so user keys/values cannot collide with tags.
// JSON escaping preserves UTF-16 (including lone surrogates); -0 has its own tag.
export function encode(value) {
  const node = (v) => {
    if (v === null) return [0];
    if (typeof v === "boolean") return [1, v];
    if (typeof v === "number") return Object.is(v, -0) ? [2] : [3, v];
    if (typeof v === "string") return [4, v];
    if (Array.isArray(v)) return [5, v.map(node)];
    return [6, Object.entries(v).map(([k, x]) => [k, node(x)])];
  };
  return JSON.stringify(node(value));
}
export function decode(text) {
  const node = ([tag, value]) => {
    switch (tag) {
      case 0:
        return null;
      case 1:
      case 3:
      case 4:
        return value;
      case 2:
        return -0;
      case 5:
        return value.map(node);
      case 6:
        return Object.fromEntries(value.map(([k, v]) => [k, node(v)]));
      default:
        throw new Error("Invalid lossless encoding tag");
    }
  };
  return node(JSON.parse(text));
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
