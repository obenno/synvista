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

## 2026-11-09 — Alpha objective and contract interview

### Scope

Review the extraction roadmap through a staged design interview before publishing the next milestone's specification and execution tickets. Work starts from `dev` on `docs/alpha-specification`; the interview remains in progress.

### Confirmed decisions and rationale

- **Primary objective:** a reusable, host-neutral synteny library governs trade-offs. Browser, Shiny, and agent interfaces consume shared biological semantics and operations.
- **Compatibility:** intentional corrections to legacy behavior are permitted when explicitly justified and covered by fixtures. Historical implementation behavior is evidence, not an unconditional acceptance standard.
- **Planning depth:** fully specify the next deliverable; describe later milestones through objectives and dependencies. Specifications and execution tickets belong in GitHub Issues.
- **First outcome:** an internally usable alpha for a TypeScript developer supplying a validated dataset, rendering a parallel macro view, and selecting a block through either the chart or core-backed programmatic operations.
- **Delivery evidence:** reproducible fixtures, behavioral tests, a runnable browser demo, and independent packed-package consumers. Verify two independent charts, updates and selection, disposal, input immutability, and document supported environments and limitations.
- **Biological responsibility:** upstream tools discover synteny. SynVista imports, validates, selects, summarizes, and displays supplied relationships; any derivation of displayable blocks requires explicit rules and preserved provenance.
- **Alpha input:** canonical datasets, accompanied by reproducible reference-fixture conversion. A production MCscan importer is separate follow-up work after the contract is proven.
- **Comparison scope:** one pairwise comparison per dataset, including self-comparisons. Query and subject are roles, not genome assembly identities.
- **Selection scope:** one selected block at a time, with chart/API selection, explicit clearing, keyboard access, visible focus, and accessible labels. Detailed result and update semantics remain open.
- **Reference fidelity:** biological geometry and selection semantics govern acceptance. Visual redesign is permitted; reference screenshots are supporting evidence.
- **Dataset contents:** include chromosomes, genes/features, anchor pairs, explicit blocks, and provenance. Preserve seed/lifted distinctions and source membership; fixture conversion supplies blocks under documented derivation rules.
- **Filtering:** all valid supplied blocks are eligible for rendering. ShinySyn's 30-gene-per-side cutoff belongs to an explicit reference-conversion option rather than implicit core behavior.
- **Reference evidence:** alpha completion requires captured R-produced payloads from execution of the pinned ShinySyn reference. Use Pixi to manage the installation environment; source reconstructions alone do not establish parity.
- **Rendering research prerequisite:** the user prefers Canvas or WebGL for performance and requests deep research into alternatives before implementation. SVG is not the agreed browser backend. Backend choice and performance targets remain open; the subsequently confirmed core/browser boundary is recorded below.

### Domain records and remaining decisions

`GLOSSARY.md` records agreed domain vocabulary. Later entries below capture confirmed coordinate/identifier rules and rendering criteria; block and anchor contracts, selection results, exact fixture coverage, and detailed execution dependencies remain under discussion. No executable biological contract or published tickets are implied by this record.

### Rendering research scope

Investigate native Canvas 2D, WebGL/WebGPU toolkits, and hybrid rendering against parallel macro ribbons and later dot/micro workloads. Separate primary-source capability evidence, local workload observations, and unmeasured performance hypotheses. Backend selection remains a user decision after workload, platform, correctness, accessibility, and performance acceptance criteria are agreed.

`docs/architecture.md` now records the open backend decision and the confirmed Pixi-managed reference capture requirement. Pixi environment management and the PixiJS rendering library are unrelated choices.

Local read-only checks confirmed Pixi `0.77.1` is available. The R capture environment has not been provisioned. Reference-file counts and a reconstruction of the 30-gene filter inform the workload investigation, but neither is an actual R payload capture or a rendering benchmark.

### Validation performed

- Confirmed a clean worktree before creating the documentation branch from `dev`.
- `npm run check`: formatting and both workspace type-checks passed after adding the initial glossary and interview record. This validates documentation formatting and the existing scaffolds, not the proposed alpha behavior.

### Files to check for future changes

- `GLOSSARY.md`: agreed domain vocabulary only.
- `docs/architecture.md`: extraction roadmap and reference-source map.
- `DEVELOPMENT.md`: confirmed interview decisions and implementation context.

## 2026-11-10 — Rendering evidence and agreed evaluation constraints

### Scope and decisions

Complete the requested primary-source rendering study and continue the alpha-specification interview. `docs/research/rendering-backends.md` records toolkit capabilities, source contradictions, reference workload observations, an initial shortlist, and a proposed benchmark protocol. No rendering backend has been selected or implemented.

The user confirmed Q15–Q18:

- **Core boundary:** core produces backend-neutral geometry and biological selections. Browser adapters own Canvas/GPU resources, visual picking, labels, and interaction. Backend changes must not change biological results.
- **Environment target:** desktop Chrome, Firefox, and Safari on their supported operating systems, including Linux Chrome/Firefox, without experimental GPU flags. Evaluate integrated graphics and graceful degradation; exact browser/OS versions remain to be specified.
- **Study scale:** real reference scenes plus 100, 1,000, and 10,000 visible macro ribbons at DPR 1/2 with two simultaneous charts. Separately investigate 100,000/1,000,000 dot points for future views. These are experiments, not promised release capacity.
- **Hybrid interface:** Canvas/GPU graphics can use HTML controls, labels/tooltips, and a synchronized accessible block list. Pointer, keyboard, and programmatic selection share one semantic result.

### Research implications and remaining decisions

Native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL are the approved benchmark candidates, not selected production dependencies. Inverted-ribbon filling/picking and translucent ordering are admission checks. Platform-specific WebGPU availability prevents assuming a WebGPU-only backend will meet the agreed desktop target. Source review cannot establish a performance winner.

The user subsequently confirmed Q19–Q22:

- **Candidate gate:** compare native Canvas 2D, ZRender/Canvas, and PixiJS/WebGL; measure WebGPU separately where available without flags. Choose the simplest candidate satisfying correctness, accessibility, support, and performance requirements. Custom GPU work requires a demonstrated need.
- **Initial acceptance workload:** 1,000 visible ribbons per chart, two simultaneous charts, DPR 2, on a recorded integrated-GPU machine. Targets are p95 hover feedback at most 50 ms, selection feedback at most 100 ms, and first usable display at most 1 second from validated input. The precise measurement protocol remains to be specified; these are unverified acceptance targets, not measured capabilities. The 10,000-ribbon case is a stress experiment rather than guaranteed capacity.
- **Navigation scope:** alpha includes fit-to-container and resizing. Research measures pan/zoom to inform later navigation work; alpha does not require that interaction.
- **GPU fallback:** if a GPU backend is selected, provide tested Canvas fallback on GPU initialization failure, preserve geometry and selection semantics, expose the active backend, and document reduced performance. Runtime context-loss recovery requires a separate explicit acceptance case.

