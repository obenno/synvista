# SynVista development log

## META

`YYYY-MM-DDTHH:MMZ <ID>[<Status><Area><Kind>]: D:<decision+why> | C:<contract> | F:<files> | V:<validation @short-sha #issue> | L:<limits/next> [| P:<port>]`

- Status: A=Accepted, W=WIP, R=Remediation, X=Superseded. Area: C=core, B=browser, R=reference, T=tooling, M=multi. Kind: F=feature, D=decision, B=fix, G=gate.
- Update STATE and prepend LOG. Use UTC minute, 7-character Git SHAs, and `-` for empty fields. Target ≤450 characters per entry; hard maximum 600. Rotate milestones to `docs/dev-log/` before 150 lines.

## STATE

- S1 branches from the accepted T01 tooling at `e03a52a` (`origin/dev` ancestor). [Pre-S1 history through T01](docs/dev-log/archive-2026-11-t01.md) is preserved verbatim.
- Core: canonical schema `0.1.0` (zero-based half-open safe-integer intervals), immutable owned rows, SHA-256 fingerprints, and indexed summaries, qualified lookup, and block/region selection. [ADR 0006](docs/adr/0006-select-row-optimized-core-storage-for-v1.md) selects row-owned typed indexes. The chart revision registry belongs to T11.
- S1 review: JSON ingest accepts plain cross-realm data; optionals use omission. Shared-pairs targets need matching sequence evidence or an explicit link from a cited remote group. An explicit link without observation citations must describe its provenance. Core validates declared evidence; the fixture converter owns inference.
- T03 (`92e4e17`): accepted pinned R and served-browser reference evidence. Compact assertions are tracked; full artifacts require explicit retrieval. [T03 history](docs/dev-log/archive-2026-11-t03.md) is preserved verbatim.
- T05: fixture-only converter `1.0.0`; compact canonical datasets, evidence account and correction ledger in `fixtures/canonical`. BED half-open, seed-partition bounds, exact rank orientation, scoped lifted evidence, explicit 30-feature comparison. Full audit publishes counts/hashes only; inputs and row-level outputs stay local. Layout and renderer gates are separate.
- T05 review: [canonical replay](fixtures/canonical/README.md) pins both T03 manifests and verifies the synthetic input. Explicit group links require separate evidence citing physical rows in both groups. Full conversion needs seven externals; strict fixture integrity needs all 18.
- Tooling: Node 24 (minimum 22.12), npm 11.17.0, TS 7.0.2, Zod 4.6.7 for authoring only, `@noble/hashes` 2.4.0 for core SHA-256. Core production declarations and installed consumers are ES2022, `types: []`, `skipLibCheck: false`.
- Browser remains a scaffold; the T01 Playwright harness tests engine startup only. Synthetic T04 fixtures do not establish converter, renderer, native-browser, or benchmark acceptance.

## LOG

2026-12-04T14:05Z S1-MAPPING[RCB]: D:Reject citation-free explicit mappings with whitespace-only justification. | C:Preserve documented manual links and original description text. | F:packages/core/{src/semantics.ts,tests/semantics.test.ts,README.md} | V:150 core tests on base @17de62f #2 | L:Converter owns evidence inference.

2026-12-03T15:51Z T05-REVIEW[RRB]: D:Pin T03 manifests and verify exact inputs and file identities. | C:Row-backed group links; no unanimous-evidence override; explicit block-only account. | F:tools/fixtures, scripts/fixtures, fixtures/canonical, tests/fixtures | V:253 tests; root gates, 18 externals, compact/full repeat bytes, Node 22.12.0 @45353aa #11 | L:No new capture.

2026-12-03T13:42Z T05[WRF]: D:Regenerate canonical fixtures from hashed T03 and synthetic inputs. | C:Seed bounds, scoped mappings, exact rank sign, raw rows, explicit cutoff. | F:tools/fixtures, fixtures/canonical, tests/fixtures | V:244 tests; check/build/pack, 18 externals verified; compact/full reruns byte-identical, 72/140 blocks, 406 non-contained (402 outside); base @666f99e #11 | L:No general importer; layout uses these fixtures later.

2026-12-03T11:33Z S2-T03[ARD]: D:Merge accepted T03 into S1 and archive its history. | C:Keep S1 contracts and recorded T03 artifacts intact. | F:fixtures/reference, tools/reference, docs/dev-log/archive-2026-11-t03.md | V:Merged tree: npm ci, root check/build, 227 tests, diff check #9 | L:18 externals not retrieved; no fresh R/browser capture; T05 owns conversion.

2026-12-03T11:06Z S1-REVIEW[RMB]: D:Align JSON ingress and public types; fail on schema inventory drift. | C:Plain cross-realm records, omission, readonly results, role sets, split mapping evidence. | F:packages/core, scripts/core-consumer, tests/schema-cli.test.ts | V:223 tests, root gates, strict tarball, packed Chromium/Firefox, Node floor, frozen replay @3c7e85d #2 | L:T05 owns inference; no benchmark rerun.

2026-12-03T07:58Z T06[WCF]: D:Port typed interval, adjacency and evidence indexes. | C:Direct summaries; safe offsets; globally ordered immutable block/region results. | F:core src/schemas/tests, scripts/core-consumer, docs/research/core-operations-timing.md | V:205 tests, strict tarball, 196 oracle cases, frozen replay @ea7b08c #12 | L:Local timing only; layout T07; revision registry T11. | P:ce43993

2026-12-03T06:59Z T04[WCF]: D:Port dense row validation/preparation from frozen TS without benchmark caps. | C:Own frozen rows; retain private reference maps; hash canonical JSON as UTF-8 SHA-256. | F:packages/core/{src,tests}, docs/adr/0006*.md | V:194 tests; two snapshot/digest and 16 frozen replay checks @813d193 #10 | L:T06 operations; T11 revision conflicts. | P:ce43993

2026-12-03T06:59Z T04-SCHEMA[WTG]: D:Generate plain TS and Draft 2020-12 assets to isolate Zod authoring. | C:One shape source; compiler proves inference; read-only check rejects hidden drift. | F:packages/core/{src/schema,scripts,schemas}, scripts/core-consumer, CI | V:root check/build/schema/pack and strict tarball/host-free runtime @813d193 #10 | L:T12 consumer matrix pending.
