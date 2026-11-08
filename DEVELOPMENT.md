# Development records

## 2026-11-08 — Repository initialization

### Scope

Initialize SynVista as a local TypeScript workspace for the planned extraction of ShinySyn visualization. Create package scaffolds for the host-neutral core and browser renderer, with build/type-check/format commands and an extraction roadmap.

### Decisions and rationale

- **npm workspaces:** use the installed package manager and a single lockfile for a small workspace. Package declarations and root scripts are the source of truth for build commands.
- **Two initial packages:** core and browser are already distinct runtime environments. Add parsing, Shiny, CLI, and MCP packages with their first implementations rather than empty package trees.
- **ESM and declarations:** compile source with explicit package exports and bundled `.d.ts` files. Ship source with the compiled files so declaration/source maps resolve when packed.
- **Strict TypeScript:** exclude ambient DOM/Node types from core, and opt the browser package into DOM libraries. Runtime validation will accompany the real data contract.
- **Bootstrap status:** entry modules are intentionally empty, versioned `0.0.0`, and marked private while the interface is being designed. Build success establishes packaging infrastructure, not visualization parity.
- **Source-of-truth seam:** biological data and derived layout remain separate. Coordinate, identifier, provenance, and best-hit semantics must be settled with fixtures before porting the existing R and JavaScript behavior.
- **Branch flow:** the initial scaffold seeds `main` and `dev`; subsequent feature work starts from `dev` and integrates there before release promotion.

### Files to check for future changes

- `package.json`, `package-lock.json`, and `tsconfig.base.json`: workspace tooling.
- `packages/*/package.json` and `packages/*/tsconfig.json`: package exports and runtime type environments.
- `docs/architecture.md`: proposed seams, source map, and implementation milestones.
- `docs/name-check.md`: registry observations and unresolved namespace ownership.
- `AGENTS.md`: contribution instructions; implementation history belongs here instead.

### Validation performed

- `npm install`: completed and produced the workspace lockfile; the install-time audit reported zero vulnerabilities.
- `npm run check`: formatting and type-checking passed for both workspaces.
- `npm run build`: both packages emitted ESM JavaScript, declarations, and maps.
- `npm run pack:check`: both dry-run package inventories contained the intended compiled files, source, README, manifest, and license.
- Node ESM imports of `@synvista/core` and `@synvista/browser`: succeeded through their package exports without setting up browser globals. These modules are scaffolds, so this check does not exercise rendering.
- Validation environment: Node.js `24.19.0`, npm `11.17.0`, TypeScript `7.0.2`, and Prettier `3.9.10`.

### Next milestone

Capture reference Shiny payloads, specify the canonical coordinate/identifier contract, and implement the core plus parallel macro-rendering vertical slice. Add behavior tests with that functionality.
