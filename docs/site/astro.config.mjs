import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { guide, icon, title } from "./paths.mjs";
import { finishGuide } from "./static-guide.mjs";
import { plates } from "./plates.mjs";

export default defineConfig({
  base: guide,
  publicDir: "./.astro/examples",
  outDir: `./dist${guide}`,
  build: { format: "file" },
  integrations: [
    starlight({
      title,
      favicon: `/${icon}`,
      credits: false,
      pagination: true,
      customCss: ["./src/style.css"],
      expressiveCode: {
        themes: ["github-dark", "github-light"],
        useStarlightUiThemeColors: true,
        minSyntaxHighlightingColorContrast: 6,
      },
      components: {
        Header: "./src/components/Header.astro",
        Hero: "./src/components/Cover.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        Footer: "./src/components/Footer.astro",
        SkipLink: "./src/components/SkipLink.astro",
      },
      sidebar: [
        { slug: "choose-a-plot", label: "Overview" },
        { slug: "inputs", label: "Input files" },
        {
          label: "Live gallery",
          items: Object.entries(plates).map(([slug, { title }]) => ({ slug, label: title })),
        },
        {
          label: "Quick starts",
          items: [
            { slug: "setup", label: "Install SynVista" },
            { slug: "quick-starts", label: "CLI · SVG & HTML" },
            { slug: "r", label: "R · interactive & HTML" },
            { slug: "shiny", label: "Shiny · live app" },
            { slug: "typescript", label: "TypeScript · browser" },
            { slug: "counts", label: "Node · query datasets" },
            { slug: "mcp", label: "MCP · AI agents" },
          ],
        },
        {
          label: "Guides",
          items: [
            { slug: "guide", label: "Read a synteny plot" },
            { slug: "styling", label: "Customize plot styles" },
            { slug: "linking", label: "Link charts" },
            { slug: "browser", label: "Interactive error recovery" },
            { slug: "export", label: "Export and cite" },
            { slug: "troubleshooting", label: "Troubleshooting" },
          ],
        },
        {
          label: "Reference",
          items: [
            { slug: "chart-options", label: "Chart options & recovery" },
            { slug: "cli-reference", label: "CLI reference" },
            { slug: "mcp-reference", label: "MCP server reference" },
            { slug: "schema-reference", label: "Schema & input formats" },
            { slug: "reference", label: "API index" },
          ],
        },
      ],
    }),
    { name: "synvista:static-guide", hooks: { "astro:build:done": finishGuide } },
  ],
});
