import { defineConfig } from "@playwright/test";
import { base } from "../../docs/site/paths.mjs";

const baseURL = `http://127.0.0.1:4178${base}`;
export default defineConfig({
  testDir: ".",
  forbidOnly: true,
  webServer: { command: "npm run docs:preview", url: baseURL },
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "wide", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "narrow", use: { viewport: { width: 390, height: 844 } } },
  ],
});
