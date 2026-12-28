# SynVista usage scenarios

SynVista visualizes prepared synteny comparisons across five core user workflows: R/Shiny apps and notebooks, AI agent conversations (via MCP or CLI), headless shell/HPC pipelines, web application embedding, and programmatic Node/ES2022 analysis. Every surface reads the same canonical `0.1.0` data contract so interactive plots, static SVGs, and numeric support queries agree on coordinates and counts.

## Workflow scope and handoffs

SynVista does not align sequences or call synteny blocks. Each analysis follows three stages:

1. **Upstream preparation (outside SynVista):** Generate gene/feature annotations (`.bed`), anchor groups (`.anchors`, optional `.lifted.anchors`), and optional chromosome lengths (`.chrom.sizes` or `.fai`) with MCscan/JCVI or another caller, or emit canonical `0.1.0` JSON directly.
2. **Interactive exploration, querying, and rendering (SynVista):** Validate inputs, inspect declared vs. contained anchor support, run opt-in one-best-hit reduction, and explore across parallel, circular, density, microsynteny, dotplot, or linked views.
3. **Downstream publication (outside SynVista):** Export editable pure-vector SVG (for Illustrator/Inkscape) or 2× raster PNG (for dense dotplots and slides) and accompany the figure with a separate caption (see [Chart options and figure captions](chart-options.md#writing-a-figure-caption)).

## SynVista workflow and install matrix

Pick the SynVista surface and one-time install command that matches your runtime environment and target artifact:

| Scenario                                    | Primary surface                                                                                                | One-time install                                                                                                                 | Typical output                                                                                                                                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. R / Shiny & Quarto / R Markdown**      | `r/` (`synvista` R package)                                                                                    | R-universe (`install.packages("synvista", ...)`) — **no npm needed**                                                             | Live Shiny apps (`synvistaProxy()`, client-side linking), Quarto/R Markdown widgets, or standalone HTML (`htmlwidgets::saveWidget()`)                                                                               |
| **2. AI agent — interactive plots**         | `@axonflux/synvista-mcp` (`show_plot`, `render_html`) or `@axonflux/synvista-cli` (`render ... --format html`) | `npm install -g @axonflux/synvista-mcp@0.2.0` or `npm install -g @axonflux/synvista-cli@0.2.0`                                   | Inline interactive chart in MCP-Apps hosts (`show_plot`, read-only via `ui://synvista/viewer.html`) or self-contained offline `.html` file (`render_html` / CLI `--format html`) for all 5 views + 3-panel `linked` |
| **3. AI agent — queries & static figures**  | `@axonflux/synvista-mcp` (13 tools) or `@axonflux/synvista-cli` (`render ... --format svg`)                    | `npm install -g @axonflux/synvista-mcp@0.2.0` or `npm install -g @axonflux/synvista-cli@0.2.0`                                   | Bounded JSON summaries/block/region selections and pure-vector `.svg` figures                                                                                                                                       |
| **4. Reproducible batch / HPC pipelines**   | `@axonflux/synvista-cli` (`synvista`)                                                                          | `npm install -g @axonflux/synvista-cli@0.2.0`                                                                                    | Composable `stdin` (`-`) pipelines with deterministic exit codes (`0`/`1`/`2`), SHA-256 receipts (`--out`), pure SVG, or offline single-file HTML                                                                   |
| **5. Web app & headless JS/TS integration** | `@axonflux/synvista-browser`, `@axonflux/synvista-core`, `@axonflux/synvista-mcscan`                           | `npm install --save-exact @axonflux/synvista-core@0.2.0 @axonflux/synvista-browser@0.2.0` (or `@axonflux/synvista-mcscan@0.2.0`) | Embedded WebGL2/Canvas 2D charts in TypeScript/Vite apps, standalone `<script>` via `@axonflux/synvista-browser/bundle`, or ES2022/Node parsing and queries                                                         |

_Note on `@axonflux/synvista-shiny`:_ R and Shiny users install only the `synvista` R package, which already bundles the compiled `@axonflux/synvista-shiny` JS runtime inside `r/inst/htmlwidgets/lib/synvista/`. `@axonflux/synvista-shiny` on npm is only for custom non-R `htmlwidgets` or JS bridge integrators.

## Choosing MCP vs. CLI vs. R in an AI agent conversation

When an AI coding agent operates SynVista on behalf of a researcher, select the runtime by host capability and session pattern:

- **Prefer MCP (`synvista-mcp`) for multi-turn analysis:** `synvista-mcp` caches prepared datasets in an LRU cache (`datasetRef`) with automatic disk-change invalidation, paginates large results (`limit`/`offset`) so 100k-pair comparisons never overflow context, enforces `--allow-root` and `--output-dir` sandboxing, renders interactive charts inline inside MCP-Apps hosts via `show_plot` (even in default read-only mode, with selection feedback back to the agent via `ui/update-model-context`) and writes portable offline `.html` files via `render_html` without dumping browser JS or raw datasets into LLM context.
- **Prefer CLI (`synvista`) for shell-only agents and pipelines:** Use `synvista` when the agent has shell access without an MCP host configured, or when generating reproducible shell/Nextflow/Snakemake scripts. Run `synvista render linked data.json --format html --out report.html` to produce a full 3-panel interactive report in one command.
- **Prefer R (`synvista`) inside RStudio, Quarto, or Shiny projects:** Use `synvista_dataset()`, `read_synvista_json()`, and `synvista_*()` widgets directly when the user is already authoring R analysis scripts, Quarto reports, or reactive Shiny dashboards.

## Standalone offline interactive HTML (`--format html` and `render_html`)

Both `synvista render <view> <file|-> --format html` and MCP `render_html` embed SynVista's standalone Shiny-free browser bundle (`@axonflux/synvista-browser/bundle`) and an XSS-safe JSON payload (`<script type="application/json">`) into a single HTML file:

- **Works anywhere offline:** Open directly over `file://`, download from a remote SSH/HPC cluster, email to collaborators, or open in an editor/agent webview with zero `node_modules`, zero CDN requests, and zero companion `_files/` directory.
- **Six interactive views:** Supports `parallel` (with interactive Parallel/Circular switcher), `circular`, `density`, `micro`, `dotplot`, and **`linked`** (synchronized Macrosynteny → Density heatmap with `Genes`/`Anchor pairs` toggle and brush → Microsynteny).
- **Built-in figure export:** Every generated HTML page includes client-side **Save SVG** and **Save PNG** buttons (2× offscreen Canvas 2D), leaving figure legends external for publication captions.
- **Zero browser deps in CLI/MCP installs:** `@axonflux/synvista-cli` and `@axonflux/synvista-mcp` carry the prebuilt browser runtime asset inside their tarballs at build time, so installing them does not add `pixi.js` or DOM libraries to your `node_modules` dependency tree.

### Standalone HTML CLI and MCP commands

Generate a 3-panel interactive linked report from MCscan files via the CLI:

```sh
synvista convert \
  --query-bed query.bed \
  --subject-bed subject.bed \
  --seed seed.anchors \
  | synvista render linked - --format html --out synteny-report.html
```

Configure `synvista-mcp` with an explicit output directory so an AI agent can call `render_html` safely:

```sh
synvista-mcp --allow-root /path/to/datasets --output-dir /path/to/reports
```

Inside a Jupyter/Python notebook, invoke the CLI and embed the resulting standalone HTML file with `IPython.display.IFrame("synteny-report.html", width="100%", height=820)`.

## Related documentation

- [Docs website overview and quick starts](site/README.md)
- [Architecture and module boundaries](architecture.md)
- [Chart options, error recovery, and figure captions](chart-options.md)
- [CLI subcommands and flags](../packages/cli/README.md)
- [MCP server tools and security model](../packages/mcp/README.md)
- [R package guide](../r/README.md)
