# @synvista/browser

Instance-local browser synteny visualization package for SynVista, consuming `@synvista/core` ([S3](https://github.com/obenno/synvista/issues/4), [ADR 0007](../../docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md)).

## Public API (internal alpha)

### Entrypoint

- `createParallelChart(container: HTMLElement, options: ParallelChartOptions): Promise<BrowserResult<ParallelChart>>`
  - Defers all browser DOM, Canvas, `ResizeObserver`, and PixiJS WebGL access until invoked. Bare Node ESM `import("@synvista/browser")` succeeds with zero browser globals defined.
  - Validates `container`, `dataset`, and `options` before modifying `container`. Invalid initial inputs return `{ ok: false, diagnostics }` leaving the container untouched.
  - Accepts either a raw canonical `SyntenyDataset` or an opaque `@synvista/core` `PreparedDataset`.
  - Emits no `selectionchange` event during initial creation.

### Options (`ParallelChartOptions`)

| Option                 | Type                                | Default  | Contract                                                                              |
| ---------------------- | ----------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| `dataset`              | `SyntenyDataset \| PreparedDataset` | required | Canonical dataset (`schemaVersion: "0.1.0"`) or core prepared handle                  |
| `label`                | `string`                            | required | Non-empty accessible chart name (unique per instance recommended)                     |
| `height`               | `number`                            | `400`    | Finite non-negative CSS px height (`0` enters `suspended`)                            |
| `width`                | `number`                            | auto     | Optional explicit CSS px width; measured from `container` when omitted                |
| `autoSize`             | `boolean`                           | `true`   | Observe container resize (`ResizeObserver`) and DPR changes (`matchMedia`)            |
| `visibleBlockIds`      | `readonly string[] \| null`         | `null`   | `null` displays all blocks; `[]` displays none; duplicates/unknown IDs are errors     |
| `colors`               | `Partial<ParallelChartColors>`      | defaults | Runtime-validated `#RGB` / `#RRGGBB` hex color overrides                              |
| `opacity`              | `number`                            | `0.6`    | Ribbon fill opacity in `[0, 1]`                                                       |
| `horizontalPadding`    | `number`                            | `16`     | Shared horizontal margin in CSS px                                                    |
| `verticalPadding`      | `number`                            | `32`     | Shared top/bottom reserved space in CSS px                                            |
| `topPadding`           | `number`                            | `32`     | Explicit top reserved space in CSS px (overrides `verticalPadding`)                   |
| `bottomPadding`        | `number`                            | `32`     | Explicit bottom reserved space in CSS px (overrides `verticalPadding`)                |
| `gap`                  | `number`                            | `12`     | Shared inter-sequence gap in CSS px                                                   |
| `trackHeight`          | `number`                            | `12`     | Sequence track height in CSS px                                                       |
| `trackCornerRadius`    | `number`                            | `0`      | Sequence track rounded corner radius in CSS px (`5` in ShinySyn preset)               |
| `trackStrokeWidth`     | `number`                            | `1`      | Sequence track border stroke width in CSS px (`2` in ShinySyn preset)                 |
| `trackOpacity`         | `number`                            | `1`      | Sequence track fill/stroke opacity in `[0, 1]` (`0.8` in ShinySyn preset)             |
| `hitTolerance`         | `number`                            | `2`      | Pointer boundary hit tolerance in CSS px                                              |
| `subpixelOutlineWidth` | `number`                            | `1`      | Minimum-width display outline in CSS px for subpixel spans                            |
| `backend`              | `"auto" \| "canvas"`                | `"auto"` | `"auto"` = PixiJS WebGL2 + Canvas 2D fallback; `"canvas"` = forced Canvas 2D          |
| `sequenceLabels`       | `Readonly<Record<string, string>>`  | optional | Display label overrides keyed by `` `${assemblyId}\0${sequenceId}` `` or `sequenceId` |

### Supported Color Syntax

- Exported constants: `HEX_COLOR_PATTERN` (`/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/`), `DEFAULT_CHART_COLORS`, `SHINYSYN_CHART_COLORS`, and `SHINYSYN_CHART_STYLE` (upstream ShinySyn macro style: `#69a3b2` query / `#b27869` subject rounded 15 px tracks with `ry = 5`, `2 px` black border, `0.8` track opacity, `#808080` ribbons at `0.6` opacity, `#ff0000` hover/selection fill highlight).
- Every color token (`forwardFill`, `reverseFill`, `unknownFill`, `unknownStroke`, `trackQueryFill`, `trackSubjectFill`, `trackStroke`, `hoverStroke`, `selectedStroke`, `backgroundColor`, plus optional `hoverFill` / `selectedFill` or `null`) must be a 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hexadecimal string.
- Arbitrary CSS color keywords, `rgb(...)`/`hsl(...)`, or malformed strings fail atomically with `invalid-style` diagnostics before creation or update commits.

### Instance Methods (`ParallelChart`)

| Method                           | Contract                                                                                                                                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `update({ dataset?, options? })` | Async atomic update returning `Promise<BrowserResult<ChartStatus>>`. Invalid updates preserve current state and pending valid work.                                                                                               |
| `selectBlock(blockId)`           | Synchronous semantic commit returning `BrowserResult<BlockSelection>` resolved via `@synvista/core`.                                                                                                                              |
| `clearSelection()`               | Synchronous semantic clear returning `BrowserResult<null>`; empty clear is a no-op emitting nothing.                                                                                                                              |
| `getSelection()`                 | Immutable `{ datasetId, revision, blockId }` or `null` (returns `null` when empty or disposed).                                                                                                                                   |
| `getStatus()`                    | Immutable `ChartStatus` (`state`, `requestedBackend`, `activeBackend`, `datasetId`, `revision`, `generation`, dimensions, `dpr`, `eligibleBlockCount`, `emptyLabel`, `diagnostics`). Usable after disposal (`state: "disposed"`). |
| `resize()`                       | Remeasures host container and DPR, updates layout (suspending zero-sized hosts cleanly), and returns `BrowserResult<ChartStatus>`.                                                                                                |
| `on(event, listener)`            | Subscribes to `"selectionchange"`, `"statuschange"`, or `"diagnostic"`; returns `BrowserResult<() => void>` with an idempotent unsubscribe callback.                                                                              |
| `dispose()`                      | Idempotent permanent release of observers, listeners, revision registry, GPU/Canvas resources, and instance DOM. Emits no events. Later mutations return `disposed-instance`.                                                     |

## Backend Policy & Failure Recovery

- **`"auto"`:** Initializes `pixi.js@8.23.0` WebGL2 (`activeBackend: "pixi-webgl"`) with SynVista's winding-aware two-cubic corrective lobe decomposition for self-crossing reverse ribbons. On WebGL initialization failure or runtime `webglcontextlost`, the instance transitions through `recovering` to native Canvas 2D (`activeBackend: "canvas2d"`), preserves dataset/options/selection, fences stale async work, and remains on Canvas 2D for its lifetime.
- **`"canvas"`:** Selects native Canvas 2D (`activeBackend: "canvas2d"`) directly for deterministic fallback and testing.
- **Dual-backend failure:** Enters `state: "render-error"` with `activeBackend: null` while keeping the dataset, selection, and native HTML `<select>` semantic controls usable.
- **Zero-sized / detached hosts:** Observed zero-width/height hosts enter `state: "suspended"` (`insufficient-size` warning) preserving dataset and selection, and resume to `ready` when resized to positive dimensions.

## Events, Selection Continuity & Accessibility

- **Delivery order:** Within a committed batch, listeners fire synchronously after semantic commit and before `update()` resolves in exact order: `selectionchange` -> `statuschange` -> `diagnostic`.
- **Reentrancy & isolation:** Reentrant calls to `update`, `selectBlock`, `clearSelection`, or `resize` inside a listener fail with `reentrant-mutation`. Listener exceptions are isolated and reported via `diagnostic` without rolling back committed state. Calling `dispose()` inside a listener halts all subsequent notifications and scheduled rendering.
- **Selection continuity:** Same `datasetId` + eligible block on a new revision preserves selection and emits `revision-refresh`; removed blocks clear with `block-removed`; blocks excluded by `visibleBlockIds` clear with `filtered-out`; replacing `datasetId` clears with `dataset-replaced`. Reusing `(datasetId, revision)` with a different core fingerprint fails atomically with `revision-fingerprint-mismatch`.
- **Accessible controls:** Each chart mounts unique instance-scoped DOM IDs, a single-tab-stop native `<select>` listing every eligible block (including occluded/subpixel blocks) with zero-based half-open `[start, end)` intervals, orientation (`"orientation unknown"` when unknown), and membership coverage, plus a clear control, synchronized core-resolved details region, and `aria-live="polite"` status region.

## Internal-Alpha Limitations

- Parallel macro view only (no circular/micro/dot views or pan/zoom).
- Single-block selection only; no PNG/SVG download export.
- No automatic GPU retry after Canvas 2D fallback within an instance.
- Private internal alpha (`0.0.0`); install locally from packed tarballs with explicit `@synvista/core` overrides (`npm run test:packed`).
- Public `.d.ts` declarations emit zero `pixi.js` types so external browser consumers compile cleanly with `skipLibCheck: false`.

See [`docs/architecture.md`](../../docs/architecture.md) and [`docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md`](../../docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md).
