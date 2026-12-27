import assert from "node:assert/strict";
import workspace from "../../package.json" with { type: "json" };

// Match the release manifest used by scripts/rehearse.py, independent of schemaVersion.
export const release = workspace.version;
export const version = process.env.SYNVISTA_DOCS_VERSION ?? release;
assert.match(version, /^\d+\.\d+\.\d+$/, "Expected SYNVISTA_DOCS_VERSION=x.y.z");
export const title = `SynVista v${version}`;
export const base = process.env.SYNVISTA_DOCS_BASE ?? "/synvista/";
assert.match(base, /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/, "Expected a path like /synvista/");
export const origin = (process.env.SYNVISTA_DOCS_ORIGIN ?? "https://obenno.github.io").replace(
  /\/+$/,
  "",
);
export const guide = `${base}v${version}/`;
// Refresh cached tabs while retaining the standalone example's mark.svg download.
export const icon = "mark.svg?circular";
