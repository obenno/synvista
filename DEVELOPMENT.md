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

## 2026-11-13 — CO-A verified acquisition / prerequisite checkpoint

### Scope and decisions

- Worktree `experiment/co-a-typescript` began at exact integration/dev/origin-dev
  `371784afe07a6578a3f86e81fd3de38f3ada01d1`. The current instruction authorizes
  implementation; final measurements, budgets and production migration remain separate.
- Added isolated `experiments/core-ownership/` provenance manifest, reconciliation
  notes, coverage/handoff ledger and dependency-free Node CLI. Product workspace
  packages remain scaffolds. CLI host I/O is experimental tooling, not core code.
- Acquisition reads original artifacts and exact Git objects, verifies independently
  recorded SHA-256/commit/tree pins, and creates exclusive, read-only copies plus
  receipts. It cannot update expected identities or reconstruct old SO seals.
- Reverified all 11 published historical artifact hashes, four live-spec snapshots,
  supporting acquisition/approval evidence and three exact derivative source pins.
  T04 pins share core subtree `62c5bb7a187bc605ebae7c9bc169e9bdb22d9e34`.
  Selected-path tar hashes are new CO acquisition identities, not historical seals.
  Old raw evidence/protocol/tarball identities remain explicitly unverified here.
- Parent exploration resolved the authority design boundary: approved Zod remains
  build-time authority; generated precise vendor-free types/runtime must qualify
  separately. No TypeBox successor, vendor shim or public Zod builder requirement
  is adopted. Comparator work continues; this checkpoint does not satisfy #34.

### Validation performed

- TDD: nine CLI-boundary tests introduced red-first, then green. Cover literal
  SHA-256, missing/changed artifacts, malformed manifests, moved roots, exact Git
  pins/path availability, exclusive acquisition and machine-readable pending gates.
  Tests use independent literal digests / Git-and-sha256sum fixture evidence, no
  internal mocks. Grouped failure cases are intentional CLI acceptance cases.
- `npm ci --ignore-scripts --offline`: succeeded from existing cache.
- `npm test --prefix experiments/core-ownership`: 9/9 passed.
- `node experiments/core-ownership/scripts/preflight.mjs verify`: exit 0,
  20 artifact and 3 source checks passed.
- `node experiments/core-ownership/scripts/preflight.mjs acquire --destination
experiments/core-ownership/.local/acquisition-01`: exit 0, 46 checks; preserved
  receipt in that directory and `.local/acquisition-01.stdout.json`.
- `node experiments/core-ownership/scripts/preflight.mjs preflight`: expected exit 1;
  `.local/preflight-01.json` reports acquisition passed, 16 unmet qualification or
  measurement gates, and `comparatorQualified: false`. Local tool presence is not
  installed-package or instrumentation qualification; native Safari is unavailable.
- Root `npm run check`, `npm run build`, `npm run pack:check`, and
  `git diff --check`: passed. Root packing checks only the existing scaffolds.

### Files / limitations

`experiments/core-ownership/{provenance.json,coverage.json,README.md,package.json,
scripts/preflight.mjs,test/preflight.test.mjs}` own this checkpoint. `.local/` is
ignored by Git and root formatting to preserve copied evidence byte-for-byte.
Local acquisition paths require access or explicit root overrides; this is not
an off-machine archive. Full authority, semantics, stores, layout, consumers and
host qualification remain pending and are the next implementation slices.

## 2026-11-13 — CO-A full-contract implementation and available-host qualification

### Scope / authority decisions

- Continued beyond prerequisite commit `7e3298486a1f3f415bc77f63ddd5619e767803e2`
  on `experiment/co-a-typescript`. Experiment stays under
  `experiments/core-ownership/`; product workspace packages remain scaffolds.
- Approved Zod 4.6.7 remains the single build-time authority. Forty-three precise
  canonical/operation types and JSON Schemas are mechanically generated; the
  host-neutral runtime interprets only generated supported keywords. Generated
  bidirectional checks preserve recursive JSON and optional-undefined inference.
  Authoring may use DOM declarations for Zod; the **complete core source and public
  declarations** compile ES2022/types-empty/skipLibCheck false. No public schema
  builder or vendor ambient shim is introduced. `@noble/hashes` 2.4.0 remains the
  pinned portable fingerprint dependency.
- Retained T04 MIT copyright 2026 obenno. `provenance.json` continues to preserve
  original acquisition pins. New execution decision hashes are separate in the
  freeze manifest: local ShinySyn/T03 use and baseline §6/§9 criteria approved;
  exact campaign, representative budgets/effort and native Safari remain separate.
  No historical SO evidence or expected seal was regenerated.

