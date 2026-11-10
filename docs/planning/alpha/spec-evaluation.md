# S4 — Renderer decision, acceptance protocol, and package delivery

Part of A0. This is a measurement plan and acceptance contract, not a performance result. T08 locks the actual environment/protocol before collecting candidate results; T09 accepts a decision from evidence; T13 verifies the production implementation.

## Test seams and commands

Use Vitest for host-neutral behavioral tests and Playwright Test for browser-engine automation, with exact compatible versions pinned when introduced. Tooling entry points were checked November 10, 2026: `https://vitest.dev/guide/` and `https://playwright.dev/docs/browsers`. Assertions exercise public operations, geometric invariants, state transitions, and independent package consumers. Test-only renderer failure/delayed-completion adapters may control races; do not expose test controls as public biological APIs. Compare indexed operations to a deliberately simple brute-force oracle, and compare renderer geometry to independently calculated endpoints/interior witnesses.

Planned command contract, introduced by the owning task rather than claimed to exist now:

| Command                                                | Purpose / owner                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `npm run check`, `npm run build`, `npm run pack:check` | Existing formatting/types, compilation, package inventory checks                  |
| `npm test`                                             | Core and lifecycle behavior; T01 scaffolds the runner, later tasks add real tests |
| `npm run test:browser`                                 | Functional Chromium/Firefox/WebKit projects; T01 harness, T10–T12 product cases   |
| `npm run fixtures:check`                               | Manifest hashes and committed expected-output validity; T01 then T05              |
| `npm run schema:check`                                 | Generated JSON Schema matches its structural source; T04                          |
| `npm run fixtures:convert`                             | Explicit S2 regeneration with diff review; T05                                    |
| `npm run benchmark`                                    | S4 workload harness with environment/protocol manifest and raw output; T08        |
| `npm run demo`, `npm run demo:build`                   | Local two-chart developer demo and production build; T12                          |
| `npm run test:packed`                                  | Independent tarball runtime/declaration/browser consumers; T12                    |
| `pixi run --locked reference-smoke`                    | R/Shiny environment smoke; T02                                                    |
| `pixi run --locked capture-reference`                  | Actual pinned reference capture; T03                                              |

CI on PRs to `dev` and pushes to `dev` runs available formatting/types/build, meaningful behavior tests, fixture/schema checks, browser functional checks, and finally packed consumers as their tasks land. Do not turn absent behavior into passing placeholder tests. R capture is an explicit reproducibility job; routine TypeScript tests consume captured fixtures rather than requiring R. Hardware benchmarks remain separately identified evidence, not timings from generic CI virtualization.

## Environment lock and browser matrix

Before any scored run, T08 records a versioned manifest with date, candidate/library/lockfile commits, input/generator hashes, OS/kernel, browser exact build/channel, CPU/RAM, GPU/device/driver, display refresh/resolution, DPR, power mode, and launch arguments. Record actual backend/context creation and whether rendering is hardware or software. Freeze that manifest for the comparison; if a browser or driver changes, rerun affected comparisons rather than mixing unlabeled measurements.

Required functional acceptance cells are desktop Chrome and Firefox on Linux, Windows, and macOS, plus Safari on macOS. Use stable vendor-supported versions/OS combinations at the manifest freeze date; record exact versions, not just “latest.” Check native keyboard selection and failure behavior in each. This policy does not claim all historical versions are supported. Baseline Linux hardware is the locally identified Ryzen AI MAX+ 395 integrated Radeon system if hardware acceleration is verified; otherwise the maintainer must designate and record a replacement integrated-GPU system before scoring. No experimental GPU-enabling flags.

Run performance acceptance on both native Chrome and native Firefox on that recorded Linux integrated-GPU machine. Record other matrix cells' performance as portability evidence and investigate severe regressions; the numeric budgets apply to the declared baseline, not every possible desktop. Canvas recovery preserves semantics on all functional cells; degraded fallback timing is reported separately unless Canvas itself is the selected normal backend, in which case it must meet the normal baseline targets.

Playwright engine automation is complementary: its patched Firefox and WebKit are not the branded Firefox/Safari binaries. Run actual Safari/native Firefox checks through supported vendor automation or a documented manual protocol. A Playwright WebKit pass on Linux does not close the Safari cell. Unavailable hardware/platform access remains an explicit T09/T13 evidence blocker, not a passing result. Source: Playwright browser documentation, checked November 10, 2026, `https://playwright.dev/docs/browsers`.

