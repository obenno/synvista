# T06 local operation timings

Reproduce from the repository root on Node 24:

```sh
npm ci
npm run build
node scripts/measure-core-operations.mjs
```

Run on December 3, 2026: Node v24.19.0, Linux x64, AMD Ryzen AI Max+ 395. The deterministic fixture uses four sequences with coordinates above 32 bits, one pair per query feature, two globally interleaved observations per pair, and one cited observation per membership. The small and large fixtures have 2,000 and 20,000 pairs respectively; each has twice as many features and observations as pairs.

| Operation (median ms/call)                                      | 4,000 features | 40,000 features |
| --------------------------------------------------------------- | -------------: | --------------: |
| Full `prepareDataset`                                           |          57.02 |          657.27 |
| Detach + structural/semantic validation and reference maps only |          33.24 |          419.81 |
| Operation index build (already validated)                       |           1.67 |           18.51 |
| Summary build (already indexed)                                 |          0.008 |           0.011 |
| Repeated summary read                                           |       0.000008 |        0.000012 |
| Repeated qualified feature lookup                               |         0.0014 |          0.0012 |
| Repeated narrow region (12 pairs, 24 observations)              |         0.0083 |          0.0080 |
| Repeated whole-sequence region (500 or 5,000 pairs)             |          0.093 |           0.893 |
| Repeated block (500 or 5,000 pairs, one observation per pair)   |          0.242 |           4.019 |

The harness reports the median of seven batch averages and their range. After warm-up, it measures the same compiled index builder over frozen rows with reference maps already built. Full preparation measures the public call on the original input, including validation, indexes, summary, and fingerprinting. Isolated stages are timed separately, so their medians need not add up to end-to-end time. Summary, lookup, and selection timings reuse one prepared handle and consume complete immutable results. Fixture construction, request construction, and sanity assertions run outside the timed batches.

These are local wall-clock samples, not a rerun or capacity claim for #36. Full preparation for the larger fixture ranged from 619 to 2,106 ms in this run; runtime warm-up, machine load, allocations, and GC can affect timings. Cached summary reads are especially sensitive to loop overhead. The fixture does not model worst-case overlapping intervals, evidence fan-out, browser performance, or peak memory.