### Implementation and behavior

- Full descriptor-safe detachment, structural/eleven-group semantic validation,
  canonical streaming SHA-256, scoped lookup, interval-prefix queries, CSR evidence
  indexes, summaries, declared block and region evidence, direct counts, bounded
  inspection, detail-table consumer and S3 shared-scale geometry.
- Four matched ordinary/typed numeric families; nine row-retaining detail
  coordinate/key cells with actual-read probes; descriptor/dense construction;
  authoritative lossless preorder token store with zero row cache. Compact decoder
  closures are constructed separately from builder scope, preventing retention of
  ingestion rows/builder arrays. Explicit snapshot/row reconstruction stays charged.
- Counts allocate feature ordinals/subject set, but no pair/observation result arrays
  or temporary selection. Membership citations and observation→pair links are
  indexed once. Summary extrema scan numeric inputs and blocks without per-feature
  extent copies. Full selections own ordinals and pin the complete prepared store.
- Disposal is idempotent/permanent; first reconstruction after prepared disposal
  works. Returned deep-immutable values survive all releases. No caller numeric
  output-buffer API exists; buffer-write cases are explicitly N/A.
- Frozen diagnostics: phase/order rules in `CONTRACT.md`; cap ≤1000 preserves all,
  overflow returns first999 plus resource-limit. Geometry exact topology plus
  scale-specific/pixel tolerances use independent G1–G7 cases. Finite scale underflow
  is resource-limit rather than silently returning zero-scale ready geometry.
- `STORES.md` records actual owners, capacities, temporary copies, algorithm costs,
  demand behavior and sessions. “Optimized” candidate names do not imply winners.

### Tests / corrections

- Red→green public-operation/CLI slices recorded during execution. Independent
  literals caught premature gap clamping, unfrozen layout-error envelopes, diagnostic
  overflow ambiguity and sink release before the timing endpoint; corrected before
  final qualification. Strict negative declaration fixtures are unsuppressed.
- Added independent full block/summary/detail scan oracles, F cross-block evidence,
  exact self/swapped pairs, all uniqueness namespaces, reference arrays, 999/1000/1001
  diagnostic boundaries, paging restrictions, signed-zero/UTF-16 metadata, literal
  handwritten canonical-byte SHA-256, source-generation drift/refinement guards,
  independent-instance and both disposal-order coverage.
- Test review removed self-generated block/summary expectations from the portable
  corpus. Differential geometry is supplemented by independent full literal paths,
  rational >safe totals and local-origin precision. Portable cases run for all
  18 candidates. Grouped host-corpus cases intentionally share one public runner;
  test assertions never import private implementation helpers.
- Node and Bun correctness/capacity runs completed balanced100k and evidence-heavy100k
  for TS-reference, TS-row-optimized and TS-store-optimized, including all snapshot
  bytes, 120 request counts and useful layout. These are uncontrolled correctness
  receipts, not final comparative measurements. Required 1m remains unqualified;
  memory headroom/controlled envelope and process-wide peak capture remain gates.

### Evidence / remaining limits

Final artifact/check identities and actual installed/dry-run receipts are appended
after the source freeze below. Prior `.local/installed-01` preserves the Firefox
launcher failure; `.local/installed-02` and early dry-run receipts are stale after
later source corrections. Exact local paths/hashes are listed in `coverage.json`.
All evidence namespaces are exclusive; no failed/stale receipt is overwritten.

No native Safari host is available. Browser process-tree peak-memory qualification,
1m capacity, final startup-inclusive campaign and representative budgets remain
open. The biological converter subtree and its development entry are exclusively
owned by the separate implementer; integration/output qualification is recorded
separately when available. No raw biological data is committed or packed.

### Final qualification work

- Refreshed the four balanced/evidence-heavy100k Node/Bun capacity receipts in
  `capacity-*-02`: exact compiled/consumer/oracle/script/lock hashes and explicit
  observation-per-pair/membership-per-block quantiles now accompany each run.
  Earlier `capacity-*-01` receipts remain intact; none is retrospectively sealed.
- Biological implementation became available as `adbbe5903cf93826e32f4952f631eeb1252f01aa`.
  Added a public-operation representative consumer and pinned runner outside the
  separately owned subtree. The runner verifies converter Git objects against the
  external conversion snapshot and verifies dataset/report/manifest bytes before
  importing the already qualified installed tarball. It emits only aggregate counts,
  hashes and pass/fail receipts; full biological rows remain external.
