# Build the SynVista research guide

Use the versioned guide to visualize prepared MCscan results or compatible inputs. The field guide explains how to read a reverse block, why eight declared anchor pairs can yield seven contained pairs and how an application can link plots. The quick starts include downloadable files for TypeScript, CLI, local stdio MCP, standalone HTML and Shiny. The API index covers the six package entry points, the Node file loader and the R namespace.

## Build and preview

Use a checkout, a POSIX shell, Node 24 and npm 11. Use a populated npm cache or allow installation of third-party dependencies. Run from the repository root:

```sh
npm ci
npm ci --prefix docs/site
npm run docs:build
npm run docs:preview
```

Open [the local research guide](http://127.0.0.1:4178/synvista/) or [the plot gallery](http://127.0.0.1:4178/synvista/v0.1.0/gallery.html). Stop with Ctrl+C before testing. A static HTTP server is required for ES modules and JSON. The local preview binds to loopback.

The guide defaults to the release version in [package.json](../../package.json). The build checks all six workspace manifests and [r/DESCRIPTION](../../r/DESCRIPTION) against it. Use that version for the path, titles, install instructions, gallery citation and Markdown. The dataset schema has its own version. The rendered pages describe the release. Keep distribution status and approval steps in the [release runbook](../release.md). Until public installation is verified, use the source instructions or trusted local archives for testing.

The cover links straight to the live examples. **Read the docs** opens [Overview](http://127.0.0.1:4178/synvista/v0.1.0/choose-a-plot.html). The cover’s circular illustration uses `circular.json`. Each live module uses one [synthetic dataset](datasets.mjs). Enable JavaScript to explore the four examples:

1. [Macrosynteny](http://127.0.0.1:4178/synvista/v0.1.0/gallery.html): switch between Parallel and Circular on `parallel.json`. The selected block follows the layout. Each switch disposes of the previous chart.
2. [Microsynteny](http://127.0.0.1:4178/synvista/v0.1.0/micro.html): inspect the unmatched gene D and its neighbors independently.
3. [Linked plots](http://127.0.0.1:4178/synvista/v0.1.0/linked.html): `linkMacroDensityMicro` follows a block on `linked.json`. Parallel and Microsynteny keep their standalone heights. The 90 px density plot shows 48 bins in one 36 px band. Count all query genes by default or choose Anchor pairs for declared pairs within the block bounds. Brush the middle of the inversion to narrow microsynteny from 28 genes and 24 ribbons to 14 genes and 12 ribbons. Clear the brush to restore the block or clear the block to see the whole sequence.
4. [Dotplot](http://127.0.0.1:4178/synvista/v0.1.0/dotplot.html): inspect one dot per anchor pair across both chromosomes, including 25 reverse pairs out of 140.

Older `parallel.html` and `circular.html` bookmarks choose the starting layout. `density.html` opens Linked plots with the Gap block and Anchor pairs selected (257 pairs, peak 18, seven empty 100 kb bins). Keep the original JSON downloads and Markdown alternates available. Only canonical examples belong in the sidebar, search results and `llms.txt`.

The build creates and installs six local archives in a temporary external directory. The CLI renders the cover. Vite bundles the gallery and TypeScript retry example against the installed packages. The guide also uses two public demo datasets (`synthetic-mixed` and `reference-scores`) and [synthetic BED and anchor files](examples/). See [figure captions](../chart-options.md#writing-a-figure-caption) and the [approved demo figures](../verification/m5-figures/README.md). Keep legends outside the charts and exported graphics.

## Edit the guide

Edit [Markdown and MDX pages](src/content/docs/) and register new tasks or references in the [Starlight sidebar](astro.config.mjs). Keep the flat `.html` routes and existing fragment IDs. Dedicated reference pages cover [chart options](src/content/docs/chart-options.mdx), the [CLI](src/content/docs/cli-reference.mdx), the [MCP server](src/content/docs/mcp-reference.mdx), and [canonical 0.1.0 schema and input formats](src/content/docs/schema-reference.mdx) alongside the verified 109-export [API index](reference.mjs). Edit [plot settings and reading notes](plates.mjs) once per view. [Sample](src/components/Sample.astro) renders downloadable consumer files with Starlight Expressive Code. Set `SYNVISTA_DOCS_ORIGIN` (default `https://obenno.github.io`) if copy-paste AI agent prompts on `choose-a-plot.html` target a different host. Keep docs dependencies and their lockfile here, outside the npm workspaces.

The [example build](build-examples.mjs) stages public files under `.astro/examples/`. Astro generates the versioned site, including Starlight’s local Pagefind index and Prev/Next pagination. The [static output hook](static-guide.mjs) preserves the skip target and favicon, adds a clean Markdown alternate (preserving code fences and GFM tables) for each article, and emits a learning-graph-ordered `llms.txt`. Use the production build to check search with Ctrl+K. The theme selector follows the system by default. On phones, open the menu to change themes. Charts keep a light background for the published label colors.

## Check the built guide

Install the pinned Chromium engine. Use R and Rscript with the dependencies in [r/DESCRIPTION](../../r/DESCRIPTION) and jsonlite or use the isolated Pixi environment below. Finish Vitest and other packed builds before starting.

```sh
npm exec -- playwright install chromium
pixi run --manifest-path r/pixi.toml npm run test:docs
```

With the R tools on PATH run `npm run test:docs` directly. The [docs job](../../.github/workflows/ci.yml) runs that command on Ubuntu. Set `SYNVISTA_DOCS_SHOTS` to a directory outside the repository for screenshots. An offline run with a populated cache can also set `npm_config_offline=true`.

To replay a trusted local rehearsal, set `SYNVISTA_DOCS_ARCHIVES` to the absolute directory containing the six npm tarballs, R source archive and `SHA256SUMS`. The check verifies the seven archives against the supplied checksum list, installs those files and checks installed versions. Verify the list against the approved record independently before release. Leave `SYNVISTA_DOCS_VERSION` unset or match the release exactly.

For a routing test with fresh packs, omit `SYNVISTA_DOCS_ARCHIVES` and set `SYNVISTA_DOCS_VERSION` to a test value in `x.y.z` format. This changes the guide and its install targets while the examples still run against local packages. Discard this output after the test:

```sh
SYNVISTA_DOCS_BASE=/projects/research/synvista/ SYNVISTA_DOCS_VERSION=2.3.4 npm run test:docs
```

The [checks](../../tests/docs/) rebuild the guide, typecheck the browser example, convert the example BED and anchor files, execute the shell and stdio examples, reproduce the two support totals, and compare indexed names with installed JavaScript exports and R's NAMESPACE. Chromium at 390×844 and 1440×1000 checks the project base, favicon, links and fragments, visible charts and active renderers, keyboard controls, SVG and PNG downloads, teardown, standalone HTML and a real Shiny session using a disposable R library. Browser automation provides functional evidence only. Researcher sessions and native qualification remain separate.

## Project Pages handoff

The build replaces `docs/site/dist/`. Keep `dist/synvista/` intact for review. Its top-level index routes to `v0.1.0/` by default. To review a copy independently, serve the directory containing `synvista/` and open `/synvista/`. For a different mount, set `SYNVISTA_DOCS_BASE` to an absolute path with a trailing slash, such as `/lab/plots/`, for the build and tests. The generated asset and search paths include this prefix and the version. Generated output stays out of Git.

1. Before release, reconcile the guide with the exact approved candidate, archive digests and installation channels. Rebuild and rerun the checks. Confirm the npm pins and the `obenno` R-universe source separately under the [release gates](../release.md). Local checks do not establish public availability.
2. Record the commit, configured version, output file inventory and digests. Obtain explicit #77 approval for the exact artifact and deployment. This CI job has read access only and never deploys.
3. Once separately authorized, use the **contents** of `docs/site/dist/synvista/` as the Project Pages artifact root. Preserve approved older version directories if present. Pages supplies the `/synvista/` prefix. Serve `.js` modules with a JavaScript MIME type and retain dependency notices, SVG, JSON and sample files.
4. Confirm both the base and version URL, rerun gallery and download checks on the live site, and record public consumer evidence and URLs for #77. Obtain renewed approval for any change.