Exact test environments, timing protocol, runtime-loss recovery details, and the biological contracts remain open. Reference capture still requires a Pixi-managed R environment; no installation or capture has occurred. `docs/architecture.md` points to the evidence note and preserves the implementation/proposal distinction.

### Files to check for future changes

- `docs/research/rendering-backends.md`: dated evidence, toolkit qualifications, benchmark protocol, and proposed ticket dependencies.
- `docs/architecture.md`: accepted boundaries and open rendering choice.
- `DEVELOPMENT.md`: approved scope and implementation status.

### Validation performed

- Confirmed reference input counts and source-derived filter counts with read-only Python inspection; the filter reconstruction is not an R payload capture.
- Confirmed float32 coordinate collapse with a local Node arithmetic check; this is not a GPU rendering test.
- Verified Pixi availability and read-only CLI help. The installed version is `0.77.1`.
- `npm run check`: formatting and both workspace type-checks passed after research consolidation.
- `git diff --check`: passed. All 70 research source-note references resolve to definitions.
- Validation covers documentation and existing scaffolds. No rendering benchmark, R capture, dependency installation, or production implementation was performed.

## 2026-11-10 — Canonical coordinates and identity decisions

### Confirmed scope and rationale

The user approved Q23–Q27, including the explicit refinement that overlapping features remain valid:

- **Coordinates:** canonical intervals are zero-based and half-open, with length `end - start`. Bounds must be nonnegative safe integers. Annotation-feature and block spans must have positive length; alpha rejects zero-width sites. This is an explicit domain restriction rather than a claim that all BED records require positive width.
- **Feature meaning:** canonical records are annotation features with explicit kinds such as gene, transcript, or unknown. Preserve the supplied identity and one contiguous span; gene/transcript hierarchies and exon structures are later work.
- **Identity scopes:** sequence identifiers are unique within an assembly. Feature identifiers are unique within an annotation set tied to an assembly. Query and subject reference an assembly and annotation set; a self-comparison can use different annotation sets. Display names are not identity.
- **Length versus extent:** full sequence length is optional and distinct from the observed feature extent. Use supplied full lengths when available; explicitly identify observed-extent views otherwise. Reject coordinates exceeding known full lengths.
- **Strict canonical validation:** return structured diagnostics for invalid datasets, identifying record, field, and reason. Duplicate IDs within a namespace and unresolved references are errors. Core neither silently repairs nor discards records. Valid unmatched features remain present without fabricated partners.
- **Overlaps:** overlapping annotation features, including same-strand overlaps, are valid. Overlap does not imply duplicate identity.

### Source-of-truth boundaries

`GLOSSARY.md` captures biological vocabulary without implementation details. ADR 0001 records the half-open/legacy-compatibility trade-off and alpha positive-span restriction; ADR 0002 records separate assembly/annotation/role identities. `docs/architecture.md` distinguishes these confirmed semantics from remaining anchor, block, selection, and ordering questions. Runtime schemas, parsers, and operations remain unimplemented.

### Affected files and validation

- `GLOSSARY.md`, `docs/adr/0001-canonical-half-open-intervals.md`, and `docs/adr/0002-assembly-annotation-and-role-identities.md`: approved vocabulary and durable contract decisions.
- `docs/architecture.md`, `DEVELOPMENT.md`: confirmed scope, remaining questions, and rationale.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. These checks cover documentation and the existing scaffolds; no biological operations have been implemented or tested.

## 2026-11-10 — Block, orientation, and region semantics

### Confirmed decisions

The user approved Q28–Q32:

- **Block boundaries:** each canonical block connects one contiguous query interval and one contiguous subject interval, each on one reference sequence. Both intervals retain ascending genomic bounds. Explicit conversion splits multi-sequence source groups into separate blocks and retains original group provenance.
- **Orientation:** block orientation supports forward, reverse, and unknown, independently of feature strand. Preserve supplied orientation or document its derivation rule; insufficient evidence remains unknown. The renderer must distinguish and label unknown orientation rather than silently presenting it as forward. Feature strand may also be unknown.
- **Sequence order:** each role supplies its order, defaulting to its sequence-list order. Layout and updates preserve it; sorting is explicit. A self-comparison can use different query/subject orders.
- **Region membership:** default to fully contained annotation features; expose positive-width overlap as an explicit option. Do not clip or modify feature coordinates. Half-open intervals merely touching a boundary do not overlap, and region membership is separate from declared block membership.
- **Empty input:** structurally valid empty collections are accepted, with empty summaries and a rendered empty state. Unknown length with no observed feature extent stays unavailable rather than becoming a fabricated span.

### Rationale and remaining boundaries

These rules distinguish biological coordinates, correspondence orientation, display order, and selection policy. `GLOSSARY.md` records the agreed terms; `docs/architecture.md` records the alpha semantics. Subsequent decisions on identifiers, selection boundaries, scale, and updates are recorded below; anchor evidence, scores, detailed membership constraints, and remaining lifecycle behavior are still under discussion.

### Affected files and validation

- `GLOSSARY.md`, `docs/architecture.md`, and `DEVELOPMENT.md`: agreed terms, behavior, and interview record.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. No implementation is introduced.

## 2026-11-10 — Dataset identity and selection boundaries

### Confirmed decisions

The user approved Q33–Q37:

- **Identity and revisions:** datasets have explicit identities and revisions. Block IDs are unique within a dataset and survive reordering/filtering independently of array position. Conversion documents ID generation and retains source identifiers separately. Selection references identify the dataset revision they describe.
- **Selection boundaries:** block selection returns the supplied block and declared anchor membership. Region selection gathers features and anchors by bounds under the agreed containment/overlap policy. Geometric proximity alone cannot assign block membership. Legacy Shiny behavior can explicitly call region selection.
- **Scale:** parallel query/subject rows use one shared base-pair scale. Equal spans have equal widths; a shorter total displayed sequence occupies less width instead of being independently stretched.
- **Atomic updates:** validate proposed data/options before replacing state. Invalid updates return structured diagnostics and leave the current valid chart and selection intact, including geometry and indices.
- **Schema version:** a dataset declares its schema version separately from its revision and the package version. Unsupported schema versions are errors; migrations require explicit conversion.

### Reference evidence informing the next decisions

