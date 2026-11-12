/** Browser-only test host, not a package/type shim. Executes the original public
 * semantic assertions. Own enumerable values and typed elements use Object.is,
 * so -0, undefined, absent keys and exact UTF-16 never pass via JSON conversion. */
const tests = [];
function fail(message = "Assertion failed") {
  throw new Error(message);
}
function equal(a, b, message) {
  if (!Object.is(a, b)) fail(message ?? `Not equal: ${String(a)} / ${String(b)}`);
}
function deepEqual(a, b, message) {
  if (Object.is(a, b)) return;
  if (!a || !b || typeof a !== "object" || typeof b !== "object")
    fail(message ?? `Value mismatch: ${String(a)} / ${String(b)}`);
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    equal(Object.prototype.toString.call(a), Object.prototype.toString.call(b), message);
    equal(a.length, b.length, message);
    for (let i = 0; i < a.length; i++) equal(a[i], b[i], `${message ?? "Typed element"} [${i}]`);
    return;
  }
  equal(Array.isArray(a), Array.isArray(b), message);
  equal(Object.getPrototypeOf(a) === null, Object.getPrototypeOf(b) === null, message);
  const keys = (v) =>
    Reflect.ownKeys(v).filter((k) => Object.getOwnPropertyDescriptor(v, k).enumerable);
  const ak = keys(a),
    bk = keys(b);
  equal(ak.length, bk.length, message);
  for (const k of ak) {
    if (!bk.includes(k)) fail(`Missing key ${String(k)}`);
    deepEqual(a[k], b[k], `${message ?? "Object"}.${String(k)}`);
  }
  if (Array.isArray(a)) equal(a.length, b.length, message);
}
const assert = (condition, message) => {
  if (!condition) fail(message);
};
Object.assign(assert, {
  equal,
  deepEqual,
  fail,
  notEqual(a, b, message) {
    if (Object.is(a, b)) fail(message ?? "Unexpected identity");
  },
  throws(fn, Type) {
    let caught;
    try {
      fn();
    } catch (e) {
      caught = e;
    }
    if (!caught || (Type && !(caught instanceof Type))) fail("Expected exception");
  },
});
export default assert;
export function test(name, fn) {
  tests.push({ name, fn });
}
export function runInNewContext(source) {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  try {
    return frame.contentWindow.eval(source);
  } finally {
    frame.remove();
  }
}
export async function runTests() {
  const results = [];
  for (const { name, fn } of tests) {
    const after = [];
    try {
      await fn({ after: (f) => after.push(f) });
      results.push({ name, ok: true });
    } catch (error) {
      results.push({ name, ok: false, error: String(error.stack ?? error) });
    } finally {
      for (const f of after.reverse()) await f();
    }
  }
  return {
    passed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}
