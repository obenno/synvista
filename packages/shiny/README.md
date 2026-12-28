# @axonflux/synvista-shiny

Standard `htmlwidgets` and Shiny JavaScript bridge for [SynVista](https://obenno.github.io/synvista/), implementing the `synvista-columnar/1` wire format, five-view widget lifecycle, `"synvista:proxy"` custom message protocol, and declarative client-side cross-view linking.

[Documentation](https://obenno.github.io/synvista/) · [R Package Docs (`pkgdown`)](https://obenno.github.io/synvista/r/) · [ADR 0008](https://github.com/obenno/synvista/blob/main/docs/adr/0008-standard-shiny-htmlwidgets-protocol.md) · [GitHub](https://github.com/obenno/synvista)

> **R and Shiny users:** You do **not** need npm or this package directly. Install the `synvista` R package from [`https://obenno.r-universe.dev`](https://obenno.r-universe.dev/synvista), which already bundles the compiled widget runtime. Install `@axonflux/synvista-shiny` only for custom JS/bundler integrations.

## Installation

```sh
npm install @axonflux/synvista-shiny
```

Keep the embedded third-party license notices at the end of `dist/bundle/synvista-shiny.js` when redistributing the standalone widget bundle.

`@axonflux/synvista-shiny` distributes two artifacts:

1. **Global-free ESM library (`dist/index.js`, `dist/index.d.ts`):** Safe to import in bare Node ESM with no `window`, `document`, or `Shiny` globals, and emits zero `pixi.js` / `@pixi/` references in `dist/**/*.d.ts` (`skipLibCheck: false`).
2. **Self-contained browser IIFE bundle (`dist/bundle/synvista-shiny.js`, exported as `@axonflux/synvista-shiny/bundle`):** Bundles `@axonflux/synvista-core`, `@axonflux/synvista-browser`, and runtime dependencies into one deterministic script attaching `globalThis.SynVistaShiny` and auto-registering the `"synvista:proxy"` custom message handler when `window.Shiny` is present (safely no-oping in standalone HTML, Quarto, or R Markdown).

## Wire Transport (`unpackSynvistaPayload` / `prepareSynvistaPayload`)

Widget `renderValue` payloads and proxy `update` messages accept any of:

- A canonical `0.1.0` `SyntenyDataset` object;
- A raw JSON string encoding a canonical `0.1.0` dataset or columnar envelope (zero-reparse pass-through from R);
- An already-prepared `@axonflux/synvista-core` `PreparedDataset` handle (JS callers);
- A compact columnar envelope (`format: "synvista-columnar/1"`, `schemaVersion: "0.1.0"`) tailored for fast 100k-row R `jsonlite` serialization.

### `synvista-columnar/1` Envelope Schema

| Field              | Required | Description                                                                                                                                                                                                                                                                                        |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`           | Yes      | Literal `"synvista-columnar/1"`                                                                                                                                                                                                                                                                    |
| `schemaVersion`    | Yes      | Literal `"0.1.0"`                                                                                                                                                                                                                                                                                  |
| `datasetId`        | Yes      | Non-empty dataset identifier                                                                                                                                                                                                                                                                       |
| `revision`         | Yes      | Non-empty revision identifier                                                                                                                                                                                                                                                                      |
| `coordinateSystem` | No       | Defaults to `"zero-based-half-open"`                                                                                                                                                                                                                                                               |
| `comparison`       | Yes      | Canonical `{ query: ComparisonRole, subject: ComparisonRole }`                                                                                                                                                                                                                                     |
| `provenance`       | Yes      | Canonical `{ sourceIds: string[], transformations: Transformation[] }`                                                                                                                                                                                                                             |
| `assemblies`       | Yes      | Columns: `id`, optional `accession`, `label`                                                                                                                                                                                                                                                       |
| `sequences`        | Yes      | Columns: `assemblyId`, `id`, optional `length`, `label`                                                                                                                                                                                                                                            |
| `annotationSets`   | Yes      | Columns: `id`, `assemblyId`, optional `version`, `label`                                                                                                                                                                                                                                           |
| `sources`          | Yes      | Columns: `id`, `kind`, `label`, optional `uri`, `sha256`, `producerName`, `producerVersion`                                                                                                                                                                                                        |
| `features`         | No       | Columns: `annotationSetId`, `id`, `assemblyId`, `sequenceId`, `start`, `end`, `kind`, `strand`, optional `label`                                                                                                                                                                                   |
| `anchorPairs`      | No       | Columns: `id`, `queryFeatureId`, `subjectFeatureId`, optional `queryAnnotationSetId`, `subjectAnnotationSetId` (default from `comparison`)                                                                                                                                                         |
| `observations`     | No       | Columns: `id`, `pairId`, `sourceId`, optional `sourceGroupSourceId`, `sourceGroupId`, `sourceRecord`, `tags`, and EITHER nested `scores` OR flat single-score columns `scoreRaw` (+ optional `scoreDefinitionId`, `scoreNumericValue`)                                                             |
| `blocks`           | No       | Columns: `id`, `querySequenceId`, `queryStart`, `queryEnd`, `subjectSequenceId`, `subjectStart`, `subjectEnd`, `orientation`, `membershipCoverage`, optional `queryAssemblyId`/`subjectAssemblyId` (default from `comparison`), EITHER `sourceIds` OR single-source `sourceId`, optional `metrics` |
| `memberships`      | No       | Columns: `blockId`, `pairId`, and EITHER `observationIds` OR single-observation `observationId`                                                                                                                                                                                                    |
| `sourceGroups`     | No       | Columns: `sourceId`, `id`, optional `rawHeader`, `ordinal`                                                                                                                                                                                                                                         |
| `sourceMappings`   | No       | Columns: `id`, `sourceId`, `groupId`, `blockIds`, `basisKind`, `basisDescription`, optional `basisObservationIds`                                                                                                                                                                                  |
| `scoreDefinitions` | No       | Columns: `id`, `name`, `direction`, optional `description`, `units`                                                                                                                                                                                                                                |

Every column in a table must be an equal-length array (`null` entries represent JSON nulls / omitted optional labels). Malformed payloads return structured `{ ok: false, diagnostics }` results with codes such as `invalid-payload`, `unsupported-envelope`, `column-length-mismatch`, `invalid-column`, or canonical `@axonflux/synvista-core` diagnostic codes.

## Widget Lifecycle (`htmlwidgets`)

```js
HTMLWidgets.widget(window.SynVistaShiny.createHtmlWidgetFactory());
```

`renderValue(payload)` accepts:

```ts
{
  view: "parallel" | "circular" | "density" | "micro" | "dotplot",
  dataset: SyntenyDataset | SynvistaColumnarEnvelope | string,
  options?: Record<string, unknown>,
  links?: SynvistaLinkDeclaration[],
  outputId?: string,
}
```

- Same-view `renderValue` calls perform atomic in-place `chart.update(...)`; invalid candidates preserve committed state.
- Cross-view `renderValue` keeps the current chart until the new view mounts successfully, then disposes the old chart and reconciles its links.
- For the lifetime of a widget, each committed `(datasetId, revision)` identifies the same content across all five views, including proxy updates. Give changed data a fresh revision. Rejected candidates do not reserve a revision.
- Supply chart settings under `options` on both `renderValue` and proxy `update`. The widget displays validation and export errors even outside Shiny. See the [Chart Options & Recovery Guide](https://obenno.github.io/synvista/v0.2.1/chart-options.html).
- `createHtmlWidgetFactory()` automatically relaxes fixed `htmlwidgets` inline heights to `auto` on mount (restoring on dispose) so stacked Shiny widgets never overlap sibling controls.
- `resize(width, height)` updates dimensions and calls `chart.resize()`.
- `dispose()` and Shiny's `shiny:unbound` DOM event clean up listeners, unregister links without disposing sibling charts, and fence in-flight async mounts so late-resolving charts are immediately disposed.

## Outbound Shiny Inputs

When `window.Shiny.setInputValue` is present (skipped safely outside Shiny):

| Input Name            | Views                           | Payload Summary                                                                                                                                                           |
| --------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<outputId>_select`   | `parallel`, `circular`, `micro` | `{ outputId, view, kind, datasetId, revision, blockId \| selection, reason }` (`priority: "event"`)                                                                       |
| `<outputId>_brush`    | `density`                       | `{ outputId, view, datasetId, revision, window, reason }` (`priority: "event"`)                                                                                           |
| `<outputId>_viewport` | `dotplot`, `micro`              | Dotplot `{ xDomain, yDomain, isZoomed, totalFilteredPairs, visiblePairCount, reason }` or Micro `{ scale, translateX, minScale, maxScale, reason }` (`priority: "event"`) |
| `<outputId>_focus`    | `micro`                         | `{ outputId, view, datasetId, revision, feature, side, queryRegion, subjectRegion, reason }` (`priority: "event"`)                                                        |
| `<outputId>_status`   | All 5 views                     | `{ outputId, view, state, activeBackend, requestedBackend, datasetId, revision, generation, width, height, dpr, emptyLabel, reason, diagnostics, exportResult? }`         |

## Inbound Shiny Proxy Protocol (`"synvista:proxy"`)

Send custom messages via `session$sendCustomMessage("synvista:proxy", list(id = outputId, action = ..., ...))`:

| `action`          | Target Views           | Parameters                                                                |
| ----------------- | ---------------------- | ------------------------------------------------------------------------- |
| `update`          | All 5 views            | Optional `view`, `dataset`, `options`, `links`                            |
| `selectBlock`     | `parallel`, `circular` | `blockId: string \| null` (`null` clears selection)                       |
| `setBrushWindow`  | `density`              | `window: { start, end } \| DensityBrushWindow \| null`, optional `silent` |
| `clearBrush`      | `density`              | Optional `silent: boolean`                                                |
| `centerOnFeature` | `micro`                | `feature: { annotationSetId, featureId }`, optional `options`             |
| `setViewport`     | `dotplot`              | `viewport: { xDomain?, yDomain? }`                                        |
| `resetZoom`       | `micro`, `dotplot`     | _(none)_                                                                  |
| `exportSvg`       | All 5 views            | Optional `options`, `filename`, `download` (default `true`)               |
| `exportPng`       | All 5 views            | Optional `options`, `filename`, `download` (default `true`)               |

## Declarative Cross-View Linking

Wired strictly over `@axonflux/synvista-browser`'s `linkDensityMicro` and `linkMacroDensityMicro`:

```ts
bridge.registerLink({
  kind: "macro-density-micro", // or "density-micro"
  id: "main-link",
  macroId: "macro_plot",
  densityId: "density_plot",
  microId: "micro_plot",
  options: { initialBrush: "full", onMacroDeselect: "clear-brush" },
});
```

Links may also be declared in a widget's `renderValue({ links })` payload. The registry tolerates out-of-order widget mounting, dataset revision refreshes, cross-view switches, and participant disposal without leaking listeners or disposing sibling charts.

## Scope & License

Per [ADR 0008](https://github.com/obenno/synvista/blob/main/docs/adr/0008-standard-shiny-htmlwidgets-protocol.md), legacy ShinySyn wire messages (`plotMacroSynteny`, `plotDotView`, `plotSelectedMicroSynteny`, `center_microSynteny`, `updateChrFontSize`), legacy outbound inputs (`selected_macroRegion`, 11-column `selected_anchors`), and `#marcoSynteny_download` are intentionally dropped.

MIT License — see [LICENSE](https://github.com/obenno/synvista/blob/main/LICENSE).
