# @synvista/browser

Browser visualization package for SynVista, consuming `@synvista/core`.

## Public API (internal alpha)

- `createParallelChart(container, options): Promise<BrowserResult<ParallelChart>>`
  - Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked; bare Node ESM import stays free of browser globals.
  - Accepts a canonical `SyntenyDataset` or an opaque `@synvista/core` `PreparedDataset`.
  - Options: `label` (required non-empty string), `height` (default `400` CSS px), `width` (optional; measured from host when omitted), `autoSize` (default `true`), `visibleBlockIds` (`null` displays all blocks), `colors`, `opacity` (default `0.6`), `horizontalPadding` (`16`), `verticalPadding` (`32`), `topPadding`, `bottomPadding`, `gap` (`12`), `trackHeight` (`12`), `hitTolerance` (`2` CSS px), `subpixelOutlineWidth` (`1` CSS px), and `backend` (`"auto"` or `"canvas"`, default `"auto"`).
  - **Supported color syntax:** 3-digit (`#RGB`) or 6-digit (`#RRGGBB`) hexadecimal strings (`HEX_COLOR_PATTERN`). Colors are runtime-validated before creation or update commits.
- Backend policy (ADR 0007):
  - `"auto"` uses `pixi.js@8.23.0` WebGL2 with corrective two-cubic lobe decomposition for self-crossing reverse ribbons, falling back to native Canvas 2D on initialization failure or runtime `webglcontextlost` and staying on Canvas 2D for the instance lifetime.
  - `"canvas"` selects native Canvas 2D directly.
  - Dual-backend or Canvas failure enters `render-error` (`activeBackend: null`) while preserving valid selection and usable native HTML `<select>` semantic controls.
- Instance methods: `update`, `selectBlock`, `clearSelection`, `getSelection`, `getStatus`, `resize`, `on`, `dispose`.

See `docs/architecture.md` and `docs/adr/0007-select-pixijs-webgl-with-corrective-lobe-decomposition-and-canvas2d-fallback.md`.