- Representative tests use self-authored literal relations and prove rejection of
  contradictory recorded evidence. Runtime consumers check every block/citation/
  relation, report regional witnesses, independent scan summaries/regions/detail,
  shared-scale contours, full snapshot and retained reconstruction. Natural-input
  checks supplement the synthetic corpus; they do not establish browser-input or
  all-configuration representative qualification. Parent integration remains a
  separately recorded handoff gate.
- `.local/representative-{node,bun}-01/` passed all three principal configurations:
  58,489 features, 37,891 pairs/memberships, 60,564 observations, 140 blocks;
  37,891 recorded relations, six regional and 72 macro witnesses, four independent
  regional scans, 388 tracks/140 ribbons. Every run reports S1 fingerprint
  `1b64332da95a732292eff9e2d3c79553210c6aad537c9fa7243abffa3c25a7f2`
  and complete-output digest
  `cf8c7fddb4f76754f34e145d8693e01c671a2dd2c2596353b9dfec0ff3454e2a`.
- Experiment `build`, complete-source/authoring `typecheck`, and **44 behavioral
  tests** pass; logs are in `.local/implementation-checks-01/`. Root `check`, `build`,
  `pack:check` and `git diff --check` pass in `.local/root-checks-01/`.
- Installed Node/Bun ESM, Bun direct TS, Chrome, Firefox and strict installed
  declarations pass again in `.local/installed-04/`. Its source/dist bytes match
  installed03 exactly; documentation changed the tarball hash. Biological receipts
  remain explicitly tied to installed03, with identical runtime bytes.
- Default provenance verification now detects only the parent's changed working
  `context/workflow.md` (historical `0b1983cb…144e8`, current `f24af79f…be22b`).
  `.local/provenance-checks-02/` verifies exact preserved acquisition copies with a
  context-root override and records the default mismatch. Original expected hashes
  and all original artifacts remain untouched; the current workflow is a separate
  execution input in the freeze. Historical SO raw-tree/protocol/tarball seals remain
  unverified, not reconstructed.

### Source freeze and handoff

- Implementation committed as `9a83da004a635e0bdd5f11e6a14370a14f6382f5`.
  Exclusive `.local/freeze-01/manifest.json` pins 86 files and all 18 option hashes;
  source identity `6751cfe365d8c1500b09c90c705f0cee5ad82482f245c5d28414b734bd2508b9`,
  manifest SHA-256 `64fd1c3e8b479669df82c65099c239df0fc0ced016cf5df64406a853e667ea36`.
  Later handoff/coverage/development records are intentionally outside that source
  identity to avoid self-referential hashes.
- Final installed05 was packed from the clean implementation commit and passed all
  available lanes. Tarball SHA-256:
  `1d8f19f41fde5508793fb54de9cbbdbf2ad2e079b65ba588aa2d11dcbf97b786`;
  qualification receipt SHA-256:
  `0ae531eea1124d33d3f7c3a114c16725e11d49bb55d5e743441c53c3e6a6ac42`.
  Final source bytes match the previously qualified core; added documentation
  required a new tarball namespace. Reconciliation01 records 535 passing identity
  checks across frozen/current/installed/capacity/dry/representative artifacts.
- Replaced prerequisite-only `coverage.json` with evidence-backed scoped statuses;
  `candidates.json` durably records all 18 exact option hashes; `HANDOFF.md` records
  exact artifacts, option identities, receipts and remaining
  limits. Qualified status is a finite host/input claim. Overall acceptance and
  final comparison admission remain false; no performance winner is declared.
- Merged the current parent `experiment/core-ownership` after implementation commit:
  Git reported already up to date at `371784afe07a6578a3f86e81fd3de38f3ada01d1`.
  Exact receipt is `.local/integration-merge-01/receipt.json`. Biological converter
  integration remains the parent's pending action despite successful local-output
  core qualification.
- Open gates: native Safari; actual 1m capacity; calibrated application/browser
  process-tree memory and startup-inclusive sessions; final campaign/resource/
  effort/representative budgets; representative full host/factor matrix; biological
  merge; amended current-workflow provenance distinction. No raw data, GitHub
  writes, pushes, or acceptance-state changes were made.
- Final report/preflight verification and root checks are retained under
  `.local/preflight-final-01/`, `.local/root-checks-02/` and `.local/handoff-01/`.
  Preflight is expected to stay nonqualifying with these explicit unresolved gates.

## 2026-11-13 — CO-A #34 supporting biological acquisition/conversion

### Scope and decisions

Implemented the isolated biological slice under `experiments/core-ownership/biological/`
on `experiment/co-a-biological`, based on integration `experiment/core-ownership`
at `371784afe07a6578a3f86e81fd3de38f3ada01d1`. This supports the active CO-A #34
work; it is not a separate dependency-frontier task or production importer.

