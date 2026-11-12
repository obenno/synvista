import assert from "node:assert/strict";
import test from "node:test";
import { completedFixture } from "./completed-fixture.mjs";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";

test("scalable independent completed reference equals unchanged BigInt reference exactly", async () => {
  const { scalableConsumers } = await import("../bench/scalable-reference.mjs");
  const literal = completedFixture();
  const cases = [[literal.data, literal.request]];
  for (const seed of [1, 0x51ab29, 0xffffffff]) {
    const data = fixture(500, seed);
    for (const kind of ["sparse", "medium", "broad"])
      for (const request of requests(data, kind, 3, seed + 1)) cases.push([data, request]);
  }
  for (const [data, request] of cases) {
    const rows = oracle(data, request);
    assert.deepEqual(scalableConsumers(rows), expectedConsumers(rows));
  }
  assert.equal(
    scalableConsumers(oracle(literal.data, literal.request)).coordinates.checksum,
    944682682,
  );
});

test("additional reference preserves max-safe derived geometry, signed zero, UTF16 and empty outputs", async () => {
  const { scalableConsumers } = await import("../bench/scalable-reference.mjs");
  const { data, request } = completedFixture();
  for (const sequence of data.sequences) sequence.length = Number.MAX_SAFE_INTEGER;
  data.features[0].start = Number.MAX_SAFE_INTEGER - 2;
  data.features[0].end = Number.MAX_SAFE_INTEGER;
  data.features[0].label = "\ud800\udfff";
  request.query.end = Number.MAX_SAFE_INTEGER;
  request.subject.end = Number.MAX_SAFE_INTEGER;
  const rows = oracle(data, request);
  assert.deepEqual(scalableConsumers(rows), expectedConsumers(rows));
  assert(Object.is(scalableConsumers(rows).coordinates.query[0], -0));
  request.query.start = request.subject.start = 50;
  request.query.end = request.subject.end = 51;
  assert.deepEqual(
    scalableConsumers(oracle(data, request)),
    expectedConsumers(oracle(data, request)),
  );
});
