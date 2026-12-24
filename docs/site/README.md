# SynVista research guide preview

Run the versioned guide locally to follow a reverse block through five views. The field guide explains why eight declared anchor pairs can yield seven contained pairs. The quick starts include downloadable inputs and code for TypeScript, CLI, local stdio MCP, standalone HTML and Shiny. The API index covers the six package entry points, the Node file loader and the R namespace.

## Build and preview

Use a checkout, a POSIX shell, Node 24 and npm 11. Use a populated npm cache or allow installation of third-party dependencies. Run from the repository root:

```sh
npm ci
SYNVISTA_DOCS_VERSION=0.1.0 npm run docs:build
npm run docs:preview
```

Open [the local research guide](http://127.0.0.1:4178/synvista/) or [the linked gallery](http://127.0.0.1:4178/synvista/v0.1.0/gallery.html). Stop with Ctrl+C before testing. A static HTTP server is required for ES modules and JSON. The local preview binds to loopback. The version setting accepts `x.y.z`, defaults to `0.1.0` and labels the guide independently of package and schema versions.

The build creates and installs six local archives in a temporary external directory. The CLI renders the cover. Vite bundles the gallery and TypeScript retry example against the installed packages. Only two public demo datasets are selected: `synthetic-mixed` and `reference-scores`. See [figure captions](../chart-options.md#writing-a-figure-caption) and the [approved gallery](../verification/m5-figures/README.md). Keep legends outside the charts and exported graphics.

## Check the built guide

Install the pinned Chromium engine. Use R and Rscript with the dependencies in [r/DESCRIPTION](../../r/DESCRIPTION) and jsonlite or use the isolated Pixi environment below. Finish Vitest and other packed builds before starting.

```sh
npm exec -- playwright install chromium
pixi run --manifest-path r/pixi.toml npm run test:docs
```

With the R tools on PATH run `npm run test:docs` directly. The [docs job](../../.github/workflows/ci.yml) runs that command on Ubuntu. Set `SYNVISTA_DOCS_SHOTS` to a directory outside the repository for screenshots. An offline run with a populated cache can also set `npm_config_offline=true`.

To replay a trusted local rehearsal, set `SYNVISTA_DOCS_ARCHIVES` to the absolute directory containing the six npm tarballs, R source archive and `SHA256SUMS`. Use the matching `SYNVISTA_DOCS_VERSION`. The check verifies the seven archives against the supplied checksum list, installs those files and checks installed versions. Verify the list against the approved record independently before release.

The [checks](../../tests/docs/) rebuild the guide, typecheck the browser example, execute the shell and stdio examples, reproduce the two support totals, and compare indexed names with installed JavaScript exports and R's NAMESPACE. Chromium at 390×844 and 1440×1000 checks the project base, links and fragments, chart interactions, SVG and PNG downloads, teardown, standalone HTML and a real Shiny session using a disposable R library. Browser automation provides functional evidence only. Researcher sessions and native qualification remain separate.

## Project Pages handoff

The build replaces `docs/site/dist/synvista/`. Keep this directory intact for review. Its top-level index routes to `v0.1.0/` by default. Links and assets are relative. To review a copy independently, serve the directory containing `synvista/` and open `/synvista/`. Generated output stays out of Git.

1. Before release, reconcile the guide with the exact approved candidate, archive digests and installation channels. Rebuild and rerun the checks. The preview makes no public availability claim. Future R distribution uses the `obenno` R-universe only.
2. Record the commit, configured version, output file inventory and digests. Obtain explicit #77 approval for the exact artifact and deployment. This CI job has read access only and never deploys.
3. Once separately authorized, use the **contents** of `docs/site/dist/synvista/` as the Project Pages artifact root. Preserve approved older version directories if present. Pages supplies the `/synvista/` prefix. Serve `.js` modules with a JavaScript MIME type and retain dependency notices, SVG, JSON and sample files.
4. Confirm both the base and version URL, rerun gallery and download checks on the live site, and record public consumer evidence and URLs for #77. Obtain renewed approval for any change.
