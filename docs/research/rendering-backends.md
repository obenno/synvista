# Rendering backends — evidence and benchmark plan

**Status: source review complete; backend choice and performance unverified.** Toolkit sources accessed **2026-11-09**; consolidated platform checks and planning record **2026-11-10**. Evidence comes from primary documentation, tagged source, upstream issue discussions, publisher registry metadata, and local reference inspection. Recommendations are provisional workload-fit judgments, not benchmark results.

## Confirmed evaluation constraints

The user approved these constraints in interview questions Q15–Q22:

- Core owns backend-neutral geometry and biological selections. Browser adapters own rendering resources, visual hit testing, labels, and interaction.
- Target desktop Chrome, Firefox, and Safari on their supported operating systems, including Linux Chrome/Firefox, without experimental GPU flags. Include integrated graphics and specify graceful degradation. Exact version/OS test tuples remain to be fixed.
- Compare the real sample plus 100, 1,000, and 10,000 visible macro ribbons, at device-pixel ratios 1 and 2 with two simultaneous charts. Separately explore 100,000 and 1,000,000 dot points for later views. These are experiment sizes, not release support promises.
- Canvas/GPU graphics may be combined with HTML controls, labels/tooltips, and a synchronized accessible block list. Pointer, keyboard, and programmatic paths share selection semantics.
- Compare native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL. Measure WebGPU separately where available without flags. These are benchmark candidates, not selected production dependencies.
- Initial acceptance workload: 1,000 visible ribbons per chart, two charts, DPR 2, on a recorded integrated-GPU machine. Targets: p95 hover feedback at most 50 ms, selection feedback at most 100 ms, and first usable display at most 1 second from validated input. Measurement details remain open; no target is claimed achieved. The 10,000-ribbon case is a stress experiment.
- Alpha navigation includes fit-to-container and resizing. Research also measures pan/zoom for future navigation decisions.
- If a GPU backend wins, provide tested Canvas fallback on GPU initialization failure. Preserve geometry and selection semantics, expose the active backend, and document reduced performance. Q52 additionally requires Canvas recovery after runtime context/device loss: report the transition, release failed resources, and ignore stale rendering/picking results. If Canvas also fails, expose a clear rendering error while retaining semantic selection controls.

The user also requires actual R-produced reference payloads from a Pixi-managed environment. No implementation, benchmark execution, or final backend decision is implied by this document.

## Decision summary

- **First comparison:** native Canvas 2D; **ZRender/Canvas** as a retained, chart-oriented alternative; **PixiJS/WebGL** as the higher-level GPU candidate. ZRender has verified path/hit-test/vector-output advantages worth testing. PixiJS must first pass inverted-ribbon fill and picking tests; its API accepting a cubic is insufficient evidence of SVG-equivalent filling. [^canvas] [^z-path] [^z-export] [^p-geometry]
- **Conditional escalation:** luma.gl with a custom ribbon mesh if measured needs justify owning tessellation and shaders; deck.gl if its layer lifecycle, picking, and orthographic navigation justify the additional adaptation. Neither supplies this particular filled two-cubic ribbon directly. [^l-core] [^l-shaders] [^d-primitives]
- **Reserve:** AntV G has a real multi-renderer scenegraph/export advantage, but its GPU fill pipeline also uses Earcut; it does not remove the crossing-path gate or application fallback policy. CanvasKit is worth revisiting if native-like path/text behavior plus Node raster reuse outweigh WASM integration work. [^g-renderers] [^g-fill] [^g-export] [^skia]
- **Defer for alpha:** regl/raw WebGL2 as the initial complete chart toolkit. They leave substantially more path, text, interaction, and lifecycle work to SynVista. This is an engineering-scope assessment, not a speed ranking. In particular, regl is not a verified full WebGL2 abstraction. [^regl-api] [^regl-webgl2]

## Workload and scope boundary

Repository direction: library-first, host-neutral core; browser rendering belongs in `packages/browser`. Existing `docs/architecture.md` describes proposals and scaffolding, not a selected SVG implementation. This research does not freeze a renderer or alter the approved canonical pairwise dataset, self-comparison, explicit-block, provenance, or selection contracts.

Local read-only counts for ShinySyn at the pinned reference (`0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`):

| Input          | Direct Python count                |
| -------------- | ---------------------------------- |
| Athaliana BED  | 27,416 rows; 7 sequences           |
| Alyrata BED    | 31,073 rows; 381 sequences         |
| Seed anchors   | 22,675 pairs; 140 block delimiters |
| Lifted anchors | 37,889 pairs; 140 block delimiters |

These are file counts, **not rendered ribbon counts**. No R execution/capture has occurred; a Python reconstruction of the fully-contained-gene filter retained 72 blocks with at least 30 span features on each side, but is not a verified R result. Source inspection identifies one SVG path per macro ribbon (`www/js/synteny.js:704–711`), opacity `0.6`, two cubic Bézier boundaries (`createLinkPolygonPath:1287–1311`), and swapped target endpoints for inversion (`686–699`), producing a crossing contour. The future dot plot instead draws Canvas 2D points (`1838–1860`) and SVG axes; its workload cannot establish macro-ribbon performance.

**Required invariant for evaluation:** every valid supplied block remains represented/selectable under the agreed semantics. A renderer's tessellator, simplification, batching, or culling must not become an undocumented biological filter. Distinguish an overlapping/occluded block from a dropped block. Reference R captures remain prerequisites for behavioral comparison.

**Naming:** **PixiJS** (`pixi.js`) is the rendering toolkit. **Pixi**, from Prefix.dev, manages environments/packages and will manage the R capture environment. They are separate projects. Local Pixi is `0.77.1`; that is not the PixiJS version. [^pixi-name]

## Version and maintenance snapshot

“Stable” here means the publisher's npm `latest` tag checked on the access date, corroborated by release pages where available. It does not mean every backend is production-ready. Release recency is evidence of activity, not a support commitment. [^versions-p] [^versions-vis] [^versions-other]