- **Authority:** S1 row fields and S2's explicit fixture conversion govern the
  converter. Read the architecture, glossary, relevant ADRs and supplied issue
  snapshots. The implementation uses Python standard library only and exposes
  a pure text converter plus a file/acquisition CLI. It adds no package or schema
  authority; main CO-A owns structural/semantic and core/layout qualification.
- **Acquisition/use:** the maintainer approved this ShinySyn/T03 sample as
  representative and permitted for the local study on November 13. Full data and
  captures remain external under `/data/tmp/opencode/synvista-co/biological-evidence/`;
  public redistribution permission remains unknown. Preserve the source-code MIT
  notice separately from data licensing. Verify the pinned manifest, approval,
  checkout revision, all 46 historical artifacts and 13 source/input checkout files.
- **Semantics:** preserve every feature, distinct ordered scoped pair, and physical
  seed/lifted observation, including raw scores and literal `L` tags. Parse BED
  half-open coordinates directly; unknown accessions/versions/lengths and numeric
  score interpretations are null. BED physical rows/raw auxiliary values remain
  in the external report. Hash identities use versioned JSON tuples with collision
  guards. No best-hit reduction or default 30-feature cutoff.
- **Derivation:** partition seed groups by qualified sequence pair; retain min/max
  bounds and compute orientation from exact integer centered rank covariance over
  distinct seed pairs. Rank ties by start/end/UTF-16 ID. Zero covariance or
  insufficient evidence stays unknown. Derived metrics cite seed and BED sources.
  Lifted groups map only with exclusive shared-pair evidence, never ordinal equality.
  Ambiguous/unassignable evidence stays unassigned and marks compatible blocks
  partial. Missing designated sources honor explicit scopes. Outside supporting
  members remain; half-open touching is outside. Filtering removes only the
  excluded blocks and their membership/mapping targets, preserving a full report.
- **Evidence boundary:** compare recorded R columns with exact source records,
  verified mappings, bounds, span metrics and captured orientations. Record explicit
  half-open, raw-score, all-match, membership and cutoff corrections. No R recapture
  or benchmark timing. Conversion file hashes/revisions are distinct from S1's
  content fingerprint. Full outputs require main CO-A's actual S1 validator.

### Full-input results and artifacts

The final run is `biological-evidence/conversion-03/`; `conversion-02/` and
`conversion-02-repeat/` have byte-identical dataset/report outputs. The final
source adds malformed-public-argument rejection; `verification-03.json` binds its
converter snapshot and unchanged valid outputs to the prior audit.
`reference-filtered/` contains the
explicit cutoff-30 comparison. The initial `conversion-01/` draft is preserved
separately, superseded after JSON-ingress and provenance/completion improvements.

Natural full counts: 58,489 features (27,416 query, 31,073 subject), 388 sequences,
37,891 pairs, 60,564 observations (22,675 seed, 37,889 lifted), 140 blocks,
37,891 memberships, 280 groups and 280 mappings. All blocks have complete declared
evidence coverage; 84 forward, 56 reverse. No conversion diagnostics/unassigned
observations. Historical witnesses matched, including 705 differing raw-score
pairs, two seed-only pairs and 406 lifted rows outside seed bounds across 98 groups.
All 72 captured macro blocks match bounds/counts/orientations under explicit cutoff 30. The block-22 regional comparison retains 41 pairs outside its declared membership.

The canonical file is 68,620,821 encoded bytes, SHA-256
`eba678ff692fec58daf8b4523b5f6e7409fb1ba3b782cfbd4f26c336be40f9b7`.
`summary.json` records aggregate counts, source/converter/output identities and
external evidence paths; the external manifest also records every collection's
encoded bytes/hash, exact options, environments and acquired artifact paths.
`verification-02.json` records the separate successful integrity/reference audit,
including no dropped observations and filtered reference integrity.

### Validation and limitations

- TDD red/green cycles exercised the approved public pure-converter and CLI seams.
  Eighteen self-authored behavioral tests pass, covering invalid spans/references,
  ambiguous/shifted/split groups, repeated rows, scoped missing evidence, all raw
  scores, sequence compatibility, touching/overlap, maximum-safe coordinates,
  UTF-16 tie ranks, self-comparison, stable filtered IDs, JSON ingress, source/output
  hashes, recorded-column mismatch failure and no overwrite. Test review added
  boundary/ingress coverage; no internal hash-collision mocks were introduced.
