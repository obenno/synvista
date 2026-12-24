// The consumer check compares this index with installed runtime exports and the R namespace.
const sections = {
  core: {
    guide: "support",
    note: "Host-neutral ES2022. Pass canonical JSON to prepareDataset(input). Check ok before using value. Failures include diagnostics with code, path and message. Use the returned immutable handle for repeated queries. Use the same handle across linked charts.",
    entries: {
      schemaVersion: "Canonical data format: 0.1.0. Package versions are independent.",
      validateDataset: "Check unknown input against the canonical contract and report diagnostics.",
      prepareDataset:
        "Validate and take ownership of a snapshot with a fingerprint and query indexes.",
      summarizeDataset:
        "Read counts, sequence summaries, orientation and coverage totals from a prepared dataset.",
      listBlocks: "List supplied blocks in display order.",
      lookupFeature: "Resolve an exact annotationSetId and featureId. Display labels can repeat.",
      selectBlock:
        "Pass the handle and block ID for declared pairs, observations and endpoint relations.",
      selectRegions:
        "Pass the handle and both regions. Choose contained or overlap per side. Both endpoints must qualify.",
      reduceOneBestHit:
        "Request an explicit score definition and reduction policy. Keep the original handle for the full set.",
      layoutParallel: "Compute track and ribbon geometry on a shared bp scale.",
      layoutCircular: "Allocate arcs and construct chords. The default uses a shared scale.",
      layoutDensity: "Bin feature or paired-feature starts on a sequence.",
      layoutMicro:
        "Lay out regional feature glyphs and ribbons, deriving the subject range if omitted.",
      layoutDotplot: "Map anchor midpoints onto accumulated query and subject axes.",
      serializeParallelSvg: "Write tracks and ribbons as vector SVG.",
      serializeCircularSvg: "Write arcs and chord paths as vector SVG.",
      serializeDensitySvg: "Write bins and an optional brush as vector SVG.",
      serializeMicroSvg: "Write clipped features and ribbons as vector SVG.",
      serializeDotplotSvg:
        "Write vector points. Narrow the view on resource-limit before retrying.",
      DEFAULT_DOTPLOT_MAX_VECTOR_POINTS: "Default SVG cap: 25,000 visible points.",
      DEFAULT_DENSITY_SVG_COLORS: "Default bin, axis and brush colors for SVG.",
      DEFAULT_MICRO_SVG_COLORS: "Default feature and ribbon palette for SVG.",
      densityBpToX: "Project a genomic coordinate onto the density plot.",
      densityXToBp: "Convert a horizontal plot position back to bp.",
      pickDensityBin: "Find the bin at a plot position.",
      interpolateDensityHexColor: "Interpolate between density color stops.",
      pointOnCircle: "Convert polar geometry to a point.",
      circularChordWindingNumber: "Compute winding around a test point.",
      distanceToCircularChordBoundary: "Measure proximity to a chord edge.",
      hitTestCircularChord: "Test a point against one chord.",
      pickCircularChord: "Resolve the chord at a position among candidates.",
      decomposeCircularChord: "Separate crossing chord geometry into lobes.",
      escapeXml: "Escape text for XML output.",
      formatSvgNumber: "Format numeric geometry for SVG attributes.",
      svgElement:
        "Construct a validated SVG element. Invalid names and foreignObject are rejected.",
      svgText: "Construct a text element.",
      svgDocument: "Wrap vector content in an SVG document.",
      svgLayer: "Group SVG content into a layer.",
    },
  },
  browser: {
    guide: "reverse",
    note: "Await a factory with (host, {dataset, label, …}). Use a visible HTMLElement. Zero width suspends drawing. The default auto backend tries WebGL2 with Canvas 2D fallback. Choose canvas at creation to force it. Await chart.update({options}) and inspect ok. Failed updates retain committed state. Export with exportSvg() or await exportPng() before disposal. Selection and brush default to included. Dispose links first, then each chart before reusing its host.",
    entries: {
      createParallelChart:
        "Shared scale. Use selectBlock(id), clearSelection() and the selectionchange event.",
      createCircularChart:
        "Shared scale by default. Set arcAllocation to half-circle for equal roles with potentially different scales.",
      createDensityChart:
        "Defaults to feature-count, heatmap, automatic bins and no snapping. Read getBrushWindow() on brushchange.",
      createMicroChart:
        "Supply queryRegion. Independent scales and arrows are the defaults. Use centerOnFeature with a qualified feature ID.",
      createDotplotChart:
        "Uniform color by default. Use setViewport, getVisiblePairIds and resetZoom for reproducible bounds.",
      linkDensityMicro:
        "Connect density brushes to micro regions and focus back to a silent brush.",
      linkMacroDensityMicro:
        "Pass macro, density, micro and dataset. Select block or region mode. The initial brush covers the selected interval by default.",
      downloadBlob: "Download a Blob or SVG string with a filename and optional MIME type.",
      HEX_COLOR_PATTERN: "Accept #RGB and #RRGGBB. CSS color names fail with invalid-style.",
      DEFAULT_CHART_COLORS: "Parallel and circular palette, including #3b82f6 forward fill.",
      DEFAULT_MICRO_CHART_COLORS: "Microsynteny palette for features and links.",
      DEFAULT_DENSITY_COLORS: "Density palette for counts and brush.",
      DEFAULT_DOTPLOT_COLORS: "Point and axis colors, including orientation and score encodings.",
      SHINYSYN_CHART_COLORS: "Alternative macro palette with gray ribbons.",
      SHINYSYN_CHART_STYLE:
        "Spread the preset first. Spread its colors inside a custom colors object to preserve the other keys.",
    },
  },
  mcscan: {
    guide: "coordinates",
    note: "The host-neutral entry accepts text. Keep BED coordinates half-open. Retain raw observation tokens unless you supply a score definition. Correct duplicate feature IDs before converting.",
    entries: {
      parseBed: "Parse four to six BED columns into features.",
      parseAnchors: "Read seed or lifted anchors and source groups.",
      parseChromSizes: "Read full lengths from .chrom.sizes or .fai text.",
      convertMcscan:
        "Convert BED and anchor inputs to canonical data with provenance. Lifted groups match by shared pairs.",
      MCSCAN_CONVERTER_VERSION: "Converter identifier for reproducibility.",
      sha256Utf8: "Compute an input digest from UTF-8 text.",
    },
  },
  "mcscan/node": {
    guide: "coordinates",
    note: "Node file access only. Configure allowRoots, rejectSymlinks and maxBytes for your inputs. Fix invalid UTF-8 or choose an allowed file before retrying.",
    entries: {
      readUtf8File: "Read one bounded UTF-8 file.",
      loadBedFile: "Load and parse a BED file.",
      loadAnchorsFile: "Load and parse an anchor file.",
      loadChromSizesFile: "Load and parse sequence lengths.",
      loadMcscanFiles: "Read comparison inputs for conversion.",
    },
  },
  cli: {
    guide: "caption",
    note: "Run synvista convert, validate, summarize, blocks, lookup, select block, select regions, reduce or render. Use - for stdin. Render accepts parallel, circular, density, micro or dotplot. SVG goes to stdout unless --out writes a file and returns a receipt.",
    entries: {
      runCli:
        "Await runCli(argv, options) for the exit code. Supply arguments without the executable.",
      CLI_VERSION: "CLI version string.",
      EXIT_OK: "0: success.",
      EXIT_DOMAIN_ERROR: "1: inspect the failing data or option path.",
      EXIT_USAGE_OR_IO_ERROR: "2: check arguments and file access.",
    },
  },
  mcp: {
    guide: "caption",
    note: "synvista-mcp uses local stdio. Set --allow-root explicitly. Writes default to disabled. Tools: load_dataset, convert_mcscan, validate_dataset, summarize_dataset, list_blocks, lookup_feature, select_block, select_regions, reduce_one_best_hit, render_svg. Inspect isError before structuredContent. Reload a dataset after file changes or cache eviction.",
    entries: {
      createSynvistaMcpServer:
        "Create a local server handle from options. Close the session when finished.",
      formatCliHelp: "Format command-line help.",
      parseCliArgs: "Parse launch arguments and resource limits.",
      SERVER_NAME: "Protocol server name.",
      SERVER_VERSION: "Server version string.",
      DEFAULT_MAX_CACHE_ENTRIES: "16 prepared datasets.",
      MAX_CACHE_ENTRIES_LIMIT: "256 cache entries.",
      DEFAULT_MAX_INLINE_SVG_BYTES:
        "512 KiB. Filter before rendering or configure a permitted output directory.",
      DEFAULT_MAX_READ_BYTES: "128 MiB per input file.",
      DEFAULT_PAGINATION_LIMIT: "100 records per page.",
      MAX_PAGINATION_LIMIT: "1,000 records per page. Follow offset and truncated for the rest.",
    },
  },
  shiny: {
    guide: "reverse",
    note: "Browser bridge for standalone htmlwidgets and Shiny. Mount once per output. A render replaces links, while a proxy update preserves omitted links. Dispose the controller on removal. The R package includes the corresponding bundle.",
    entries: {
      createSynvistaBridge: "Create the Shiny event and proxy bridge.",
      createSynvistaWidget: "Create a controller for a container and widget options.",
      createLinkRegistry: "Coordinate linked widget IDs and their lifecycles.",
      DEFAULT_CHART_FACTORIES: "Map view names to the five browser factories.",
      SYNVISTA_COLUMNAR_FORMAT: "Wire identifier synvista-columnar/1.",
      SYNVISTA_PROXY_MESSAGE_TYPE: "Proxy channel synvista:proxy.",
      packSynvistaColumnar: "Encode rows as columns for transport.",
      unpackSynvistaPayload: "Recover canonical data from a supported payload.",
      prepareSynvistaPayload: "Unpack and prepare the widget dataset.",
    },
  },
  R: {
    guide: "reverse",
    note: "Use library(synvista) and open help by prefixing a name with ?. Named constructor arguments replace the corresponding options list entries. A same-view color update merges keys. Check the output ID with suffix _status for proxy errors. Standalone HTML has no session or proxy.",
    entries: {
      synvista_dataset: "Build from tables. Omit revision or pass NULL for automatic identity.",
      read_synvista_json: "Read a canonical JSON file by path.",
      synvista_parallel: "Create a parallel widget on a shared scale.",
      synvista_circular: "Create a circular widget with shared scale by default.",
      synvista_density: "Create a feature-count heatmap with a brush.",
      synvista_micro:
        "Create a regional widget. Specify queryRegion to override the first available query domain.",
      synvista_dotplot: "Create a genome-wide dotplot with uniform color by default.",
      synvistaOutput: "Reserve a Shiny output by ID and size.",
      renderSynvista: "Render a reactive widget expression.",
      synvistaProxy: "Address an output in a Shiny session.",
      synvista_select_block: "Select an eligible block by ID.",
      synvista_set_brush: "Set the density brush interval.",
      synvista_clear_brush: "Remove the density brush.",
      synvista_center_feature: "Center micro on a qualified feature.",
      synvista_set_viewport: "Apply dotplot bounds.",
      synvista_reset_zoom: "Restore zoom.",
      synvista_update: "Send a dataset or named options patch. Avoid a second options wrapper.",
      synvista_export: "Request a client-side SVG or PNG download.",
      synvista_link_density_micro: "Declare a brush and focus link between output IDs.",
      synvista_link_macro_density_micro: "Link macro selection to density and micro output IDs.",
    },
  },
};

const title = (name) => (name === "R" ? "R · synvista" : `@synvista/${name}`);
export const reference = `<p class="eyebrow">Reference &nbsp; / &nbsp; Package entries</p>
<h1>API index</h1><p class="intro">Choose a package or use your browser’s Find command for an export name. For complete TypeScript signatures, open the declarations in the installed ESM package. Start with the <a href="quick-starts.html">local examples</a>.</p>
<div class="reading"><aside><nav aria-label="Packages">${Object.keys(sections)
  .map((name) => `<a href="#${name}">${title(name)}</a>`)
  .join("")}</nav></aside><article>
${Object.entries(sections)
  .map(
    ([
      name,
      { guide, note, entries },
    ]) => `<section id="${name}"><h2>${title(name)}</h2><p>${note}</p><p><a href="guide.html#${guide}">See the field guide →</a></p>
${Object.entries(entries)
  .map(
    ([id, text]) =>
      `<div class="entry"><h3 data-api="${name}" id="${id}"><a href="#${id}">${id}</a></h3><p>${text}</p></div>`,
  )
  .join("")}</section>`,
  )
  .join("")}</article></div>`;
