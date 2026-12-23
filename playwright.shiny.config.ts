import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/shiny-e2e",
  testMatch: "**/*.spec.ts",
  forbidOnly: true,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  outputDir: "test-results/shiny-e2e",
  use: { headless: true, trace: "retain-on-failure", acceptDownloads: true },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
