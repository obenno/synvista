# S3 — Parallel geometry and browser instance contract

Part of A0; consumes S1 and S2, with backend admission in S4. Names/defaults below are delegated draft API choices. No renderer is implemented or selected.

## Boundary and geometry

Core exposes `layoutParallel(prepared, options): Result<ParallelGeometry>`. It takes finite CSS-pixel dimensions and explicit numeric layout options, returns immutable geometry with canonical IDs, and performs no font measurement, DOM access, or drawing. Browser owns text measurement, resource allocation, hit testing, focus, and event delivery. Coordinate labels explicitly say zero-based half-open; extent labels distinguish full length, data extent, and unavailable extent.

Use query above subject, ascending genomic coordinates left-to-right, and supplied sequence order. Include all role sequences in the semantic summary; sequences without a display domain receive an unavailable-extent label, no fabricated track. A scene with no blocks says “No blocks” while still showing any valid sequence tracks; an entirely unavailable scene has a semantic empty state.

For each row, use S1 display domains. Let `Lr` be the sum of its available domain lengths, `nr` its available sequence count, `g` the shared inter-sequence gap in CSS pixels, and `W` the usable width. When gap space would consume the row, reduce the shared gap to at most `W / (2 * max(1, max(nr) - 1))`. Choose the shared base-pair scale as the minimum of `(W - g * max(0, nr - 1)) / Lr` over nonempty rows. Left-align rows; do not independently stretch the shorter row. Report the effective gap and scale.

Compute sequence origins in role order, then map an endpoint as `sequenceX + (coordinate - domain.start) * scale`. Subtract the local origin before GPU float32 conversion. Accumulate large domain totals with an overflow-safe normalized calculation; valid individual safe-integer coordinates must not become invalid merely because their sum exceeds the safe-integer range. Genomic records/selection bounds stay exact, even when their screen representation is subpixel.

Default layout: 16 px horizontal padding, 32 px top/bottom reserved space, 12 px sequence gaps, and 12 px track height. Browser may enlarge reserved space for labels and pass explicit values to core. A surface with no positive inner width/row separation is suspended with `insufficient-size`, preserving dataset/selection; a later adequate resize resumes it. Negative/nonfinite explicit dimensions/options are errors; observed zero-sized or detached containers are a suspended state, not invalid biological data.

### Ribbon contour and orientation

Each eligible block produces a closed path in supplied block order. With top endpoints `(q0, yq)`/`(q1, yq)` and bottom endpoints `(s0, ys)`/`(s1, ys)`, use curvature `c = 0.45`. Forward connects `q0 → s0` and `s1 → q1`; reverse swaps the two bottom correspondence endpoints. Each cubic uses controls at its starting x and `yStart + c * (yEnd - yStart)`, then ending x and `yStart + (1-c) * (yEnd - yStart)`. Close across the top after the return curve. Declare nonzero winding fill and default opacity 0.6.

This explicitly preserves the reference's two-cubic inverted contour as the benchmark geometry. A GPU decomposition must reproduce both lobes and the winding fill without gaps/double blending. Unknown orientation uses uncrossed envelope geometry with a dashed outline and an explicit “orientation unknown” label; the envelope communicates connected spans, not a claimed forward correspondence.

Return path commands, bounds, sequence-track geometry, order, and block identity. Keep biological records separate. Do not widen genomic bounds or suppress small blocks. Where fill is subpixel, a visible minimum-width screen-space outline and matching hit tolerance may aid interaction; label this as display treatment. Default hit tolerance is 2 CSS px from the contour. The semantic list retains every eligible block, including fully occluded ones.

Pointer picking maps client coordinates through the actual canvas CSS/backing-store transform. Candidate indexing may accelerate tests but must return the same answer as scanning eligible paths in reverse drawing order. A hit is nonzero-fill containment or distance within hit tolerance; the last-drawn matching block wins. Highlight drawing must not change hit priority. Selection comes from canonical IDs, never reconstructed GPU coordinates.

