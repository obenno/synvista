import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { NodeHtmlMarkdown } from "node-html-markdown";
import { parse } from "node-html-parser";
import { guide, title as siteTitle } from "./paths.mjs";
import { plates } from "./plates.mjs";

// Translate only the rendered article. MDX imports never reach this stage; real
// imports, chart settings and snippets inside code fences stay intact.
function markdown(article) {
  for (const element of article.querySelectorAll(
    ".sl-anchor-link, nav, .sheet, script, .sample summary, [data-md-ignore]",
  ))
    element.remove();
  const snippets = [];
  for (const pre of article.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    const language = pre.getAttribute("data-language") ?? code.classNames.replace("language-", "");
    const lines = code.querySelectorAll(".ec-line .code");
    const source = lines.length
      ? lines.map((line) => line.textContent).join("\n")
      : code.textContent;
    const id = snippets.push(`\`\`\`${language}\n${source.trimEnd()}\n\`\`\``);
    (pre.closest(".expressive-code") ?? pre).replaceWith(`<p>SYNVISTA-CODE-${id}</p>`);
  }
  return NodeHtmlMarkdown.translate(article.innerHTML, { useInlineLinks: false }).replace(
    /SYNVISTA-CODE-(\d+)/g,
    (_, id) => snippets[id - 1],
  );
}

export function finishGuide({ dir }) {
  const index = [
    `# ${siteTitle}`,
    "> Visualize prepared synteny results with interactive plots and synthetic examples.",
    "## Research guide",
  ];
  const modules = Object.keys(plates).map((key) => `${key}.html`);
  const rest = readdirSync(dir)
    .filter((file) => !modules.includes(file))
    .sort();
  for (const file of [...rest, ...modules]) {
    if (!file.endsWith(".html") || file === "starter.html") continue;
    const url = new URL(file, dir);
    const html = readFileSync(url, "utf8");
    // Starlight has a SkipLink override but no component slot on main itself.
    const page = html
      .replace("<main ", '<main id="main" tabindex="-1" ')
      .replace('rel="shortcut icon"', 'rel="icon"');
    if (file === "404.html") {
      writeFileSync(url, page);
      continue;
    }
    const doc = parse(page, { blockTextElements: { script: true, style: true, noscript: true } });
    const title = doc.querySelector("h1").textContent;
    const description = doc.querySelector('meta[name="description"]').getAttribute("content");
    const mirror = file.replace(/\.html$/, ".md");
    const alternate = `<link rel="alternate" type="text/markdown" href="${guide}${mirror}">`;
    writeFileSync(url, page.replace("</head>", `${alternate}</head>`));
    const article = doc.querySelector(".sl-markdown-content");
    // Starlight puts the splash hero outside the article. Keep one title and
    // one copy of its theme-specific figure in the Markdown alternate.
    const cover = doc.querySelector(".cover");
    if (cover) {
      cover.querySelector("h1").remove();
      article.insertAdjacentHTML("afterbegin", cover.outerHTML);
    }
    const body = markdown(article);
    writeFileSync(new URL(mirror, dir), `# ${title}\n\n${siteTitle}\n\n${body}\n`);
    if (file === modules[0]) index.push("## Live gallery");
    if (!["parallel.html", "circular.html", "density.html"].includes(file))
      index.push(`- [${title}](${guide}${mirror}): ${description}`);
  }
  writeFileSync(new URL("llms.txt", dir), index.join("\n") + "\n");
}
