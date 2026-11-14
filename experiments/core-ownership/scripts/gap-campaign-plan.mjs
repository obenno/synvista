import { resourcePolicy } from "./capacity-process.mjs";
export const candidateOrder = Object.freeze([
  "TS-reference",
  "TS-row-optimized",
  "TS-store-optimized",
  "TS-arrow",
  "TS-parquet-db",
]);
export function campaignPlan() {
  const cases = [];
  for (const seed of [11, 23, 37, 51, 71])
    for (const runtime of ["node", "bun"])
      for (const features of [10000, 100000, 200000])
        for (const profile of ["balanced", "evidence-heavy"]) {
          cases.push({
            id: `${String(cases.length + 1).padStart(2, "0")}-${runtime}-${features}-${profile}-seed${seed}`,
            seed,
            runtime,
            features,
            profile,
          });
        }
  return {
    version: 1,
    cases,
    candidateOrder,
    caseCount: 60,
    cellCount: 300,
    attemptsPerCell: 1,
    retries: 0,
    concurrentCandidates: 1,
    resourcePolicy: { ...resourcePolicy },
    database: { memoryLimit: "512MB", threads: 1, spill: false, commandWatchdogMs: 30000 },
    supervision: {
      caseWatchdogMs: 5 * 300000 + 120000,
      buildWatchdogMs: 180000,
      overallWatchdogMs: 60 * (5 * 300000 + 120000) + 180000 + 600000,
    },
    scope: "nonexclusive-host correctness/capacity diagnostics; no adoption or performance winner",
  };
}
