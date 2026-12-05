import { generateDataset, generateRequests, inventory } from "./generate.mjs";
import { browserIdentity } from "./browser-identity.mjs";
import { equal, unwrap } from "./assert.mjs";
import { oracleRegions } from "../test/oracle.mjs";
import {
  verifyRetained,
  verifyCapacityGeometry,
  verifyCapacitySummaryCounts,
} from "./capacity-oracle.mjs";

export async function browserCapacity(api, spec, timer) {
  const phase = (...args) => timer.phase(...args);
  const input = await phase("input-generation", "overhead", () => generateDataset(spec));
  const requests = await phase("request-generation", "overhead", () => generateRequests(input));
  const serializedIdentity = await phase("input-serialization", "overhead", () =>
    browserIdentity(input),
  );
  const inputIdentity = await phase("input-identity", "overhead", () => ({
    ...serializedIdentity,
    counts: inventory(input),
    requestsSha256: browserIdentity(requests).sha256,
  }));
  const p = await phase("prepare", "processing", async () =>
    unwrap(await api.prepareDataset(input)),
  );
  const fingerprint = await phase("independent-fingerprint", "oracle", () => {
    const expected = browserIdentity(input, true).sha256;
    equal(p.fingerprint, expected, "independent browser fingerprint");
    return expected;
  });
  const summary = await phase("summarize", "processing", async () =>
    unwrap(await api.summarizeDataset(p)),
  );
  const counts = [];
  await phase("count-query-batch-120", "processing", async () => {
    for (const request of requests) counts.push(unwrap(await api.countRegions(p, request)));
  });
  const verification = await phase("independent-summary-counts", "oracle", () =>
    verifyCapacitySummaryCounts(summary, counts, input, requests),
  );
  for (const i of [0, 1]) {
    const value = await phase(`full-selection-${i}`, "processing", async () =>
      unwrap(await api.selectRegions(p, requests[i])),
    );
    await phase(`independent-oracle-${i}`, "oracle", () =>
      equal(value, oracleRegions(input, requests[i]), "full browser selection"),
    );
  }
  const viewport = { width: 1024, height: 400 },
    ids = input.blocks.slice(0, 1000).map((b) => b.id);
  const layout = await phase("layout", "processing", async () =>
    unwrap(await api.layoutParallel(p, { ...viewport, visibleBlockIds: ids })),
  );
  const geometry = await phase("independent-geometry", "oracle", () =>
    verifyCapacityGeometry(layout, input, viewport, ids),
  );
  let snapshot = await phase("snapshot-export", "processing", async () =>
    unwrap(await api.exportSnapshot(p)),
  );
  const snapshotIdentity = await phase("snapshot-serialization-hash-validation", "overhead", () => {
    equal(snapshot, input, "full browser snapshot");
    const identity = browserIdentity(snapshot);
    equal(identity, serializedIdentity, "browser snapshot serialized identity");
    return identity;
  });
  snapshot = null;
  const inv = await phase("allocation-inventory", "processing", async () =>
    unwrap(await api.allocationInventory(p)),
  );
  const [pairs, blocks] = await phase("harness-fanout-build", "overhead", () => {
    const pairs = new Map(input.anchorPairs.map((p) => [p.id, 0])),
      blocks = new Map(input.blocks.map((b) => [b.id, 0]));
    for (const o of input.observations) pairs.set(o.pairId, pairs.get(o.pairId) + 1);
    for (const m of input.memberships) blocks.set(m.blockId, blocks.get(m.blockId) + 1);
    return [pairs, blocks];
  });
  const s = await phase("pinned-selection", "processing", async () =>
    unwrap(await api.selectRegionHandle(p, requests[3])),
  );
  await phase("dispose-prepared", "processing", async () => unwrap(await api.disposePrepared(p)));
  const retained = await phase("pinned-materialization", "processing", async () =>
    unwrap(await api.materializeSelection(s)),
  );
  const retainedVerification = await phase("independent-retained-before-release", "oracle", () =>
    verifyRetained(retained, input, requests[3]),
  );
  await phase("dispose-selection", "processing", async () => unwrap(await api.disposeSelection(s)));
  const released = await phase("independent-retained-after-release", "oracle", () =>
    verifyRetained(retained, input, requests[3]),
  );
  const identities = await phase("verification-identities", "overhead", () => ({
    retainedSha256: browserIdentity(retained).sha256,
    geometrySha256: browserIdentity(layout).sha256,
    requestSha256: browserIdentity(requests[3]).sha256,
  }));
  const fanout = await phase("harness-fanout-quantiles", "overhead", () => {
    const q = (values) => {
      const v = [...values].sort((a, b) => a - b);
      return {
        min: v[0],
        p50: v[Math.floor((v.length - 1) * 0.5)],
        p95: v[Math.floor((v.length - 1) * 0.95)],
        max: v.at(-1),
      };
    };
    return { observationsPerPair: q(pairs.values()), membershipsPerBlock: q(blocks.values()) };
  });
  return {
    inventory: inv,
    verification,
    geometry,
    released,
    retainedVerification,
    inputIdentity,
    snapshotIdentity,
    fingerprint,
    identities,
    fanout,
    summary,
    selectivity: counts,
    acceptance: {
      independentFingerprint: true,
      serializedIdentity: true,
      fullSnapshot: true,
      retainedBeforeAndAfter: true,
      independentOriginalInput: true,
    },
  };
}
