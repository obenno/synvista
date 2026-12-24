import { gallery, views } from "./plates.mjs";
import { guide, quickStarts } from "./guide.mjs";
import { reference } from "./reference.mjs";
const home = `<div class="hero">
<div><p class="eyebrow">Research guide &nbsp; / &nbsp; Comparative genomics</p>
<h1>Visualize<br> <em>synteny.</em></h1>
<p class="intro">Plot results from MCscan or a compatible tool. See macrosynteny in parallel or circular layouts, inspect gene order with microsynteny, or draw a whole-genome dotplot with one dot per anchor pair.</p>
<div class="actions"><a class="button" href="guide.html">Start the field guide →</a>
<a href="gallery.html">Explore live examples</a></div></div>
<figure><img width="560" height="560" src="cover.svg" alt="Circular comparison: one red reverse twist, a forward blue chord and a dashed chord of unknown orientation."/>
<figcaption>Circular macrosynteny · synthetic mixed data r1 · shared bp scale</figcaption></figure>
</div><section class="routes"><h2>Plot your results</h2>
<a href="quick-starts.html#browser">TypeScript <span>Browser ↗</span></a>
<a href="quick-starts.html#r">R / Shiny <span>HTML &amp; app ↗</span></a>
<a href="quick-starts.html#cli">CLI <span>SVG pipeline ↗</span></a>
<a href="quick-starts.html#mcp">MCP <span>Local stdio ↗</span></a></section>
<p>Start with <a href="quick-starts.html#inputs">BED and anchor files</a> or prepared SynVista JSON. To explore a block in detail, <a href="guide.html#linking">link macrosynteny, anchor-pair density and microsynteny</a> in your application.</p>
<p class="scope">Research preview · Local packages only. Examples use synthetic data. Native desktop qualification and public distribution remain pending.</p>`;

export function render(version) {
  const pages = {
    "index.html": ["Overview", home],
    "quick-starts.html": ["Quick starts", quickStarts(version)],
    "guide.html": ["Field guide", guide],
    "gallery.html": ["Gallery", gallery()],
    "reference.html": ["API index", reference],
  };
  const nav = Object.entries(pages);
  pages["browser.html"] = [
    "TypeScript retry",
    `<h1>Recover a color update</h1>
  <p>Blue marks forward order. The outlined red twist marks reverse. The deliberate invalid fill leaves the selection intact.</p>
  <div class="sheet"><div class="plot" id="chart"></div>
  <p role="alert" id="error"></p><output id="result"></output><button id="retry">Retry with hex</button></div>
  <script type="module" src="browser.js"></script>`,
  ];
  for (const key of views)
    pages[`${key}.html`] = [`${key === "micro" ? "Microsynteny" : key} gallery`, gallery(key)];
  return Object.fromEntries(
    Object.entries(pages).map(([filename, [title, body]]) => [
      filename,
      `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · SynVista research guide · ${version}</title>
<link rel="stylesheet" href="style.css"><link rel="icon" type="image/svg+xml" href="mark.svg"></head>
<body><a class="skip" href="#main">Skip to content</a>
<header><div class="wrap mast"><a class="brand" href="./"><img alt="" src="mark.svg" width="40" height="40">SynVista</a>
<nav aria-label="Main">${nav.map(([url, [label]]) => `<a href="${url}" ${url === filename || (url === "gallery.html" && title.endsWith(" gallery")) ? 'aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
<span class="version">Preview ${version}</span></div></header>
<main class="wrap${title === "Gallery" || title.endsWith(" gallery") ? " gallery" : ""}" tabindex="-1" id="main">${body}</main>
<footer class="wrap"><span>SynVista · © 2026 obenno</span><a href="guide.html#caption">Cite SynVista</a><a href="license.txt">MIT license</a><a href="third-party.md">Dependency credits</a>
<a href="https://github.com/obenno/synvista">Source on GitHub ↗</a></footer></body></html>`,
    ]),
  );
}
