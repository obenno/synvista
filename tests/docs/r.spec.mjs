import { test, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { retained, version } from "../../docs/site/consumer.mjs";
import { guide } from "../../docs/site/paths.mjs";

test("R quick starts render standalone HTML and recover selection and export in a live session", async ({
  page,
}) => {
  test.setTimeout(90000);
  const cwd = mkdtempSync(join(tmpdir(), "synvista-docs-r-"));
  const lib = join(cwd, "library");
  const env = {
    ...process.env,
    R_LIBS_USER: [lib, process.env.R_LIBS_USER].filter(Boolean).join(delimiter),
  };
  const dist = `docs/site/dist${guide}`;
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  let app;
  try {
    mkdirSync(lib);
    const extractR = (file, marker) => {
      const md = readFileSync(join(dist, file), "utf8");
      const block = [...md.matchAll(/```r\n([\s\S]*?)\n```/g)]
        .map(([, code]) => code)
        .find((code) => code.includes(marker));
      expect(block, `${file} should embed inline R snippet containing ${marker}`).toBeTruthy();
      return block;
    };
    const standaloneSnippet = extractR("r.md", "saveWidget");
    const shinySnippet = extractR("shiny.md", "shinyApp(ui, server)");
    writeFileSync(join(cwd, "run-r.R"), `${standaloneSnippet}\n`);
    writeFileSync(join(cwd, "app.R"), `${shinySnippet}\n`);
    const source = process.env.SYNVISTA_DOCS_ARCHIVES
      ? retained(`synvista_${version}.tar.gz`)
      : resolve("r");
    execFileSync("R", ["CMD", "INSTALL", `--library=${lib}`, source], { env, cwd });
    const installed = execFileSync(
      "Rscript",
      ["--vanilla", "-e", 'cat(as.character(packageVersion("synvista", lib.loc="library")))'],
      { env, cwd, encoding: "utf8" },
    );
    if (process.env.SYNVISTA_DOCS_ARCHIVES) expect(installed).toBe(version);
    console.log(`Installed synvista ${installed} in disposable library`);
    execFileSync("Rscript", ["--vanilla", "run-r.R"], { env, cwd });
    await page.goto(pathToFileURL(join(cwd, "plot.html")).href);
    await expect(page.locator("canvas")).toHaveCount(1);
    app = spawn(
      "Rscript",
      ["--vanilla", "-e", 'shiny::runApp(".", launch.browser=FALSE, host="127.0.0.1")'],
      { env, cwd },
    );
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Shiny did not start")), 25000);
      app.on("error", reject);
      app.on("exit", () => {
        clearTimeout(timer);
        reject(Error("Shiny exited before startup"));
      });
      createInterface({ input: app.stderr }).on("line", (line) => {
        const match = line.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        } else console.log(line);
      });
    });
    await page.goto(url);
    await expect(page.locator("canvas")).toHaveCount(2);
    const blocks = page.locator("#macro select");
    await blocks.selectOption("syn-block-reverse");
    await page.getByRole("button", { name: "Try red" }).click();
    await expect(page.getByRole("alert")).toContainText("colors.forwardFill");
    await page.getByRole("button", { name: "Retry hex" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(blocks).toHaveValue("syn-block-reverse");
    await page.getByRole("button", { name: "Limit SVG" }).click();
    await expect(page.getByRole("alert")).toContainText("points");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save PNG" }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    if (app && app.exitCode === null && !app.signalCode) {
      const stopped = once(app, "exit");
      app.kill();
      await stopped;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
});