- Repeated full conversion and explicit cutoff-30 output pass exact byte/hash and
  evidence-preservation checks. Historical and checkout bytes remain unchanged.
- `npm run check`, `npm run build`, `npm run pack:check`, and `git diff --check`
  passed using the existing main repository executables on `PATH`. Root checks
  cover scaffold formatting/types/build and dry-run packaging only. Actual logs,
  exit codes and hashes are retained in `biological-evidence/checks-02/` alongside
  the public-seam test log. No dependencies were installed or root scripts edited.
- Merged current `experiment/core-ownership` before committing; it remained at
  `371784a`, so Git reported already up to date. The merge receipt is retained in
  `biological-evidence/checks-01/` (and repeated in final checks).
- This is fixture-specific conversion: explicit external mapping overrides,
  supplied full lengths and independently supplied block-only records are not
  import features. Main CO-A must run its actual frozen validator and operation
  consumers on these outputs. Shared-scale geometry remains downstream S3 work.

### Files to check

`experiments/core-ownership/biological/{converter.py,cli.py,reference.py}` own
conversion/acquisition/comparison. `t03-lock.json` freezes options and input identity;
`test_converter.py` and `test_cli.py` are self-authored public-seam fixtures;
`README.md`, `summary.json` and `SHINYSYN-LICENSE.txt` record reproduction,
evidence boundaries and attribution.

## 2026-11-14 — CO-A partial integration / merge-01 verification

### Integrated scope and decisions

- Integrated the requested branches into `experiment/core-ownership`, starting at
  `371784afe07a6578a3f86e81fd3de38f3ada01d1`, using ordered `--no-ff` merges:
  TypeScript tip `4fddf8b385cc2900b66eca2948e9f2aa4bc7cf6c` (including acquisition
  `7e3298486a1f3f415bc77f63ddd5619e767803e2` and implementation
  `9a83da004a635e0bdd5f11e6a14370a14f6382f5`), then biological tip
  `adbbe5903cf93826e32f4952f631eeb1252f01aa`.
- The TypeScript merge is `9a90a275acbe1c6810d89b144ddd1bcabb556198`. Its merge was
  clean. The biological merge had one append/append conflict in `DEVELOPMENT.md`;
  retained both complete append records in merge order, preserving their historical
  pending-state statements. Byte comparisons verified every other integrated file
  against its source branch. No source-code conflict or behavioral correction arose.
- Integration brings the isolated TypeScript experiment and biological converter
  together. Product workspaces retain scaffold scope. The November 13 approval
  record in external `context/maintainer-decisions-2026-11-13.md` governs execution;
  invalidated `context/web-tool-check.md` was excluded from evidence.

### Validation performed

- Node v24.19.0, npm 11.17.0, Python 3.14.4; checks ran in this integration worktree.
- Root `npm run check`, `npm run build`, and `npm run pack:check`: passed. Packing
  is the existing two-workspace scaffold dry-run, not experiment host qualification.
- Package-local `npm ci --ignore-scripts --offline --workspaces=false`: passed using
  the pinned lockfile. Package `npm run build` (including the 43-shape authority
  check), `npm run typecheck` (core and authoring graphs), and `npm test`: passed;
  **44 tests, zero failures or skipped tests**.
- `python3 -m unittest discover -s experiments/core-ownership/biological -v`:
  **18 tests passed**. `git diff --check` and staged whitespace/conflict checks
  passed after the integration append.
- Exclusive command logs, exit codes and log SHA-256 receipts are retained under
  `/data/tmp/opencode/synvista-co/integration-evidence/merge-01/`. The final external
  handoff is `/data/tmp/opencode/synvista-co/context/merge-01.md`; it records both
  exact merge commits and the verification index.

### Limits and follow-up

- This closes the source-merge action only. #34 and related tickets remain open;
  final comparator approval, source-code review and overall acceptance are pending.
- Native Safari, actual 1m capacity, calibrated application/browser process-tree
  memory, startup-inclusive campaign/resource/effort/representative budgets, the
  full representative host/factor matrix, and the historical/current workflow hash
  distinction retain the limits recorded in the source handoffs.
- Historical `.local/` receipts remain in the TypeScript source worktree
  `/data/tmp/opencode/synvista-co/co-a/experiments/core-ownership/`; biological
  evidence remains external. New checks neither overwrite old evidence nor
  invalidate historical failures. No measurement campaign, R recapture, biological
  reacquisition, final comparison, push, or issue-state write was performed.
- Affected paths: the merged `experiments/core-ownership/` tree, the TypeScript
  branch's `.prettierignore` addition, and this append-only integration record.
