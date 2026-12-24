import { read } from "./consumer.mjs";

const escape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function sample(file, language) {
  const target = file === "index.html" ? "starter.html" : file;
  return `<details class="sample"><summary>View ${file}</summary><pre tabindex="0"><code class="language-${language}">${escape(read(`docs/site/examples/${file}`).trim())}</code></pre></details>
  <a download="${file}" href="${target}">Download ${file}</a>`;
}

export const guide = `<p class="eyebrow">Field guide &nbsp; / &nbsp; From input to figure</p>
<h1>Read a synteny plot</h1>
<p class="intro">Start with results from MCscan or a compatible tool. SynVista visualizes the supplied relationships. It does not align sequences or search for synteny. Use a browser with JavaScript to explore these synthetic examples.</p>
<div class="reading">
<aside><nav aria-label="Field guide"><a href="#coordinates">01 &nbsp; Read coordinates</a><a href="#reverse">02 &nbsp; Trace the twist</a><a href="#support">03 &nbsp; Check support</a><a href="#scores">04 &nbsp; Read scores</a><a href="#linking">05 &nbsp; Link views (optional)</a><a href="#caption">06 &nbsp; Export and cite</a></nav></aside>
<article>
<section id="coordinates"><h2>Read the coordinates</h2>
<p>To use your files, <a href="quick-starts.html#inputs">convert BED and anchors to SynVista JSON</a>. For a worked example, open the <a href="browser.html">browser quick start</a>. It draws three blocks from <a href="comparison.json" download>comparison.json</a>, a canonical 0.1.0 dataset with five anchor pairs. The <a href="quick-starts.html#cli">CLI pipeline</a> renders the same data as SVG.</p>
<p>The upper track shows the query assembly, syn-query. Read the subject, syn-subject, below it. A sequence ID belongs to an assembly. A feature ID belongs to an annotation set. Specify both parts when sharing a location, such as syn-query:QChr1 or syn-query-genes:qg3.</p>
<p>Coordinates start at zero and omit the end. The interval [560,1080) runs from base 560 through 1079 and spans 520 bp. Two intervals that just touch share no bases.</p>
<p>QChr1 has a supplied full length of 1,200 bp. Its features cover an observed extent of [100,1020). Including the declared block bounds extends the data extent to [80,1080). For QChr2 only the data extent [40,240) is available. Its 200 bp of track tell us nothing about the missing sequence length.</p>
<p>Keep the dataset ID <code>demo-synthetic-mixed</code> with revision <code>r1</code>. A selection belongs to that exact content. After any data change, assign a fresh revision. In R, omit the revision from a table-based dataset to derive it automatically. Canonical JSON keeps its own revision.</p></section>
<section id="reverse"><h2>Trace the twist</h2>
<ol><li>Open the <a href="parallel.html">parallel macrosynteny plot</a>. Each gallery plot uses its own synthetic dataset. This one uses <a href="parallel.json" download>parallel.json</a>.</li>
<li>Choose <strong>Select reverse</strong> or click the red twist. The outlined block, <code>inversion</code>, joins Q1 [4000000,8000000) to S1 [4800000,8800000). Its eight anchor pairs run in opposite order. Both intervals still use ascending bounds.</li>
<li>Move through the block list with the arrow keys. The blocks on either side preserve order. Block orientation describes the relationship between intervals. Strand describes a single gene.</li></ol>
<p>For an example with exchanged chromosome ends, inspect <a href="circular.html">circular macrosynteny</a>. To see every supplied pair individually, try the <a href="dotplot.html">whole-genome dotplot</a>. Each dot represents one anchor pair.</p></section>
<section id="support"><h2>Why eight pairs become seven</h2>
<p>Switch to <a href="reference-scores.json" download>reference-scores.json</a>, the public scores-overlap example from the demo. Its converter combines BED features and seed and lifted anchor observations. One query–subject pair can have several supporting observations.</p>
<table><caption>Same block, two questions</caption><thead><tr><th>Selection</th><th>Pairs</th><th>Observations</th></tr></thead><tbody>
<tr><th>Declared</th><td>8</td><td>11</td></tr><tr><th>Contained</th><td>7</td><td>10</td></tr></tbody></table>
<p><strong>Which pairs support this block?</strong> The declared list includes qTiny [40,41) and sTiny [80,81) as one pair with one observation.</p>
<p><strong>Which pairs lie inside both intervals?</strong> The query ends at 40 on fixture-query:Q1. The subject ends at 80 on fixture-subject:S1. Each tiny feature starts exactly where its interval ends. Neither fits inside [0,40) or [0,80), even under a positive-width overlap rule. No evidence disappeared.</p>
<p>A region keeps qualifying features without partners. Expand the intervals to [0,60) and [0,120) to include qUnmatched and sUnmatched. They add no pair. Conversely a pair inside both regions need not support the block. Check membership coverage: complete with zero means an explicitly empty list, partial may omit members and unavailable leaves the count unknown.</p>
<p>To reproduce the totals, follow the <a href="quick-starts.html#node">Node setup</a>. Put both downloads in that folder and run <code>node counts.mjs</code>.</p>${sample("counts.mjs", "js")}</section>
<section id="scores"><h2>Check score direction first</h2>
<p>These examples supply no numeric score definition. Leave every hit in place. A raw token or a missing score cannot establish rank. When a source defines a score, check its direction: higher may win for bit scores, lower for E-values. Resolve unspecified direction explicitly before ranking.</p>
<p>One-best-hit reduction is opt-in. Record the source, score definition, direction, missing-score policy and tie handling. Keep the original observations for comparison. Unknown orientation stays unknown.</p></section>
<section id="linking"><h2>Link plots in an application (optional)</h2>
<p>The gallery examples are independent. To follow one block down to individual genes in a browser application, create three charts with the same prepared dataset and connect them with <a href="reference.html#linkMacroDensityMicro"><code>linkMacroDensityMicro</code></a>.</p>
<ol><li>Select a macrosynteny block in a parallel or circular plot. Use block selection mode to follow its declared anchor pairs.</li>
<li>Inspect gene-pair density across the selected span. Set the density metric to <code>anchor-count</code> to count pairs by the start of the gene on the chosen side. The default, <code>feature-count</code>, also counts unmatched features.</li>
<li>Drag a rectangular brush across the density plot to choose a smaller interval. The microsynteny plot shows genes and their connections in the selected region.</li></ol>
<p>For separate illustrations, see <a href="density.html">anchor-pair density</a> and <a href="micro.html">microsynteny</a>.</p></section>
<section id="caption"><h2>Save the figure with a caption</h2>
<p>Return to <a href="parallel.html">Parallel</a>. Select reverse and choose <strong>Save SVG</strong> for editable vectors or <strong>Save PNG</strong> for a 2× raster. Check labels at the intended width. Resize the page and export again if they crowd. The chart keeps its labels. Add a separate caption and text alternative outside the export.</p>
<blockquote>SynVista, synthetic gallery-parallel r1. Top: parallel-query. Bottom: parallel-subject. Shared bp scale, full chromosome lengths. Blue shows forward order. The outlined red twist marks the inversion block (Q1 [4000000,8000000) to S1 [4800000,8800000), zero-based bp). No reduction.</blockquote>
<p>For density include metric, bin count, maximum and brush. For microsynteny include both regions, scale, zoom and focus. For dotplots list bounds on both axes and the color key, including missing scores. SVG stops above 25,000 visible points by default. Narrow the viewport or save PNG. Disclose truncation if you choose it. Headless exports support SVG only.</p>
<p><strong>Citation:</strong> credit obenno, <a href="https://github.com/obenno/synvista">SynVista</a> (2026). Give the exact software version or preview commit, dataset ID, revision, input sources and settings. Cite the original data creators separately. The software and teaching examples use the <a href="license.txt">MIT license</a>.</p></section>
</article></div>`;

