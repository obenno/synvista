import assert from "node:assert/strict";
import test from "node:test";
import { summarize } from "../bench/qualified-workload.mjs";

test("eight individual samples use the arithmetic middle pair and nearest-rank p95", () => {
  const samples = [1, 2, 3, 4, 5, 6, 7, 100];
  assert.deepEqual(summarize(samples), { n: 8, min: 1, median: 4.5, p95: 100, max: 100 });
  assert.deepEqual(samples, [1, 2, 3, 4, 5, 6, 7, 100]);
});

test("odd unsorted samples retain their central observation without mutating input", () => {
  const samples = [90, 2, 1, 4, 3];
  assert.deepEqual(summarize(samples), { n: 5, min: 1, median: 3, p95: 90, max: 90 });
  assert.deepEqual(samples, [90, 2, 1, 4, 3]);
});

test("two batch samples average both observations", () => {
  assert.deepEqual(summarize([10, 2]), { n: 2, min: 2, median: 6, p95: 10, max: 10 });
});

test("empty samples report null estimates rather than manufactured timings", () => {
  assert.deepEqual(summarize([]), { n: 0, min: null, median: null, p95: null, max: null });
});

test("quantized samples preserve zero and average a tied middle pair", () => {
  assert.deepEqual(summarize([0.25, 0, 0.25, 0, 0.25, 0, 0.25, 0]), {
    n: 8,
    min: 0,
    median: 0.125,
    p95: 0.25,
    max: 0.25,
  });
});

test("nearest-rank p95 is not always the maximum", () => {
  assert.deepEqual(
    summarize([20, 1, 19, 2, 18, 3, 17, 4, 16, 5, 15, 6, 14, 7, 13, 8, 12, 9, 11, 10]),
    { n: 20, min: 1, median: 10.5, p95: 19, max: 20 },
  );
});
