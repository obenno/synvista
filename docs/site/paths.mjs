import assert from "node:assert/strict";

export const version = process.env.SYNVISTA_DOCS_VERSION ?? "0.1.0";
assert.match(version, /^\d+\.\d+\.\d+$/, "Expected SYNVISTA_DOCS_VERSION=x.y.z");
export const base = process.env.SYNVISTA_DOCS_BASE ?? "/synvista/";
assert.match(base, /^\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*$/, "Expected a path like /synvista/");
export const guide = `${base}v${version}/`;