export function quickStarts(version) {
  const workspace = JSON.parse(read("package.json"));
  const sdk = JSON.parse(read("packages/mcp/package.json")).dependencies[
    "@modelcontextprotocol/sdk"
  ];
  return `<p class="eyebrow">Quick starts &nbsp; / &nbsp; Local installation</p>
  <h1>Plot prepared synteny results</h1>
  <p class="intro">Visualize MCscan output or a compatible dataset with SynVista ${version}. These examples use local packages. Public npm and R-universe distribution (obenno.r-universe.dev) await approval.</p>
  <div class="reading"><aside><nav aria-label="Quick starts"><a href="#inputs">Choose input files</a><a href="#node">Install from source</a><a href="#browser">TypeScript in a browser</a><a href="#cli">CLI pipeline</a><a href="#mcp">Local stdio MCP</a><a href="#r">R and standalone HTML</a><a href="#shiny">Shiny app</a></nav></aside><article>
  <section id="inputs"><h2>Choose your input files</h2>
  <p>Use prepared SynVista JSON (schema 0.1.0) directly. To start with MCscan results, supply two tab-separated BED files (4–6 columns) and a seed <code>.anchors</code> file (three tab-separated columns, groups starting with <code>###</code>). Anchor IDs must match the BED feature IDs. Use zero-based, half-open BED intervals with <code>end &gt; start</code>.</p>
  <p>The <a href="#cli">CLI pipeline</a> and <a href="reference.html#convertMcscan"><code>convertMcscan</code></a> also accept lifted anchors and optional <code>.chrom.sizes</code> or <code>.fai</code> files for full sequence lengths. For other tools, export matching files or canonical JSON first. SynVista plots existing anchors and blocks.</p></section>
  <section id="node"><h2>Prepare a working directory</h2>
  <p>Use a POSIX shell, a <a href="https://github.com/obenno/synvista">SynVista checkout</a> matching this guide, Node 24, npm 11 and access to dependencies or a populated cache. No SynVista registry credentials are needed. For R only, skip to <a href="#r">R installation</a>.</p>
  <p>Run from the repository root. Install all six tarballs together in a fresh folder outside the workspace so local package dependencies resolve to the same build.</p>
  <pre tabindex="0"><code>npm ci
npm run build
work=$(mktemp -d)
npm pack --workspaces --pack-destination "$work"
cd "$work"
npm init -y
npm install ./*.tgz</code></pre>
  <p>Keep this shell open. Save <a href="comparison.json" download>comparison.json</a> and the files for your chosen task in this directory. The <a href="guide.html#coordinates">input guide</a> explains the expected three blocks and five pairs.</p></section>
  <section id="browser"><h2>Draw a chart in TypeScript</h2>
  <p>After <a href="#node">Node setup</a>, use a modern browser with JavaScript and Canvas 2D. Save <a href="mark.svg" download>mark.svg</a> and both files below. Keep the HTML filename <code>index.html</code>. Run these commands, then open the address printed by Vite.</p>
  <pre tabindex="0"><code>npm install -D vite@${workspace.devDependencies.vite} typescript@${workspace.devDependencies.typescript}
npm exec -- vite --host 127.0.0.1</code></pre>
  ${sample("index.html", "html")} ${sample("browser.ts", "ts")}
  <p><a href="browser.html">Try the running example</a>. The reverse block stays selected when <code>colors.forwardFill</code> rejects “red”. Choose <strong>Retry with hex</strong> to apply #2962aa to the forward ribbon. Put colors beside the dataset on creation and under <code>options</code> on update. Stop the server with Ctrl+C.</p></section>
  <section id="cli"><h2>Validate and render from the shell</h2>
  <p>After <a href="#node">Node setup</a>, download the synthetic <a href="query.bed" download>query.bed</a>, <a href="subject.bed" download>subject.bed</a> and <a href="seed.anchors" download>seed.anchors</a> files and the script below. Run <code>sh plot.sh</code> in that directory. The six existing anchor pairs form two groups. Check <code>blocks.json</code> and open <code>blocks.svg</code> to see one forward ribbon and one reverse twist.</p>
  ${sample("plot.sh", "sh").replace("<details ", "<details open ")}
  <p>To start from <a href="comparison.json" download>comparison.json</a> instead, save the next script next to that file. Run <code>sh pipeline.sh</code> in the same directory.</p>
  ${sample("pipeline.sh", "sh").replace("<details ", "<details open ")}
  <p>Expect a successful validation, three blocks, then a receipt with the digest of <code>figure.svg</code>. Open the file to see the outlined reverse block. A zero-width feature produces a domain error (exit 1). Fix the reported end so it exceeds the start and assign a new revision. For a missing file (exit 2), check the working directory and filename.</p></section>
  <section id="mcp"><h2>Ask a local stdio MCP server</h2>
  <p>After <a href="#node">Node setup</a>, save the client below. Use a directory containing only approved files. The client starts a local child process, requests a summary, then closes it.</p>
  <pre tabindex="0"><code>npm install @modelcontextprotocol/sdk@${sdk}
node client.mjs</code></pre>${sample("client.mjs", "js")}
  <p>Expect <code>3 blocks</code>. For <code>path-not-allowed</code>, use the actual comparison file inside the permitted directory. A symlink pointing outside still fails. Writes default to off. Keep stdout free for the protocol.</p></section>
  <section id="r"><h2>Save standalone HTML from R</h2>
  <p>Use R ≥4.1 with digest, htmltools, htmlwidgets ≥1.6, shiny ≥1.7 and jsonlite, a writable library and a JavaScript-enabled browser. Run <code>R CMD INSTALL r</code> from the matching checkout. In a fresh directory save <a href="comparison.json" download>comparison.json</a> and the script below. Run <code>Rscript standalone.R</code>.</p>
  ${sample("standalone.R", "r")}<p>Open <code>plot.html</code>. Expect three ribbons and an interactive block list. If the chart is blank after moving the file, copy the generated <code>plot_files</code> directory alongside it. This widget works without a running R session.</p></section>
  <section id="shiny"><h2>Retry a Shiny update</h2>
  <p>Complete <a href="#r">R installation</a>. Save the app next to the comparison JSON. In that folder run <code>Rscript -e 'shiny::runApp(".")'</code> and open the printed local address.</p>
  ${sample("app.R", "r")}<p>Select syn-block-reverse. Press <strong>Try red</strong>. The error names the invalid fill. Press <strong>Retry hex</strong> and confirm the selection survives. The proxy returns immediately, so read <code>input$macro_status</code> for the result.</p>
  <p><strong>Limit SVG</strong> sets a one-point cap on five pairs. Expect a points error. <strong>Save PNG</strong> downloads all visible points and clears the alert. Stop with Ctrl+C.</p></section></article></div>`;
}
