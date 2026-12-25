# SynVista name check

## Rehearsal update · 2026-12-24

The public npm registry returned HTTP 404 for all six proposed `@synvista` names (`core`, `browser`, `mcscan`, `shiny`, `cli`, `mcp`) and for `synvista`. The public scope search returned no results. Authentication could not be verified. The maintainer still needs to confirm scope control and package creation rights privately before freezing the candidate. Repeat the checks just before release; these results neither reserve the names nor resolve the public name overlaps below.

The intended R package is `synvista` from `r/` in `obenno/synvista`, targeting `https://obenno.r-universe.dev`. Confirm live registry control and check for an existing entry before registration. See the [release runbook](release.md).

## Initial checks

Checked on **2026-11-08** using public npm registry and GitHub API responses, plus first-party websites.

## Observations

| Check                                            | Observed result                                                                  |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| `https://registry.npmjs.org/synvista`            | HTTP 404, `{"error":"Not found"}`                                                |
| `https://registry.npmjs.org/@synvista%2fcore`    | HTTP 404, `{"error":"Not found"}`                                                |
| `https://registry.npmjs.org/@synvista%2fbrowser` | HTTP 404, `{"error":"Not found"}`                                                |
| GitHub repository search, `synvista in:name`     | Two public results: `jukezispilled/synvista` and `tgiammarella/synvista-academy` |
| `https://api.github.com/repos/obenno/synvista`   | HTTP 404; no public repository returned                                          |
| `https://www.synvista.com/company/`              | Existing SynVista energy-storage company                                         |

GitHub search endpoint: `https://api.github.com/search/repositories?q=synvista+in:name&per_page=30`.

The package endpoints had no public metadata at check time. That does not reserve names or establish ownership of the `@synvista` scope. GitHub 404 responses likewise do not rule out private repositories. Public use of the name already exists.

The existing repository's README identifies it as **SynvistaAI**, an AI developer-agent platform (`https://github.com/jukezispilled/synvista`). A further first-party search result also identifies **Synvista Group**, an AI-adoption consultancy (`https://synvistagroup.com/`). These are name overlaps, so SynVista should not be described as a unique or reserved public name.

## Local initialization

Use **SynVista** as the selected project name and `synvista` as the local directory. Use `@synvista/core` and `@synvista/browser` as local workspace identifiers. Confirm scope ownership and repeat registry checks when preparing the first publication. Remote repository creation and package publication are separate future operations.