| Toolkit              | Verified published version/date                                           | License                          | Maintenance implications                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PixiJS               | `8.22.0`, 2026-10-01                                                      | MIT                              | Recent releases include renderer/resource fixes; use tagged source to resolve stale guide statements.                                                                                 |
| deck.gl core         | `9.4.1`, 2026-10-28                                                       | MIT                              | `9.3.12` was published later, on 2026-10-30, but is a maintenance-line release, not npm `latest`.                                                                                     |
| luma.gl core         | `9.4.2`, 2026-09-19                                                       | MIT                              | `10.0.0-alpha.11` exists but is a prerelease; unversioned website now exposes newer package layouts. Use `v9.4.2` sources for this comparison.                                        |
| regl                 | `2.1.1`, 2024-11-12                                                       | MIT                              | Repository has June 2026 README changes; no GitHub release entry corresponding to npm `2.1.1`. Use its registry `gitHead` for source. Do not label abandoned solely from release age. |
| ZRender              | `6.1.0`, 2026-05-04                                                       | BSD-3-Clause                     | Release specifically fixes Canvas batching/progressive rendering and SVG export encoding.                                                                                             |
| AntV G               | `@antv/g 6.3.3`; Canvas `2.2.2`; SVG/WebGL/WebGPU `2.1.3`, all 2026-10-16 | MIT                              | Separate packages have separate versions. Inspected repository snapshot `89b360c…`; package versions match metadata, but npm payload equivalence was not tested.                      |
| CanvasKit            | `canvaskit-wasm 0.42.0`, 2026-08-18                                       | BSD-3-Clause                     | Detailed APIs inspected in upstream source; source-to-published-build correspondence remains unverified.                                                                              |
| Native Canvas/WebGL2 | Platform APIs; no toolkit version                                         | No additional toolkit dependency | Browser implementation and runtime capabilities must be recorded separately.                                                                                                          |

## 1. Native Canvas 2D plus platform interaction

**Geometry/text.** Closed paths with cubic Béziers, fill/stroke, nonzero/evenodd rules, transforms, text metrics, and `Path2D` are native capabilities. SynVista need not implement GPU polygon triangulation merely to draw the reference contour. `isPointInPath`/`isPointInStroke` provide geometry tests, not block indexing or selection policy. Offscreen 2D contexts and bitmap export are specified; that does not imply identical antialiasing or font pixels across implementations. [^canvas]

**Toolkit work remaining.** Retain path commands/IDs, maintain draw order, map pointer coordinates, shortlist candidate paths, redraw changes, and implement focus/keyboard and per-instance teardown. Native APIs leave the rasterization strategy to the implementation; “Canvas means CPU-only” is not an appropriate assumption. `d3-zoom` can drive Canvas transforms, but `d3-axis` generates SVG elements, so all-Canvas axes require drawing ticks/labels from scale output. An optional SVG label layer would be a separate decision, not an SVG ribbon commitment. [^canvas] [^d3]

**Transparency/headless.** Keep translucent ribbons as ordered individual fills unless equivalence of a batching strategy is established. Platform canvas exports a bitmap; it is not a vector scene serializer. Preserve pure layout/path commands if later vector export or a Node canvas adapter is needed. Bare package import can stay DOM-free by delaying canvas creation; this is a proposed SynVista boundary, not an already-tested consumer result. [^canvas]

**Provisional role:** correctness baseline and serious alpha candidate. Runtime, hit-test cost, redraw cost, and memory are unmeasured.

## 2. PixiJS

### Geometry: the main admission gate

- `Graphics`/`GraphicsContext` expose cubic paths, fill/stroke, transforms, and reusable contexts. GPU rendering flattens Béziers into point sequences and triangulates polygons with Earcut. Earcut explicitly does not guarantee correct triangulation for all self-intersections/degeneracies. Thus arbitrary path acceptance is not proof of nonzero-fill equivalence. [^p-graphics] [^p-geometry] [^earcut]
- Upstream **#11752 remains open** at access, reporting self-intersection discrepancies on earlier v8 releases. Treat its diagrams/fill-rule explanations as reporter claims, not a normative oracle or a reproduction on `8.22.0`. Merged **#11604** fixed SVG subpath/hole parsing; its changed files do not establish a general winding-aware tessellator for a single crossing Graphics contour. Tagged `8.22.0` still calls Earcut. [^p-fill-issue] [^p-fill-pr] [^p-geometry]
- Picking deserves a separate test: tagged `GraphicsContext.containsPoint` delegates to shape containment; `Polygon.contains` toggles a Boolean on crossings (parity). This need not equal arbitrary nonzero fill coverage. The actual two-cubic inversion may agree in some regions; neither agreement nor disagreement was measured here. [^p-picking]
- Tagged adaptive subdivision uses a hard-coded scale of `1` and configurable smoothness; renderer initialization mutates a static default. Therefore test zoomed curvature and two instances with different quality settings. Pass explicit path quality if necessary; do not assume automatic screen-space retessellation or wholly instance-local defaults. [^p-geometry]

**Acceptance consequence:** first draw the actual reference contour and adversarial inversions; compare filled lobes, crossing coverage, edges, and pick targets against the reference. If a corrective decomposition/custom mesh is required, include that work and its cost in the PixiJS option. Silently omitting an inverted block is unacceptable.

### Rendering, interaction, lifecycle

- Graphics reuse avoids rebuilding unchanged geometry; the guide discourages repeatedly clearing/rebuilding complex Graphics. GPU batching is conditional: tagged auto mode uses a geometry-size threshold and excludes custom shaders/no-batch contexts. This is not a guarantee that thousands of unique ribbons batch into one draw. Preserve the intended translucent order rather than regrouping by color to chase batches. [^p-graphics] [^p-geometry] [^p-performance]
- Antialiasing is a separate quality setting: tagged `ViewSystem` defaults `antialias` to `false`; the WebGPU render-target adapter uses four-sample attachments when enabled. Curve subdivision and edge coverage are different concerns. Compare explicit antialiasing/resolution settings, thin strokes, and translucent seams rather than assuming backend equivalence. [^p-aa]
- `Text` rasterizes through Canvas before texture use; `BitmapText` uses glyph atlases; HTML text is another distinct route. Axes still require scale/tick composition. Built-in federated pointer events, `eventMode`, and custom `hitArea` reduce interaction plumbing; view transforms can implement pan/zoom, but genomic navigation and keyboard block selection remain application behavior. [^p-text] [^p-events]
- `autoStart: false`/manual rendering is available; explicit destroy and shared-resource ownership matter. Destroying a shared GraphicsContext affects its consumers. `8.21.0` fixed multiple-renderer Graphics/Text and resource destruction issues; an open `8.22.0` report, **#12349**, concerns shared Buffer updates reaching only one WebGPU renderer. It is a report, not evidence that independent charts fail. Start evaluation with independent instance resources, then test any intended sharing. [^p-graphics] [^p-releases] [^p-shared]

### Backends, worker, import, export

