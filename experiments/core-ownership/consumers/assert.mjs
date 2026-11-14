export function check(condition, label) {
  if (!condition) throw new Error(label);
}
export function equal(actual, expected, label = "value") {
  if (Object.is(actual, expected)) return;
  check(
    actual !== null &&
      expected !== null &&
      typeof actual === "object" &&
      typeof expected === "object" &&
      Array.isArray(actual) === Array.isArray(expected),
    label,
  );
  const keys = Object.keys(actual),
    wanted = Object.keys(expected);
  check(
    keys.length === wanted.length && keys.every((k) => Object.hasOwn(expected, k)),
    `${label}: own keys`,
  );
  if (Array.isArray(actual)) check(actual.length === expected.length, `${label}: length`);
  for (const key of keys) equal(actual[key], expected[key], `${label}.${key}`);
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
