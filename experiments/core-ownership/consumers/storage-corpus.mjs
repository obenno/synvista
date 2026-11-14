import { qualifyLiteralsAsync } from "./literals-async.mjs";
import { tiny, broad } from "../test/fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary, oracleDetail } from "../test/oracle.mjs";
import { equal, unwrap, check } from "./assert.mjs";
import { generateDataset, generateRequests } from "./generate.mjs";
import { createRevisionRegistry } from "./revisions.mjs";
import { runCompletedSession } from "./completed-session.mjs";
import { verifyCompletedSession } from "./completed-replay.mjs";

export async function qualifyStorage(candidate, { literals = true } = {}) {
  if (literals) await qualifyLiteralsAsync(candidate);
  const input = tiny();
  input.features[1].start = -0;
  input.features[0].label = "\ud800😀";
  const artifacts = unwrap(await candidate.persist(input));
  const p = unwrap(await candidate.load(artifacts));
  // Caller-owned byte mutation after loading must not reach the prepared store.
  artifacts[0].bytes.fill(0);
  equal(unwrap(await candidate.exportSnapshot(p)), input, "persisted exact snapshot");
  const peer = unwrap(await candidate.prepareDataset(input));
  const selected = unwrap(await candidate.selectRegionHandle(p, broad));
  await candidate.disposePrepared(peer);
  equal(
    unwrap(await candidate.selectRegions(p, broad)),
    oracleRegions(input, broad),
    "independent instance",
  );
  await candidate.disposePrepared(p);
  equal(
    unwrap(await candidate.materializeSelection(selected)),
    oracleRegions(input, broad),
    "pinned persisted revision",
  );
  await candidate.disposeSelection(selected);
  const registry = createRevisionRegistry();
  const first = unwrap(await candidate.prepareDataset(input));
  registry.commit(first);
  const changed = structuredClone(input);
  changed.features[0].end++;
  const conflict = unwrap(await candidate.prepareDataset(changed));
  check(!registry.commit(conflict).ok && registry.current === first, "atomic revision conflict");
  await candidate.disposePrepared(conflict);
  await candidate.disposePrepared(first);
  registry.dispose();
  let requestsChecked = 0;
  for (const profile of ["balanced", "evidence-heavy"]) {
    const data = generateDataset({ features: 200, profile, seed: 23 }),
      requests = generateRequests(data);
    const h = unwrap(await candidate.prepareDataset(data));
    try {
      equal(unwrap(await candidate.summarizeDataset(h)), oracleSummary(data), "profile summary");
      for (const b of data.blocks)
        equal(
          unwrap(await candidate.selectBlock(h, b.id)),
          oracleBlock(data, b.id),
          "profile block",
        );
      for (const request of requests) {
        equal(
          unwrap(await candidate.selectRegions(h, request)),
          oracleRegions(data, request),
          "profile region",
        );
        requestsChecked++;
      }
      equal(
        unwrap(await candidate.buildRegionDetailTable(h, requests[3])).table,
        oracleDetail(data, requests[3]),
        "detail",
      );
    } finally {
      await candidate.disposePrepared(h);
    }
  }
  const session = await runCompletedSession(candidate, tiny(), [broad], "Interactive100");
  const replay = await verifyCompletedSession(candidate, tiny(), [broad], "Interactive100");
  equal(replay.completedOutputs, session.completedOutputs, "timed/replayed complete output count");
  return { ok: true, requestsChecked, literals, session, replay, finalMeasurement: false };
}