- **Canvas exists; the guide is stale:** the live renderer guide calls Canvas “Coming-soon,” but the official **February 4, 2026** `8.16.0` announcement introduced experimental Canvas 2D, automatic selection when WebGL/WebGPU are unavailable, and explicit `preference: 'canvas'`. Its stated coverage includes sprites, graphics, text, and basic filters, with incomplete GPU-feature parity. Publisher npm `latest` is **`8.22.0`** at access; that tag contains Canvas and its selection path. Do not infer absence from the guide, or full parity from the release announcement. [^p-guide] [^p-canvas-history] [^versions-p] [^p-backend]
- Tagged auto-selection defaults to **WebGL → WebGPU → Canvas**. A preference string promotes one backend; an array restricts the permitted set. Crucially, selection probes support, picks a class, and then awaits `init` **outside** the selection loop: it is not a general retry-on-initialization-failure mechanism. It also does not promise runtime cross-backend migration. [^p-backend]
- **WebGPU is not an automatic speed upgrade:** the current guide recommends WebGL and labels WebGPU experimental. The official **March 5, 2024** v8 launch explicitly cautions that PixiJS workloads can be CPU-limited; WebGPU does not guarantee improvement over WebGL. It identifies scenes with many batch breaks from filters, masks, and blend modes as possible beneficiaries, not this ribbon workload. Neither the guide's “more performant” wording nor the launch's sprite benchmarks establish SynVista performance. [^p-guide] [^p-launch]
- The Canvas Graphics adapter fills flattened polygon paths using native `fill()` (or evenodd for explicit holes); it does not simply replay original cubic commands. Therefore PixiJS/Canvas is neither identical to direct Canvas geometry nor guaranteed equivalent to PixiJS/GPU picking/filling. [^p-canvas-source] [^p-picking]
- Official `WebWorkerAdapter`/`DOMAdapter` support OffscreenCanvas/custom environments. Browser events/accessible DOM still need host mediation. Default browser adapter functions access DOM APIs when invoked; exported modules and an adapter do not prove bare-import/SSR safety for every plugin. A historical import regression (#10815) was fixed; do not present it as current breakage. Verify the exact packed import graph without browser globals. [^p-environment] [^p-ssr]
- `ExtractSystem` provides raster image/canvas/pixel output. Separately, **`graphicsContextToSvg()` exists from `8.18.0`** and is present in `8.22.0`; it serializes a Graphics/GraphicsContext's paths, fills, strokes, holes, and gradients. Tagged source skips texture instructions and reads context instructions rather than traversing the scenegraph: this is useful vector geometry export, not a complete chart serializer covering text objects, container transforms, masks, and filters. Composed-chart export and exported-versus-rendered fill parity remain checks. [^p-extract] [^p-svg-export]
- A headless browser can exercise the browser renderer; Node-native rendering needs separately validated adapters/resources. Pure path/layout reuse is the dependable architectural boundary, not a promised universal PixiJS server renderer. [^p-environment]

## 3. regl and raw WebGL2

**What regl supplies:** declarative draw commands, uniforms/attributes, buffers, framebuffer/readback, blend/depth/stencil state, batch invocation, and resource teardown. Its Node example supplies a `headless-gl` context. It supplies no filled-Bézier chart primitive, font shaping/axes, block picking/index, or pan/zoom policy. A command batch is not proof of one hardware draw call. [^regl-api]

**Backend limitation:** #378 (full WebGL2 investigation) remains open. A later closed report (#697, 2025-10-28) points back to that limitation; closure is not a merged compatibility fix. Passing some WebGL2 contexts can work in restricted cases, but do not equate that with supported WebGL2 textures/extensions/features. No WebGPU backend is documented in the inspected API. Headless-gl's own contract is WebGL 1; it does not validate raw WebGL2 headless reuse. [^regl-webgl2] [^headless-gl]

**Raw WebGL2:** useful control over indexed/instanced triangles, MSAA renderbuffers, blending, and GPU readback. SynVista would own curve flattening, winding-aware tessellation, stroke joins/caps, edge antialiasing, text atlases, overlap/pick order, context restoration, and destruction. Ordinary line primitives are not a portable substitute for arbitrary-width styled strokes. GPU picking requires a separate ID pass/readback or a CPU geometry strategy. These are deductions from the API's primitive/shader model, not observed costs. [^webgl]

**Worker/import/export:** an explicitly supplied OffscreenCanvas/context is a possible boundary, but no complete regl worker chart pipeline was verified. Pure geometry modules can be host-neutral; renderer initialization still requires a usable context. Pixel readback is not vector export. There is no automatic Canvas or WebGPU fallback in the inspected toolkit/API. [^regl-api] [^webgl]

**Provisional role:** low-level escalation only after a measured reason to own this surface area. regl and raw WebGL2 must be separate benchmark entries, not one interchangeable backend.

## 4. deck.gl and luma.gl

### deck.gl: data-oriented GPU layers

- `OrthographicView` explicitly targets non-geospatial 2D charts, with top-left coordinates available; its controller supplies pan/zoom. `PathLayer` is a coordinate polyline/stroke renderer. `SolidPolygonLayer` accepts filled polygons and `TextLayer` constructs font atlases. None of those APIs directly accepts two Bézier boundaries as a filled ribbon. Use sampled contours plus validated tessellation, or a custom layer; `ArcLayer` is not evidence of the required ribbon semantics. [^d-primitives]
- Tagged polygon source triangulates with Earcut, inheriting the crossing-path gate. Layer-level attributes/updates can avoid rebuilding everything for a selection-color change; stable layer IDs transfer state and `finalizeState` releases resources. Preserve immutable input records and keep generated attributes separate. [^d-tessellation] [^d-lifecycle] [^earcut]
- Deck's documented defaults include blending **and depth writes/testing**. A flat translucent chart needs explicit validated depth/order settings rather than inheriting a 3D overlay configuration. Polygon and text/line quality must be checked separately; the existence of MSAA or shader antialiasing does not prove identical ribbon-edge coverage. [^d-state]
- Picking renders pickable layers into an offscreen target. In `9.4.1`, WebGPU interaction picking is asynchronous; tagged `deck.ts` provides async pick APIs while synchronous APIs are marked WebGL-only. This matters for updates/disposal while a pick is pending. Programmatic selection by canonical block ID should not require GPU readback. [^d-webgpu] [^d-source]

**Backend qualification:** the `9.4.0` release headline claims all official layers ported/render parity, but the `9.4.1` guide still says WebGPU is not production-ready. It lists TextLayer background/collision limitations and many WebGL-only extensions/effects. Treat base-layer WGSL implementation as narrower evidence than total feature parity. No Canvas renderer is established by these sources. [^d-release] [^d-webgpu]

**Worker/SSR/headless/export:** worker data preparation is distinct from running `Deck` itself off-thread. Tagged Deck construction creates/styles HTML canvases and binds DOM event roots; its experimental OffscreenCanvas multi-canvas mode is not evidence of a complete worker renderer. Official SSR guidance treats its WebGL visuals as client-side. No built-in full-chart vector serializer was verified. Headless browser reuse is a separate integration, not bare Node import rendering. [^d-source] [^d-ssr]

### luma.gl: GPU framework without committing to Deck layers

`9.4.2` offers explicit WebGL2/WebGPU adapters and a `best-available` selection mode. It is a credible custom-mesh alternative to raw WebGL2, but not an automatic portable path renderer: dual-backend shaders normally require both GLSL ES 3.00 and WGSL implementations. Buffer/pipeline abstractions do not provide Bézier filling or chart axes. [^l-core] [^l-shaders]

`CanvasContext` accepts OffscreenCanvas. `PickingManager` coordinates targets, readback, and shader inputs, but model shaders must cooperate; readback is asynchronous and still a synchronization point. `@luma.gl/text` is described as experimental GPU text infrastructure, so its presence should not be mistaken for a fully validated chart text stack. [^l-canvas] [^l-picking] [^l-text]

Multi-canvas documentation distinguishes native WebGPU presentation from WebGL's sequential copy-based `PresentationContext`. That is different from two independently owned chart renderers. Import-safe GPU-independent entry points and standalone Node context setup need packed-consumer checks; neither adapter selection nor `sideEffects: false` proves all renderer imports are SSR-safe. No Canvas or vector-export backend was verified. [^l-multiple] [^l-package]

**Provisional role:** custom GPU escalation; Deck preferred only when its ready-made layer/controller machinery offsets ribbon adaptation. Compare against Canvas/PixiJS rather than assuming lower-level means faster.

## 5. Retained chart-oriented alternatives

### ZRender — qualified additional baseline

**Verified advantage:** generic `Path.buildPath` uses a Canvas-like path proxy, retaining cubic commands rather than requiring an external polygon conversion. The Canvas painter calls native `fill`/`stroke`; path containment computes cubic winding and returns nonzero winding membership. SVG painter has `renderToString` and SVG data-URL output. This provides a coherent chart-path/hit-test/vector-output starting point worth comparing with direct Canvas. Actual crossing/edge parity remains untested. [^z-path] [^z-export]

**Costs/limits:** scenegraph storage, transforms, events, text, dirty updates, and drawing order are supplied, but axes, navigation policy, and block keyboard selection remain application work. Default `autoBatch` is false; source requires compatible consecutive styles and rejects some opacity cases. Keep it off for initial `0.6` ribbon comparison: merged fills can change overlap semantics. Native Canvas owns antialiasing; SVG export requires the SVG painter or replay of the scene to it, not vector reconstruction from pixels. [^z-path] [^z-canvas] [^z-init]

**Backend/host maturity:** verified built-in choices are Canvas and SVG; no built-in WebGL/WebGPU backend was established. Node/worker environment guards and `ssr` initialization exist, with DOM event binding disabled there. SVG SSR does not guarantee exact font metrics: default platform code substitutes approximate text widths when no Canvas context exists. Worker event forwarding, custom font measurement, raster host adapters, and bare packed imports remain checks. The renderer-registration fallback is not a tested capability/error-recovery policy. [^z-init] [^z-platform] [^z-package]

**Judgment:** include ZRender/Canvas beside direct Canvas. Its advantage is retained chart primitives and export reuse, not evidence of higher throughput or an automatic future GPU migration.

### AntV G — real multi-backend model, unresolved GPU fill parity

**Verified benefit:** separately published Canvas/SVG/WebGL/WebGPU renderers share a retained scenegraph; runtime `setRenderer` is documented. The project explicitly leaves renderer choice to callers. WebGL's documented target list falls from WebGL2 to WebGL1; switching to another renderer after unsupported WebGPU/init failure is still a SynVista policy. Current WebGPU docs contain a stale Chrome-101 origin-trial paragraph: do not use it for browser support. [^g-renderers] [^g-webgpu]

**Actual path/picking behavior:** Canvas style code forwards `fillRule` to native fill; its curved-path picker can delegate to native `isPointInPath`, but that call does not forward `fillRule`. This is relevant if a later contract exposes evenodd. GPU fill code flattens curves and invokes Earcut per subpath, with a fixed segment-count input in the inspected path drawcalls. Arbitrary self-crossing nonzero correctness is therefore unproven here too. GPU selection uses color-coded rendering/readback. An identical public Path object does not establish identical backend coverage or picking. [^g-canvas] [^g-fill] [^g-picking]

**Batching/quality/export:** inspected filled-path merging compares generated triangles/points; do not extrapolate repeated-circle instancing to unique ribbons. WebGL exposes FXAA configuration, which is not proof of equivalent edge quality. Text/stroke and camera APIs exist, but axes are still composition. `ImageExporter.toSVGDataURL` works only with `g-svg`; raster export is a separate path. Node examples use Canvas adapters or SVG+JSDOM, and worker docs require event forwarding. WASM shader-compiler deployment is another WebGPU integration concern in the documented setup. [^g-fill] [^g-renderers] [^g-export] [^g-host] [^g-webgpu]

**Judgment:** reserve unless multi-backend scene reuse demonstrably reduces total work. It has an export/scenegraph advantage, but presently no verified advantage over PixiJS for this crossing-ribbon GPU problem. Packed import behavior, release-to-source equivalence, backend parity, failure recovery, and order-preserving transparency need validation.

## 6. CanvasKit — narrowly justified reserve

Skia's WASM binding supplies paths, cubic commands, explicit fill types, path containment, strokes, and paragraph/text infrastructure, plus CPU surfaces and a Node usage example. This is relevant when a shared raster drawing model matters. It adds asynchronous WASM initialization, font provisioning, explicit native-object deletion, and host event/pan/zoom/picking-index work. Internal batching/tessellation/AA should be treated as implementation behavior to validate, not a quantified advantage. [^skia] [^skia-types]

Upstream has WebGL and separate WebGPU/Graphite build paths; the build script selects WebGPU **instead of** WebGL. That is not evidence that the published default npm artifact provides automatic WebGPU → WebGL → CPU fallback. WebGL helper source's software fallback also uses HTML canvas replacement, so OffscreenCanvas failure handling needs scrutiny. `Path.toSVGString` serializes a path; `Picture` serialization is not full SVG/PDF chart export. Do not infer all native Skia backends are exposed in CanvasKit. [^skia-build] [^skia-types]

**Judgment:** do not expand the first comparison without a stronger headless/text requirement or failed path-fidelity candidates. Exact released artifact, worker/Node loading, teardown, fill parity, and transfer/initialization costs remain gaps.

## Toolkit gates before selection

These are inputs to the detailed benchmark plan below, not executed experiments:

1. **Fill first:** forward/inverted/tiny/coincident-endpoint ribbons, self-comparisons, extreme zoom, and overlap at reference opacity. Check missing lobes, seams, double blending, stable painter order, and visual/pick agreement. For GPU meshes, validate topology independently of frame rate.
2. **Representative cost:** measure startup/import/first useful frame, geometry preparation, draw/redraw, hover/click including GPU readback, selection-only update, resize, pan/zoom, text changes, and memory after repeated update/dispose. Record the actual backend and quality settings. Bundle/WASM sizes must be measured from the chosen production imports, not copied from package marketing.
3. **Two charts:** independent selections/resources, dispose either chart first, pending async picks, font caches, context/device loss, shared buffers only if intentionally supported. Test actual fallback failure paths; a backend preference list is not proof of recovery.
4. **Packed consumers:** Node import without browser globals; browser ESM/bundler consumer; declarations; explicit worker entry if offered. Confirm DOM/GPU library objects do not leak into core contracts, and frozen inputs remain untouched.
5. **Evidence boundary:** no browser benchmarks were run. The browser tool could not connect to a debugging endpoint; local browser/GPU details are not evidence of a working WebGPU adapter. This connection failure does not establish that browser benchmarking is impossible. No universal backend speed hierarchy, throughput estimate, or package-size claim is made.

## Platform constraints and cross-cutting risks

### WebGPU availability is platform-specific

The GPUWeb implementation matrix, edited October 2, 2026 and rechecked November 10, reports Chromium Linux defaults for Intel Gen12+ and qualifying NVIDIA/Wayland systems, while other Linux GPUs require flags. Firefox ships WebGPU on Windows and Apple Silicon macOS; the matrix still lists Linux as Nightly-only. Safari support is tied to OS 26 platforms. **Inference:** WebGPU alone cannot satisfy the agreed broad desktop target. Recheck the exact OS/browser/GPU tuples during the spike. [^gpu-status]

WebGPU requires a secure context, can return no adapter, and exposes device loss. Probe usable context/device creation rather than just API presence. The browser's supported backends, toolkit feature coverage, initialization-failure recovery, and runtime state recovery are four different questions. [^gpu-spec] [^p-backend]

### Correctness and interaction

- **Crossing ribbons:** verify both inverted lobes, crossing coverage, thin edges, and overlap ordering against the agreed geometry. Include differently colored translucent ribbons. A corrective mesh decomposition must not introduce gaps or double-opacity seams. These are proposed correctness checks prompted by the reference source and toolkit tessellator evidence, not reproduced bugs. [^p-geometry] [^earcut]
- **Precision:** WGSL `f32` is IEEE binary32. A local Node check confirmed `Math.fround(30425192) === Math.fround(30425193)` and the same collapse at `1e9`/`1e9 + 1`. **Recommendation:** preserve biological coordinates in core; prepare screen- or origin-relative geometry before float32 upload, and test tiny spans at large offsets. Never derive biological selection bounds from quantized GPU vertices. [^wgsl]
- **Picking:** compare CPU candidate lookup plus containment against GPU ID-buffer picking where relevant. Include readback and event-to-highlight time, not just submission time; blocking readback can synchronize GPU and CPU. Programmatic selection should use canonical IDs directly. This is a proposed evaluation. [^gl-practices]
- **Accessibility:** canvas needs equivalent semantic content and focus targets. The agreed hybrid interface must let users reach every eligible block without thousands of redundant sequential tab stops. Proposed behavior: bound or virtualize list DOM only with tested keyboard/screen-reader navigation, stable focus, and synchronized selected state. Measure this layer with the graphics workload. [^canvas]
- **Workers:** OffscreenCanvas changes scheduling, not biological meaning. Engineering recommendation: evaluate it if profiling shows main-thread blocking; account for message transfer and host-side focus/events. It does not by itself make a slow path cheaper. [^canvas]
- **Vector reuse:** `d3-path` serializes Canvas-style path commands to SVG data. Engineering inference: backend-neutral geometry preserves an eventual vector/headless path even if the browser uses raster/GPU rendering. Browser bitmap export is not editable vector export; headless implementation remains a later milestone. [^d3-path]

### Additional watchlist: Vello

Linebender's source distinguishes CPU, CPU-preprocessed GPU (WebGL2/wgpu), and experimental compute-centric vector renderers. Its README describes CPU as more mature than GPU. **Judgment:** retain as a vector-rendering watchlist option; a Rust/Wasm integration needs a demonstrated advantage over the initial TypeScript/native shortlist. This main-branch evidence is not a pinned dependency commitment. [^vello]

## Benchmark protocol for an execution ticket

Approved experiment sizes, candidate shortlist, initial latency budgets, navigation scope, and initialization/runtime-loss fallback are recorded above. Published S4 (`obenno/synvista` #5; snapshot `../planning/alpha/spec-evaluation.md`) specifies the approved measurement protocol and environment policy. Actual hardware/browser tuples must be frozen in the benchmark manifest before execution; none has been measured here.

### Fixtures and controls

1. Capture real forward/inverted macro scenes with the original chromosome extents, order, and source options. Add empty scenes, tiny spans, coincident endpoints, and self-comparisons. Synthetic work may start earlier; reference-parity conclusions require actual R capture.
2. Use deterministic 100/1,000/10,000-ribbon scenes. Vary width, crossing density, transparency, sequence/label count, and visible fraction independently. Future 100,000/1,000,000-point dot scenes inform later view decisions only.
3. Vary biological payload size independently of visible blocks. Separate validation, indexing, and layout from renderer preparation and repaint; copying a larger dataset must not be misreported as GPU drawing cost.
4. Compare equivalent geometry, colors, painter order, clipping, label policy, hit targets, viewport, and quality at DPR 1/2 with two charts. Declare any changed tessellation tolerance or visual simplification.
5. Record exact browser/OS, GPU/driver, hardware/software rendering, viewport, production build, dependency versions, and raw samples. Software-rendered CI establishes functional behavior, not representative hardware throughput.

### Metrics and measurement discipline

- Separate cold imports/initialization, validation, indexing, layout, curve preparation/tessellation, CPU submission, and first usable paint. Do not equate a completed draw call or a single animation-frame callback with displayed GPU output.
- Report p50/p95 initial display, update, resize, hover, and selection latency. Measure event-to-visible-highlight latency with a declared trace/presentation method and its limitations. Test overlapping/tiny hit targets, misses, rapid pointer movement, and pending asynchronous picks.
- Compare no-op, style-only, selection-only, small-data, and full-data updates. Use on-demand redraw for the normal chart workload; distinguish an artificial continuously animated benchmark.
- Record main-thread blocking, JS heap observations, estimated GPU allocations, draw counts, transfer volume, production bundle output, and repeated create/update/dispose behavior. Process memory is not an exact GPU-memory measure.
- Use fixed seeds, warmups, repeated runs, distributions, screenshots, and raw artifacts. For the exploratory pan/zoom comparison, report frame intervals and dropped frames separately; alpha navigation requires only fit-to-container and resizing.

### Admission and decision rule

Reject candidates that fail biological geometry, deterministic picking, keyboard/API parity, two-instance isolation, resize/DPR correctness, disposal with pending work, applicable context/device-loss handling, or independent packed imports. Raster comparisons need a declared tolerance; analytic endpoints and selection identities remain exact.

Approved initial candidates: native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL. Measure WebGPU separately where it initializes without flags. A later custom luma.gl or vector renderer is justified only by a documented failure or need the initial comparison cannot address.

Use the approved operating workload and latency targets above; finalize the measurement protocol before results are collected. Choose the simplest candidate meeting all mandatory criteria. A larger peak-throughput number cannot compensate for missing inverted blocks or inaccessible selection. If a GPU candidate wins, its total cost includes Canvas fallback for initialization failure and runtime context/device loss, with preserved state, transition reporting, failed-resource cleanup, and stale-result suppression. Exercise secondary Canvas failure while semantic selection controls remain usable.

### Planned ticket dependencies

1. **Reference capture:** Pixi environment, pinned ShinySyn execution, R payloads, browser selection evidence, and provenance.
2. **Rendering spike:** fixed synthetic geometry plus captured scenes, equivalent candidates, raw measurements, and failure analysis. Synthetic work can proceed independently of R installation; parity acceptance cannot.
3. **Backend decision:** accepted support/latency criteria, results, and a documented trade-off. Use an ADR if the decision warrants one.
4. **Production renderer:** depends on the accepted backend decision and canonical/layout contracts.

Execution bodies T02/T03/T05 and T08–T13 are now published as `obenno/synvista` #8/#9/#11 and #14–#19, with native parent/dependency links. `../planning/alpha/` preserves their approved publication snapshot and issue manifest. Publication does not establish benchmark or capture results.

## Pixi capture environment and local observations

The planned capture ticket should commit a Pixi manifest and generated lockfile, pin the ShinySyn revision, record R `sessionInfo()`, source/input hashes and options, and provide a repeatable capture task. Pixi's `--locked` requires a manifest-consistent lockfile; `--frozen` can use a stale one. Installation and dependency solving remain unperformed. [^pixi-lock]

Read-only local observations: Pixi `0.77.1`, Node `24.19.0`, Chrome `156.0.8078.47`, Firefox `158.0.1`, AMD Ryzen AI MAX+ 395 with integrated Radeon graphics. These are installed versions/hardware, not latest-release claims or the agreed benchmark machine. Source counts and float32 arithmetic were checked; frame times, memory, picking, package sizes, SSR safety, and GPU availability were not measured.

## Outstanding contradictions and evidence gaps

- **PixiJS Canvas:** resolved in favor of the February 4, 2026 announcement and tagged `8.22.0` source: experimental Canvas fallback exists. Full feature parity, initialization-failure recovery, and cross-backend fill/pick agreement remain unverified. [^p-guide] [^p-canvas-history] [^p-backend] [^p-canvas-source]
- **PixiJS WebGPU speed:** the guide's comparative wording is qualified by the official v8 launch's CPU-bottleneck caveat; neither establishes a SynVista speed ranking. [^p-guide] [^p-launch]
- **PixiJS fills:** merged SVG parser work coexists with an open single-path self-intersection report and Earcut usage. A standard-fill guarantee was not found. Exact reference reproductions are necessary. [^p-fill-pr] [^p-fill-issue] [^p-geometry]
- **deck.gl WebGPU:** release headline is broader than the versioned guide's support matrix. Use feature-specific qualification; do not treat “ported layer” as universal parity. [^d-release] [^d-webgpu]
- **luma.gl documentation:** unversioned site shows newer package organization than stable `9.4.2`; source-pinned examples take precedence for this note. [^l-core] [^l-live]
- **AntV G:** current publication coexists with stale WebGPU browser prose; generic renderer interchangeability does not resolve GPU fill or picker differences. [^versions-other] [^g-webgpu] [^g-canvas] [^g-fill]
- **CanvasKit:** upstream build/type evidence is not a verified feature inventory of npm `0.42.0`. [^versions-other] [^skia-build]
- No toolkit's complete import graph, fonts, worker transport, fallback, vector fidelity, or cross-instance lifecycle has been exercised here. R baseline capture and actual visible-block counts remain outstanding.

## Source references

Toolkit sources below were accessed **2026-11-09**; added platform sources and selected load-bearing claims were checked **2026-11-10**. Version/commit-qualified URLs are preferred; registry versions and issue states remain dated snapshots. Issue reports are labeled separately from maintainer statements, merged changes, and inspected code. Registry metadata was read from the publisher's npm record, including `dist-tags`, `time`, `license`, and available `gitHead`.

[^canvas]: WHATWG, Canvas 2D paths, text, hit-testing, compositing, OffscreenCanvas, and bitmap serialization: <https://html.spec.whatwg.org/multipage/canvas.html>.

[^d3]: D3 official zoom and SVG-axis APIs: <https://d3js.org/d3-zoom>; <https://d3js.org/d3-axis>.

[^pixi-name]: Prefix.dev Pixi documentation: <https://pixi.prefix.dev/latest/>; PixiJS renderer documentation: <https://pixijs.com/8.x/guides/components/renderers>.

[^versions-p]: Publisher registry: <https://registry.npmjs.org/pixi.js>; release: <https://github.com/pixijs/pixijs/releases/tag/v8.22.0>; license/exports: <https://github.com/pixijs/pixijs/blob/v8.22.0/package.json>.

[^versions-vis]: Publisher registries: <https://registry.npmjs.org/@deck.gl/core>; <https://registry.npmjs.org/@luma.gl/core>. Releases: <https://github.com/visgl/deck.gl/releases/tag/v9.4.1>; <https://github.com/visgl/deck.gl/releases/tag/v9.3.12>; <https://github.com/visgl/luma.gl/releases/tag/v9.4.2>; <https://github.com/visgl/luma.gl/releases/tag/v10.0.0-alpha.11>.

[^versions-other]: Publisher registries: <https://registry.npmjs.org/regl>; <https://registry.npmjs.org/zrender>; <https://registry.npmjs.org/@antv/g>; <https://registry.npmjs.org/@antv/g-canvas>; <https://registry.npmjs.org/@antv/g-svg>; <https://registry.npmjs.org/@antv/g-webgl>; <https://registry.npmjs.org/@antv/g-webgpu>; <https://registry.npmjs.org/canvaskit-wasm>. ZRender release: <https://github.com/ecomfe/zrender/releases/tag/6.1.0>. regl commit history: <https://api.github.com/repos/regl-project/regl/commits?per_page=3>; npm source revision: <https://registry.npmjs.org/regl/2.1.1>.

[^p-guide]: PixiJS live renderer guide/status, retaining the stale Canvas “Coming-soon” entry: <https://pixijs.com/8.x/guides/components/renderers>. Unversioned route: <https://pixijs.com/guides/components/renderers/>.

[^p-backend]: PixiJS `8.22.0` backend selection and initialization: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/rendering/renderers/autoDetectRenderer.ts>.

[^p-canvas-history]: Official `8.16.0` release blog, **2026-02-04**, announcing experimental Canvas 2D, automatic fallback, explicit preference, supported core features, and incomplete parity: <https://pixijs.com/blog/8.16.0>.

[^p-launch]: Official v8 launch, **2024-03-05**, WebGPU/CPU-bottleneck caveat and workload-specific performance discussion: <https://pixijs.com/blog/pixi-v8-launches>.

[^p-graphics]: PixiJS Graphics/context reuse, lifecycle, caveats: <https://pixijs.com/8.x/guides/components/scene-objects/graphics>.

[^p-geometry]: PixiJS `8.22.0` adaptive subdivision: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/shared/buildCommands/buildAdaptiveBezier.ts>; triangulation: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/shared/utils/triangulateWithHoles.ts>; geometry batching and static smoothness default: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/shared/GraphicsContextSystem.ts>.

[^earcut]: Earcut upstream scope/correctness limitations: <https://github.com/mapbox/earcut>.

[^p-fill-issue]: Open upstream report, not a reproduced current-release result: <https://github.com/pixijs/pixijs/issues/11752>; comments/status: <https://api.github.com/repos/pixijs/pixijs/issues/11752/comments>.

[^p-fill-pr]: Merged SVG parser change and files, 2025-08-22: <https://github.com/pixijs/pixijs/pull/11604>; <https://api.github.com/repos/pixijs/pixijs/pulls/11604/files>.

[^p-picking]: PixiJS `8.22.0` Graphics containment: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/shared/GraphicsContext.ts>; polygon parity test: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/maths/shapes/Polygon.ts>.

[^p-performance]: PixiJS batching/order/Graphics advice: <https://pixijs.com/8.x/guides/concepts/performance-tips>.

[^p-aa]: PixiJS `8.22.0` view antialiasing default: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/rendering/renderers/shared/view/ViewSystem.ts>; WebGPU multisample allocation: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/rendering/renderers/gpu/renderTarget/GpuRenderTargetAdaptor.ts>.

[^p-text]: PixiJS text-system comparison: <https://pixijs.com/8.x/guides/components/scene-objects/text>.

[^p-events]: PixiJS federated events and hit areas: <https://pixijs.com/8.x/guides/components/events>.

[^p-releases]: PixiJS multi-renderer/resource fixes: <https://github.com/pixijs/pixijs/releases/tag/v8.21.0>; manual rendering/lifecycle guidance at the examined tag: <https://github.com/pixijs/pixijs/blob/v8.22.0/skills/pixijs-core-concepts/references/renderers.md>.

[^p-shared]: Open `8.22.0` shared-buffer WebGPU report: <https://github.com/pixijs/pixijs/issues/12349>.

[^p-canvas-source]: PixiJS `8.22.0` Canvas Graphics fill/stroke implementation: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/canvas/CanvasGraphicsAdaptor.ts>.

[^p-environment]: PixiJS official environment guidance: <https://pixijs.com/8.x/guides/concepts/environments>; tagged adapters: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/environment-browser/BrowserAdapter.ts>; <https://github.com/pixijs/pixijs/blob/v8.22.0/src/environment-webworker/WebWorkerAdapter.ts>.

[^p-ssr]: Historical SSR regression and maintainer-confirmed resolution: <https://github.com/pixijs/pixijs/issues/10815>; <https://api.github.com/repos/pixijs/pixijs/issues/10815/comments>.

[^p-extract]: PixiJS versioned raster extraction API: <https://pixijs.download/v8.22.0/docs/rendering.ExtractSystem.html>.

[^p-svg-export]: Official **2026-06-12** update announcing Graphics-to-SVG in `8.18.0`: <https://pixijs.com/blog/june-2026>; `8.22.0` exporter scope and texture omission: <https://github.com/pixijs/pixijs/blob/v8.22.0/src/scene/graphics/shared/svg/SVGExporter.ts>.

[^regl-api]: regl API at npm `2.1.1`'s registry `gitHead`: <https://github.com/regl-project/regl/blob/5689d9746a45cf2f8e3ce95a3edeb3d8376bd1ad/API.md>.

[^regl-webgl2]: Open WebGL2 investigation: <https://github.com/regl-project/regl/issues/378>; later unsupported-extension report and closure explanation: <https://github.com/regl-project/regl/issues/697>; <https://api.github.com/repos/regl-project/regl/issues/697/comments>.

[^headless-gl]: headless-gl upstream README and declared WebGL version: <https://github.com/stackgl/headless-gl>.

[^webgl]: Khronos WebGL2 API, editor's draft (not final conformance evidence): <https://registry.khronos.org/webgl/specs/latest/2.0/>; WebGL1 base API: <https://registry.khronos.org/webgl/specs/latest/1.0/>.

[^d-primitives]: deck.gl official APIs: <https://deck.gl/docs/api-reference/core/orthographic-view>; <https://deck.gl/docs/api-reference/core/orthographic-controller>; <https://deck.gl/docs/api-reference/layers/path-layer>; <https://deck.gl/docs/api-reference/layers/solid-polygon-layer>; <https://deck.gl/docs/api-reference/layers/text-layer>.

[^d-tessellation]: deck.gl `9.4.1` polygon triangulation: <https://github.com/visgl/deck.gl/blob/v9.4.1/modules/layers/src/solid-polygon-layer/polygon.ts>.

[^d-lifecycle]: Versioned layer lifecycle/attributes: <https://github.com/visgl/deck.gl/blob/v9.4.1/docs/developer-guide/custom-layers/layer-lifecycle.md>; <https://github.com/visgl/deck.gl/blob/v9.4.1/docs/developer-guide/custom-layers/attribute-management.md>.

[^d-state]: deck.gl `9.4.1` Deck defaults and flat-scene advice: <https://github.com/visgl/deck.gl/blob/v9.4.1/docs/api-reference/core/deck.md>; <https://github.com/visgl/deck.gl/blob/v9.4.1/docs/developer-guide/tips-and-tricks.md>.

[^d-webgpu]: Versioned support matrix and experimental qualification: <https://github.com/visgl/deck.gl/blob/v9.4.1/docs/developer-guide/webgpu.md>; live guide: <https://deck.gl/docs/developer-guide/webgpu>.

[^d-source]: deck.gl `9.4.1` canvas/event construction, async picking, and lifecycle: <https://github.com/visgl/deck.gl/blob/v9.4.1/modules/core/src/lib/deck.ts>.

[^d-release]: deck.gl `9.4.0` release headline: <https://github.com/visgl/deck.gl/releases/tag/v9.4.0>.

[^d-ssr]: Official SSR/client-only guidance: <https://deck.gl/docs/get-started/using-with-react#using-deckgl-with-ssr>.

[^l-core]: luma.gl stable `9.4.2` adapters/device selection: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/api-reference/core/luma.md>.

[^l-shaders]: luma.gl `9.4.2` portable-shader requirements: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/api-guide/shaders/writing-portable-shaders.md>.

[^l-canvas]: luma.gl `9.4.2` OffscreenCanvas/context contract: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/api-reference/core/canvas-context.md>.

[^l-picking]: luma.gl `9.4.2` picking ownership/readback: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/api-reference/engine/picking-manager.md>.

[^l-text]: luma.gl `9.4.2` text module scope and experimental internals: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/api-reference/text/README.md>.

[^l-multiple]: luma.gl `9.4.2` multi-canvas presentation limitations: <https://github.com/visgl/luma.gl/blob/v9.4.2/docs/developer-guide/multiple-canvases.md>.

[^l-package]: luma.gl `9.4.2` core exports/side-effects metadata: <https://github.com/visgl/luma.gl/blob/v9.4.2/modules/core/package.json>.

[^l-live]: Unversioned luma.gl page exposing newer adapter package paths: <https://luma.gl/docs/api-reference/core/luma>.

[^z-path]: ZRender `6.1.0` retained path and containment: <https://github.com/ecomfe/zrender/blob/6.1.0/src/graphic/Path.ts>; <https://github.com/ecomfe/zrender/blob/6.1.0/src/contain/path.ts>.

[^z-canvas]: ZRender `6.1.0` native drawing/text and batching eligibility: <https://github.com/ecomfe/zrender/blob/6.1.0/src/canvas/graphic.ts>.

[^z-export]: ZRender `6.1.0` SVG serialization/SSR: <https://github.com/ecomfe/zrender/blob/6.1.0/src/svg/Painter.ts>.

[^z-init]: ZRender `6.1.0` renderer registration, instance lifecycle, SSR event behavior: <https://github.com/ecomfe/zrender/blob/6.1.0/src/zrender.ts>.

[^z-platform]: ZRender `6.1.0` host guards and fallback text metrics: <https://github.com/ecomfe/zrender/blob/6.1.0/src/core/env.ts>; <https://github.com/ecomfe/zrender/blob/6.1.0/src/core/platform.ts>.

[^z-package]: ZRender `6.1.0` exports/license: <https://github.com/ecomfe/zrender/blob/6.1.0/package.json>.

[^g-renderers]: AntV G examined snapshot, caller-owned renderer choice: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/guide/diving-deeper/switch-renderer.en.md>; WebGL configuration: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/api/renderer/webgl.en.md>; FXAA option: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-webgl/src/index.ts>.

[^g-webgpu]: AntV G examined WebGPU guide, including stale browser text and shader compiler requirement: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/api/renderer/webgpu.en.md>; package implementation: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-webgpu/src/index.ts>.

[^g-canvas]: AntV G native fill-rule forwarding: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-canvas/src/plugins/canvas-renderer/shapes/styles/Default.ts>; curved-path selection: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-canvas/src/plugins/picker/Path.ts>; native hit-test call: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-canvas/src/plugins/picker/CanvasPickerPlugin.ts>.

[^g-fill]: AntV G subdivision/Earcut: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-plugin-device-renderer/src/drawcalls/InstancedPath.ts>; filled-geometry batch matching: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-plugin-device-renderer/src/drawcalls/InstancedFill.ts>; per-subpath drawcalls: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/packages/g-plugin-device-renderer/src/renderer/Path.ts>.

[^g-picking]: AntV G official GPU color-picking description: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/plugins/device-renderer.en.md>.

[^g-export]: AntV G SVG-only vector export/raster exporter distinction: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/guide/advanced-topics/image-exporter.en.md>.

[^g-host]: AntV G worker event forwarding and server adapters: <https://github.com/antvis/G/blob/89b360c95bbc367f96b876ef9c27424e4c565084/site/docs/api/canvas/offscreen-canvas-ssr.en.md>.

[^skia]: Skia official CanvasKit overview: <https://skia.org/docs/user/modules/canvaskit/>; upstream Node/WASM usage and Canvas2D-emulation limitations: <https://github.com/google/skia/blob/main/modules/canvaskit/npm_build/README.md>.

[^skia-types]: Upstream CanvasKit types (not proven identical to published `0.42.0`): <https://github.com/google/skia/blob/main/modules/canvaskit/npm_build/types/index.d.ts>.

[^skia-build]: Upstream backend build selection: <https://github.com/google/skia/blob/main/modules/canvaskit/compile.sh>; WebGL fallback implementation: <https://github.com/google/skia/blob/main/modules/canvaskit/webgl.js>; CPU surfaces/cleanup: <https://github.com/google/skia/blob/main/modules/canvaskit/cpu.js>.

[^gpu-status]: GPUWeb implementation-status matrix, edited 2026-10-02, checked 2026-11-10: `https://github.com/gpuweb/gpuweb/wiki/Implementation-Status`.

[^gpu-spec]: GPUWeb WebGPU editor's draft, initialization, secure contexts, and device loss: `https://gpuweb.github.io/gpuweb/`.

[^wgsl]: WGSL floating-point types, editor's draft: `https://gpuweb.github.io/gpuweb/wgsl/#floating-point-types`.

[^gl-practices]: Mozilla WebGL best practices, resource lifetime and blocking readback: `https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices`.

[^d3-path]: D3 path serialization: `https://d3js.org/d3-path`.

[^vello]: Linebender Vello source README, main-branch snapshot checked 2026-11-10: `https://github.com/linebender/vello/blob/main/README.md`.

[^pixi-lock]: Pixi lockfile consistency and execution flags: `https://pixi.prefix.dev/latest/workspace/lock_file/`.
