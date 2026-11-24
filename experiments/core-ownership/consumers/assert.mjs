export function check(condition, label) {
  if (!condition) throw new Error(label);
}
export function equal(actual, expected, label = "value") {
  const compare = (a, e) => {
    if (Object.is(a, e)) return null;
    if (
      a === null ||
      e === null ||
      typeof a !== "object" ||
      typeof e !== "object" ||
      Array.isArray(a) !== Array.isArray(e)
    )
      return { path: "", reason: "value" };
    if (Array.isArray(a) && a.length !== e.length) return { path: "", reason: "length" };
    let actualKeys = 0,
      expectedKeys = 0;
    for (const key in a) if (Object.hasOwn(a, key)) actualKeys++;
    for (const key in e) if (Object.hasOwn(e, key)) expectedKeys++;
    if (actualKeys !== expectedKeys) return { path: "", reason: "own keys" };
    for (const key in a) {
      if (!Object.hasOwn(a, key)) continue;
      if (!Object.hasOwn(e, key)) return { path: key, reason: "own keys" };
      const mismatch = compare(a[key], e[key]);
      if (mismatch)
        return {
          path: mismatch.path ? `${key}.${mismatch.path}` : key,
          reason: mismatch.reason,
        };
    }
    return null;
  };
  const mismatch = compare(actual, expected);
  check(
    mismatch === null,
    mismatch
      ? `${label}${mismatch.path ? `.${mismatch.path}` : ""}${
          mismatch.reason === "value" ? "" : `: ${mismatch.reason}`
        }`
      : label,
  );
}
export function unwrap(result) {
  check(result.ok, JSON.stringify(result.diagnostics));
  return result.value;
}
export function pixel(actual, expected, label) {
  check(
    Number.isFinite(actual) &&
      Math.abs(actual - expected) <= 1e-9 + 1e-12 * Math.max(Math.abs(actual), Math.abs(expected)),
    label,
  );
}
export function scale(actual, expected, total, width, label) {
  check(
    Number.isFinite(actual) &&
      actual > 0 &&
      Math.abs(actual - expected) <= 1e-30 + 1e-12 * Math.abs(expected) &&
      Math.abs(actual - expected) * total <= 1e-9 + 1e-12 * width,
    label,
  );
}
