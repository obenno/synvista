# A0 — Internal alpha: validated pairwise synteny to accessible block selection

## Outcome and priority

A TypeScript developer can supply a canonical pairwise dataset, validate it, render a parallel macro view, and select a block through pointer, keyboard, or API. Core operations resolve the same biological result without a browser. The reusable host-neutral library is the primary product; Shiny, CLI, and MCP consume its semantics in later milestones.

This is an internal alpha. The repository currently contains empty `core` and `browser` entrypoints, packaging scaffolds, and planning documents. Successful existing builds do not establish any biological or rendering behavior.

## Scope

- Canonical, row-oriented dataset input; one pairwise comparison including self-comparisons and different annotation sets on the same assembly.
- Explicit schema/runtime validation, provenance, immutable dataset revisions, indexed lookup, summaries, block selection, and contained/overlap region selection.
- Pure shared-scale parallel layout and an instance-local browser renderer with single-block selection, fit/resize, accessible semantic controls, updates, disposal, and failure recovery.
- Actual pinned ShinySyn R-to-browser captures using Pixi; explicit reference-fixture conversion and intentional-correction records.
- Three-candidate renderer comparison before production choice: native Canvas 2D, ZRender/Canvas, PixiJS/WebGL; WebGPU evaluated where available without flags.
- Runnable demo, independent packed-package consumers, behavioral tests, browser/hardware evidence, and documented limitations.

## Acceptance gates

1. **S1 — Biological contract:** deterministic validation and operations preserve coordinate, identity, provenance, source-observation, and membership semantics. Input and prepared snapshot ownership are tested.
2. **S2 — Behavioral evidence:** reproducible R capture at `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`, verified source-group mapping, real/synthetic fixtures, and attribution. Reconstructions never masquerade as executed reference results.
3. **S3 — Browser behavior:** two charts coexist independently; pointer/keyboard/API selections agree; invalid updates are atomic; revisions, events, disposal, and GPU-to-Canvas transitions follow the spec.
4. **S4 — Usability and delivery:** benchmark candidate passes geometry/picking before speed is considered. Initial workload is 1,000 visible ribbons per chart, two charts, DPR 2, on recorded integrated graphics. Targets: p95 hover feedback ≤50 ms, selection feedback ≤100 ms, first usable display ≤1 second from validated input. Real-browser checks and packed import/declaration checks pass.

The 10,000-ribbon stress case and exploratory 100,000/1,000,000-point scenes characterize limits; they are not alpha capacity guarantees. If no candidate meets required targets, T09 returns a documented trade-off to the user rather than lowering targets silently.

## Compatibility and biological boundaries

ShinySyn is evidence of intended workflows and historical behavior, not an unconditional correctness oracle. Explicit fixture-tested corrections are permitted. Sequence alignment and discovery remain upstream responsibilities. Core does not silently fix coordinates, discard bad references, invent partners, impose a 30-feature cutoff, or choose one best hit.

## Later objectives and prerequisites

| Later objective                                     | Prerequisite                                                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Production MCscan importer                          | Proven canonical schema and fixture conversion rules                                                        |
| Circular, micro/density, dot views and pan/zoom     | Alpha semantics, renderer evidence, view-specific specs                                                     |
| Shiny adapter and application parity                | Canonical operations, actual captured payload/message evidence                                              |
| PNG/SVG export and deterministic headless rendering | Backend-neutral geometry, explicit fonts/dimensions, export spec                                            |
| CLI then MCP                                        | Stable core operations, versioned schemas, explicit data/artifact references                                |
| Public release                                      | Support/benchmark policy, independent package checks, scope ownership, documentation, version compatibility |

Public release promotion remains tested `dev` → `main`. No public release or registry publication is part of alpha acceptance.

## Linked specifications and execution

Specifications: S1, S2, S3, S4. Execution: T00–T13 in the dependency order captured by the plan manifest. Close this objective only after T13 records the internal-alpha outcome and limitations; keep failed or unavailable acceptance checks explicit.
