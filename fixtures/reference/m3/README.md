# Extended M3 executed reference evidence and correction ledger

`fixtures/reference/m3/` records real executed ShinySyn (`0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`)
R and served-browser (`www/js/synteny.min.js`) behavior over self-authored redistributable inputs
across all four Milestone 3 views:

1. **Circular macro synteny (`plotMode = "circular"`)**: sequence arc angles, radial base-pair ticks,
   forward and reverse chord angles, and circular-vs-parallel `selected_macroRegion` click parity.
2. **Density binning and brush selection**: all four adaptive feature-count tiers (`<= 50`, `51..100`,
   `101..1000`, `> 1000`), initial brushed window, and native 1D brushed sub-interval slice.
3. **Microsynteny and feature centering**: query/subject interval bounds, feature coordinates and
   strands (including `.` unknown strand), anchor ribbons under `oneBestSubject` OFF/ON, and
   `center_microSynteny` five-bin window shift with `#FF5733` highlight.
4. **Dotplot (`plotDotView`)**: accumulated query/subject lengths, `<foreignObject><canvas>` markup,
   initial seed anchors, native 2D brush zoom domains, label recentering, and post-zoom
   `selected_anchors` R-vs-browser parity.

`correction-ledger.json` is the machine-readable Milestone 3 intentional-correction ledger binding
all seven agreed SynVista divergences to these executed observations and reviewed assertions.

## Verify offline

```sh
node tools/reference/check-recorded-m3.mjs
npm run fixtures:check
npm test
```

## Reproduce in locked Pixi

```sh
pixi run --locked python tools/reference/capture_m3.py capture --output /tmp/synvista-m3-run-1
pixi run --locked python tools/reference/capture_m3.py capture --output /tmp/synvista-m3-run-2
pixi run --locked python tools/reference/capture_m3.py compare /tmp/synvista-m3-run-1 /tmp/synvista-m3-run-2
pixi run --locked reference-test
```

Existing sealed T03 manifests (`fixtures/reference/compact/` and `fixtures/reference/full/`) remain
byte-unchanged.
