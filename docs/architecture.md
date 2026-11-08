# Architecture and extraction roadmap

## Direction

Build a reusable TypeScript library around a typed synteny dataset. Human-facing renderers and agent-facing operations share the same data semantics. The first implementation milestone is a validated dataset and a vertical slice from block selection to rendering.

Only the `core` and `browser` workspace scaffolds exist today. All interfaces and milestones below are proposals.

## Module responsibilities

```text
BED / anchors / lifted anchors
            |
       MCscan adapter (planned)
            |
     canonical dataset
            |
   core: validate, summarize, select, lay out
       |                      |
 browser renderer       headless SVG output (planned)
       |                      |
 Shiny adapter          CLI / MCP adapters (planned)
```

- **Core:** normalized data, runtime validation, chromosome summaries, region/block selection, and pure layout calculations. Its TypeScript configuration includes ECMAScript types only; DOM and Node globals are excluded.
- **Browser:** per-instance SVG/canvas rendering, events, interaction state, sizing, accessible labels, and browser export. Use explicit D3 module imports during implementation.
- **MCscan adapter:** format parsing and ShinySyn-compatible block derivation. Keep file I/O separate from parsing text or records. Existing sequence alignment/pipeline orchestration remains a separate application concern.
- **Shiny adapter:** column-oriented payload conversion and existing message/input names. This is the sole owner of Shiny integration.
- **CLI/MCP adapters:** explicit data references, semantic operations, structured results, and artifact output. Reuse core selection and validation rather than browser automation.

Create additional workspace packages when they have an implementation. The scaffold uses npm workspaces, ESM exports, and TypeScript compilation. Add Vite's browser bundling/demo workflow with the first renderer.

## Data contract decisions needed first

1. Specify the canonical coordinate convention. The source reads BED and uses inclusive-style `end - start + 1` arithmetic; compatibility and corrected semantics need explicit fixtures and migration rules.
2. Distinguish full chromosome lengths from observed gene extents. The existing chromosome summaries use minimum/maximum gene coordinates.
3. Scope gene and chromosome identifiers by genome/assembly. Query and subject can legitimately reuse identifiers; self-comparisons must remain representable.
4. Preserve seed versus lifted anchors, source block membership, scores, and the semantics of missing matches. Avoid turning missing genes into fabricated coordinates.
5. Decide duplicate-ID and unresolved-reference handling, stable block IDs, one-best-hit ties, and unknown orientation behavior.
6. Use row-oriented public records and explicit runtime validation. Keep derived layout fields separate from biological input. Schemas and types must share one source of truth.

Public interfaces should accept concrete data and options, return structured results, and expose typed events. Renderers should return instance handles with update/selection/export/disposal behavior. Define these signatures with the first real vertical slice, rather than freezing placeholder signatures now.

## Reference source map

Reference: neighboring `../ShinySyn`, reviewed at commit `0d48d7b`.

| Source                              | Behavior to capture                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| `www/js/synteny.js:24-767`          | Parallel/circular macro layouts, ribbon order, highlighting, and block-selection payloads |
| `www/js/synteny.js:770-857`         | Circular angles, accumulated lengths, columnar conversion, custom ribbons                 |
| `www/js/synteny.js:874-1101`        | Density bins and brushed micro-regions                                                    |
| `www/js/synteny.js:1104-1508`       | Micro-gene tracks, ribbons, axes, zoom                                                    |
| `www/js/synteny.js:1513-1682`       | Browser SVG/PNG export                                                                    |
| `www/js/synteny.js:1684-1741`       | Centering and highlighting a selected gene                                                |
| `www/js/synteny.js:1746-2128`       | Canvas dot plot, brush zoom, anchor-table events                                          |
| `server/main_view.server.R:128-345` | Anchor joins, block derivation, orientation, filtering, macro/dot payloads                |
| `server/main_view.server.R:353-435` | Micro-region selection, one-best-subject behavior, gene centering                         |
| `utils.R:12-22`                     | Chromosome extents and ordering                                                           |
| `app.R:59-63`                       | Actual application asset loading, including `synteny.min.js`                              |

Current Shiny message names to preserve in the compatibility adapter: `plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, and `updateChrFontSize`. Current outbound inputs include `selected_macroRegion` and `selected_anchors`.

## Implementation milestones

### 1. Behavioral baseline and contracts

- Capture actual R-to-browser payloads and expected selection outputs.
- Establish data schemas and coordinate/identifier semantics.
- Cover empty input, duplicate/missing references, inverted blocks, equal scores, and tiny regions.
- Preserve upstream notices when source is ported. ShinySyn's MIT notice is copyright 2021 obenno; its JavaScript also attributes code to D3, SynVisio, and Observable examples. Record the specific source and license for each retained implementation.

### 2. Core plus one renderer

- Implement normalization, validation, summaries, block/region selection, and indexed gene lookup.
- Implement parallel macro layout and a browser renderer using instance-local state.
- Verify that two charts coexist, updates preserve intended selection, disposal releases resources, and input data is not mutated.

### 3. Feature parity and Shiny integration

- Add circular layout, micro view/density brush, dot plot, exports, and accessible interactions.
- Compare against reference fixtures, distinguishing intentional fixes from regressions.
- Add the Shiny adapter and validate against the real application.

### 4. Headless and agent use

- Add deterministic SVG rendering with explicit dimensions and font assumptions.
- Add CLI JSON input/output, followed by MCP tools with schemas and structured results.
- Keep large datasets/artifacts outside tool-response text; return explicit references and bounded summaries.

### 5. Release readiness

- Establish browser and Node support targets and benchmark representative datasets.
- Verify packed-package imports and declaration resolution from independent consumers.
- Confirm npm scope ownership, published documentation/examples, attribution, and versioned schema compatibility.
- Promote internally tested `dev` changes to `main` for releases.

## Primary-source guidance

- TypeScript declarations: `https://www.typescriptlang.org/docs/handbook/declaration-files/publishing.html`
- ESM and explicit exports: `https://nodejs.org/api/packages.html`
- npm workspaces: `https://docs.npmjs.com/cli/v11/using-npm/workspaces/`
- Vite browser library builds: `https://vite.dev/guide/build#library-mode`
- D3 modules: `https://d3js.org/api`
- MCP tools: `https://modelcontextprotocol.io/specification/2026-07-28/server/tools`

The earlier research memo remains in `../ShinySyn/research/standalone-typescript-library-memo.md`. This document is the SynVista-specific roadmap; it deliberately treats earlier sample API shapes as proposals.
