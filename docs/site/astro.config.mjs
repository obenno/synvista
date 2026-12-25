import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { guide } from "./paths.mjs";
import { finishGuide } from "./static-guide.mjs";

export default defineConfig({
  base: guide,
  publicDir: "./.astro/examples",
  outDir: `./dist${guide}`,
  build: { format: "file" },
  integrations: [
    starlight({
      title: "SynVista",
      favicon: "/mark.svg",
      credits: false,
      pagination: false,
      customCss: ["./src/style.css"],
      components: {
        Header: "./src/components/Header.astro",
        Hero: "./src/components/Cover.astro",
        SiteTitle: "./src/components/SiteTitle.astro",
        Footer: "./src/components/Footer.astro",
        SkipLink: "./src/components/SkipLink.astro",
      },
      sidebar: [
        { slug: "choose-a-plot", label: "Choose a plot" },
        { slug: "inputs", label: "Check your input" },
        {
          label: "Live gallery",
          items: [
            { slug: "parallel", label: "Parallel blocks" },
            { slug: "circular", label: "Circular comparison" },
            { slug: "density", label: "Anchor density" },
            { slug: "micro", label: "Gene neighborhoods" },
            { slug: "dotplot", label: "Whole-genome dots" },
          ],
        },
        {
          label: "Quick starts",
          items: [
            { slug: "setup", label: "Install Node packages" },
            { slug: "quick-starts", label: "CLI · render SVG" },
            { slug: "r", label: "R · standalone HTML" },
            { slug: "shiny", label: "Shiny · live app" },
            { slug: "typescript", label: "TypeScript · browser" },
            { slug: "counts", label: "Node · count pairs" },
            { slug: "mcp", label: "MCP · local summary" },
          ],
        },
        {
          label: "Work with plots",
          items: [
            { slug: "guide", label: "Read a synteny plot" },
            { slug: "linking", label: "Link charts (optional)" },
            { slug: "export", label: "Export and cite" },
            { slug: "troubleshooting", label: "Troubleshooting" },
          ],
        },
        { slug: "reference", label: "API index" },
      ],
    }),
    { name: "synvista:static-guide", hooks: { "astro:build:done": finishGuide } },
  ],
});
