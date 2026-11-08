# SynVista engineering

- Read `docs/architecture.md` before designing data contracts, extracting ShinySyn behavior, or adding a package. Distinguish implemented scaffolding from proposed interfaces.
- Keep core operations host-neutral. Browser APIs belong in `packages/browser`; Shiny and MCP integrations belong in their own adapters when introduced.
- Derive schemas, runtime validation, and TypeScript types from one agreed contract. Decide coordinate and identifier semantics before implementing parsers.
- For extraction work, use the source map in `docs/architecture.md` and add behavior fixtures before changing semantics.
- Create feature branches from `dev`; target PRs at `dev`. Promote tested work from `dev` to `main`.
- Record substantive decisions, affected files, and validation in root `DEVELOPMENT.md` in the same change.
- Before completion, run the relevant scripts in root `package.json`; report actual checks and implementation limits. Add behavioral tests as real functionality is introduced.