## Equivalent workloads

Compare native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL using the same S3 geometry, semantic controls, colors, opacity 0.6, drawing order, clipping, hit tolerance, labels, and on-demand rendering. Measure WebGPU separately when it initializes without flags; report unsupported/null-adapter cases. Include any corrective tessellation or application fallback costs. Disable candidate-specific simplification unless its geometric/selection equivalence is proven and the treatment is applied or justified consistently.

- Main acceptance scene: two simultaneously visible charts, each 800 × 400 CSS px, DPR 2, browser viewport at least 1200 × 1000 CSS px. Each contains 1,000 visible eligible ribbons and its full semantic list.
- Fixed synthetic seeds at 100/1,000/10,000 ribbons per chart, DPR 1/2. Vary crossing fraction (0/50/100%), overlap density, tiny spans, unknown orientation, and sequence/label count; name each scenario in the manifest.
- Main 1,000-ribbon scene: 40% forward, 40% reverse, 20% unknown; ten sequences per role; seeded overlap; a separately labeled thin/high-overlap adversarial variant. Keep an index of representative interior hits, overlapping hits, misses, and list/API-only occluded targets.
- Actual reference-filtered and unfiltered S2 scenes. Keep scene IDs and block/observation counts separate; thousands of anchors do not imply thousands of ribbons.
- Fixed geometry with independently varied biological payload size (1× and 10× feature/observation collections) to expose snapshot/index/copy cost.
- Exploratory 100,000/1,000,000-point dot scenes, and scripted pan/zoom on macro scenes, for later design only. These are not new alpha views or promised capacities.

Production acceptance reruns the same manifest scenarios; changes to geometry/list quality or viewport require an explained comparison, not a substituted easier scene.

## Correctness admission before timing

Exact assertions: IDs, role sequence order, genomic bounds, shared-scale equal-length widths, orientation flags, eligible block count, selection results, and last-drawn pick priority. No candidate can drop valid blocks, widen genomic intervals, reorder translucent fills by color, or change biological selection to improve performance.

Raster checks use an unambiguous independently computed interior/background mask and the direct Canvas contour baseline, supplemented by captured reference screenshots. Outside a 1 CSS px boundary band, filled lobes/background and painter-order overlap colors must agree; color-channel tolerance is 3/255 for the same declared colors/compositing settings. Test interior sample points analytically before accepting a baseline image. Pixels inside the edge band are evaluated by contour deviation ≤0.5 CSS px and absence of holes/seams, not exact antialiasing equality. If a platform's color pipeline makes this tolerance inappropriate, record a calibration and approve a protocol amendment before scoring, rather than expanding tolerance until a failed candidate passes.

Exercise forward/reverse/unknown, crossing lobes, coincident endpoints, huge genomic offsets with one-base spans, clipping, subpixel targets, label changes, CSS scaling, DPR changes, zero-size/resume, and two independent charts. Picking probes include fill interiors, boundaries with the 2 px S3 tolerance, and fully occluded ribbons reached from the list. Highlighting cannot alter hit priority.

Lifecycle admission includes no-op updates, selection/revision continuity, invalid update preservation, superseded/delayed work, dispose in either chart order, initialization failures, applicable context/device loss, secondary Canvas failure, and semantic interaction during recovery. The spike may use a minimal controller sufficient to exercise these seams; T11/T13 repeat them against the complete public instance API.

## Timing definition and sampling

Separate parsing, structural/semantic validation and snapshot detachment, fingerprint/index construction, layout, geometry/tessellation, renderer initialization, draw submission, presentation, and semantic control readiness. Report cold module-load/network cost separately. First usable display starts with a validated detached snapshot before fingerprint/index/layout and ends only when both charts and their semantic controls are usable and their frames have been presented. Required lazy backend initialization/import remains included; precomputing its geometry outside the clock is not allowed.

Instrument the validated-snapshot boundary inside normal preparation; do not benchmark pre-indexed/pre-laid-out input and call it the validated-input clock. The main scenario may share one immutable prepared dataset between its two chart instances, counting that preparation once inside the clock; record this choice and add an independent-dataset run to expose duplicated preparation. Keep the same choice for every candidate.

