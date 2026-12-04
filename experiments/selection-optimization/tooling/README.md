# Revised qualification and runner tooling (outside frozen revision3)

This directory is intentionally distinct from `scripts/qualification/`.

`scripts/qualification/io.mjs` hashes every file under `src/`, `contract/`, `rust/`, `bench/`, `scripts/`, and `dist/` against `protocol/so08-qualified-revision3.json`. Modifying or adding files inside `scripts/qualification/` would break the frozen revision3 digest and invalidate verification of the historical SO09 matrix.

Instead, post-SO09 review fixes for future protocol revisions live here:

- `browser.mjs`: stops `launchAndPageMs` immediately after `page.goto(web.url)` (before hashing the browser executable), catches `response.body()` rejections inside the response handler so unhandled rejections cannot bypass `finally`, closes `browser`/`server`/`web` independently in `finally`, and resolves the default `playwrightModule` relative to the repository root rather than a hardcoded user path.
- `final-runner.mjs`: validates all `result.json`, `spec`/`specSha256`, runtime identity (`version`/`browserVersion`/`executableSha256`), and frozen trial `workloadIdentity`/checksum invariants via `verifyAttemptResult` / `completeAttempt` **before** writing `completed.json`, so a failed final verification leaves no `completed.json` and permits a clean `--resume` retry in a new sibling attempt directory.
- `freeze.mjs`: fixes `diffMeasuredFiles` / `buildAffectedFiles` to handle newly added measured files where no prior revision entry exists instead of throwing `ERR_INVALID_ARG_TYPE`.
