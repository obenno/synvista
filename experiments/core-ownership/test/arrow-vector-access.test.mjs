import assert from "node:assert/strict";
import test from "node:test";
import { canonicalTables, arrowStore } from "../adapters/arrow.mjs";
import { generateDataset } from "../consumers/generate.mjs";
import { prepareStoredDataset } from "../dist/core.js";
import * as core from "../dist/index.js";
import { generateRequests } from "../consumers/generate.mjs";
import { oracleRegions } from "./oracle.mjs";
test("Arrow payload vector wrappers are built once per column, never per reconstructed row", () => {
  const data = generateDataset({ features: 200 }),
    tables = canonicalTables(data);
  let payloadWrappers = 0;
  for (const { table } of tables.values()) {
    const get = table.getChild.bind(table);
    table.getChild = (name) => {
      if (name === "payload") payloadWrappers++;
      return get(name);
    };
  }
  const store = arrowStore(tables);
  assert.deepEqual(store.snapshot(), data);
  assert.deepEqual(store.snapshot(), data);
  assert.ok(payloadWrappers <= 36, `payload wrappers: ${payloadWrappers}`);
  assert.equal(store.inventory.rowCacheEntries, 0);
});

test("Arrow indexed reads reuse the collection view without allocating a full-length sparse array per row", () => {
  const data = generateDataset({ features: 200 });
  const store = arrowStore(canonicalTables(data));
  const features = store.data.features;
  const observations = store.data.observations;
  for (let i = 0; i < data.features.length; i++) {
    assert.equal(store.data.features, features);
    assert.equal(store.data.observations, observations);
    assert.deepEqual(store.data.features[i], data.features[i]);
  }
  assert.notEqual(features[0], features[0], "decoded rows remain uncached");
  assert.ok(Object.isFrozen(features[0]));
});

test("stored preparation uses its validated construction rows, then public demand reads the backing store", () => {
  const input = generateDataset({ features: 200 }),
    base = arrowStore(canonicalTables(input));
  let reads = 0;
  const data = new Proxy(base.data, {
    get(target, key) {
      reads++;
      return target[key];
    },
  });
  const p = prepareStoredDataset(input, () => ({ ...base, data }));
  assert.ok(p.ok);
  assert.equal(reads, 0, "construction must not repeatedly decode stored rows");
  const request = generateRequests(input)[3];
  assert.deepEqual(core.selectRegions(p.value, request).value, oracleRegions(input, request));
  assert.ok(reads > 0, "demand must use the actual backing store");
  core.disposePrepared(p.value);
});
