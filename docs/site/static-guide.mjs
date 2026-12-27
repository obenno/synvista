import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { NodeHtmlMarkdown } from "node-html-markdown";
import { parse } from "node-html-parser";
import { guide, title as siteTitle } from "./paths.mjs";
import { plates } from "./plates.mjs";

const LEGACY_ALIASES = new Set(["parallel.html", "circular.html", "density.html"]);

const LLMS_SECTIONS = [
  {
    heading: "Start here",
    files: ["index.html", "choose-a-plot.html", "inputs.html"],
  },
  {
    heading: "Live gallery",
    files: Object.keys(plates).map((key) => `${key}.html`),
  },
  {
    heading: "Quick starts",
    files: [
      "setup.html",
      "quick-starts.html",
      "r.html",
      "shiny.html",
      "typescript.html",
      "counts.html",
      "mcp.html",
    ],
  },
  {
    heading: "Guides",
    files: [
      "guide.html",
      "styling.html",
      "linking.html",
      "browser.html",
      "export.html",
      "troubleshooting.html",
    ],
  },
  {
    heading: "Reference",
    files: [
      "chart-options.html",
      "cli-reference.html",
      "mcp-reference.html",
      "schema-reference.html",
      "reference.html",
    ],
  },
];

function escapePipe(text) {
  return text.replace(/\|/g, "\\|");
}

function inlineNodeToMarkdown(node) {
  if (node.nodeType === 3) {
    return escapePipe(node.text.replace(/\s+/g, " "));
  }
  if (node.nodeType !== 1) return "";
  const tag = node.rawTagName?.toLowerCase();
  if (tag === "br") return " ";
  if (tag === "code") {
    const inner = node.textContent.replace(/\s+/g, " ").trim();
    const fence = inner.includes("`") ? "``" : "`";
    return `${fence}${escapePipe(inner)}${fence}`;
  }
  const inner = node.childNodes.map(inlineNodeToMarkdown).join("");
  if (tag === "a") {
    const href = (node.getAttribute("href") ?? "").replace(/%5F/gi, "_");
    return href ? `[${inner.trim()}](${href})` : inner;
  }
  if (tag === "strong" || tag === "b") return `**${inner.trim()}**`;
  if (tag === "em" || tag === "i") return `*${inner.trim()}*`;
  return inner;
}

function tableToMarkdown(table) {
  const rows = [];
  for (const tr of table.querySelectorAll("tr")) {
    const cells = tr
      .querySelectorAll("th, td")
      .map((cell) =>
        cell.childNodes.map(inlineNodeToMarkdown).join("").replace(/\s+/g, " ").trim(),
      );
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const normalize = (row) => {
    const padded = [...row];
    while (padded.length < width) padded.push("");
    return `| ${padded.join(" | ")} |`;
  };
  const sep = `| ${Array(width).fill("---").join(" | ")} |`;
  return [normalize(rows[0]), sep, ...rows.slice(1).map(normalize)].join("\n");
}

// Translate only the rendered article. MDX imports never reach this stage; real
// imports, chart settings and snippets inside code fences stay intact.
function markdown(article) {
  for (const element of article.querySelectorAll(
    ".sl-anchor-link, .pagination-links, .copy, nav, .sheet, script, [data-md-ignore]",
  ))
    element.remove();

  const snippets = [];
  for (const pre of article.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    const rawLang =
      pre.getAttribute("data-language") ?? code?.classNames.replace(/\blanguage-/, "").trim() ?? "";
    const language = rawLang === "plaintext" ? "text" : rawLang;
    const lines = code ? code.querySelectorAll(".ec-line .code") : [];
    const source = lines.length
      ? lines.map((line) => line.textContent.replace(/\r?\n$/, "")).join("\n")
      : (code ?? pre).textContent;
    const id = snippets.push(`\`\`\`${language}\n${source.trimEnd()}\n\`\`\``);
    (pre.closest(".expressive-code") ?? pre).replaceWith(`<p>SYNVISTA-CODE-${id}</p>`);
  }

  const tables = [];
  for (const table of article.querySelectorAll("table")) {
    const id = tables.push(tableToMarkdown(table));
    table.replaceWith(`<p>SYNVISTA-TABLE-${id}</p>`);
  }

  const translated = NodeHtmlMarkdown.translate(article.innerHTML, { useInlineLinks: false })
    // Clean spurious Markdown escapes outside code blocks and custom tables.
    .replace(/([A-Za-z0-9_])\\\.(?=\s|$|[,;)\]])/g, "$1.")
    .replace(/\\_/g, "_")
    .replace(/\\\+/g, "+")
    .replace(/\\\[/g, "[")
    .replace(/\\\]/g, "]")
    .replace(/(^|\s)\\-(?!\s)/gm, "$1-")
    // Restore readable underscores inside link fragment identifiers.
    .replace(/\(([^)\s]*#[^)\s]*)\)/g, (_, url) => `(${url.replace(/%5F/gi, "_")})`);

  return translated
    .replace(/SYNVISTA-TABLE-(\d+)/g, (_, id) => tables[id - 1])
    .replace(/SYNVISTA-CODE-(\d+)/g, (_, id) => snippets[id - 1]);
}

export function finishGuide({ dir }) {
  const entries = new Map();
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".html"))
    .sort();

  for (const file of files) {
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
    const title = doc.querySelector("h1").textContent.trim();
    const description = doc
      .querySelector('meta[name="description"]')
      .getAttribute("content")
      .trim();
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
    if (!LEGACY_ALIASES.has(file)) {
      entries.set(file, `- [${title}](${guide}${mirror}): ${description}`);
    }
  }

  const index = [
    `# ${siteTitle}`,
    "> Synteny visualization toolkit for TypeScript, Node, CLI, MCP, and R/Shiny. Visualize prepared MCscan or canonical 0.1.0 datasets across interactive browser views, headless SVG rendering, local stdio MCP tools, and R/Shiny widgets.",
  ];
  const listed = new Set();
  for (const { heading, files: sectionFiles } of LLMS_SECTIONS) {
    const lines = sectionFiles
      .filter((file) => entries.has(file))
      .map((file) => {
        listed.add(file);
        return entries.get(file);
      });
    if (lines.length) {
      index.push(`## ${heading}`, ...lines);
    }
  }
  const extra = [...entries.keys()].filter((file) => !listed.has(file)).sort();
  if (extra.length) {
    index.push("## Additional pages", ...extra.map((file) => entries.get(file)));
  }
  writeFileSync(new URL("llms.txt", dir), index.join("\n") + "\n");
}