For each candidate/scenario/environment: five unscored warmups, then 30 scored fresh-instance first-display runs. Use five independent interaction runs of at least 200 hover target transitions and 100 selection actions per modality (pointer, keyboard, API) in each run, with modalities separately reported. Alternate between charts, distinct selections, overlap hits, and misses using a seeded action trace. No-ops have their own measurements. Do not omit slow actions, failed frames, or timeouts; a missing final state is a correctness failure.

Measure from trusted input timestamp/API entry to visible highlight/details feedback, including queued processing, picking/readback, and rendering. Record semantic commit latency separately. Use a browser trace with compositor/presentation evidence correlated to input/commit marks, or synchronized high-frame-rate capture with a measured timing uncertainty. A draw call return or `requestAnimationFrame` callback is not presentation evidence. Standard screenshot/DOM checks and double-rAF values are useful proxies only and cannot alone pass the visible-feedback budget.

T08 first demonstrates its measurement method on a calibration interaction with a deliberate delay. Save trace/video, input marks, frame correlation, and uncertainty calculation. If native-browser presentation cannot be measured with adequate precision, record a blocked metric and obtain a viable capture method; do not infer it from JavaScript duration. To pass, the measured p95 plus its stated timing uncertainty must fit the budget.

Use nearest-rank p95 (`sorted[ceil(0.95*n)-1]`), report p50/p95/max/sample count per run and pooled samples, and require every scored run's p95 to meet its interaction budget. First-display p95 uses the 30 fresh-instance samples; report maximum/failures too. Rotate candidate order between runs, use AC power/fixed power policy, keep the test tab foreground, close unrelated GPU workloads, and record thermal/refresh conditions.

| Metric                                             | Baseline acceptance                    |
| -------------------------------------------------- | -------------------------------------- |
| Hover event → visible feedback                     | p95 ≤50 ms                             |
| Selection action → visible selection/details       | p95 ≤100 ms for pointer, keyboard, API |
| Validated input → both charts first usable display | p95 ≤1,000 ms                          |

Report update/resize distributions, pan/zoom frame intervals, main-thread long tasks, bundle output/compressed size, supported heap observations, and estimated GPU allocations without claiming process memory equals GPU memory. Run at least 100 create/update/dispose cycles; retain listener/observer/resource counts and heap snapshots where available. Required cleanup assertions must return owned resources to baseline; memory growth needs investigation rather than an arbitrary undocumented pass threshold.

## Decision and failure rule

T08 attaches raw samples, captures, environment/protocol manifests, reproduction commands, candidate code revisions, correctness outcomes, fallback results, resource/bundle observations, and a short decision matrix. T09 chooses the simplest candidate passing all mandatory gates, counting fallback and corrective geometry complexity. Peak dot throughput alone cannot select the macro renderer. If no candidate qualifies, return the measured shortfall and scoped alternatives to the user; custom GPU work or relaxed targets require an explicit decision. Record the accepted choice and rationale in an ADR before production integration.

## Independent package and demo acceptance

Build and create actual core/browser tarballs. Install them into clean consumers outside the workspace, using explicit local tarball dependencies for both packages so the browser's core dependency resolves without unpublished registry packages or workspace symlinks. Use the declared minimum Node line and development Node 24 line; record exact builds. Verify Node ESM import of both packages without browser globals and execute core operations.

Compile one DOM-free TypeScript core consumer under NodeNext and one browser consumer under bundler resolution. Neither may reference repository source paths or tsconfig aliases. Build/run the browser consumer from installed tarballs, import only public exports, display two charts, select/update/dispose independently, and exercise the selected backend plus forced Canvas. Verify shipped declaration/schema/source-map targets exist. `npm pack --dry-run` alone is insufficient.

The demo has a documented install/run command, valid reference/synthetic/empty/block-only scenes, two independently labeled charts, selection details/diagnostics, backend status, controls for revision update/filter/resize/dispose, and a text explanation of coordinate/extent conventions and limitations. Downloads/export are not required. Demo selection details call core operations rather than reimplementing biological joins.

## Completion record

T13 records command results, tarball hashes, fixture/capture hashes, exact browser/hardware cells, benchmark revision, backend/fallback status, accessibility keyboard/manual checks, and remaining limitations. Close A0 only when required evidence passes; do not substitute an unexecuted checklist for results. Internal alpha requires no registry publication or promotion to `main`.