The read-only anchor audit at ShinySyn `0d48d7b9778084a5c3ec5488926e4b49c33c7e8b` found 22,673 pairs present in both seed and lifted files; 705 have different scores between those observations. Two seed pairs are absent from lifted output. Each file is internally pair-unique in the supplied sample, but collapsing both files to one score/source flag would lose evidence. Subsequent pinned JCVI inspection documents upstream mechanisms in `docs/research/anchor-provenance.md`; the sample's generating version, exact score provenance, and causes of its differences remain unverified.

The audit also found 41 source-block-23 lifted anchors inside block 22's region selection. This supports the agreed distinction between declared block membership and regional matches. These are source/data observations, not captured R execution results. Capture must include representative differing scores, seed-only pairs, cross-block regional matches, ties, and unresolved-reference cases.

### Source-of-truth boundaries and validation

- `GLOSSARY.md`: dataset, revision, and selection terminology.
- `docs/adr/0003-declared-block-membership-and-region-selection.md`: the compatibility trade-off and adapter consequence.
- `docs/architecture.md`, `DEVELOPMENT.md`: confirmed contracts and remaining decisions.
- `npm run check`: formatting and both workspace type-checks passed. `git diff --check`: passed. Schemas, operations, adapters, and tickets remain unimplemented/unpublished.

## 2026-11-10 — Upstream anchor provenance findings

### Scope and evidence

`docs/research/anchor-provenance.md` preserves the local anchor audit and pinned JCVI source evidence. Upstream filtering can remove complete groups while output uses separator-only headers; source-group ordinals therefore cannot be assumed to identify corresponding blocks across files. A historical upstream input/output fixture demonstrates the shift. Source inspection also establishes score replacement and recruited-pair tagging at the inspected pin, not the historical sample's generation provenance.

### Contract consequence and remaining decisions

Capture/conversion planning must account for shifted group ordinals and source-specific observations. The user subsequently approved the anchor-pair/observation distinction in Q38–Q42 and verified cross-file mapping in Q43–Q47, recorded below. Concrete conversion rules remain open; upstream inspection does not establish the historical sample's generating version.

### Validation

Primary-source inspection only; no R or JCVI execution, package installation, or production changes. The initial format check found table alignment in the new note; Prettier corrected it. Final formatting, workspace type-checks, and diff checks validate documentation and existing scaffolds only.

## 2026-11-10 — Anchor evidence and selection continuity

### Confirmed decisions

The user approved Q38–Q42:

- **Pair versus observation:** one ordered query/subject feature pair represents the shared relationship. Separate source observations preserve source, raw score, tags, and source-group membership when available. Multiple observations may support the same pair, including differing scores; one score or a mutually exclusive seed/lifted flag cannot substitute for those observations.
- **All matches in alpha:** preserve all matching anchor pairs, alternatives, and ties. Defer one-best-hit reduction until its score-source, missing-score, and tie policies are explicit. Reference fixtures still capture historical ShinySyn one-best behavior.
- **Selection continuity:** after a valid update, retain the selected block if dataset identity and block ID remain present and eligible, refreshing results to the new revision. Clear with an explicit reason when the block disappears, becomes filtered out, or the dataset identity changes. Invalid updates preserve previous state.
- **Paint and hit order:** supplied block order controls painting; the last-drawn matching ribbon wins a pointer hit. Highlighting does not alter hit priority. The accessible list preserves access to occluded blocks.
- **Scores:** preserve raw source values. Interpret numerically only under an explicit documented score definition. Keep alignment/evidence scores separate from derived block metrics; do not compare unrelated values or guess suffix meanings.

### Records and remaining work

`GLOSSARY.md` defines anchor pairs and observations. ADR 0004 preserves the evidence-loss trade-off; `docs/architecture.md` records the confirmed semantics. Subsequent confirmation of observation identity, mapping requirements, membership cardinality, and compact events is recorded below; membership/span constraints and remaining lifecycle behavior still require agreement.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. No parser, runtime schema, renderer, or selection operation is introduced; execution tickets remain unpublished pending shared-understanding confirmation.

## 2026-11-10 — Membership-boundary evidence

The targeted source audit found 406 lifted pairs across 98 of 140 groups outside seed-derived block bounds on at least one side. Every endpoint resolves and stays on the expected reference sequence. `docs/research/anchor-provenance.md` records counts, a concrete boundary-crossing example, and the verified sample-specific group correspondence.

This rules out silently assuming that all source members fit seed-derived display spans. The user subsequently approved independent bounds and out-of-span support in Q48, recorded below. The provenance/membership policies in Q43–Q47 were also approved.

The audit was read-only Python over pinned reference files; no R execution occurred. Documentation checks cover the updated evidence note and development record only.

## 2026-11-10 — Provenance, membership, and selection-event contracts

### Confirmed decisions

The user approved Q43–Q47:

- **Cross-file mapping:** identify source groups within their own artifacts. A verified mapping to canonical blocks records its basis; matching group numbers across files is insufficient. Ambiguous groups retain their provenance without invented canonical membership, accompanied by a diagnostic.
- **Membership cardinality:** anchor pairs can belong to zero, one, or multiple blocks through explicit membership records citing supporting observations. Membership is declared and traceable; anchors need not belong to a block and overlapping blocks can share them.
- **Uniqueness:** canonical anchor pairs are unique by ordered, fully qualified endpoints; observations have separate identities. Repeated source rows can become distinguishable observations of the same pair. Reject duplicate canonical pair records; conversion consolidates explicitly without overwriting evidence.
- **Compact selection events:** chart events identify dataset, revision, selected block or cleared state, and change reason. Core resolves the complete block, intervals, orientation, declared pairs, and supporting observations. Hover/highlighting must not repeatedly copy large biological records.
- **Provenance completeness:** support file-derived, manual, and synthetic origins. Reference fixtures require input hashes, source revision, conversion options, and capture-environment details. Unknown producer versions and assembly accessions remain unknown rather than fabricated.

### Records and remaining work

`GLOSSARY.md` adds source artifacts, source groups, provenance, and the agreed membership cardinality. `docs/architecture.md` captures the contracts; subsequent decisions on out-of-span support, unavailable evidence, revision immutability, event behavior, and GPU loss are recorded below. Extent edge cases and remaining API details are still under discussion.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. No executable schema or operation is introduced; tickets remain unpublished pending the final shared-understanding confirmation.

## 2026-11-10 — Evidence coverage, immutable revisions, and recovery

### Confirmed decisions

The user approved Q48–Q52:

- **Independent bounds and support:** explicitly associated anchors may lie outside declared block bounds when their endpoints reference the block's respective sequences. Preserve bounds and membership; report endpoints as contained, overlapping, or outside. Neither silent block expansion nor member removal is permitted.
- **Membership coverage:** supplied blocks remain valid when underlying anchors are unavailable, provided spans, references, and provenance are valid. Declare membership coverage as complete, partial, or unavailable so an empty list is not mistaken for complete evidence of no members.
- **Immutable revisions:** changed canonical content requires a new dataset revision. Resizing, styling, hovering, and selection do not change the revision. A reused revision identifier cannot silently substitute different biological content.
- **Committed events:** emit one selection event per committed change, clear, or refresh to a new dataset revision. Re-selecting the current block and clearing an empty selection are no-ops. Invalid requests return diagnostics and preserve the current selection.
- **Runtime GPU loss:** switch to Canvas on context/device loss while preserving dataset and selection, reporting the backend transition, releasing failed resources, and suppressing stale rendering/picking results. If Canvas fails too, expose a rendering error and retain semantic selection controls.

### Affected records and rationale

`GLOSSARY.md` defines membership coverage and immutable revisions. ADR 0005 explains why source membership cannot imply containment and why unavailable evidence is explicit. `docs/architecture.md` and both research notes now distinguish confirmed behavior from remaining conversion/measurement work. Extent behavior for blocks without annotation features needs resolution before layout is fully specified.

### Validation

`npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. Runtime behavior, benchmark execution, reference capture, and ticket publication remain pending.

## 2026-11-10 — Extents and alpha API boundary finalized

### Confirmed decisions

The user approved Q53–Q57:

- **Data extent:** refine the feature-only fallback from Q26. Prefer known full sequence lengths; otherwise derive an explicitly labeled data extent covering supplied features and declared block intervals for the comparison role. Keep the feature-only observed extent separate; neither derived extent represents full sequence length. This permits block-only datasets with unavailable feature evidence to render honestly.
- **Region results:** return separate query features, subject features, matching anchor pairs, and their observations. Both endpoints must satisfy their respective region rules. Preserve unmatched selected features without fabricated partners, carry dataset/revision references, and order results deterministically.
- **Disposal:** disposal is idempotent and permanently ends the instance. Release listeners, observers, scheduled work, and rendering resources; ignore late results. Repeated disposal succeeds harmlessly; subsequent mutations return a disposed-instance diagnostic.
- **Export boundary:** downloadable PNG/SVG export is later work. Alpha verifies validation, layout, rendering, selection, updates, and recovery, preserving reusable geometry and using screenshots as test evidence without adding a production export API.
- **Drafting delegation:** the agent may choose reversible API names, file organization, diagnostic codes, and test mechanics within agreed constraints. Make these choices explicit in draft specifications/tickets; substantive trade-offs or conflicts still require user decisions.

### Consequences and next deliverable

`GLOSSARY.md` distinguishes feature-only observed extent from role-specific data extent. `docs/architecture.md` records the confirmed alpha boundaries. The next deliverable is a consolidated, reviewable set of GitHub issue bodies and an acyclic execution dependency graph, staged locally before final shared-understanding confirmation. Publishing tickets and implementing functionality remain subsequent actions.

### Validation

Documentation checks are recorded with the consolidated drafts below. No runtime schema, capture environment, browser benchmark, or product implementation has been added.

## 2026-11-10 — Consolidated alpha specification and execution drafts

### Scope and source of truth

Completed local publication drafts under `docs/planning/alpha/`: one objective A0, four specifications S1–S4, fourteen execution tasks T00–T13, and a machine-readable issue/dependency manifest. These drafts await the user's final shared-understanding confirmation. GitHub Issues will become the operational specification/task source after publication; local bodies then become a frozen publication snapshot, with issue numbers and relationships recorded in the manifest.

The approved biological/lifecycle decisions remain Q1–Q57. Concrete field/API names, schema mechanics, conversion algorithms, test organization and measurement choices are delegated draft details presented for confirmation. No backend is selected by this plan.

### Draft decisions and rationale

- **Contract seam:** one Zod structural definition derives TypeScript/JSON Schema; semantic cross-record validation remains explicit. Owned immutable snapshots, portable fingerprints and a per-chart revision registry enforce the no-silent-revision-replacement rule without a global dataset store. Feature kind remains an open nonempty designation rather than being restricted to the three interview examples.
- **Evidence seam:** actual pinned R/served-browser capture precedes parity claims. Fixture conversion uses qualified endpoint identity, source-row observations, explicit sequence partitioning and uniquely supported cross-file group mapping. Ambiguity conservatively marks sequence-compatible evidence accounts partial; bad references fail conversion. Source group ordinal equality never supplies membership evidence.
- **Rendering seam:** core owns shared-scale path geometry; browser owns visual picking/resources and the committed per-instance selection. Native semantic controls remain usable through graphics failure. Precommit resource failures can abort an update; postcommit failures preserve the now-observed snapshot while recovering or reporting a rendering error.
- **Event/lifecycle seam:** exact ordering, stale-generation suppression, no-op events, reentrant mutation diagnostics, disposal and revision refresh are specified. The spike exercises these seams minimally; the completed production API repeats their acceptance checks.
- **Evaluation seam:** all three agreed candidates receive identical geometry, controls and workload. Draft measurements require presentation evidence with calibrated uncertainty, explicit repetitions/p95, and the actual integrated-GPU baseline. Native Chrome/Firefox on Linux/Windows/macOS plus Safari on macOS form the proposed functional matrix; final exact versions are frozen before measurement. Engine automation is complementary evidence.
- **Delivery seam:** actual tarballs are installed into clean external Node/TypeScript/browser consumers; workspace import success or dry-run packing cannot prove independent usability. Future commands are marked planned until their owning tasks introduce them.
- **Workflow seam:** remote branches/issues were still empty in read-only checks. T00 records maintainer-authorized remote bootstrap and reviewed planning integration. Task blockers form an acyclic graph; specification closure is evidence tracking, not an artificial prerequisite to starting implementation. T09 owns backend acceptance; T13 owns actual-environment alpha sign-off.

### Review and evidence

A fresh-reader review of S1–S3 correctly reconstructed identity, block-only input, observation mapping, host boundaries and lifecycle behavior. It identified two blocking ambiguities: precommit versus postcommit rendering failure, and coverage propagation from unassignable groups. Both are now explicit; block-result ordering is also specified. A second fresh-reader review found the 19-issue plan coherent, with no blocking contradiction, dependency cycle, missing major acceptance owner, or material scope expansion. Subsequent precision edits clarify filtered mapping references, deterministic key serialization, and per-modality benchmark sample counts.

Checked primary documentation for Zod inference/JSON Schema conversion, portable SHA-256 imports, Pixi locked environments and Playwright's branded-browser limitations. These verify tool capability, not SynVista runtime behavior. No dependency installation, R execution, benchmark, product code, commit, push, PR or GitHub issue write occurred in this drafting work.

### Validation

- `npm run check`: passed Prettier and both workspace TypeScript checks.
- `git diff --check`: passed for tracked changes; a separate planning-file scan checked trailing whitespace in untracked drafts too.
- Manifest validation: all 19 issue titles/bodies, 14 task identities, labels, parent/spec references and acceptance ownership agree. All 20 execution dependency edges are acyclic and match the README's Mermaid graph.
- Planning Markdown scan: all 20 documents have known issue keys, balanced code fences, no placeholder sections and no trailing spaces.
- Two fresh-reader reviews completed; identified contract ambiguities were corrected as recorded above. Required empirical work remains in the execution tasks, not in these documentation/scaffold checks.

### Files to check for future changes

- `docs/planning/alpha/README.md`, `objective.md`, `manifest.json`: scope, approval/publication status, issue inventory and execution graph.
- `docs/planning/alpha/spec-*.md`, `tickets/`: contracts, concrete acceptance criteria and responsibilities.
- `docs/architecture.md`, `GLOSSARY.md`, ADRs and research notes: durable semantics and evidence boundaries; update these when an accepted issue decision changes them.

## 2026-11-10 — Approved alpha plan publication

The user confirmed the consolidated objective, four specifications, fourteen execution tasks and dependency plan for publication to `obenno/synvista`. This approves the specified implementation/test mechanics as well as the previously confirmed interview decisions. Backend selection and empirical acceptance remain evidence-gated tasks.

### Published inventory and boundaries

Created objective A0 as #1, specifications S1–S4 as #2–#5, and execution tasks T00–T13 as #6–#19. Each created number was recorded before proceeding. Applied existing readiness labels to execution tasks: eleven `ready-for-agent`, three `ready-for-human`; objective/specification issues carry no readiness label. All 18 children are native sub-issues of #1, and all 20 blocking edges are native issue dependencies. Generated footers resolve keys to actual issues; #1 includes the complete index and dependency graph.

GitHub Issues are now the operational source of truth. Local objective/specification/ticket bodies remain the frozen approved publication snapshot; GitHub adds an approval header and relationship footer. `manifest.json` records publication/verification status and issue numbers. Updated the planning index, architecture and research-note planning status accordingly.

### Validation and remaining execution

Re-read the full remote inventory and each issue's native blocking dependencies. Verified 19 unique open issues, exact titles/bodies/labels, 18 sub-issues and 20 dependency edges against the manifest; no fallback relationship text was needed. `npm run check` passed formatting and both workspace type-checks; `git diff --check` passed. Local validation also confirmed unique published issue mappings, task labels, body headers/blockers, acyclic dependencies matching the Mermaid graph, and clean planning-file whitespace.

Remote branch bootstrap remains T00 (#6) and requires its own authorization. No commits, branch pushes, PRs, environment installation, R capture, benchmark or product implementation were performed during publication. T00 is the first actionable execution task; T01/T02 remain blocked by it.

## 2026-11-10 — Authorized repository bootstrap (T00 / #6)

The maintainer explicitly authorized publishing the existing scaffold history as remote `main` and `dev`, opening and independently reviewing the approved planning PR against `dev`, and merging that PR after validation. The maintainer separately excluded `chore/agent-skills-setup`; it remains unmerged. Inspection confirmed that `docs/alpha-specification` descends directly from scaffold commit `5a0c87b`, not from the agent-configuration branch.

Published `main` and `dev` at `5a0c87b` without rewriting history. Read-only remote verification confirmed both branches and `main` as the default/release branch. The planning PR is limited to the approved documentation snapshot and this execution record; it does not complete any biological or rendering acceptance gate. T01/T02 remain blocked until the planning review and integration are recorded in #6.

Validation before planning review: `npm run check`, `npm run build`, and `git diff --check dev...HEAD` passed. No CI workflow exists yet; T01 owns meaningful automated checks. Separate standards/spec reviews and the integrated commit/PR will be recorded on #6. GitHub Issues remain the live specification and dependency source; publication bodies under `docs/planning/alpha/` remain frozen.

## 2026-11-10 — T00 planning review checkpoint correction

### Scope and rationale

Addressed the planning spec review's stale bootstrap sentence in `docs/planning/alpha/README.md`. The checkpoint now explicitly describes conditions at publication on November 10, 2026 and points to this file's T00 execution record and live issue #6 for authorization, branch publication, and the required planning review and integration gates. This preserves publication history without maintaining a competing live execution status in the planning index or implying that reviewed integration is complete.

Only the planning index and this development record change. Frozen objective/specification/ticket bodies and the publication manifest remain unchanged; no product behavior or agent configuration is introduced.

### Validation

- Verified the isolated `feat/t00-review-fix` branch starts at planning tip `cff4e6a`, descending directly from the `dev` scaffold `5a0c87b` through `8050cc0`. The excluded `chore/agent-skills-setup` branch is not an ancestor.
- `npm run check`: passed Prettier and both workspace TypeScript checks from the isolated worktree using the main repository's existing executables via `PATH`; no dependency installation was needed.
- `git diff --check`: passed. Byte comparison against `cff4e6a` confirmed all 19 frozen objective/specification/ticket bodies and the manifest are unchanged.
- Documentation-only validation; no product tests were invented or product acceptance claimed. No pushes or GitHub writes were performed for this correction.

## 2026-11-12 — SO-01 completed row-consumer control (#23)

### Scope and source identity

Authorized isolated follow-up to the sealed Rust/Wasm experiment, on
`experiment/so-01-baseline` from the reviewed `dev` base `371784a`. Before edits,
verified `experiment/selection-optimization` was an ancestor (both tips were
`371784afe07a6578a3f86e81fd3de38f3ada01d1`) and the ticket worktree was clean.
Production `packages/*`, frozen planning/specification bodies and sealed originals
are unchanged. This ticket implements only the completed **row control**, not any
later representation/storage/count optimization or final benchmark matrix.

Verified seal SHA-256
`d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375` and every one of
its 256 files before acquisition. `experiments/selection-optimization/baseline.json`
retains the original source identity and 23 acquired authored-file hashes. The
source implementation is **uncommitted** on `experiment/rust-wasm-benchmark`;
`371784a` is its base HEAD, not an implementation commit. Copied only required
source/config/contract/test/bench files; no original `target`, `dist`, dependencies,
caches or binaries. Builds and provenance replay ran in separate derivatives;
no write-producing command ran in an original worktree or evidence root.

### Decisions and contracts

- Use the approved **prepare → selection → completed consumer** public seam for
  both backends. The existing frozen row result and frozen-record identity remain
  the control. `src/consumers.ts` exports count, fixed-seed position inspection,
  deterministic coordinate/selection-local endpoint geometry preparation, and
  complete full-row reading. Exact fields, seed, units, order and checksums are
  frozen as `completed-rows-v1` in the experiment README and public protocol.
- Coordinate bounds use binary64 without narrowing; outputs are newly
  caller-owned `Float64Array`/`Uint32Array` workload buffers, **not retained consumer
  columns**, a compact interface, rendering or GPU evidence. Each role includes
  unmatched features; pair mapping resolves exact scoped IDs and retains all
  alternatives in canonical order. Derived midpoints/deltas use documented
  binary64 arithmetic; the safe-integer input bounds remain exact, including -0.
- Keep `contract/fixture.schema.json`, `contract/projection.json`,
  `generate-contract.py` and generated `src/contract.ts` byte-identical to the
  baseline. The schema projection/generator is the sole structural authority;
  no parallel input contract, new validator or dependency was introduced. Existing
  descriptor ownership, resource limits, kernels and baseline tests remain intact.
- Correct only the documented supplied-null mode mismatch in shared request
  validation. Omission still defaults to containment; supplied null/undefined and
  unsupported values fail structurally on both backends/select/profile paths.
  Undefined already failed during historical detachment and retains that path;
  null now fails at `[role, "mode"]`. No widened input types or weakened checks.
  Labeled historical/follow-up replay receipts preserve that distinction.
- Keep extensions small: pure completed workload consumers over `Selection`, an
  independently calculated output oracle and public receipt types. SO-02/SO-03
  own alternate builders; SO-04 owns compact selections; SO-05 owns reusable bulk
  extraction; SO-06 owns direct count; SO-07 owns retained numeric columns. None
  of those interfaces is anticipated or implemented here.
- `scripts/acquire-baseline.py` fails on missing/mismatched seals, checks the
  entire sealed inventory, verifies unchanged derivative structural authority
  and can create only a new authored-only replay directory. `scripts/smoke.mjs`
  freezes measured source/artifact/workload hashes before execution, checks exact
  oracle outputs before measurement, and rejects stale sources/parity failures
  rather than accepting partial measurement output.

### Validation performed

Command receipts, real red-before-green outputs, raw samples and inventories:
`/data/tmp/opencode/synvista-so/evidence/so-01/`. No GitHub writes or pushes.

- Historical derivative: offline release Rust/Wasm/native and TypeScript build;
  all **30 original tests passed unchanged**, including independent randomized
  selection oracle and exact native numeric ordinal parity. Historical replay:
  literal boundary/unmatched output and **24 queries**, both backends. Original
  null acceptance and undefined rejection retained in `historical-control.json`.
- TDD vertical slices: actual failure then passing test for supplied-null modes,
  row count, seeded inspection, coordinate/endpoint output and full-row
  consumption. Literal independent Python calculations fixed checksums before
  consumer implementation: count `1975886757`, inspect `3334846882`, coordinates
  `944682682`, full rows `2965249994` for the adversarial tiny fixture. Additional
  exact brute-force/BigInt-output parity covers empty/seeded selections, maximum
  safe bounds, negative zero, unmatched features, alternatives and self-roles.
- Derivative `npm run build`, `npm run typecheck`, `npm test`, `cargo test --offline`
  passed: strict declarations, **37 tests** at the first complete run (30 original
  plus 7 new), **2 Rust tests**, release Wasm/native builds and exact native parity.
  Added negative seal/manifest and absent/empty-label tests also passed;
  **40 tests** in the final suite.
- Separate `followup-control.json` replay: **24 valid queries** plus literals
  match the same independent oracle on both backends; invalid supplied modes
  rejected. Valid historical and follow-up outputs/checksums agree.
- `scripts/packed-consumer.mjs`: actual tarball installed offline in an independent
  Node/declaration consumer; both backends and all four exact completed outputs
  passed; strict positive/negative declarations passed without compiler waivers.
  Tarball SHA-256:
  `504d98aff922bc138e38e2bdb1dd858149e13dcafcfc1288cc54087322904b5f`.
- Corrected small Node smoke (`smoke-corrected/`): **6 independent trials**
  (3/backend), sequential alternating
  backend order, 10k features, sparse/medium/broad, four separate tasks, 8 individual
  samples/cell, 4 warm-ups and 2 fixed batches (16 sparse/medium, 4 broad). All
  exact preflight outputs and timed/diagnostic checksums matched; every trial sink
  `1228867981`. Sparse and medium requests coincide at 10k and are labeled.
  Individual versus batch throughput and preparation versus diagnostic request,
  compute, ordinal-copy, materialization and completed consumer timings are separate.
  Manifest SHA-256:
  `69378ff9bc33b3930c06f2d0976360855a73063ed3e2ec6b8ab3446e525dfcba`;
  fixture `8fcbd87d56309a1b940f2625db05adea5f3137d1d02af109a63a3730656a44f6`;
  workloads `7e0873f050f346055ed434e4f5576d364020dc7d259e47f540faf689c0c6a55d`.
- The original `smoke/` run remains preserved but **superseded**, not timing
  evidence: review found its success helper eagerly serialized every selected
  result merely to supply an unused assertion message inside the timed path.
  Removed that serialization (failure diagnostics only) and reran all 6 trials
  into `smoke-corrected/`. Consumer/API outputs, seeds and artifact hashes did not
  change. No claim is based on the superseded times.
- Root `npm run check`, `npm run build`, `npm run pack:check` passed. The first
  explicit formatting command unnecessarily named `.prettierignore`, which has
  no Prettier parser and exited 2; the actual root format check passed afterwards.
  A seeded empty-fixture test initially requested the preserved generator's
  invalid zero-width broad window; corrected the test to its valid sparse window,
  not the validator. These failed receipts are retained, not reported as passes.
- Existing tools only: Node 24.19.0, npm 11.17.0, TypeScript 7.0.2,
  Rust/Cargo 1.98.1. No installs, new dependencies, nested agents or sealed writes.
- Loaded `review-testing` and performed a **self-review**, not an independent
  review: new tests use public prepare/select/consumer APIs, known literal
  positions/geometry/checksums plus a separately implemented brute-force/BigInt
  reference, no internal mocks or private-storage assertions. Renamed the
  inspection test to avoid claiming its outputs prove absence of internal
  traversal; added a public absent-versus-empty-label regression. Retained the
  existing baseline tests unchanged. Acquisition/manifest CLI negative tests
  exercise refusal before writes. Broader variant/lifetime/buffer-misuse coverage
  remains with its owning ticket, not fabricated here.

### Measurement interpretation and follow-up discipline

Smoke is shared-machine/Node-only, not a winner, comparative speedup, controlled
acceptance, 100k/1m matrix or representative biological workload. Three-trial
preparation wall times were TS 86.032–104.072 ms and Rust/Wasm 91.933–98.429 ms;
raw per-cell latency/throughput samples remain primary evidence, not pooled
confidence intervals. Batch p95 is not individual p95; diagnostic phase medians
are not additive. No browser, paint/input-to-frame, peak-memory, snapshot-retention
or amortization claim. Memory/output/kernel byte observations have distinct
meanings, no forced GC. Browser/retention/final measurement gates belong to SO-08.

Check `experiments/selection-optimization/README.md`, `baseline.json`, `src/index.ts`,
`src/consumers.ts`, `src/input.ts`, `bench/*oracle.mjs`, `test/completed*.mjs`,
`test/request-mode.test.mjs`, `test/consumer-types.ts`, `test/smoke.test.mjs` and
`scripts/{acquire-baseline.py,replay-baseline.mjs,packed-consumer.mjs,smoke.mjs}`
when extending the experiment. Root `.prettierignore` excludes only Cargo build
output and the unchanged generated/contract authority from formatting. Preserve
the original baseline tests and sealed inputs; add a named candidate only with
its owning ticket and same-run completed output comparison.

## 2026-11-12 — SO-01 integration checkpoint (#23)

### Scope and review

Merged exact ticket head `a352ef365f2dac3041bcbc43d9ba5ea9507b7690` into
`experiment/selection-optimization` from
`371784afe07a6578a3f86e81fd3de38f3ada01d1` using `--no-ff --no-commit`, after
verifying both worktrees clean, the incoming branch identity and integration
ancestry. No conflicts. Retained every accepted incoming file unchanged and the
entire prior development history; this checkpoint is the only integration delta.
Loaded `review-testing`, read tests before source and reviewed operational
issues #22/#23. Merger review found no blocking defect. This is not the parent's
final two-axis review or authorization for production migration.

The sole fixture structural authority, original kernels, fixture generator,
selection oracle and baseline tests remain byte-identical to their acquired
sources. Completed consumers preserve the frozen row contract, scoped endpoint
mapping, declared geometry/checksum protocol and caller-owned output buffers.
Shared request validation rejects supplied null/undefined on both backends and
select/profile paths without widening types; valid selections remain identical.

### Actual combined validation

New receipts, full streams, tests-first review and source/evidence inventories:
`/data/tmp/opencode/synvista-so/evidence/so-01-merge/`.

- Root `npm run check`, `npm run build`, `npm run pack:check`: passed. Root has no
  behavioral test script; workspace scaffold checks are not experiment acceptance.
- Experiment `npm run build`, `npm run typecheck`, `npm test`: passed. Strict
  TypeScript/declarations, **40/40 behavioral tests**, including all **30 unchanged
  original tests** and exact native ordinal parity for **30 requests**. Build
  regenerated the same contract and built release Wasm/native binaries offline.
- Experiment `cargo test --offline`: **2/2 Rust tests passed**.
- New follow-up replay: literal results and **24 valid oracle queries** across both
  backends match the retained historical replay; historical null acceptance and
  undefined rejection remain distinct from corrected follow-up failures.
- New independent packed consumer: actual tarball installed offline; both backends,
  all four completed tasks and strict positive/negative declarations passed without
  compiler waivers. Tarball SHA-256 remains
  `504d98aff922bc138e38e2bdb1dd858149e13dcafcfc1288cc54087322904b5f`.
- Reverified the seal
  `d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375`, all **256**
  sealed original files, all **23** authored replay files, and **464** protected
  source/evidence/planning files against the pre-merge inventory. No protected
  writes. Original implementation remains uncommitted on base `371784a`.
- All **51 measured source/artifact hashes** match the accepted corrected smoke
  after rebuilding in integration. Reused its **6 independent trials**, **576
  individual samples**, **144 batches / 1,728 completed operations**, **576 separate
  diagnostics** and matching sinks, rather than rerunning unchanged timings or
  historical builds. Corrected manifest SHA-256 remains
  `69378ff9bc33b3930c06f2d0976360855a73063ed3e2ec6b8ab3446e525dfcba`.
  Superseded `smoke/` is preserved and not accepted evidence.
- Used existing pinned tool bins via the workflow PATH: Node 24.19.0, npm 11.17.0,
  TypeScript 7.0.2, Prettier 3.9.10, Rust/Cargo 1.98.1 and installed Wasm target.
  No dependencies/OS installs, competing timed benchmarks, nested agents, GitHub writes
  or pushes. Final authored formatting and staged whitespace checks passed.

### Limits and affected files

Only `experiments/selection-optimization/**`, root `.prettierignore` and appended
`DEVELOPMENT.md` enter integration. Production packages, root compiler settings,
frozen planning and protected originals remain unchanged. This is a completed
row-control baseline, not compact selection, reusable extraction, direct count,
numeric columns, browser/final matrix, controlled speedup, amortization,
representative biology, memory-retention or rendering acceptance. Historical and
corrected-smoke receipts are reused by verified identity, not claimed as new runs.
Continue later tickets through the same public seam and retain separate evidence.

## 2026-11-12 — SO04 stable compact selection and completed consumers (#26)

### Scope and decisions

Isolated ticket branch `experiment/so-04-compact` starts at exact SO01 integration
`7615f718fde2f9f829f75b08e0ca0be0afc18ef8`, verified ancestor before edits. The
user-approved seam is prepare → selection → completed public consumer, exercised
with both TypeScript and Rust/Wasm. No new seam confirmation, production changes,
dependencies, nested agents, GitHub writes or pushes. SO03 owns snapshot-array
construction/validation plumbing independently; this change leaves `shape.ts` and
`input.ts` untouched. Preserve any merged preparation-option axis, not duplicate it.

- `Prepared.selectCompact(request)` returns an opaque type-only `CompactSelection`.
  Private runtime `#state` retains the **exact** immutable snapshot plus an owned
  ordinal result, never a label-based registry, prepared Context/maps or kernel.
  TS already returns fresh output; Wasm's existing ordinal `.slice()` is unchanged.
  Private arrays/buffers are not exported. Frozen public handle cannot be extended;
  nominal type prevents fabricated structural stand-ins. No exported constructor.
- Frozen `describe()` returns dataset/revision and resolved request modes;
  `counts()` reads three totals in constant-size work **after ordinal selection**.
  This is not SO06 direct count-only execution or a constant-time query claim.
  `featureAt(role, position)` and `pairAt(position)` address selection-local
  positions, never cross-snapshot biological IDs. Safe-integer/range and role
  checks return structured failures before lookup, without corrupting valid use.
- `materialize()` creates fresh frozen result/arrays each call, retaining original
  frozen-record identity and control order; no full-row cache/deep clone.
  `src/rows.ts` factors the original Array.from/subarray builder so row and compact
  explicit materialization share this behavior. Existing row methods remain usable.
- Approved lifetime: prepared disposal releases context/kernel references and
  rejects new work; prior compact selections retain their snapshot/ordinals and
  remain usable. Selection disposal is permanent/idempotent, drops those private
  references and returns `disposed-selection` on all later data/consumer methods.
  Already returned frozen records/rows survive both disposals. Live compact
  selections pin a **whole snapshot**, including unselected rows; no immediate GC
  or OS-memory reclamation guarantee. Identical labels cannot alias snapshots.
- `consumeCompactCount`, `consumeCompactInspection`, `consumeCompactFullRows`
  return structured `Result` receipts with unchanged `completed-rows-v1` fields,
  positions/attributes and checksums. Inspection resolves only the seeded draws,
  never full arrays; full-row consumer explicitly materializes and reads every row.
  Original row-inspection consumer stays intact; tiny count checksum logic shared.
  `profileCompactQuery` is diagnostic only, separating checks/kernel/copy/handle
  creation from completed consumer work. SO05 extraction/SO06 direct counts and
  SO07 columns remain absent; schema/generator/fixtures/oracles/kernels unchanged.

### Actual validation

New receipts, real failures, packed artifact, raw samples and self-review:
`/data/tmp/opencode/synvista-so/evidence/so-04/`. Handoff:
`/data/tmp/opencode/synvista-so/handoffs/so-04.md`.

- TDD vertical slices recorded actual red → green for compact creation/counts,
  selected-position access/validation, explicit materialization, completed consumer
  helpers and diagnostic profile. An inferred anonymous profile type failed strict
  declaration emission; explicit `CompactQueryProfile` fixed naming without waivers.
  Mutation test initially retained caller-owned oracle records; detached expected
  values before mutation instead of changing correct production behavior. Failed
  receipts remain preserved. No private helper/allocation assertions.
- Experiment `npm run build`, `npm run typecheck`, `npm test`, `cargo test --offline`
  passed: **139/139 behavioral tests**, including 40 existing unchanged tests,
  99 SO04 tests, offline release Wasm/native builds, **2/2 Rust tests** and exact
  native ordinal parity on **30 requests**. Compact oracle parity covers twelve
  seeds × sparse/medium/broad × 20 requests × both backends (**1,440** queries),
  literal ordering/checksums, empty/one-empty/unmatched-only roles, alternatives,
  max-safe bounds/long overlaps/touching, exact UTF-16, signed zero, scoped IDs,
  self-comparisons, input mutation, two selections, label collisions, rejected
  operations and both disposal orders. Fresh immutable containers/record identity
  and previously returned row usability explicitly asserted.
- Independent actual tarball installed offline; both backend runtime tests
  (**98 SO04 tests**) plus original four-consumer checks and strict declarations
  passed with `skipLibCheck: false`, no casts/type waivers. Separate negative source
  removes expectation directives and produces **9 intended errors** (readonly
  records/arrays, invalid role/position, absent ordinal member, row interchange,
  forged selection). First harness demanded exit 2, but TypeScript 7 returned 1
  with all expected errors; corrected to nonzero plus precise diagnostic checks.
  Accepted tarball SHA256
  `f26a1739b5d39f98a7b7c6678dd0e08fde3c29f0137b2e5da69d6f49366407a6`.
- Root `npm run check`, `npm run build`, `npm run pack:check`, `git diff --check`
  passed. Loaded `review-testing`, tests-first **self-review**, no outstanding
  blocking findings; added one-empty-role/label/negative-zero/stale-manifest gaps.
  This is not the parent's independent final review or browser qualification.

### Completed smoke and retention limits

Accepted `smoke-reviewed/` runs under exclusive
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`, command retained in
receipt. Six independent Node trials (three/backend), alternating backend/candidate
order, 10k features, row-control/compact, sparse/medium/broad, completed count,
inspection and explicit full rows. **864 individual samples**, **216 batches /
2,592 operations**, **864 separate diagnostics**, four warm-ups/cell. All exact
preflight outputs and measured checksums match independent SO01 outputs; each
trial sink `3716106082`. Successful Results are not eagerly serialized inside
timing. Useful completion stays timed, parity checks outside; disposal separate.
Manifest SHA256 `ae5b2b44e08293cf4111de66b9ed8b7f110663db316f42f5fd85239f152e2077`,
**63** measured source/artifact hashes; fixture/request hashes unchanged from SO01.
Earlier locked `smoke/` retained/superseded after label/tool/control-helper review;
it overlapped an untimed packed-check process and is not the accepted timing run.

Eight separate retention processes cover backend/candidate/both disposal orders,
zero/one/four selections and fixed two-GC-request policy with input dropped after
preparation. Broad request totals **1,851 records**, compact ordinal payload
**7,416 bytes/selection**, excluding JS overhead and whole-snapshot pinning.
TS compact arrayBuffers 542,111 → 549,527 → 571,775 bytes; Wasm 143,615 → 151,031
→ 173,279. Prepared-first compact heapUsed observations with four live selections
after prepared disposal: TS 9,471,904 bytes, Wasm 9,456,264; after selection disposal
while handles remain: 5,712,168 / 5,685,520. Raw RSS/external/all stages retained;
these are observations, not exact live-object/retained-size/reclamation proof.
TS kernel estimate 478,500 bytes is distinct from Wasm committed capacity 2,162,688.

Shared-host Node/Linux smoke only; no final-performance/winner/amortization,
100k/1m/browser/representative-biology/hardware/rendering/GPU claim. Sparse and
medium coincide at 10k and are labeled. Batch p95 is not individual p95; diagnostic
phase medians are not additive. SO08/SO09 own independent artifact/browser/final
qualification. Check `src/{compact,rows,index,consumers}.ts`, `test/compact*`,
`scripts/{compact-smoke,packed-consumer}.mjs` and README for future extensions.