## Public browser surface

`createParallelChart(container, { dataset, ...options })` returns `Promise<Result<ParallelChart>>`. `dataset` is canonical input or an opaque core-prepared handle. Defer browser/GPU access until creation so importing either packed package without browser globals is safe. Initial invalid data/options return diagnostics before attaching an instance. A valid dataset whose graphics initialization fails can still return a usable semantic instance with an error status.

Instance methods:

| Method                           | Contract                                                                   |
| -------------------------------- | -------------------------------------------------------------------------- |
| `update({ dataset?, options? })` | Async atomic update, returning `Promise<Result<ChartStatus>>`              |
| `selectBlock(blockId)`           | Synchronous semantic commit or diagnostic                                  |
| `clearSelection()`               | Synchronous semantic clear; empty clear is a no-op                         |
| `getSelection()`                 | Compact current selection reference or null                                |
| `getStatus()`                    | Immutable status, backend, dataset/revision, generation, size, diagnostics |
| `resize()`                       | Remeasure host and schedule layout/render; return result                   |
| `on(event, listener)`            | Result containing an idempotent unsubscribe function                       |
| `dispose()`                      | Idempotent release; returns success even when already disposed             |

Use result types from S1 for expected failures. `getStatus()` remains usable after disposal, reporting `disposed`; `getSelection()` then returns null. Later mutations/subscriptions return `disposed-instance`. Disposal emits no further events and does not synthesize a selection clear.

Alpha options: accessible chart label, explicit height (default 400 CSS px), automatic sizing (default on), `visibleBlockIds` (null means all), validated colors/opacity, shared layout padding/gap, and backend policy (`auto` or `canvas`). Duplicate/unknown filter IDs are errors; an empty filter intentionally displays no blocks. Filtering retains original drawing order and S1 extents. No implicit 30-feature filter or sorting. Exact supported color syntax must be documented and runtime-validated before an update commits.

`auto` uses the T09-selected production backend and its required Canvas fallback; `canvas` is deterministic fallback/testing access. Do not expose every research candidate as a supported production option. Status identifies the actual renderer family/API, including Canvas implementation, rather than merely echoing the requested preference.

## State, update ordering, and events

Own the snapshot, indexes, selection, hover, resources, listeners, and revision registry per instance. Sharing immutable data is allowed; global selection state, DOM IDs, or mutable toolkit defaults must not couple charts.

Validate new input/options and revision fingerprints before candidate layout/resources replace committed state. Invalid updates leave the current dataset, geometry, indices, controls, selection, and pending valid work intact. Prepare valid updates privately with monotonically increasing generations. A newer valid update supersedes older pending work; the superseded promise returns `superseded-update`, and its resources are released. An invalid later request does not supersede earlier valid work. At commit, selection continuity uses the most recent committed user selection, not a stale selection captured when preparation began.

Semantic commit is synchronous once prepared. Rendering may finish afterward; getters/listeners see the committed snapshot immediately. Record generation on async picking/rendering/fallback work and reject stale results after update, resize, recovery, or disposal. A precommit candidate-resource failure must either recover for the candidate or abort its update while retaining the previous committed state. A failure after semantic commit is a runtime rendering failure: preserve the newly committed snapshot/selection, attempt Canvas recovery, then expose `render-error` if necessary. Never roll back state already observed by listeners. Initial dual-backend failure still leaves initial valid semantic controls available.

Selection-change payload:

`{ datasetId, revision, blockId: string | null, reason }`

Reasons: `pointer`, `keyboard`, `api`, `revision-refresh`, `block-removed`, `filtered-out`, `dataset-replaced`. Empty-background click and Escape clear with their input reason. Invalid or ineligible block requests return diagnostics without clearing an existing selection. Selecting the already-selected block and empty clear emit nothing.

After a valid update:

