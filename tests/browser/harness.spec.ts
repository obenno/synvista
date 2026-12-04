import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("harness smoke only: engine starts and executes page JavaScript", async ({
  page,
  browser,
}, testInfo) => {
  testInfo.annotations.push({
    type: "coverage",
    description:
      "Runner/engine startup only. No SynVista package, renderer, biological or native-browser acceptance.",
  });
  await page.setContent(await readFile(new URL("./harness.html", import.meta.url), "utf8"));

  await expect(page.getByRole("status")).toHaveText("Engine harness ready");
  console.log(`${testInfo.project.name}: ${browser.version()} (harness only)`);
});