- Same dataset, same selected eligible ID, new revision: preserve the ID and emit exactly one `revision-refresh` referencing the new snapshot.
- Same dataset, selected ID removed: clear with `block-removed`; if it exists but is hidden, use `filtered-out`.
- Different dataset with a selected block: clear with `dataset-replaced`, even if the new dataset has the same textual block ID.
- No selected block before or after: no selection event solely for a revision/dataset change; a status event describes the update.
- Same snapshot with style/resize/no-op updates: no selection event. Backend recovery likewise does not manufacture a biological selection change.

Clear events identify the committed dataset/revision in which selection is now empty. Initial creation does not emit a selection event. Pointer/keyboard/API paths share this state transition; core resolves details against the referenced prepared snapshot.

Deliver `selectionchange`, `statuschange`, and structured `diagnostic` events in registration order after commit and before resolving the update promise. Within a single update's notification batch, selection change precedes status change; diagnostics follow. Reject reentrant update/selection/resize calls during notification with `reentrant-mutation` and no state change; callers can schedule a follow-up after notification. This preserves synchronous selection-method meaning. Unsubscribe remains harmless, and disposal from a listener takes immediate precedence and stops subsequent delivery/work. A listener exception is isolated/reported without rolling back state or skipping other listeners; reporting errors must not recurse indefinitely. Event payloads are immutable compact records, not copies of complete biological results.

## Accessible interaction

Use a labeled native HTML single-select block list as the initial semantic control. One tab stop reaches the list; native arrow keys navigate, with Enter/Space activation as applicable to the host control. Escape/clear control clears selection, and visible focus remains distinct from selected/hover styling. Test actual keyboard behavior on the required platforms rather than assuming synthetic key events establish it. A list entry contains block ID, query/subject sequence and bounds, orientation, and membership coverage. Provide a synchronized details region and an accessible status/error region.

The list includes every eligible block in supplied order, including fully occluded/subpixel blocks. Pointer/API selection synchronizes the list without stealing focus. Reordering retains focus by identity where possible; removal/filtering moves focus to the list/clear control predictably and announces the change. Unknown orientation is distinguishable without relying on color. Render metadata as text. Two charts have unique instance labels/control associations. A failed graphics backend leaves these semantic controls functional.

## Sizing, recovery, and disposal

Observe host size when enabled; handle DPR changes and backing-store reallocation. Resize must retain selection and genomic coordinates. Suspend zero-sized charts and resume without a new dataset revision. Alpha supports fit/resize; pan/zoom is benchmark-only.

If a GPU backend wins, failed initialization or runtime context/device loss transitions to tested Canvas with the same prepared dataset, options, eligible blocks, and selection. Expose `initializing`, `ready`, `suspended`, `recovering`, `render-error`, and `disposed` states with active backend or null. Disable stale visual picking during recovery; semantic controls remain usable, and any newly selected block appears in the recovered drawing. Emit status transitions/reason, release failed resources, and fence stale results. Stay on Canvas for that instance; automatic GPU retry is outside alpha.

If Canvas also fails, expose `render-error` with no active graphics backend and usable semantic controls. Do not clear valid selection or run an unbounded retry loop. For a naturally chosen Canvas backend, apply the same error/semantic-control behavior. Exercise real GPU-loss injection when available plus a deterministic adapter failure seam; mocks alone do not establish toolkit recovery.

Disposal cancels observers/listeners/tasks, invalidates generations, releases toolkit-owned resources and only this instance's DOM, clears local revision digests, and ignores all late completions. Pending updates settle with `disposed-instance`. Disposing either of two charts cannot affect the other. Document ownership of any intentional shared immutable cache.

## Acceptance and execution

T07 proves shared-scale/domain/path invariants, huge-coordinate precision, ordering, empty/block-only layouts, and deterministic output. T08 checks the same geometry/pick behavior across candidates. T10 implements instance resources and recovery with semantic controls. T11 completes atomic updates, selection continuity/events, keyboard parity, and two-instance race tests. T12/T13 exercise the production package through real consumers.

No production PNG/SVG export API, gesture navigation, multiselect, micro/dot view, Shiny transport, or backend-specific biological record is required by this alpha contract.
