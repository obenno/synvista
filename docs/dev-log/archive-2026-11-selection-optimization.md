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

## 2026-11-12 — SO-02 frozen result-array candidates (#24)

### Scope and decisions

Verified the parent-created clean `experiment/so-02-results` worktree at
`7615f718fde2f9f829f75b08e0ca0be0afc18ef8` with current integration as an ancestor
before edits (`evidence/so-02/ancestry-before.json`). This is an isolated result
construction experiment, not a production change or a performance winner.

- `PreparationOptions.resultArrayBuilder` independently selects `control`
  (default, original `Array.from` plus ordinal subviews) or `indexed-fill`
  (preallocated arrays populated by ordinal position). Only reference gathering
  changes. Both freeze all three arrays and their result container and retain
  exact original frozen snapshot row identities. Dataset/revision, modes,
  deterministic order, alternatives and unmatched/self-role semantics stay fixed.
- `src/rows.ts` is the minimal shared materializer. No compact implementation is
  duplicated here; SO-04's explicit compact materialization will use this same
  builder when integrated. SO-03's snapshot builder is an independent axis, not
  an implied optimization. Request detachment/validation, snapshot construction,
  numeric columns/kernels and Wasm ordinal copy remain unchanged in this ticket.
- `profileQuery` adds separately instrumented gathering, array-freezing and
  wrapper allocation/freezing phases, builder and returned-reference count.
  Primary queries preserve collection-by-collection gathering/freezing order;
  diagnostics gather all three first to separate phases. They are not primary
  latency; instrumentation/sequencing differs, medians are not additive and the
  combined materialization phase cannot establish which component is expensive.
- Logical accounting is three returned arrays, one row container and N existing
  record references for either candidate; control additionally creates three
  temporary ordinal subviews sharing the ordinal backing store. No cloned rows.
  This is source accounting, not observed engine allocations/backing-store bytes,
  peak heap, array element kinds, GC or reclamation. Shared kernel/output/receipt
  allocation costs are not claimed to disappear.
- Tests use the approved public prepare → select → completed full-row seam with
  literal values/identities and existing independent brute-force/BigInt oracles.
  No helper/allocation-call mocks or private representation assertions. Actual
  red-before-green receipts cover option rejection and new diagnostic completion.
- Smoke freezes named individual candidates with **control snapshot preparation**,
  complete full-row reading/checksums, identical seeds and 10k requests. It records
  raw individual samples and batch throughput separately from diagnostics and
  logical allocations. Successful unwraps branch only on `!ok`; no eager success
  JSON serialization/assertion message in timing. All timed execution uses the
  shared `flock -x /data/tmp/opencode/synvista-so/measurement.lock`.

### Implementation validation and affected files

Receipts are retained under `/data/tmp/opencode/synvista-so/evidence/so-02/`.
Initial implementation: offline build, strict types, **105 tests** (40 existing +
65 new at that point), **2 Rust tests** and native ordinal parity passed. Additional
ownership/diagnostic cases, latest integration, final root/packed checks and smoke
are recorded at final handoff rather than inferred from this intermediate run.
The packed result-array consumer installs an actual tarball offline, runs public
behavior on both backends/builders and validates strict positive/negative
declarations; removing directives must yield the intended five type errors.

Check `src/{index,rows}.ts`, `test/result-{arrays.test.mjs,array-types.ts,smoke.test.mjs}`,
`scripts/{smoke-result-arrays,packed-result-arrays,packed-consumer}.mjs` and the
experimental README for changes. Root DEVELOPMENT is append-only; production,
contract/generator, baseline tests/oracles, sealed originals and dependencies are
not changed. Browser/100k/1m/final matrix, winner/amortization and hardware/biology
acceptance remain later gates. No nested agents, GitHub, push or OS installation.

### SO-02 integration and initial evidence checkpoint

Merged latest integration `e9039f4` (SO-03) into this ticket as `a2ddc31`.
Reconciled only overlapping options/materializer/README and appended log content;
kept all SO-03 implementation, tests and full development records. Added public
coverage for every snapshot/result combination and invalid snapshot diagnostics;
neither option implicitly enables the other. Combined build/types/**141 tests**,
Rust2/native parity, root check/build/pack and independently installed complete
result/declaration consumers passed at that checkpoint.

Actual initial locked SO-02 smoke: 12 independent Node processes (three per
backend/builder), 36 full-row cells, 144 warm-ups, **288 individual samples**,
**72 batches /864 completed operations**, **288 separate diagnostics**. Every exact
preflight and checksum matched independent oracles; all sinks `1756854248`.
Returned references 56–60 sparse/medium (identical 10k windows), 1,847–1,853 broad.
Manifest `311f8dee1ff3d8872884bd65f002904a2440dda8066ab717c97186d60197f220`;
readback verifies all60source/artifact hashes and raw cells, separate gather/array
freeze/wrapper/consumer phase variability. Logical allocation labels are not
engine allocation measurements. Keep **control default**, indexed fill available
for comparison: trial-median completed ranges overlap, include regressions and
do not establish stable speedup. No freezing-cost conclusion from materialization.

Review discovered builder order was not counterbalanced _within each backend_
despite balanced global starts: parity between trial and backend-list position
canceled the intended alternate order. Changed to stable backend identity plus
trial parity; initial smoke remains retained but is **superseded for timing**.
Final-source locked smoke/validation receipts and integration state follow in the
handoff; historical numbers above are not substituted for the corrected run.

The first reviewed-source check failed because a newly added disposed-profile
assertion was accidentally placed in the accessor test (undefined local handle),
not because of a production regression. Moved it into the lifecycle scenario;
`reviewed-source-checks-fixed` passes all141tests/Rust2/native parity and root
check/build/pack. Failed streams remain retained. Strict packed reviewed consumer
passes both builders/backends, all snapshot/result combinations and all five
intended negative type diagnostic categories without compiler waivers.

### SO-02 reviewed measurements and final validation

Accepted new `smoke-reviewed/` after fixing within-backend counterbalancing;
manifest `79b98b060f4d1cf3d905fdd68e93f8ca73e0c786f752757651d2cfb0baa89190`.
`locked-result-smoke-reviewed.json` records actual exclusive lock execution; no
other SO-02 checks/builds ran concurrently. **12 independent processes**,36cells,
144warmups,288individual samples,72batches/864completed operations,288diagnostics;
all checksums exact, all12sinks `1756854248`. Readback verifies all60measured
source/artifact hashes, cell counts/reference totals and candidate ordering.

Broad completed individual ranges of three trial medians(ms): TS/control
1.330195–1.719964,indexed1.272296–2.970082; Wasm/control1.254247–1.677476,
indexed1.323375–1.978288. Retain regressions: no stable speedup or default change.
Broad separate gathering medians(ms): TS/control0.071508–0.133046,
indexed0.040779–0.111877; Wasm/control0.066748–0.133217,
indexed0.040738–0.064068. Three-array freezes0.000150–0.000340ms across cells are
near instrumentation scale, not a precise bottleneck claim. Raw p95/min/max and
batch throughput are retained separately; no pooled CI/additive phase medians.
`measurement-notes.md` records wrapper timings, preparation variability, logical
allocation/reference counts and limits. Prior `smoke/` remains superseded.

Reviewed experiment build/types/**141tests** (50existing with SO03 +91SO02),
Rust2/native parity and root check/build/pack/diff checks passed. Actual offline
packed Node consumer exercises both backends/result builders, independent
snapshot/result combinations and strict declarations; removing the five negative
directives yields TS2379/2322/2353/2542/2540 as expected. Final packed receipt is
retained separately because README updates can change tarball identity without
changing measured implementation. All256sealed original files and unchanged
contract/generator/kernels/fixtures/oracles/baseline tests were reverified.
Loaded `review-testing`, tests-first **self-review** in evidence; no independent
review claimed. Latest integration merge before reviewed smoke was up to date;
final exact ancestry/clean-head/hash handoff is recorded outside the repository.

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

## 2026-11-12 — SO-03 dense immutable snapshot arrays (#25)

### Scope and decisions

Implemented only the independently selectable snapshot-array construction axis
in `experiments/selection-optimization/` on `experiment/so-03-dense`, starting
clean at integration `7615f718fde2f9f829f75b08e0ca0be0afc18ef8` (verified ancestor
before edits). No production package, dependency, structural schema/projection,
generated contract, fixture/oracle, computational kernel, row result builder or
completed consumer changes. Parallel SO-04 owns compact selection/index/consumer
work; preparation plumbing remains a separate extensible options object.

- `prepareFixture(input, backend, { snapshotArrayBuilder: "control" | "dense" })`
  and `Prepared.prepare` retain the control by default. Own option descriptors are
  detached and checked without getter reads; supplied invalid/null/undefined
  builders fail structurally. Future independent axes must coexist rather than
  replace this option or imply a combined optimization.
- Only accepted-array population changes in `shape.ts`: dense append after the
  existing descriptor/child traversal, freeze after filling. The control still
  defines indexed own properties. Both retain original key enumeration, ordinary
  object/null-prototype rules, safe own special keys, rejected hidden/symbol/
  accessor/non-JSON values, ancestor-cycle checks, visit/depth/key/array limits,
  optional/null/undefined distinctions, signed zero and exact strings/numbers.
  Diagnostic precedence and array descriptor string-index versus child numeric-
  index paths are unchanged. Repeated DAG references remain accepted per visit.
- `input.ts` forwards the snapshot axis only to fixture detachment. Request and
  lookup validation retain their unchanged control traversal. Shared schema/
  semantic validation is untouched; no relaxation or normalization for speed.
- Public prepare → select → completed-consumer tests use known literals and the
  independent brute-force/BigInt consumer oracle, not private storage/loop shape.
  Input rows, nested sequence/pair fields and arrays mutate **before** selection;
  earlier/later independent handles retain their own values/identity. Nested
  arbitrary options are accepted/rejected through this seam but not returned:
  their inaccessible copied value/identity is not claimed as an observable proof.
  The source delta retains recursive ownership without adding an inspection API.
- `scripts/snapshot-smoke.mjs` freezes source/artifact/workload/output manifests
  before runs, keeps the control result builder/kernels, and compares both
  builders on both backends. Separate fresh memory processes avoid oracle/output
  pins and keep identical input/prepared/0,1,3 row-result liveness with two GC
  calls per observation. Roots are read after GC; releases/disposal do not promise
  immediate reclamation. Kernel estimate/capacity stays separate from JS heap/RSS.

### Validation performed

Exclusive receipts/raw streams: `/data/tmp/opencode/synvista-so/evidence/so-03/`.

- TDD red-before-green: new public option test first failed because baseline
  ignored invalid supplied builder values (receipt `02-red-snapshot-option`,
  exit 1); minimal option/array population change passed the same test (`04`).
  Later descriptor, detachment, precision and oracle tests are characterization
  of preserved behavior, not invented failures or private-allocation assertions.
- Derivative strict TypeScript/declaration and offline release Wasm/native build,
  `npm run typecheck`, full behavioral suite, and `cargo test --offline` passed.
  Final suite **50/50**; native ordinal parity remains the original 30-request
  check; Rust tests **2/2**.
  Original baseline tests remain unchanged. New rejection tests assert entire
  literal diagnostics, including hole+key count precedence, hidden/accessor/
  symbol keys, canonical indices, depth, non-JSON/cycles and semantic errors.
  40-million-visits/million-feature limits are unchanged source, not exhaustively
  allocated in the bounded smoke tests.
- Real packed package installed offline into an independent consumer passed both
  builders/backends, public snapshot behavior and strict positive/negative types
  without waivers. Initial tarball SHA-256:
  `440c90db975d45658ec6638ad2e38220a402b33188b8497f1f5eee0024088a35`.
  Packed browser qualification remains SO-08, not inferred from Node success.
- Root `npm run check`, `npm run build`, `npm run pack:check` passed with existing
  pinned tools; no dependencies or OS packages installed. No GitHub writes,
  pushes, nested agents or sealed-original write-producing commands.
- All timed work used the shared exclusive OS lock, retained in final receipt
  `25-locked-final-source-smoke`:
  `flock -x /data/tmp/opencode/synvista-so/measurement.lock node scripts/snapshot-smoke.mjs --out .../evidence/so-03/smoke-final`.
  No earlier SO-03 overlapping timing run exists.
  Three fresh trials per backend/builder: **12 timed processes**, **12 memory
  processes**, **1,152 individual samples**, **288 fixed batches / 3,456 completed
  batch operations**, **1,152 separate diagnostics**. All four tasks and
  sparse/medium/broad requests match independent outputs before warming and
  checksums throughout; sparse/medium coincide at 10k and are explicitly labeled.
  Successful Result unwrap branches on failure before serialization; useful
  consumer work stays timed and parity assertions stay outside timing.
- Frozen smoke manifest SHA-256
  `14f3a03538ce783049ffe8c4e126255eb3f3359e0bdffd80218d5dd9f313d824`;
  fixture `8fcbd87d56309a1b940f2625db05adea5f3137d1d02af109a63a3730656a44f6`;
  workloads `7e0873f050f346055ed434e4f5576d364020dc7d259e47f540faf689c0c6a55d`;
  independent output manifest
  `dfb82c431ef97bc6fce3487518a37fcfd2310f187b7b164fdddbdc03442cdfc3`.
- Loaded `review-testing`; self-review only, no independent reviewer/delegation.
  Tests read first; added own `__proto__`/constructor rejection, required nullable
  absence/undefined, array-prototype acceptance, exact max-safe one-base/touch
  boundaries and stale-manifest refusal tests. Renamed metadata test to avoid
  implying inaccessible values were observed. The backend/builder tables are
  deliberate cross-backend public-contract matrices; no internal mocks.
- Self-review restored the exact original object-property definition expression
  in the control branch, instead of sharing a temporary detached child with the
  array candidate. The initial `smoke/`/earlier packed outputs remain preserved
  but are superseded by `smoke-final/` and final-source validation. Reran all 24
  timing/memory processes under the shared lock; no timing claim reuses the old
  source manifest. Final boundary receipt `28` verifies unchanged acquired
  structural authority/kernels/generator/oracle/baseline tests, byte-identical
  row builder and completed consumer/oracle against the integration base.
- Read-only protected verification (`22`) rechecked all 256 historical sealed
  files, preserved archives and protected worktree heads/clean status. Historical
  seal hash remains `d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375`.
- Final-source installed tarball (`30-final-source-packed`) passed all **8** public
  snapshot tests on both builders/backends and strict positive/negative types.
  Final tarball SHA-256:
  `462d2ad7185cdf9c80de7f1a384e86a50612ab779ee3f255716e53520e66edee`.
  Earlier packed receipts remain provenance, not the final delivered artifact;
  final-source package bytes include the restored control branch and README.

### Observations, limits and follow-up

10k shared-host preparation wall ranges: TypeScript control 86.114–124.183 ms,
dense 70.867–81.081 ms; Wasm control 81.962–92.663 ms, dense 71.499–77.409 ms.
Input-plus-prepared zero-result heap observations: TS approximately 11.90 MB
control / 11.45 MB dense, Wasm 11.82 MB / 11.36 MB (decimal MB). Same backend
kernel report: 478,500 TS estimated bytes; 2,162,688 Wasm committed bytes.
Full raw phases, per-cell latency/ranges, heap/RSS/external/ArrayBuffer stages and
returned output sizes remain evidence; these are not peak-memory proof, a
reclamation guarantee, compact snapshot-pinning measurement, a general speedup,
amortization, browser/final matrix, representative biology or production winner.
Diagnostic medians are not additive; batch p95 is not individual latency p95.

Affected files: `src/{shape,input,index}.ts`, `test/snapshot{,-types,-smoke}.*`,
`scripts/snapshot-{smoke,packed}.mjs` and experiment README, plus this append-only
record. Preserve the snapshot axis alongside SO-02 result construction and SO-04
compact additions at integration; combinations require separately labeled final
qualification. Keep arbitrary metadata ownership claims bounded to the public
seam plus unchanged source traversal; never add hidden-storage tests for speed.

## 2026-11-12 — SO-03 reviewed integration checkpoint (#25)

### Merge and scope decisions

Merged exact incoming `5926fe8d22b5ccc506e75a0f502c617cac2c2d8c` from
`experiment/so-03-dense` into `experiment/selection-optimization`, starting clean
at exact `7615f718fde2f9f829f75b08e0ca0be0afc18ef8`. Verified ancestry and clean
incoming worktree first; used `git merge --no-ff --no-commit` with that full head.
No conflicts. Retained every byte of existing development history and the entire
incoming SO-03 record above; this checkpoint is the only merger-authored repo delta.

- Keep `PreparationOptions.snapshotArrayBuilder` independently selectable with
  control default. Dense changes accepted-array population only; descriptor/key/
  diagnostic/resource checks, object handling, schema authority, recursive
  ownership and original control result construction remain intact. No compact,
  result-array or retained numeric-column changes enter this merge.
- The root README adds only the explicitly authorized seven-line experiment
  pointer/disclaimer; all prior text remains byte-identical. The external
  `context/verify-so-scope.py` allowlist predates this pointer and excludes root
  README. Did not silently widen that shared helper: retained exact-path/literal
  pointer checks and complete outside-delta byte verification in merge evidence.
- Read tests before implementation; loaded `review-testing`. Scoped review found
  no blocking defects. Public literals and retained independent oracles remain
  authoritative; arbitrary metadata is not exposed by queries and its hidden
  copied values/identity are not claimed as directly observed. Parent final
  independent Standards/Spec review is still separate.

### Actual combined validation

New receipts, full streams, review and byte inventories:
`/data/tmp/opencode/synvista-so/evidence/so-03-merge/`.

- Root `npm run check`, `npm run build`, `npm run pack:check` passed. Root has no
  behavioral test script; the two scaffold package checks are not biology tests.
- Derivative `npm run build`, `npm test`, `npm run typecheck` passed: strict
  TypeScript/declarations, unchanged generated contract, offline release Wasm and
  native build; **50/50** tests, no skipped/cancelled/todo, including all **30**
  unchanged acquired tests and actual exact native ordinal parity for **30**
  requests. `cargo test --offline`: **2/2**, no failures.
- Created a **new independent consumer** from a new real tarball, installed
  offline with scripts disabled. All **8/8** public snapshot tests run on both
  builders/backends, original **4** completed consumer tasks run on both backends,
  and both strict positive/negative declaration compiles pass without waivers
  (`skipLibCheck: false`). All **29** tarball members match installed and rebuilt
  integration bytes; tarball SHA-256 remains
  `462d2ad7185cdf9c80de7f1a384e86a50612ab779ee3f255716e53520e66edee`.
- Read back all **35** implementer receipt streams (only intentional TDD red
  exits 1) and all **422** inventoried files. Rechecked acquired schema/projection,
  generated types/generator, fixtures/oracle, kernels and baseline tests against
  acquisition; control row builder remains byte-identical, SHA-256
  `6f0c8afbd9e61c51db62d63142c01e75c2cc6ee44ee86bc250e7e07255fbe384`.
- All **53 measured source/artifact files**, including the complete file set,
  match final-source smoke after the integration rebuild. Reused its locked
  **12 timed + 12 memory processes**, **1,152 individual samples**, **288 batches /
  3,456 completed operations** and **1,152 diagnostics**, not a new measurement.
  Recomputed fixture/workload/output hashes with retained generators/oracles,
  checked every raw checksum, summary statistics, memory-stage liveness and
  balanced process order; new **untimed** integrated replay passes **96** exact
  selections / **384** completed consumer outputs. Smoke manifest SHA-256 remains
  `14f3a03538ce783049ffe8c4e126255eb3f3359e0bdffd80218d5dd9f313d824`.
- Read-only protected verification rechecked all **256** historical sealed files,
  original protected heads/clean status and preserved archives. Original seal
  remains `d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375`.
- Used existing pinned tools: Node 24.19.0, npm 11.17.0, TypeScript 7.0.2,
  Prettier 3.9.10, Rust/Cargo 1.98.1 and installed Wasm target. No dependencies,
  OS work, competing timed benchmarks, nested agents, GitHub writes or pushes.
  SO-04 worktree untouched. Authored formatting/whitespace checks pass.

### Limits and follow-up boundaries

11 incoming scoped files: experiment source/options/tests/harness/README, root
README pointer and appended DEVELOPMENT. Other tracked files remain byte-identical.
No production package changes, protected-original writes, historical evidence
rewrite or frozen planning edits. Preserve this independent snapshot axis when
SO-04/SO-02 later add their own axes; combinations need separate qualification.

This bounded shared-host 10k smoke does not qualify browser/100k/1m final matrix,
precise amortization, general speedup, peak memory/OS reclamation, compact snapshot
pinning, representative biology or production adoption. Metadata acceptance is
observable; inaccessible metadata copy identity/content and unchanged 40m visit /
1m feature stress limits are not newly proven by queries. Parent owns push,
ticket closure and PR32; no task or GitHub state changed here.

## 2026-11-12 — SO04 reconciliation with accepted SO03 (#26 / #25)

### Scope and conflict decisions

From clean isolated SO04 `e6fb0dad67539438e8da570b95c5c533bc82ca21`, ran
`git merge --no-edit experiment/selection-optimization` at accepted SO03 merge
`e9039f4648c48359cd2e19f9149ae276e059db6a`. Content conflicts in `src/index.ts`,
experimental README and this append-only log only. Resolved deliberately:

- Retain SO03's complete `PreparationOptions.snapshotArrayBuilder` control/dense
  axis, control default, detached option validation and pass-through to validation
  for both `Prepared.prepare` and `prepareFixture`. Its source/validation/snapshot
  tests and root README pointer remain byte-identical to accepted integration.
- Retain SO04's opaque compact types/methods/consumers and shared `src/rows.ts`
  builder. `src/{compact,rows,consumers}.ts`, numeric kernels and ordinal Wasm copy
  remain byte-identical to isolated SO04. SO02 may extend shared row builder later;
  no SO02 result-array option added here. No SO05 extraction/SO06 direct counts.
- Keep full prior SO04 DEVELOPMENT as a **64,996-byte prefix**, then the complete
  **14,378-byte** incoming SO03 implementer/merge suffix, then this record. No prior
  sections truncated/rephrased. Experimental README keeps both API/protocol sections
  and explicitly distinguishes isolated timing evidence from changed combined code.
- Reconciliation changes only resolved paths, builder-parametrized public tests,
  new composition tests/types and installed consumer coverage. Production packages,
  schema/generator/fixtures/oracles, original baseline tests, dependencies/protected
  sources untouched; no nested agents, GitHub writes or pushes.

### Actual combined validation

Exclusive receipts under `/data/tmp/opencode/synvista-so/evidence/so-04-reconcile/`;
new handoff `/data/tmp/opencode/synvista-so/handoffs/so-04-reconcile.md`.

- Before merge, new invalid snapshot-option regression failed through both SO04
  backends (actual red02: old SO04 silently ignored third options argument).
  Resolved SO03 option plumbing passes same exact diagnostic test (green04).
  Approved public seam, no new private-field/helper/allocation tests.
- Existing compact lifecycle/identity/error/immutability suite and twelve-seed
  literal/oracle suite now run all **four** control/dense × TypeScript/Wasm cells.
  Compact randomized coverage **2,880 queries** (12 × 3 × 20 × 2 × 2), plus empty,
  one-role-empty, unmatched-only, UTF16, signed-zero, max-safe, self roles, repeated
  selections, input mutation, label-collision snapshots, both disposal orders.
  New composition tests cover omitted/empty options, null/undefined/unsupported
  values and static preparation with option/input mutation plus post-disposal use.
- Combined derivative `npm run build`, `npm run typecheck`, `npm test`,
  `cargo test --offline` pass: strict TS/declarations, unchanged generated contract,
  offline release Wasm/native, **261/261 tests**, **2/2 Rust tests**, exact native
  ordinal parity **30 requests**, no skipped/cancelled/todo.
- Fresh actual tarball/offline independent installation passes **218/218 tests**
  across both builders/backends, including unchanged SO03 snapshot tests, complete
  compact suites and composition regression. Original four-consumer literal checks
  both backends, strict installed snapshot/compact/composition types and separate
  **9 expected negative-type errors** retained (`skipLibCheck:false`, no waivers).
  All **37** regular package members equal tarball = installed = current build.
- Root `npm run check`, `npm run build`, `npm run pack:check`, authored formatting
  and whitespace pass. Tests-first `review-testing` self-review found no remaining
  blocker; not parent independent final review.
- New **untimed** 10k replay uses unchanged SO01 fixture/workloads/oracles across
  both builders/backends: **192** exact row/compact selections, **672** completed
  outputs (four row plus three compact tasks), sink **3921976166** each cell.
  Includes explicit materialization parity. No API handle creation substituted
  for completed consumption; no measurements or claims derived from command wall.

### Preserved evidence and limits

Original SO04 source/dist/native archive reverified SHA256
`d46007001b148813e096468b034859e3c55f390a88e9ac069711152621beed0c`,
`/data/tmp/opencode/synvista-so/preserved/so-04-e6fb0dad6753.tar.gz`.
Old inventory SHA256 remains
`86bcbef474faa33ba5530eb6b4da82475350b8d00eec0cdbdb4de189f96a6ba7`:
**409** entries reverified before merge, then read back via archive for **131**
workspace paths plus **278** unchanged external evidence/handoff files. Old seal,
receipts/handoff/timings never overwritten or reinterpreted as new combined code.

Retained SO04 six timed/eight retention processes belong **only** to isolated
`e6fb0dad`, and SO03 timings belong to its recorded source/manifest. Combined
preparation code differs, so no new combined timing/performance/memory inference
from them. No full timing rerun justified for this API-plumbing reconciliation;
new behavioral and installed-artifact coverage supplies combined correctness only.
No browser, final matrix, 100k/1m, speedup/winner/amortization, renderer/GPU/hardware,
representative-biology or GC/OS-reclamation acceptance. SO08/SO09 still own those
gates. Final reconciliation head must contain current accepted integration ancestor;
parent owns integration/closure/push and final independent review.

## 2026-11-12 — SO04 reviewed integration checkpoint (#26)

### Merge, contracts and history

Starting clean at exact `e9039f4648c48359cd2e19f9149ae276e059db6a` on
`experiment/selection-optimization`, verified incoming
`c3ea7a536a7d065afb278b741621994f2d81b0bd` and its clean SO04 worktree, then
integration ancestry. Ran `git merge --no-ff --no-commit` against that exact head;
no conflicts. Retained the entire incoming DEVELOPMENT as a byte prefix,
including the original **64,996-byte** SO04 prefix and complete **14,378-byte**
accepted SO03 implementer/merger suffix. This appended checkpoint is the only
merger-authored repository change beyond the incoming tree.

- Opaque compact handles retain the exact immutable snapshot/private owned
  ordinals, not identity-string lookups, prepared Context or kernel. Existing
  Wasm output copy stays intact. Constant-size counts are post-selection reads,
  not the SO06 direct-count execution path. Inspection resolves selected positions.
- Complete materialization returns fresh frozen wrappers/three arrays and original
  frozen records; no unbounded cache. Existing immutable row consumers stay usable.
  Prepared disposal rejects new work/releases context/kernel, but retained compact
  selections remain usable and pin the whole snapshot. Selection disposal is
  permanent/idempotent; already returned records/rows remain valid. No immediate
  GC/OS reclamation promised.
- Both preparation entry points retain the independent control/dense snapshot
  option, default and descriptor/diagnostic validation. Incoming implementation,
  tests and README bytes unchanged by merger. SO02 should extend shared
  `src/rows.ts` later; its separate implementer worktree was not touched. No SO05
  extraction, SO06 direct count or retained numeric columns added.
- Read new public tests before source; loaded `review-testing`. Scoped review
  found no blocking defect. Supplementary installed-package checks remain external
  evidence, not a replacement oracle/private-storage acceptance test or final
  independent Standards/Spec review.

### Actual combined validation

Exclusive receipts/full streams/review/source-artifact inventory:
`/data/tmp/opencode/synvista-so/evidence/so-04-merge/`;
handoff `/data/tmp/opencode/synvista-so/handoffs/so-04-merge.md`.

- Root `npm run check`, `npm run build`, `npm run pack:check` passed with existing
  pinned tools. No root behavioral-test script exists; scaffold checks are not
  biological acceptance. Author-only formatting and staged whitespace checks pass.
- Derivative `npm run build`, `npm run typecheck`, `npm test` passed: strict
  TypeScript/declarations, unchanged generated contract, offline release Wasm/native
  builds and **261/261 tests**, no skipped/cancelled/todo. Retained native test
  checks exact oracle ordinals for **30 requests**. `cargo test --offline`: **2/2**.
- Built a new real tarball and installed offline/scripts-disabled into a new
  independent physical consumer. **218/218 public tests** cover compact, snapshot
  and composition behavior across both builders/backends; original four completed
  row tasks also passed both backends. Strict positive declarations pass with
  `skipLibCheck:false`; separate unsuppressed negative compilations produce exactly
  **9 compact +4 snapshot** intended errors (expected exit1 each), not false passes.
  All **37** regular files equal tarball = installed = rebuilt integration;
  tarball SHA256 `003b6737bd2cef0845530de68709ed2a170574954eb7e668b429964fbf44fdd9`.
- **17/17** additional independently authored installed public checks verify closed
  exports/no numeric storage exposure, detached requests/resolved modes, fresh full
  arrays/all-record identity, input mutation, rejected-operation recovery,
  interleaved queries, same-label distinct snapshots and both disposal orders.
- New **untimed** installed 10k replay uses retained SO01 generators/oracles:
  **192** row/compact selections, **672** completed outputs, both builders/backends,
  per-cell sink **3921976166**. Fixture/workload hashes unchanged; sparse/medium
  coincide at10k. No new latency/memory samples; command durations are not evidence
  of query performance.
- Reverified original **409** inventory entries using the retained archive index;
  unchanged originals where available, archived bytes for changed workspace files.
  Original inventory SHA256
  `86bcbef474faa33ba5530eb6b4da82475350b8d00eec0cdbdb4de189f96a6ba7`.
  Reverified reconciliation **175** entries, inventory SHA256
  `a733210fb349536e42d3ebf785cf2dd2813fb71ccd9cfb8d65caa6cc67cf52b6`.
  All **63** original measured hashes match archived `e6fb0dad` source/artifacts;
  all **137** reconciled archive files other than this log match current integration.
- Read-only before/after protected checks confirm original **256** sealed files,
  archives and protected heads/clean status unchanged. Complete outside-delta byte
  guard and exact authorized root README pointer retained. Schema/projection,
  generator/types, fixtures/oracles, snapshot boundary and numeric kernels untouched.

### Evidence identity and limits

Original SO04 six timed/eight retention processes belong **only** to
`e6fb0dad67539438e8da570b95c5c533bc82ca21`, archive
`/data/tmp/opencode/synvista-so/preserved/so-04-e6fb0dad6753.tar.gz`, SHA256
`d46007001b148813e096468b034859e3c55f390a88e9ac069711152621beed0c`.
Its manifest `ae5b2b44e08293cf4111de66b9ed8b7f110663db316f42f5fd85239f152e2077`
is not the measured identity of changed combined preparation code. No measurement
rerun solely for integration and no relabeling of historical timings/memory.

Existing Node24.19.0/npm11.17.0/TS7.0.2/Prettier3.9.10/Rust-Cargo1.98.1 only;
no new dependencies, OS installs, nested delegation, protected writes, historical
evidence edits, GitHub operations or pushes. No browser/final combinations,
100k/1m matrix, speedup/winner/amortization, peak memory/reclamation, hardware,
real-biology or rendering/GPU acceptance. SO08/SO09 own final combinations and
qualification; parent owns final independent review, closure/push/PR.

## 2026-11-12 — SO05 atomic compact batches and completed geometry (#27)

### Scope, seam and decisions

Started in parent-created clean `experiment/so-05-coordinates` worktree at
`36e5fd14c82900370311f74b0ab4c6a0ba16a549`; verified accepted integration ancestor
before edits. Read SO22/27, workflow, buffer-validation semantic probes, accepted
SO04 implementer/merger handoffs, architecture/GLOSSARY/ADRs and frozen SO01
geometry/checksum contract. Loaded `tdd` / `review-testing`; public prepare →
compact selection → **completed geometry** seam already approved. No nested
agents/GitHub/push/dependency/OS installs/protected writes/production migration.
SO02 independently owns shared `src/rows.ts` and result-builder option plumbing:
SO05 never edits that builder or preparation semantics; later reconciliation must
preserve both snapshot/result axes and complete DEVELOPMENT history.

- Added one **atomic** `CompactSelection.extractCoordinates(CoordinateBatch)`:
  three explicit query/subject/pair start/count/output slots, not three operations
  that could partially write before a later invalid role. Selected ranges are
  zero-based, safe-integer bounded, support explicit partial/end/empty batches;
  negative zero denotes zero. Float64 `[start,end]` bounds preserve exact base-pair
  positive-length half-open intervals, safe/max-safe values and signed zero.
  Uint32 pair endpoints address the **complete respective selected roles**, not
  snapshot ordinals or feature batch positions. Unmatched role features, canonical
  supplied pair order, alternatives and different self-role subsets survive.
- Accepted output domain: attached/fixed/nonshared ArrayBuffer backing only.
  Reject detached/shared/growable/resizable (even fixed in-bounds views). Captured
  intrinsic brand/getters/values validate real type, actual buffer, view capacity,
  offset and attachment, bypassing ordinary/shadow getters/methods. Genuine foreign
  views/subclasses work; `instanceof`, tags and caller methods are not authority.
  Containers accept ordinary/null-prototype own enumerable data slots only;
  descriptor inspection never invokes getters. Proxy/pre-import intrinsic tamper
  sandboxing is explicitly out of scope.
- All slots/ranges/storage/types/capacities plus all nonempty written-byte
  intersections preflight before the first write. Overlapping unused capacity,
  touching/empty footprints accepted; mixed Float64/Uint32 written overlap rejects.
  Every requested endpoint establishes integer/Uint32/selected-role bounds before
  writing. No caller property/method reads after preflight; fixed nonshared storage
  cannot detach/resize concurrently in this synchronous ordinary-object domain.
  Rejections preserve caller bytes and public selection behavior; recovery works.
- Private lazy two-map scoped-ID → selected-local index lookup builds on first
  nonempty pair extraction, one entry per selected role feature (including unmatched).
  Account construction inside fresh extraction, engine-managed retained map/key
  overhead separately from raw byte formulas, release with selection. No full row,
  coordinate or endpoint cache; no raw private buffers/live Wasm views escape.
  Coordinates read canonical frozen **rows** directly, not new numeric columns.
  SO07 owns the independent consumer-column comparison. Existing ordinal copy,
  snapshot pinning, both disposal orders and permanent disposal remain unchanged.
- `consumeCompactCoordinates(selection, workspace, output)` completes all four
  frozen SO01 geometry arrays/checksum using bounded caller raw batches and separate
  caller output allocation. Validates all seven workspace/output slots and written
  ranges before any mutation. Output-sized final geometry arrays are demanded useful
  work, not selected record arrays or dataset columns. Exact supplied view references,
  nonzero offsets and untouched tails preserved. Output bytes `32*(q+s+p)`; compact
  raw batch writes `16*(q+s)+8*p`; buffer capacity/allocation reported separately.
- `consumeRowCoordinatesInto(rows, output)` supplies the same reused-output useful
  geometry/checksum for canonical row selections. Original SO01 allocating consumer
  untouched. This comparator uses output preflight/indexed stores versus SO01
  per-stride `set`: not a pure allocation-only causal estimate. It does not validate
  arbitrary forged structural row selections. Literal geometry remains288bytes,
  checksum **944682682**; midpoint rounding still normal binary64 near safe limit.

### Affected files and source-of-truth boundaries

New `src/coordinate-batch.ts` encapsulates row-backed extraction and complete buffer
preflight. `src/compact.ts` adds opaque method/lazy private access state;
`src/consumers.ts` adds completed compact/reused-row consumers;
`src/index.ts` only extends exports, no preparation/query change.
New `test/coordinates.test.mjs`, `coordinate-consumer.test.mjs`,
`coordinate-parity.test.mjs`, `coordinate-types.ts`, `coordinate-smoke.test.mjs`;
`scripts/coordinates-packed.mjs`, `coordinates-smoke.mjs`; experimental README
documents precise API/storage/lifetime/measurement. Root log appended only.
Schema/projection/generator/generated types, frozen generators/oracles, input/
snapshot validation, kernels/Rust, shared rows builder, production packages,
dependencies and historical sources/evidence unchanged.

### Actual red/green, review and validation

Exclusive external evidence `/data/tmp/opencode/synvista-so/evidence/so-05/`.
Command receipts preserve full stdout/stderr and failures, not just summaries.

- Actual red before implementation for raw literal batch, completed compact
  geometry and reused row comparator (`red-*` / `green-*`). Broader public matrices
  verify byte-exact all-or-nothing failure and later recovery; no private helper/
  allocation-call mocks. Test literals initially reversed two pair orders; corrected
  expectations to established canonical supplied order, no production fix. Formatter
  moved two type-error sites; moved directives to actual properties, no compiler
  waiver. Both failed receipts retained.
- Final isolated root `npm run check`, `npm run build`, `npm run pack:check`, explicit
  experimental Prettier and `git diff --check`: pass. Root has no biological test
  script; its scaffold checks are not biological acceptance.
- `final-isolated-experiment-validation`: build/strict declarations/typecheck,
  offline release Wasm/native, **611/611 tests**, no skips/cancelled/todo;
  `cargo test --offline` **2/2**, unchanged exact native ordinal parity30requests.
  New seeded independent geometry parity:4seeds ×3kinds ×12requests ×4 backend/
  snapshot cells = **576 selections**, raw/row-reuse/compact geometry all compared
  to unchanged independent SO01 oracle/BigInt consumer oracle. Additional literals:
  long/touching,32/40bit/MAX_SAFE_INTEGER/-0,UTF16/scoped/self,unmatched/empty,
  partial/tails/offsets,brands/shadows/foreign storage,mutation/interleaving/lifetimes.
- Real tarball/offline physical independent install (`packed-final/`), **355/355**
  public runtime tests with both backends/snapshot builders and original SO01
  geometry. Strict installed positive declarations (`skipLibCheck:false`), exactly
  **8 unsuppressed intended negative errors**, no any/skip/ignore waiver. Tarball
  SHA256 **fa966dba424162011e5451de3f6aedd10ea1ee4699d0ad844840c07a4ebc6623**.
- Loaded review-testing; tests-first implementer review `review-testing.md`:
  Approve in stated scope, not final independent Standards/Spec review. Public
  encapsulation assertions observe only exports/handle/receipt, not private layout.
  Original256file seal, archives and protected heads reverified unchanged.

### Completed smoke, allocation/copying and memory — isolated identity only

Accepted `smoke-final/`, protocol `so-05-coordinate-smoke-v2`, manifest SHA256
**2dad68ccff5cdc02d1292ca2c502523cec527892fb1c77cdfe63475d5fe0afa8**.
`locked-coordinate-smoke-final` command actually uses
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`; no concurrent SO05
commands during run. All **72** measured source/artifact hashes are independently
retained/read back in `smoke-final-measured-bytes.tar.gz` / provenance JSON.
Earlier `smoke/` v1 preserved/superseded after clarifying comparator causality;
its72originalhashes also archived/read back, never relabeled asv2/current source.

- Six independent Node processes,3/backend,10k fixed seeds, sparse/medium/broad
  (sparse=medium at10k), three candidate blocks rotate: original allocating row,
  reused row, compact64record raw batches. **432 individual samples**, **108 fixed
  batches /1,296 completed operations**, **432 separate diagnostics**, **432
  repeated-existing samples**,216warm-ups +54existing-selection initial consumptions.
  Primary includes fresh query +all extraction +complete useful geometry/checksum;
  first private map construction inside boundary, disposal separate. Successful
  Result unwrap branches `!ok`; no eager JSON/assertion in timing. All exact
  independent preflights/checksums pass; six sinks **2231015786**.
- Output/workspace allocations separately timed for reused candidates, output
  reused per request; original allocating row consumer stays unchanged. Diagnostic
  phases not additive medians; batch p95 not individual p95; warmed-map repeated
  selection separate. Shared-host observations only: prep TS82.976–94.860ms,
  Wasm90.387–100.592ms. Broad per-trial median ranges row/reuse/compact:
  TS1.343–1.558/1.333–1.493/1.424–2.766ms;
  Wasm1.303–1.411/1.191–2.232/1.481–2.358ms. No speedup claim required or made.
- Twelve dedicated retention processes (backend ×3candidates ×2disposal orders),
  input dropped after prep, two-GC requests/point, zero/one/four selection stages,
  before/after extraction maps, one final geometry output/workspace, disposal/drop.
  Broad625query +626subject +600pairs: geometry**59,232bytes**, compact raw writes
  **24,816bytes**, scratch capacity**2,560bytes**, ordinals**7,416bytes/selection**,
  **1,251 private map entries/extracted selection** plus engine-specific key/map
  overhead. Not zero-copy, not whole-snapshot elimination, heap deltas not map size.
  Raw heap/RSS/external/arrayBuffer points and TS-estimate/Wasm-capacity accounting
  retained. GC/disposal not exact retained/peak/OS-reclamation proof.

### Limits and follow-up discipline

Existing Node24.19.0/npm11.17.0/TS7.0.2/Prettier3.9.10/Rust-Cargo1.98.1 only.
No browser/100k/1m/final combinations, winner/amortization, maximum resource ceiling
allocation, hardware/representative-biology or renderer/GPU/input-to-frame claim.
SO08/SO09 own those gates; SO07 columns must hold this raw/output semantics fixed.
Any later reconciliation changes measured source identity: preserve isolated timings
above and independently check actual combined source/installed artifact, never call
old smoke a measurement of new option plumbing. Parent owns final independent
review/integration/closure/push/PR; latest accepted integration must be ancestor
before handoff. Full DEVELOPMENT history and independent option axes must survive.

### SO05 isolated test-quality follow-up

After the first scoped commit, added whole-backing assertions for **actual replaced**
late endpoint buffers (signed/floating/short/shared/resizable) and an overlapping
mixed-output backing including exterior bytes. Earlier generic invalid-call tests
held original buffers before replacement, proving earlier-output atomicity but not
every replacement's bytes. This strengthens the same public seam, no implementation
or measured byte change. Separate installed checks also verify shared backing cannot
spoof fixed ArrayBuffer via prototype, inherited poisonous subclass getters, row
comparator last-output preflight, zero-footprint workspace alias and closed private
subpath exports: **21/21** external checks passed. Preserve earlier611/355 receipts
as historical isolated counts; later validation records these extra cases separately.

## 2026-11-12 — SO02 reconciliation with accepted SO04 compact integration (#24 / #26)

### Scope, decisions and source-of-truth boundaries

Resumed the same isolated `experiment/so-02-results` worktree at exact clean
`873e8ccabaefdefb304660c77f9708cfe7bb0e8c`. Verified accepted integration
`36e5fd14c82900370311f74b0ab4c6a0ba16a549` and common ancestor
`e9039f4648c48359cd2e19f9149ae276e059db6a`, then started an explicit no-ff merge.
Preserved every prior DEVELOPMENT line from both parents without replacement or
deletion; independent snapshot/result options and all accepted compact APIs remain.

- Resolve the `rows.ts` add/add with **one shared materializer** retaining both
  control Array.from/subarray and indexed-fill reference gathering. Public
  `Selection` extends `SelectionDescription`; no duplicate compact implementation,
  public ordinal storage or alternate row contract.
- `selectCompact` and `profileCompactQuery` pass the prepared `resultArrayBuilder`
  through a required internal argument. Compact private State captures the choice
  with the exact immutable snapshot/owned ordinals, not a prepared Context/kernel.
  Explicit `.materialize()` and `consumeCompactFullRows` therefore honor the same
  builder after prepared disposal. Input/options mutation cannot change it.
- Control remains default; `snapshotArrayBuilder: control | dense` and
  `resultArrayBuilder: control | indexed-fill` stay independently selectable in
  both prepare entry points. Eager queries and separate gather/freeze diagnostics
  remain available. No change to request/fixture validation, snapshot traversal,
  kernels, initial Wasm ordinal copy or completed consumer logic.
- Preserve fresh frozen wrappers/three role arrays, canonical record identity and
  order, alternatives/unmatched/self roles, exact modes and structured diagnostics.
  Prepared disposal releases context/kernel and rejects new work; compact selections
  retain whole snapshots until permanent/idempotent selection disposal. Returned
  immutable rows/records survive. No cache/deep clone/reclamation guarantee.
- SO05 owns extraction in a different worktree. Coordinate consumption here uses
  explicit materialized rows for compatibility only, not a compact extraction API.
  No direct count, retained columns, production/dependency/planning changes.

### Validation checkpoints and review

All new receipts are exclusive to
`/data/tmp/opencode/synvista-so/evidence/so-02-reconcile/`; handoff is
`/data/tmp/opencode/synvista-so/handoffs/so-02-reconcile.md`. Old evidence is not
overwritten. Loaded `tdd` and `review-testing`, using the already approved public
prepare → eager/compact selection → completed-consumer seam.

- Actual first red against old built interface: `selectCompact` missing on both
  backends. After reconciliation, the same completed-combination tracer passed.
  Broader preserved-contract coverage adds **130** public tests: both backends ×
  both snapshot builders × both result builders, every completed task, all-record
  identity/fresh freezing, options/input mutation, invalid/recovery, interleaving,
  same-label snapshots, both disposal orders, empty/touching/long/self/max-safe/
  signed-zero/UTF-16 cases. No private storage/helper/allocation-call assertions.
- Combined derivative build/typecheck/**482 tests** and `cargo test --offline`
  passed at the pre-handoff checkpoint: strict declarations, offline release
  Wasm/native builds, Rust **2/2**, original exact native ordinal parity **30**
  requests, no skips/cancelled/todo. Root scripts, final-source pack and byte/scope
  guards are rerun before clean handoff; exact final receipts are external.
- A real tarball installed offline into a separate physical Node consumer passes
  compact/snapshot/result and new combined runtime suites. Strict positive and
  separately unsuppressed negative compiles use `skipLibCheck:false`:9compact,
  5result,4combined and4snapshot errors with intended categories. No type waivers;
  expected failing compiles retained explicitly, not misreported as successes.
- Untimed installed10k replay covers **8 cells**, **384 regular selections**,
  **1,728 completed outputs** and **384 diagnostic queries**. All exact outputs
  match unchanged SO01 brute-force/BigInt oracles; sink **2449053256** in each cell.
  Same fixture/workload hashes; sparse and medium coincide and are labeled. Profile
  durations/command wall times are not benchmark samples. No timing run added.
- Tests-first self-review records no blocking issue; not the parent's independent
  final review. Public outputs establish equivalence, while scoped source review
  verifies builder plumbing because equivalent gather loops cannot be identified
  from rows alone. Replay now counts actual diagnostic calls and snapshot negative
  compiles check exact categories as well as counts.

### Historical evidence, affected files and limits

Original SO02 **519-entry** inventory remains SHA256
`89074275d26eb8b6078b179adb48598b5b1289f16f8ded1efbddb4b80561d5e2`.
Archive-aware readback uses preserved original source/dist/native archive
`/data/tmp/opencode/synvista-so/preserved/so-02-873e8ccabaef.tar.gz`, SHA256
`96b60500f6371a6dc74d5cac3d9fdab69733a8e8e2fb4c93e75acfcfe22e95d0`.
The old `79b98b…` timing manifest measures **only archived873e8cc**, not this
reconciled combination. No relabeling, pooling or silent combined timing claim;
new source/artifact snapshot, byte readback and inventory are sealed separately.

Check `src/{index,compact,rows}.ts`, new `test/result-compact{.test.mjs,-types.ts}`,
`scripts/{packed-result-compact,replay-result-compact}.mjs`, root/experiment README
and this appended record. Incoming `input.ts`, `shape.ts`, consumers, contracts,
generators, kernels, fixture/oracles and baseline tests remain byte-identical.
Complete prior records and old handoffs/evidence remain intact. Latest integration
is merged again before completion; exact head/ordered parents/clean ancestry and
actual final checks appear in the handoff.

Existing toolchain only; no nested agents, GitHub operations, pushes, protected
writes, OS changes or dependencies. No combined performance/memory measurement,
browser/100k/1m/final matrix, speedup/winner/amortization, peak/GC/OS-reclamation,
hardware/real-biology/rendering/GPU or production-adoption acceptance. Inaccessible
arbitrary metadata copy identity/content and extreme resource limits are not newly
exhaustively tested. SO08/SO09 own final combination qualification/measurement;
parent owns independent review and integration/closure/push/PR.

### Final reconciliation validation before commit

Final root `check`, `build`, `pack:check`, derivative build/typecheck/**482tests**,
Rust **2/2** and original native **30-request** parity all pass. New
`packed-final/` independently installs the actual tarball offline and runs
**438 public runtime tests** (218compact/snapshot +90result +130combined), original
four row tasks on both backends and strict positive/negative declarations.
All **37 package members** match tarball = physical installation = current source/
build, SHA256 `5342c5d9ba31955c11415944d843933760e2adbb3fdec6077bf60bb2b19008ab`.
Fresh untimed replay retains the same eight cells/counts/checksums; the earlier
`packed/` directory remains an intermediate receipt, never overwritten.

Source guards verify **98 incoming files** outside the15-path SO02 delta unchanged,
all prior DEVELOPMENT lines from both parents preserved in order, root README
outside the experiment pointer unchanged and no extraction changes. Archive-aware
old519readback passes (501current originals,18archived changed workspace files;
all131archive members checked), and all256historical protected files/heads/archives
still match their seal. One external receipt wrapper hit a report/name collision
after its guard had passed; failure retained and rerun with exclusive distinct
names (`receipt-note.md`). No old evidence overwritten or check failure hidden.

## 2026-11-12 — SO02 integration checkpoint (#24)

### Scope, decisions and preserved boundaries

Verified exact clean integration `36e5fd14c82900370311f74b0ab4c6a0ba16a549`
is an ancestor of whole reconciled SO02 `41215a225c68bf42b5fa6ceb182c7ceaa25f6fe4`.
Reviewed new public result/compact runtime and declaration tests before source,
loaded `review-testing`, then applied `git merge --no-ff --no-commit` without
conflicts. Preserve every prior DEVELOPMENT line from both parents and original
SO02 history; this checkpoint is append-only.

- Keep all experimental implementation/tests/scripts/docs byte-identical to the
  incoming head. One shared `src/rows.ts` retains control/indexed-fill gathering,
  final freezing and canonical frozen-record identities. Regular and profiled
  compact creation capture the result builder in private state with exact snapshot
  and owned ordinals; materialization remains valid after prepared disposal.
- Independent snapshot/result axes and control defaults remain in both preparation
  entry points. No cache, deep clone, raw numeric storage exposure, lifetime change,
  extraction implementation or removed Wasm ordinal copy. SO05 stays in its own
  worktree. Coordinate compatibility here explicitly materializes rows.
- Retain the exact target root README seven-line pointer/disclaimer, rather than
  the incoming expanded pointer: the scope guard authorizes only that exact text.
  The experiment README retains its complete combined documentation. No production,
  dependency, OS, frozen planning or other-slot changes.
- Complete scoped byte guard verifies **111 incoming files** unchanged outside the
  two root docs; **99 target files** outside the14-path final delta unchanged.
  Acquired schema/projection/generated types, generator, fixtures/oracles, baseline
  tests and numeric kernels retain sealed bytes. Shared request/snapshot/consumer
  files remain exact target/incoming bytes, including corrected mode semantics.

### Actual combined validation and retained evidence

New full command streams, scripts and reports live only under
`/data/tmp/opencode/synvista-so/evidence/so-02-merge/`; exact committed identity,
source/artifact readback and inventory are recorded in
`/data/tmp/opencode/synvista-so/handoffs/so-02-merge.md` after commit.

- Root `npm run check`, `npm run build`, `npm run pack:check` pass; root has no
  behavioral test script. Derivative `npm run build`, `npm run typecheck`, `npm test`
  pass: **482/482 tests**, no skipped/cancelled/todo, offline release Wasm/native
  builds, unchanged generated contract and original native exact ordinal parity
  for **30 requests**. `cargo test --offline`: **2/2** Rust tests. Final root and
  derivative checks are rerun after this appended checkpoint before commit.
- New real tarball independently installed offline/scripts-disabled passes
  **438/438 public runtime tests** (218compact/snapshot +90result +130combined),
  original four completed row tasks on both backends and strict declarations with
  `skipLibCheck:false`. Separately unsuppressed negative compiles yield exactly
  **9 compact +5 result +4 combined +4 snapshot** intended errors; independent guard
  checks file/line/code, not merely failure exit. Extra no-directive/no-waiver strict
  positive consumer passes. All **37** package files match tarball = installed =
  current rebuilt source/artifacts, tarball SHA256
  `5342c5d9ba31955c11415944d843933760e2adbb3fdec6077bf60bb2b19008ab`.
- **17/17** independently authored installed public seam checks pass: closed
  internal exports, regular/profiled compact materialization after prepared
  disposal, fresh immutable arrays/record identity, independent retained lifetimes
  and accessor-safe rejected-request recovery across all eight combined cells.
  Initial external harness used CommonJS resolution for the ESM-only root export;
  failed before assertions. Initial bytes/full failure retained, corrected only
  external harness to bare ESM import, reran successfully (`receipt-note.md`).
- Untimed installed10k replay: **8** backend/snapshot/result cells,
  **384 regular selections**, **1,728 completed outputs**, **384 diagnostic queries**,
  sink **2449053256** in each cell. Unchanged brute-force/BigInt oracles and fixture/
  workload hashes; sparse/medium coincide at10k and remain labeled. Command/profile
  durations are not benchmark samples; no new timing or memory workload.
- Read back original **519-entry** inventory and reconciled **412-entry** inventory,
  the latter SHA256
  `c726d8d92728a86da9e0ada7a07d4664921207651a20ac7ece2aa380a013d7d3`.
  All **147** preserved incoming archive members verify, archive SHA256
  `9dd3d0650045e955b15c1aa3d209333e243c4621935206695f5a69dfddb31c76`.
  All **60** historical measured hashes match archived original873e8cc, not new
  combined code. Read-only before/after seal checks retain all **256** protected
  files, archives and protected heads/clean state. No old evidence overwritten.

### Limits and follow-up ownership

Scoped merger review is not the parent's final independent two-axis review.
Equivalent public output cannot identify a gather-loop choice; private builder
plumbing is source-reviewed, never proved by allocation-shaped tests. No timing
rerun merely for integration and no historical measurement relabeling. No browser,
100k/1m/final matrix, stable speedup/winner/amortization, memory/GC/OS-reclamation,
controlled hardware/real-biology/rendering/GPU or production-adoption acceptance.
Inaccessible arbitrary metadata identity/content and extreme resource limits are
not newly exhaustively established. Live compact selections still pin snapshots.
SO08/SO09 own final combination qualification; parent owns final review and
push/PR/closure. No nested agents or GitHub operations; existing toolchain only.

## 2026-11-12 — SO06 direct region counts (#28)

### Scope, contracts and decisions

Started clean isolated `experiment/so-06-counts` in `/data/tmp/opencode/synvista-so/so-06`
at accepted integration `ff32ed545d24bcbf08b9900aa56bc3637e69c1bd`, verified ancestor
before edits. Read operational #22/#28, workflow/count map/merge focus, architecture,
GLOSSARY/ADRs and current APIs/tests first. Loaded `tdd` at the already approved
prepare → selection/direct query → completed-consumer seam; no new private seam.
Only experimental derivative source/tests/harness/README and this append-only log;
root README exact pointer, production, structural authority/generator, fixture/
oracles, sealed originals, dependencies and SO05 worktree untouched.

- `Prepared.countRegions(request): Result<RegionCounts>` returns a fresh frozen
  scalar description (dataset/revision/resolved modes) plus separate query-feature,
  subject-feature and canonical-pair totals. Same shared corrected request check,
  live-handle/role/bounds/half-open/safe-integer semantics as eager/compact queries.
  Count values retain no snapshot/kernel/numeric buffer, survive later calls and
  prepared disposal; new work after disposal fails before request inspection.
- Both TS and safe Rust count traverse existing augmented subject trees, mark all
  qualifying absolute feature ordinals and increment subject totals, then traverse
  query trees and existing CSR adjacency to count every pair with marked endpoint.
  Include unmatched role features/all alternatives, keep self roles separate.
  No selected Q/S/P lists, full rows, result-sized ordinals or pair sort for count.
  Existing O(N) u32 membership marks/trees/CSR are reused; new per-call storage is
  fixed counters/closures/tuple/result plus O(log largest role tree) recursion.
  Work depends on visited nodes and selected-query adjacency, **not constant time**.
- Selection and count share unchanged nonzero uint32 generation advance/clear;
  wrap clears all N marks and resumes at one. Existing selector walk/order/pair
  assembly unchanged beyond factoring identical numeric validation/generation.
  Normal mixed calls tested; 2^32-call rollover is source-reviewed, not forced via
  private-field injection. Rust count borrows index fields separately from mutable
  marks; no unsafe lifetime/pointer shortcut or collection to satisfy borrowing.
- Checked private Wasm ABI adds `qb_count` success flag (1 even for valid empty,
  0 invalid/no kernel) and `qb_counts` fixed three-u32 storage. JS obtains a fresh
  post-call view, immediately copies scalar values; none of its view/buffer/pointer
  is public. Existing full-selection `.slice()` copy remains untouched. Count
  drops prior Rust ordinal output/reset counters; committed memory capacity need
  not shrink, allocator/GC/OS reclamation is not promised.
- `consumeDirectCount` consumes the exact same three totals/FNV receipt as row and
  compact counts. Separate `profileCountQuery` exposes request/count (including
  fixed Wasm scalar read)/result phases only; diagnostic medians are not additive.
  Native `--count` and `--count --dump` invoke real Rust count, while original
  ordinal dump/timed mode stay available. Native timing excludes JS completion.
- Keep independent `snapshotArrayBuilder` control/dense and `resultArrayBuilder`
  control/indexed-fill/defaults. Compact/profiled compact captures builder/private
  owned ordinals/exact snapshot and materializes fresh frozen rows after prepared
  disposal. No cache, clone, retained numeric columns, extraction or lifetime change.

### Actual validation checkpoint

Receipts/full streams `/data/tmp/opencode/synvista-so/evidence/so-06/`; final exact
source/artifact/inventory/readback and head/ancestry handoff are retained separately.

- Actual red→green slices: missing direct-count API (`02`→`04`), missing completed
  direct consumer (`05`→`06`), actual native count mode (`08`→`09`), missing count
  diagnostic (`12`→`13`). Native first harness07 used URL instead of pathname and
  failed before mode; corrected harness and retained both failures. Initial matrix10
  expected invalid-interval for known-bound overflow; fixed only that mistaken
  test literal to existing out-of-bounds; all failures/streams remain preserved.
- Derivative build/typecheck passes strict TS/declarations, unchanged generated
  contract, offline release Wasm/native. Full locked `npm test` (`18`) **564/564**
  tests, no skips/cancels/todo; **82** new SO06 tests beyond accepted482. Public
  matrices cover all eight backend/snapshot/result cells, twelve seeded datasets ×
  three selectivities ×20requests (**5,760** scenarios), each interleaving two direct
  queries, compact and rows against independent oracle. Exact empty/one-empty/
  unmatched/alternatives, long/touching/max-safe/-0/UTF16/scoped/self/role cases,
  failed-operation recovery, stable earlier rows/selections, identity-label collision,
  input/options mutation and both disposal orders. Preserved compact builder capture
  verified with original frozen identity/fresh arrays after prepared disposal.
- Offline Rust debug **4/4** and release **4/4** tests (`16`), actual numeric arg
  rejection/recovery/valid-empty ABI status, `cargo fmt --check` pass. Native new
  literal +30seeded request exact count/ordinal parity, original acquired 30request
  ordinal parity retained unchanged. Full suite lock includes original native
  timing call. Separate actual native timing receipt follows under common lock.
- Root `npm run check`, `npm run build`, `npm run pack:check`, whitespace pass (`15`);
  scaffold checks are not biology acceptance. Real tarball installed offline into
  separate physical consumer (`19`) passes all retained snapshot/result/compact
  runtime and new count matrices, strict positive/negative declarations with
  `skipLibCheck:false`, no casts/waivers. Six intended count negatives checked by
  exact codes/categories plus separate no-directive positive compile.
- Loaded `review-testing`, tests-first **self-review**, addressed different-
  annotation self, unsafe/fractional request, all-axis diagnostic/lifetime and
  memory harness closure-root gaps. No helper/private-layout/allocation-hook tests;
  not the parent's independent final two-axis review. Protected precheck confirms
  all256 sealed files/archives/heads unchanged. Final readback follows.

### Measurement and storage rules

`scripts/count-smoke.mjs` freezes source/artifact/native/workload/output identities,
control preparation axes, same10k requests and all three completed count routes.
Three independent trials/backend, rotating three-candidate starts within each
backend, alternating backend order; identical4warmups/8individual/2batches(16/16/4)
per cell. Useful query+three-total checksum work stays timed; exact independent
preflight and assertions outside timing, no success serialization. Disposal and
diagnostics separate, batch retention labeled. Every timed workload uses exclusive
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`; no competing timing.

Twelve separate backend/route/disposal-order memory processes retain0/1/4 outputs,
32fresh queries with4retained, then disposal/drop under identical input-drop/two-GC
policy; no oracle rows/compact full materialization pinned. Source review supports
no output-sized count lists; point memory cannot prove exact allocations. Fixed
Wasm counters12bytes are not JS-object size. Compact payload4(3+Q+S+P) pins whole
snapshot; rows retain references; scalar count results do not pin snapshot. TS
kernel estimate (`28N+8M+16T+4`) and Rust element payload
(`20N+U(N+1)+(4+U)M+(U+8)T`) exclude overhead/Vec capacity; Wasm reports committed
capacity instead. Existing marks4Nbytes reused, no extra count-sized workspace.
Prior ordinal-output→count transition separately labeled; capacity can stay high.

Affected files: `src/{index,kernel,consumers}.ts`, `rust/{lib,native}.rs`, new
`test/count*`, `scripts/{count-smoke,count-native,packed-counts}.mjs`, experiment
README and this log. Shared-host Node smoke only, not browser/100k/1m/final matrix,
general speedup/winner/amortization, peak/GC/OS reclamation, biological/hardware/
rendering/GPU or production acceptance. Latest integration is merged before final
handoff; historical smoke identity stays separate if combined source changes.
Parent owns integration/ticket closure/PR/final review. No nested agents, GitHub,
push, dependency/OS installations or protected writes; existing tools only.

### SO06 measured-source results and final readback

Committed isolated implementation `ef9b3d4a884833033313be6ac8b6f4e9fd8d5e12`;
pre-smoke latest-integration merge (`21`) already up to date at acceptedff32ed5.
Archived clean source/dist/native before timings as
`/data/tmp/opencode/synvista-so/preserved/so-06-ef9b3d4a8848.tar.gz`, SHA256
`ab519261df7cca3d846b17d6dc661e3e777905dffdee8fe9fc66bed401328c95`.

Actual locked count smoke (`24`): **6timed +12memory processes**,54cells,
216warmups,**432individual samples**,**108batches/1,296operations**,**432separate
diagnostics**. Every exact preflight/output/checksum matched; all6sinks397320139.
Manifest `5254c3fa2f60f291727cb0b4aa3ae3847e852681d4de7c17e44c2797e9a63063`,
**73measured source/artifact/native hashes**. Independent readback (`25`) verified
complete file set, all hashes/fixture/workloads/outputs, every raw total/checksum,
summary statistic, within-backend candidate rotation and all12memory processes.
`measurement-notes.md` preserves raw-derived ranges, regressions and limitations.

Broad completed individual three-trial median ranges(ms): TS row.119346–.122296,
compact.046039–.047089,direct.024889–.025949; Wasm row.084248–.093667,
compact.017160–.019199,direct.019569–.020659. **Wasm direct regresses slightly versus
compact**; medium also overlaps/regresses. No uniform speedup, winner/default or
amortization claim. Preparation wall97.360–106.973msTS /93.870–106.473msWasm,
separate; sparse=medium10k, diagnostics/batch p95 not substituted for primary latency.

Broad memory totals625query/626subject/600pairs,checksum3054660885. Compact
private ordinal7,416bytes/result; direct no returned numeric buffer, fixed3count
ABI12bytes is not JS object size. 0→1→4retained→32fresh queries ArrayBuffers:
TS compact542111→549527→571775→571775 vs direct542111unchanged;
Wasm compact143615→151031→173279→173279 vs direct143615unchanged. Prepared-first
four-live heapUsed after prepared disposal: compact9,493,248TS /9,464,256Wasm;
direct5,856,200TS /5,698,392Wasm bytes. Point observations only, not exact allocation,
peak or reclamation proof; TS direct buffers dropped one stage later. All raw
RSS/external/heap/ArrayBuffer/disposal-order points retained. Prior-ordinal→count
transition left Wasm2,162,688committed capacity unchanged as documented.

Actual native locked (`23`) count and ordinal modes each30requests,3warmup passes,
30individual numeric samples/mode; exact independent dump/checksum parity:
counts4603876481603512966,ordinals8630365145353174958. BinarySHA256
`8ceb36fe7e4eecdd847d95d54ca094cd869015316729c46aeee31283a133c28b`.
Numeric scope stays narrower than completed JS. No competing SO06 timed workload.

Original measured README/source remain archived. This results-only append changes
root development log, not the73measured files; any later merged SO05 source must
keep old smoke identified separately and use new combined correctness checks,
never silently relabel old timings. Final clean exact head/parents/integration
ancestry, actual final root/derivative/packed results, full artifact/inventory
readbacks are in `/data/tmp/opencode/synvista-so/handoffs/so-06.md`.

Final-source root check/build/pack (`26`), derivative build/typecheck/offline
debug+releaseRust4each/fmt (`27`), locked suite**564/564** (`28`) pass. Fresh final
tarball/offline installation (`29`) passes **516public runtime tests** (438retained
snapshot/result/compact +78count), original4row consumers/both backends, strict
declarations and9compact+5result+4combined+4snapshot+6count intended unsuppressed
negative errors; separate no-directive/no-waiver positive count compile passes.
All**37package members** equal tarball=physical install=current source/build,
SHA256 `13e69f2f1dee07b1d1aea982f741057115e2854c9f59d4fa9d5df67dc0bda8c1`.
Rebuild preserves measured73file hashes. Before/after protected seal check (`30`)
verifies all256original files/archives/heads. Byte/source guard (`20`) verifies
**106base files** unchanged, full oldDEVELOPMENT prefix preserved, exact rootREADME,
normalized unchanged TS/Rust selector and existing Wasm owned slice/timing paths.
Readback (`34`) validates34completed receipt records/68streams and all154archived
files. External readback harness32used plural rather than actual singular result-
array receipt filename;33failed to recognize old harness's unflagged intentional
negative compile. Corrected external readback only, retained both failed streams;
34passes exact expected negative categories/counts. No implementation failure hidden.

## 2026-11-12 — SO05 reconciliation with accepted SO02 integration (#27)

### Decisions, scope and preserved boundaries

Merged only the explicitly accepted integration
`ff32ed545d24bcbf08b9900aa56bc3637e69c1bd` into
`experiment/so-05-coordinates` from isolated follow-up
`42a755d96d95ec2e3737b8b5b8bf5cf5eeca676f`, using
`--no-ff --no-commit` before validation. No unaccepted SO02 head was merged.
Resolved compact state/import and README/log conflicts by retaining both features,
not replacing either independent option. All historical DEVELOPMENT sections from
both parents survive verbatim; the only separator correction was a missing blank
line between complete sections. Initial root format failure and successful rerun
are both retained. No history or measured evidence was rewritten.

- Accepted `src/rows.ts` remains byte-identical to integration. Complete Prepared
  implementation/option validation remains exact accepted bytes; SO05 adds exports
  only. Both regular/profiled compact creation capture `resultArrayBuilder`, retain
  the exact frozen snapshot/owned ordinals, and pass the captured builder to the
  one materializer after prepared disposal. Source checks establish routing;
  equal public outputs alone do not establish private gather-loop choice.
- Snapshot `control | dense` and result `control | indexed-fill` stay independently
  selectable with control defaults, on both prepare entry points/backends.
  Coordinate extraction/completed geometry is unchanged from isolated SO05;
  no direct count, retained numeric consumer columns or result-builder rewrite.
- Expanded three coordinate public suites to all eight snapshot/result/backend
  cells. Added regular/profiled post-prepared-disposal geometry/full-row checks,
  option mutation, fresh frozen arrays and canonical record identity. Strengthened
  the completed consumer's invalid-call matrix to retain both original and actual
  replaced buffers after descriptor-safe inspection, then compare every backing
  byte, including short/wrong/shared slots. No implementation/private-allocation
  assertions or changed expectations/oracles.
- Protected schema/projection/generated types, generators/oracles, kernels/Rust,
  validation, package/dependency files and production scaffolds remain unchanged.
  No other-slot writes, nested agents, GitHub/push, OS or dependency changes.

### Actual combined qualification

Evidence stays exclusively under `/data/tmp/opencode/synvista-so/evidence/so-05/`;
new combined receipts are distinct from all isolated receipts.

- Root `npm run check`, `npm run build`, `npm run pack:check`, explicit experimental
  formatting and worktree/index whitespace checks pass. Root has no behavioral
  test script; scaffold checks are not biological acceptance.
- Derivative build/typecheck/test and `cargo test --offline`: **1,236/1,236 tests**,
  no skips/cancelled/todo; **2/2 Rust**, offline release Wasm/native and unchanged
  exact native ordinal parity **30 requests**. New seeded coordinate coverage is
  4seeds ×3kinds ×12requests ×8cells = **1,152 independent oracle selections**,
  comparing raw batches and both reused-output geometry paths.
- Actual offline/scripts-disabled physical installed package: **759/759 public
  runtime tests**, strict positive declarations with `skipLibCheck:false`, and
  exactly **8 unsuppressed intended coordinate type errors**. Supplementary
  installed adversarial/closed-export checks: **21/21**. Tarball SHA256
  `435c7af2d80b1a574f9487d1b4c18fb7caad392df70607a792da091c0a567cd0`;
  all **41** package members verified tarball = physical installation = rebuilt
  current package, including declarations/maps/Wasm. Final checks below rerun
  after this record and test-only assertion strengthening; counts stay distinct
  from historical isolated611/355 checks.
- Untimed installed10k replay across eight cells: **384 regular row/compact
  selections**, **192 profiled compact selections**, **1,536 completed outputs**,
  plus **8 retained-after-prepared-disposal geometry outputs**. Each cell sink
  **265234264**; unchanged fixture/workload hashes
  `8fcbd87d56309a1b940f2625db05adea5f3137d1d02af109a63a3730656a44f6` /
  `7e0873f050f346055ed434e4f5576d364020dc7d259e47f540faf689c0c6a55d`.
  Sparse/medium coincide at10k and remain labeled. Command/profile wall durations
  are not benchmark samples; no new timed workload or measurement-lock contention.
- Source guard verifies18unchanged boundary files, exact Prepared implementation
  and captured materializer routing; reverified all **264** original inventory
  entries unchanged. Tests-first implementer review retained separately as
  `review-testing-combined.md`, not the parent's independent final review.
  Final committed source/archive/package/history/protected/scope/readback records
  and exact clean head are recorded in `handoffs/so-05.md` after commit.

### Historical measurement identity and limits

Protocolv2 smoke manifest
`2dad68ccff5cdc02d1292ca2c502523cec527892fb1c77cdfe63475d5fe0afa8`
still describes only the archived isolated72measuredfiles, not merged option
plumbing. Original264-entry inventory SHA256
`736ac752d37484c7690d358abc3dfa38693067a8b6e24bfa798bf07f48a0b07c`
and isolated158-member source/artifact archive remain unchanged/readback verified.
Old timing/retention observations are not pooled, relabeled or claimed as combined
performance. Original allocating row consumer remains byte-identical; reused-row
comparison also changes validation/indexed stores and is not allocation-only.

No browser/100k/1m/final matrix, renderer/GPU/input-to-frame, stable winner/speedup/
amortization, exact map-size/peak/GC/OS-return, arbitrary forged-row/Proxy sandbox,
pre-import intrinsic tampering or production-adoption claim. Compact handles still
pin whole snapshots; fixed attached nonshared backing only. SO08/SO09 own final
combination/browser/performance gates; parent owns independent review, integration
acceptance and GitHub/push/PR/ticket closure. Existing toolchain only.

## 2026-11-12 — SO05 integration checkpoint: atomic coordinate consumers (#27)

### Scope, decisions and preserved contracts

Merged exact accepted `32dd80368b53904370e824459722f2c6c0393ec3` into clean
`experiment/selection-optimization` at
`ff32ed545d24bcbf08b9900aa56bc3637e69c1bd`, using
`git merge --no-ff --no-commit` before validation. No conflicts. Independently read
all changed coordinate tests before source with `review-testing`; no blocking
defect found in this bounded merger review, not a final Standards/Spec review.
Preserved incoming source bytes and every complete historical DEVELOPMENT section
verbatim in each parent's order; this checkpoint is append-only. Exact target root
README pointer remains unchanged. No SO06 worktree access or nested delegation.

- Snapshot `control | dense` and result `control | indexed-fill` remain independent
  preparation axes for both entry points/backends. Accepted `src/rows.ts` and the
  complete Prepared implementation below exports remain exact target bytes.
  Regular/profiled compact handles retain the exact frozen snapshot, owned ordinal
  copy and captured result builder for materialization after prepared disposal.
  Source routing, not equal outputs alone, establishes captured builder use.
- SO05 adds atomic caller-owned Float64 base-pair coordinate batches and Uint32
  complete-selected-role endpoint mappings, plus completed compact/reused-row
  geometry. Attached fixed nonshared backing only; ranges, capacities, true brands,
  all written-byte intersections and endpoints preflight before writes. Unmatched
  features, canonical alternatives, exact IDs, signed zero/safe coordinates and
  both disposal orders stay intact. Private lazy endpoint maps are selection-sized;
  live selections still pin the whole immutable snapshot. No retained numeric
  consumer columns, direct count, kernel changes or private-buffer exports.
- Delta: experimental README, coordinate scripts/tests/types, `src/compact.ts`,
  `src/consumers.ts`, new `src/coordinate-batch.ts`, exports in `src/index.ts`, and
  this root log only (13 paths). Production packages/schema, acquired fixtures/
  independent oracles, generated contract, validation, Rust/kernels and dependency
  files remain unchanged. Original sealed sources/evidence are read-only.

### Actual combined validation and retained evidence

New evidence exclusively `/data/tmp/opencode/synvista-so/evidence/so-05-merge/`;
handoff `/data/tmp/opencode/synvista-so/handoffs/so-05-merge.md`. Actual commands,
stdout/stderr, expected compiler failures and intermediate readback failure retained.

- Root `npm run check`, `npm run build`, `npm run pack:check`: pass. No root
  behavioral test script; scaffold success is not biological acceptance.
- Experimental `npm run build`, `npm run typecheck`, `npm test`: **1,236/1,236**,
  no skipped/cancelled/todo. Build includes offline release Wasm/native and generated
  contract checks. `cargo test --offline` and `--offline --release`: **2/2** each;
  `cargo fmt -- --check` passes. Unchanged native ordinal parity: **30 requests**.
  Coordinate oracle matrix: four seeds × three kinds × twelve requests × eight
  snapshot/result/backend cells = **1,152 selections**, exact raw and completed
  geometry. Explicit experimental formatting and whitespace checks pass.
- Two new real offline/scripts-disabled physical installs of
  `@synvista-experiment/selection-optimization`: **759 coordinate/public tests**,
  **438 existing compact/snapshot/result tests**, and **21 supplementary boundary
  checks**, all pass. All **41 package members per install** equal the actual
  tarball and current rebuilt package, including declarations/maps/Wasm. Tarball
  SHA256 `435c7af2d80b1a574f9487d1b4c18fb7caad392df70607a792da091c0a567cd0`.
- Strict installed positives (`skipLibCheck:false`) pass, including a separate
  no-directive/no-any/no-assertion positive consumer. Removed expected-error
  directives for exactly **8 coordinate negatives** (file/line/column/code checked),
  plus **9 compact, 5 result-array, 4 result/compact, 4 snapshot** intended errors.
  Merger readback helper initially expected old TS2741 for the structural fake;
  SO05 correctly reports TS2739 because both `#private` and `extractCoordinates`
  are missing. Exact diagnostics/source inspected, helper expectation corrected;
  failed receipt and original helper preserved, no compiler waiver/source change.
- Untimed installed 10k coordinate replay: **8 cells**, **384 regular selections**,
  **192 profiled compact selections**, **1,536 completed outputs**, plus **8**
  retained-after-prepared-disposal geometries; each cell sink **265234264**.
  Existing result/compact replay additionally completes **1,728 outputs** and
  **384 diagnostic queries**, per-cell sink **2449053256**. Original fixture/workload
  hashes unchanged; sparse/medium coincide at10k and remain labeled. No command or
  profile duration is treated as a benchmark sample.
- Incoming **504-file** inventory independently read back with SHA256
  `68119df1109baab1c9f6bc9cb7c7ec7a430f67965eb0dbb9453d23aa322d4216`,
  all41 incoming installed files verified, and preserved accepted source/dist/native
  archive read back. Exact source/history/protected-boundary guards retained.
  Original **256-file** baseline seal, protected archives and heads unchanged.
  Final committed identity, archive, receipt readback and new inventory hash are
  recorded externally after commit; no self-referential hash embedded here.

### Limits and follow-up

No new timed benchmark or retention workload. Isolated `33a4719` protocolv2 smoke
remains historical only; never relabeled as combined bytes/performance. No browser,
100k/1m/final matrix, speedup/winner/amortization, exact map-size/peak/GC/OS-return,
arbitrary forged-row/Proxy/pre-import intrinsic sandbox, rendering/GPU/input-to-frame
or production-adoption claim. SO07 owns retained numeric consumer columns; SO08/
SO09 own combinations/browser/final evidence. Parent owns further historical smoke
readback, final independent review and any push/PR/closure. Existing toolchain only;
no installs of OS tooling/new dependencies, cleanup or parent progress/registry edits.

## 2026-11-12 — SO07 independently selectable private numeric consumer columns (#29)

### Scope, decisions and source-of-truth boundaries

Started exact clean parent-created `experiment/so-07-columns` worktree from explicitly
accepted integration `6b0f5329934a6a47e6cfe85cd37a8a7133a2a0b4`; verified ancestry
before changes. SO05 supplies accepted atomic extraction and completed geometry.
Read architecture/glossary/ADRs, #22/#29, workflow, buffer notes and accepted SO05
handoffs; loaded `tdd` at already approved prepare → select → completed-consumer
seam and `review-testing`. No nested agents or access to the independent SO06 slot.

- Added `PreparationOptions.numericSource: "rows" | "columns"`, independently of
  snapshot/result construction, with **rows default**. Both prepare entry points
  use existing descriptor-based detachment/strict option checking. Regular/profiled
  compact selections capture the result builder and exact snapshot/column reference.
  All original row APIs/consumers/algorithms and safe Wasm ordinal copy retained.
- Columns are built **once per successful immutable prepared snapshot** from the
  existing validated context, never lazily/per selection. Two private Float64
  starts/ends arrays preserve negative zero/every accepted safe integer. Two private
  Uint32 pair endpoint arrays check integer/nonnegative/Uint32/snapshot bounds before
  narrowing. Exact scoped UTF16 identities/metadata and frozen canonical rows remain.
- **No kernel storage reused** (`consumerColumnReusedBytes=0`): uniform backend-neutral
  ownership makes first extraction safe after prepared disposal without retaining a
  kernel or live Wasm views. Explicitly added payload **16*N +8*M bytes** per snapshot,
  not per selection, plus four view/buffer/private-wrapper engine overhead. Original
  kernels already have Float64/Uint32 numeric storage; original temporary transport
  is40*N+16*M. No row elimination or zero-copy inference. Peak memory is not equal to
  retained payload; transport and construction coexist transiently.
- Row extraction reads row numeric fields and scoped endpoint strings directly.
  Column extraction really reads private Float64 bounds/Uint32 endpoint ordinals,
  with lazy per-role ordinal→selected-position maps. Number-vs-scoped-string keys
  are an explicit part of the numeric-access candidate, not an unchanged-map or
  pure coordinate-load claim. Both preserve identical extraction/consumer preflight,
  canonical ordinal order, local endpoint bounds, caller stores and useful geometry.
  Private columns do not escape through values/types/exports. No full row cache.
- Live compact handles pin whole rows **and optional columns**, each retaining its
  own ordinals/lazy maps independently of prepared lifetime. Prepared disposal drops
  its context/kernel/column references; selection disposal permanently releases its
  own references, not siblings or previously returned rows/buffers. No GC/OS promise.
- Kept `columnsMs` for original kernel transport; added `consumerColumnsMs`, exact
  added/reused payload counts and numeric-source label to frozen preparation metrics.
  Kernel-only `memoryBytes`/`kernelBytes` semantics unchanged; total preparation
  includes optional columns. Diagnostic phases/medians are not additive.
- Acquired schema/projection/generator/generated contract, fixtures/independent
  oracles, input/shape validation, consumers, rows materializer, TS/Rust kernels,
  dependencies and production scaffold unchanged. No new validator/contract/tooling.

### Public behavioral and installed validation

Retained evidence `/data/tmp/opencode/synvista-so/evidence/so-07/`, including original
red/failed attempts, exact commands/stdout/stderr and self-review. No earlier SO
timing is relabeled as this candidate. First genuine red: both backends reject new
numeric-source option; green follows actual implementation. New test's initial
`inspection` oracle-key typo corrected to existing `inspect`, failure retained.

- Expanded unchanged SO05 assertion bodies across **16** backend/numeric/snapshot/
  result cells: exact raw/geometry/literal signed-zero/max-safe, scoped/self-role
  indices, boundaries, empty/unmatched/alternatives, offset views, actual replaced
  backing-byte atomicity, overlap footprints, detached/shared/resizable/hostile
  descriptors and recovery. Input/output mutation, interleaved queries, sibling
  selections, equal-label independent snapshots, both disposal orders retained.
  Seeded coordinate oracle coverage **2,304 selections** (4×3×12×16).
- New retained-selection test disposes prepared **before any extraction**, then
  completes all four tasks with exact independent receipts, canonical record identity
  and fresh frozen full-row arrays, including profiled captured builder. Invalid
  numeric options/accessors, unsafe/fractional/negative coordinates and unresolved/
  wrong-role endpoints require shared structured failures, not truncation.
- Initial full experimental suite **2,105/2,105**; expanded public subset **1,618**.
  Real offline/scripts-disabled physical installation: **2,064/2,064 public tests**,
  strict no-waiver positive consumer with `skipLibCheck:false`, exactly **8** intended
  unsuppressed negatives checked at file/line/column/code; private runtime exports
  and subpaths reject. **45 package members** tarball=installed=rebuilt bytes. Harness
  initially expected2322 for literal typo, pinned TS reports2820; corrected only
  diagnostic expectation with complete failed receipts/artifact retained.
- Root check/build, offline Rust **2/2**, Rust formatting and derivative build pass
  at this checkpoint. Final reruns/pack/source/artifact identity are retained after
  substantive documentation. Root has no biological test script.
- Measurement-protocol exception recorded explicitly: first unchanged full suite
  emitted native kernel timings inside legacy parity without shared lock. Those
  durations are **excluded** as measurement evidence. Final full/native qualification
  uses the shared flock; all dedicated smoke/gather/memory workloads use it.

### Measurement protocol and limits

`scripts/numeric-packed.mjs` and `numeric-smoke.mjs` bind a real installed tarball,
freeze and verify source/artifact/fixture/workload/protocol hashes before/after.
`so-07-numeric-smoke-v1` isolates numeric source with control snapshot/result,
original request/selection kernels,10k same generator/seeds, sparse/medium/broad
(sparse=medium), same caller outputs/64-record scratch and completed-rows-v1 work.
Twelve independent processes (three/source/backend), alternating source/backend
starts, four warmups/eight individual samples/two fixed batches16/16/4 per task/cell.
Fresh-selection query **plus completed count/inspect/coordinates/full rows** is primary;
separate first-use maps, repeated existing-selection, prep/column build/kernel copy/
consumer/disposal/output allocation costs are not hidden. Actual measurements and
limits appended after successful locked execution; no invented result here.

Six secondary sequential/indexed gather processes use explicit **local copies from
public canonical rows**, not package-private access: equal scalar order/output/sum,
separate construction/address/output bytes. They are not a substitute for completed
public extraction. Eight dedicated memory processes cover0/1/4 retained selections,
before/after first extraction, both disposal orders, identical dropped-input/no-oracle
roots/two-GC policy/one reused output+scratch. Added columns counted once/snapshot,
ordinals/maps per selection; JS heap/RSS/external/ArrayBuffer points separate from
TS kernel estimate and committed Wasm capacity. No exact map-size/peak/reclamation,
browser/100k/1m/final matrix, stable winner/speedup/amortization, renderer/GPU/input-
to-frame, representative-biology or production claim. Rows stay default; regressions
are acceptable. Parent owns accepted-tip notification, review/integration/GitHub.

Affected files: `src/{index,compact,coordinate-batch,numeric-columns}.ts`, three
existing coordinate suites, new numeric-source runtime/type/protocol tests,
`scripts/numeric-{packed,smoke}.mjs`, experiment README and this development log only.

### Actual locked installed smoke and retention observations

Shared-lock command receipt `locked-numeric-smoke-esm` passes protocolv1: **12**
primary processes, **6** secondary local-copy gather processes, **8** dedicated
retention processes. Manifest SHA256
`034effd91bf5c0a05ce9b8dba4a5880afc508766509595dde94245a24920222f`;
actual physical installed tarball SHA256
`193bab8bf42af7018a7f3adbf6920e31e804e3de76efbff5e7af07561d417e8a`.
All45members byte-equal; hashed ESM package-name bridge imports installed exports.
Archived/read back **85** exact source/dist/installed/bridge/manifest members before
further documentation/integration; archive SHA256
`3b953bfbd8e70821757dff4bd3bdf04a0367d228909f26bc9e0cba3b3183f3b1`.

- **1,152** individual primary samples, **288** fixed batches/**3,456** completed
  operations, **1,152**diagnostics, **1,152**repeated-existing samples, **576**warmups.
  Every exact preflight and completed checksum matches unchanged independent oracles;
  all12trial sinks**1378037776**. Six gathers retain288individual samples plus48batches/
  1,536operations and equal consumed sum**168776663**. Local-copy diagnostics explicitly
  do not measure package-private columns or replace public extraction+geometry.
- Broad individual coordinate **trial-median ranges**, ms: TypeScript rows
  **1.5501–1.9705**,columns**0.9355–0.9632**; Rust/Wasm rows**1.4842–1.8377**,
  columns**0.9545–1.2669**. Column construction**1.5365–3.6617ms** across both backends;
  total preparation varies/includes regressions (TS rows82.7659–97.8114ms vs columns
  88.7573–100.5165ms;Wasm rows84.5339–89.1684ms vs columns84.7146–91.5414ms).
  Count/inspect/full-row still read canonical rows; their variability/regressions do
  not establish a column-load speedup. No stable-winner/general-speedup/default change.
- Exact10k added consumer payload**198,496bytes** (=160,000coordinate+38,496endpoint),
  reused0. Broad625query/626subject/600pair output: **7,416**ordinal bytes/selection,
  **1,251**lazy map entries, **24,816**raw copied bytes, **59,232**useful geometry bytes,
  **2,560**caller scratch capacity. Four selections share one column object/snapshot;
  releasing prepared first retains columns until selections dispose. All8memory
  checksums**1342596966**; source/selection/order liveness policies identical. TS
  kernel estimate478,500bytes, Wasm committed2,162,688bytes; no false equivalence with
  exact JS live allocations. GC observations neither exact sizes nor OS-return proof.
- Corrected smoke harness failure retained: first locked trial aborted **before
  preparation/samples** because CommonJS`require.resolve` cannot resolve import-only
  exports. Switched to real ESM consumer bridge; new artifact/protocol evidence path,
  no package workaround/waiver. Earlier failed manifest/source retained. Locked final
  full experimental suite also passes**2,105/2,105**, including30native parity requests.

Isolated SO07 samples remain tied to their archive/manifest; any subsequent accepted
count integration is separately qualified **untimed**, never relabeling these samples.
Full raw observations and limitations: external`measurement-notes.md`/`receipt-note.md`.

### Final isolated qualification and accepted-tip boundary

Parent explicitly reconfirmed accepted integration remains6b0f532; active SO06 count
reconciliation is **not accepted** and is not merged/read/edited. Explicit merge of
that accepted SHA returns already up to date; original ancestry/log histories retained.
All four completed receipts were additionally checked against independent oracles
for every2,304coordinate randomized selection; final-source suite remains
**2,105/2,105**, no skips/cancelled/todo. Final build/typecheck/check/pack/format and
locked full suite/native30requests pass, offline Rust debug/release**2/2** each.

Fresh final physical-installed suite **2,064/2,064** plus strict no-waiver positives/
eight exact numeric-source negatives/private runtime exports pass. Current final
package SHA256 `2c4409a58b5e3a387dea4efd9558b479fc0d35d9ad68037252c0a294e518ac7c`,
all45members verified; differs from measured tarball only by appended README record,
not executable code/declarations/Wasm. Separate unchanged coordinate pack harness
passes **1,511/1,511** installed tests and original8coordinate negatives/strict
coordinate/compact/consumer declarations. Both final tarballs identify their own
bytes; not substituted for measured tarball or old SO05 package.

Guard verifies **113** accepted protected files unchanged and **138,002** accepted
DEVELOPMENT bytes preserved as complete verbatim prefix. Baseline acquisition
readback verifies original256sealed files; schema/generated contract/oracles and
production/dependency boundaries untouched. No source changes after measured archive
besides documentation/test-assertion strengthening. Formatting-only assertion check
failure and corrected rerun retained. Final committed source/archive/inventory,
exact scoped head/parents and clean state recorded in external handoff after commit;
no self-referential digest embedded here. Later accepted SO06 may be reconciled by
parent-owned follow-up; this handoff never represents unaccepted count behavior.

## 2026-11-12 — SO06 reconciliation with accepted SO05 coordinates (#28 / #27)

### Scope, decisions and preserved contracts

From clean SO06 checkpoint `ff4995869bbf1f70d6ed6f8dab030932e708236d`, merged only
parent's explicitly accepted SO05 integration
`6b0f5329934a6a47e6cfe85cd37a8a7133a2a0b4` using
`git merge --no-ff --no-commit`. Ordered accepted parents are ff32ed5 /32dd803.
Read accepted handoff and coordinate tests before source; loaded `tdd` and
`review-testing` at the already approved prepare → select/count → completed public
consumer seam. No nested agents, other worktree edits/polling, GitHub/push/closure,
dependencies/OS installs, production or sealed-source/evidence writes.

- API/source auto-merged; only experimental README and this log conflicted.
  Preserve every complete historical section from **both parents** verbatim/once
  and in each parent's order, including original SO05 and all SO06 measurement
  records. Git also inserted an older incoming SO05 section before shared SO02
  sections; whole-file prefix is not the correct two-parent history rule.
  Root README remains the exact accepted pointer, not a new production claim.
- Accepted SO05 `coordinate-batch.ts`, `compact.ts`, coordinate tests/scripts/types
  remain byte-identical. Shared `consumers.ts` is exactly accepted SO05 plus the
  existing SO06 `consumeDirectCount`; accepted coordinate/completed consumer
  semantics are unchanged. `index.ts` is exact SO06 plus accepted coordinate
  exports only. SO06 TS/Rust kernels/native and all count tests/scripts are exact
  isolated checkpoint bytes. Source guards verify all other parent files against
  the correct parent, not merely a permissive changed-path list.
- Independent snapshot `control | dense` and result `control | indexed-fill`
  choices/defaults, request/mode diagnostics, identity, half-open/all-alternative/
  unmatched/self semantics and permanent disposal remain intact. Regular/profiled
  compact handles retain the exact frozen snapshot, owned Wasm ordinal `.slice()`
  and captured result builder; lazy coordinate maps are selection-private.
  Direct counts still traverse marks/trees/CSR without result-sized ordinal/row
  collections and return frozen scalars that retain no selection or snapshot.
  Count calls cannot mutate earlier coordinate/raw/row output or selection maps.

### Actual combined qualification

New evidence exclusively `/data/tmp/opencode/synvista-so/evidence/so-06-reconcile/`;
handoff `handoffs/so-06-reconcile.md`. Earlier implementation checkpoint and smoke
remain separately identified, never rewritten or relabeled as combined timing.

- Combined public tracer: actual pre-merge red, eight cells fail specifically on
  missing coordinate method; after accepted merge all eight pass. Added an
  additional eight-cell selection-first/lazy-sibling regression slice after review,
  not claimed as new implementation TDD. Final **16** cross-ticket tests preserve
  literal geometry/checksums, actual invalid replacement-buffer atomicity, mixed
  count/selection/profile failure recovery, caller ownership, immutable rows and
  both disposal orders. No internal helper/membership/allocation hooks.
- Root `npm run check`, `npm run build`, `npm run pack:check`, explicit experimental
  formatting/whitespace pass. Derivative build/typecheck and offline release Wasm/
  native pass; final full suite **1,334/1,334**, no skipped/cancelled/todo. Rust
  `cargo test --offline` and `--offline --release`: **4/4 each**; fmt passes.
  Existing native ordinal30request parity retained; additionally preserved exact
  actual native `--count --dump` and `--dump` outputs for **30 requests each**
  against unchanged independent oracle. Full suite acquires common flock because
  inherited native test includes a timed invocation; no new performance sample
  is inferred from test/command/profile wall duration.
- Two new physical offline/scripts-disabled installs of the actual combined
  `@synvista-experiment/selection-optimization` tarball: **759 coordinate/public**,
  **438 retained snapshot/result/compact**, **78 direct-count**, **21 supplementary**
  and **16 combined tracer** runtime tests pass. Initial eight-test installed
  tracer retained separately before final strengthening, not double-counted.
  All **41 files per install** equal tarball = physical installed bytes = current
  rebuilt package, including declarations/maps/Wasm. Tarball SHA256
  `003d57105453797c36e320724f27449d289596afaee7e6272ff74e719c692b90`.
- Strict installed declarations (`skipLibCheck:false`, exact optionals) pass;
  separate combined no-directive/no-any/no-assertion positive covers both entry
  points/backends/all independent axes and all count/coordinate/lifetime APIs.
  Unsuppressed negatives checked exact file/line/column/code: **8 coordinate,
  9 compact, 5 result, 4 result/compact, 4 snapshot, 6 count**. Existing fake's
  accepted TS2739 correctly lacks both private brand and new extraction method;
  supplementary full-method fake yields solely private-brand TS2741.
- Untimed new **8-cell installed**10k coordinate/count replay: **384 regular**
  row/compact +**192 profiled compact** selections, **384 direct** +**192 diagnostic
  count** queries; **1,536 count receipts**, **1,152 geometry receipts** (including
  **384 after prepared disposal**), **384 other full/inspection receipts**,
  **14,264 raw partial batches**, **192 byte-atomic rejections**. Per-cell count
  sink **286141920**, geometry sink **397851396**. Same original fixture/workload
  hashes; sparse/medium coincide at10k and remain labeled. Existing result replay
  additionally passes384selections/1,728outputs/384diagnostics,sink2449053256each.
- `review-testing` tests-first self-review approves this bounded integration,
  not parent's final independent Standards/Spec review. Source routing establishes
  captured builder/ordinal ownership; output equality alone cannot prove loop choice.
  Retained environment-only build failure (tsc not on PATH) corrected using pinned
  existing toolchain. External source guard prefix expectation corrected after
  exact two-parent history inspection; initial helper/failed receipt retained.
  No accepted source/test expectation or compiler waiver changed for either fix.

### Historical evidence identity, limits and next ownership

All **486 original implementation inventory entries** read back:469current exact,
17legitimately changed workspace entries from archived clean ff49958 bytes. Both
immutable **154-member** archives verified; all **73 measured files/exact file set**
match archived `ef9b3d4a884833033313be6ac8b6f4e9fd8d5e12`, not combined source.
Original37-file installed package also equals its historical tarball/archive.
Original inventory SHA256 remains
`c9110d5b226568b9177b596ba2e698887b47a7598865f239b3f56d0ec91b5f84`;
smoke manifest remains
`5254c3fa2f60f291727cb0b4aa3ae3847e852681d4de7c17e44c2797e9a63063`.
Protected before/after checks verify all256original files/archives/clean heads.
Clean committed combined source/dist/native archive, full command/artifact readback
and new inventory are recorded externally after commit to avoid circular hashes.

No additional timed smoke solely for reconciliation. Historical Wasm direct-count
regression versus compact is preserved honestly. No combined timing/speedup/winner/
amortization, browser/100k/1m/final matrix, exact allocation/peak/GC/OS reclamation,
arbitrary Proxy/pre-import intrinsic sandbox, representative-biology/rendering/GPU
or production-adoption claim. Compact handles still pin whole snapshots; dropping
Rust output does not shrink committed Wasm memory. SO07 columns remain a separate
task; only explicitly notified accepted integration advances may be reconciled.
Parent owns integration, independent final review and push/PR/ticket closure.

## 2026-11-12 — SO06 merger integration checkpoint (#28)

### Scope, decisions and source boundaries

Integrated clean incoming `9e11b3eff477e8201a0e5beb446d48d84fd65167` into exact clean
SO05 integration `6b0f5329934a6a47e6cfe85cd37a8a7133a2a0b4` on
`experiment/selection-optimization` with `git merge --no-ff --no-commit`. Incoming
already contains the accepted integration ancestor; merge applied without conflicts.
Only merger-authored source delta beyond incoming is this appended checkpoint.

- Loaded `review-testing`, independently read incoming tests before implementation,
  then reviewed actual public count routing, TypeScript/Rust traversal, fixed scalar
  ABI and native `--count` versus retained query modes. No blocking defect found;
  scoped merger review is not the parent's final independent Standards/Spec review.
- Actual count traversal marks/counts subject-tree matches, counts query-tree matches
  and qualifying CSR pairs without full rows or output-sized ordinal collections.
  Safe Rust field borrows, shared generation/wrap-clear and separate self roles retain
  unmatched features/all alternatives. Work is not constant-time; rollover was not
  forced through private mutation or 2^32 calls. Wasm success differs from zero totals;
  fresh post-call views copy three scalars only. Prior Rust ordinal output is dropped,
  not committed linear-memory capacity. Existing selection `.slice()` stays unchanged.
- Exact guards preserve accepted coordinate/compact/materializer/input/schema,
  projection/generated types, fixtures/oracles and previous independent snapshot
  `control | dense` / result `control | indexed-fill` axes/defaults. Regular/profiled
  compact handles retain exact snapshots, captured builders and owned ordinals after
  prepared disposal; lazy sibling coordinate maps remain independent. All 128 incoming
  non-log tracked files are byte-identical. Entire target/incoming histories, plus
  original SO06/SO05 sections, remain verbatim/once/in each parent's order; root and
  experimental README retained intact. Target delta stays 15 experimental/log paths.

### Actual combined validation

New exclusive evidence `/data/tmp/opencode/synvista-so/evidence/so-06-merge/`, handoff
`/data/tmp/opencode/synvista-so/handoffs/so-06-merge.md`. External helpers were inspected
then copied/adapted to this worktree/new outputs; no original evidence, inventory or
installed consumer was written. Existing pinned tools only, no dependencies/OS or
host-policy change. Full behavior and actual native runs use the common exclusive
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`; command/profile durations
are not performance samples.

- Root `npm run check`, `npm run build`, `npm run pack:check`: pass; no root behavior
  script. Derivative `npm run build` (generated contract, offline release Wasm/native),
  `npm run typecheck`, full `npm test`: **1,334/1,334**, no skipped/cancelled/todo.
  Offline Rust debug/release **4/4 each**, `cargo fmt -- --check` passes. Native actual
  `--count --dump` and retained `--dump`: **30 requests each**, full raw outputs match
  unchanged independent oracle; source implementation is not inferred from headers.
- Two fresh offline/scripts-disabled physical installs of the actual
  `@synvista-experiment/selection-optimization` tarball: **759 coordinate/public**,
  **438 retained compact/snapshot/result**, **78 count**, **21 supplementary boundary**
  and **16 final cross-ticket tracer** runtime tests pass. Both installs' **41 files**
  each equal tarball and current build. Tarball SHA256
  `003d57105453797c36e320724f27449d289596afaee7e6272ff74e719c692b90`.
- Strict installed positives (`skipLibCheck:false`, exact optionals) and a separate
  no-directive/no-any/no-assertion all-axis combined consumer pass. Exact unsuppressed
  negative file/line/column/codes: **8 coordinate, 9 compact, 5 result, 4 combined,
  4 snapshot, 6 count**. Complete-public-methods nominal fake yields solely private
  brand TS2741, separately from accepted structural fake. Installed scalar/privacy
  checks: **8 cells/576 interleaved queries**, seven frozen scalar own properties.
- Fresh untimed installed all-axis replay: **384 regular + 192 profiled compact
  selections**, **384 direct + 192 diagnostic count queries**, **1,536 count receipts**,
  **1,152 geometries** (384 after prepared disposal), **384 full-row/inspection
  receipts**, **14,264 raw batches**, **192 actual replacement-buffer atomic rejections**.
  Per-cell count sink **286141920**, geometry sink **397851396**. Retained result
  replay:384selections/1,728outputs/384diagnostics,sink2449053256each. Original10k
  fixture/workload hashes unchanged; sparse/medium still coincide and are labeled.
- Independently read all **691 reconciliation inventory entries**, digest
  `bdd8f7fab4db44999eb0c64b7b5f5f6104ab151a3f96b38ecf7303f2f9a0b223`, and all175
  incoming source/artifact archive members. Current rebuilt bytes match all174 other
  members; this checkpoint alone changes DEVELOPMENT. All486original inventory
  entries/two154-member archives/historical37-file install and all73measured files
  remain verified. Actual protected baseline **256 files**, archive hashes and clean
  heads verified, not inferred from a seal filename.
- Read retained original raw smoke through a new read-only helper copy using exact
  archived ef9b3d4 source:6latency/12memory processes,54cells,432individuals,
  108batches/1,296operations,432diagnostics; six sinks397320139 and all raw receipt/
  summary/working-storage identities match. Wasm broad direct-count regression versus
  compact retained honestly. No new timed smoke/retention run or combined relabeling.

### Limits, preservation and next owner

Source/archive/receipt readback is local-only. Final committed identity, source plus
actual root/experiment dist/native archive, all-member readback and noncircular full
inventory/external digest sidecar are recorded after commit. Formatting/whitespace,
source/data/scope/protected guards retained; no accepted test/compiler waiver changed.
No combined speedup/winner/amortization, browser/100k/1m/final matrix, exact allocation/
peak/GC/OS-reclamation, arbitrary Proxy/pre-import intrinsic sandbox, representative
biology/rendering/GPU/input-to-frame or production acceptance. Compact handles still
pin entire immutable snapshots; Wasm capacity is not live payload. No nested agents,
other-worktree edits/cleanup, SO07 polling, pushes/GitHub/PR/closure or parent progress
edits. Parent alone owns final independent review, push, #28 closure and draft PR32.

## 2026-11-12 — SO07 reconciliation with explicitly accepted SO06 counts (#29 / #28)

### Scope, decisions and source-of-truth boundaries

Same SO07 implementer, existing `experiment/so-07-columns` worktree. Explicit user
acceptance now advances the integration boundary to
`bd7dba7e6bf51e59d7d4477c62bc3336894f97ab`, whose ordered parents are accepted SO05
`6b0f5329934a6a47e6cfe85cd37a8a7133a2a0b4` and SO06 reconciliation
`9e11b3eff477e8201a0e5beb446d48d84fd65167`. Reconciled using the authorized
`git merge --no-ff --no-commit` from clean isolated SO07
`9dda9a50ce960c8d04a345dab8ac6fe9d77fa472`. Only conflicts: root DEVELOPMENT,
experimental README and `src/index.ts` imports; retain both implementations, not
one side's entire file. Both parents' full DEVELOPMENT sections remain verbatim,
once and in each parent's order (30 original SO07 / 32 accepted SO06, shared29).
Both full experimental README sections remain intact, followed by this combined
qualification boundary. These historical records are not retroactively updated.

- `numericSource: "rows" | "columns"` remains independent of snapshot and result
  builders; **rows stays default**. Original numeric modules/coordinate validation/
  compact builder capture and accepted count kernel/Rust/consumer bytes remain
  exact. Public count/count-profile/eager/compact/profiled routes coexist on both
  backends; same frozen canonical snapshots, row identities and selection lifetimes.
- Direct count still traverses indexes/marks/CSR pairs, not eager/compact outputs
  or output-sized ordinal arrays. Kernel preparation already has numeric columns.
  Snapshot-owned consumer Float64 bounds and checked Uint32 endpoints remain an
  additional **16*N + 8*M bytes**, reused0; canonical rows remain. Lazy maps use
  ordinal keys for columns and scoped-string keys for rows. No pure-load isolation,
  row-elimination, zero-copy or total-memory claim.
- Whole snapshots plus columns remain pinned by retained compact handles. Prepared
  disposal drops kernel/context/column references, not sibling-owned snapshots;
  first extraction after prepared disposal remains valid. Selection disposal is
  permanent/idempotent and leaves returned caller-owned geometry/count scalars valid.
- Unchanged contract/schema/generated types/projection, fixtures and independent
  oracles remain authority. All109 unaffected accepted baseline files and all23
  nonconflicting changed parent files verified byte-for-byte. No production,
  dependency, OS, integration/other-worktree or protected-source edits.

### Tests-first behavior and actual combined qualification

New evidence exclusively `/data/tmp/opencode/synvista-so/evidence/so-07-reconcile/`;
new handoff `/data/tmp/opencode/synvista-so/handoffs/so-07-reconcile.md`. Original
`evidence/so-07/`, original handoff and 687-entry inventory stay untouched; digest
`8f2b6effcd65b9e60c0cf494806c0c796ab5bab91d86eea9fb7c14f7df4ad91d` read back.
Original85measured/177final archives and parent169preserved members all read back.

- Genuine16-cell red-before-merge: public `countRegions` missing on isolated SO07,
  TypeError retained with exact original tracer source. Combined literal tracer now
  **48/48**: interleaving, failed-count recovery, actual substituted-backing/all-byte
  output atomicity, canonical identities/fresh frozen rows, siblings, both disposal
  orders and prepared disposal **before first extraction**. Separate no-waiver
  strict TypeScript consumer covers all16axes and retained public operations.
- Full experimental suite **2,251/2,251**, no skips/cancelled/todo; build/typecheck,
  offline release Wasm/native, Rust debug/release **4/4 each** and Rust format pass.
  Native actual count/ordinal dumps each match **30 independent oracle requests**.
  All full/native commands containing native timing use common exclusive
  `flock -x /data/tmp/opencode/synvista-so/measurement.lock`; incidental native and
  Node test/profile durations are validation diagnostics, not performance evidence.
- Fresh scripts-disabled/offline physical package harnesses: **2,064 numeric**,
  **1,511 coordinate**, **438 retained compact/snapshot/result**, **78 count** tests
  pass, plus **142 additional installed count/coordinate/numeric tests**. Counts
  overlap between suites; these are actual per-invocation results, not unique-test
  totals. All45members/package checked against physical installation and source.
- Strict installed positives with `skipLibCheck:false`/exact optionals, every
  retained unsuppressed negative group: **8 coordinate / 9 compact / 5 result /
  4 combined / 4 snapshot / 6 count / 8 numeric**. Full-public-method structural
  stand-in (including `extractCoordinates`) is accepted structurally, then rejected
  solely for missing private brand **TS2741**. Original older incomplete-fake test
  remains unchanged and is not itself claimed to prove sole-brand opacity.
- Fresh untimed physical-installed replay: **16cells**, unchanged10k fixture/
  workload and independent oracles, all four completed tasks. **384 eager**,
  **768 regular + 384 profiled compact selections**, **768 direct + 384 profiled
  count queries**, **3,264 count / 2,496 geometry / 768 inspection / 768 full-row
  receipts**, **28,528 partial raw batches**, **384 actual replaced-buffer atomic
  rejections** plus recovery. **960 geometries after prepared disposal**, including
  **384 lazy first extractions**;192each first-disposal order. Per-cell sinks:
  count2154837527 / geometry805327418 / inspection2567627776 / fullrows1216504344.
  Sparse/medium coincide and remain labeled. Profiles produce no latency samples.
- Loaded `review-testing`, read new/related tests before source. Public-only seam,
  no mocks/private-layout or allocator hooks. Strengthened late-slot capture after
  substitution and all-axis positive declarations. Two diagnostic-path expectation
  mistakes corrected to unchanged shared validation precedence; failures preserved,
  no source changes/test waivers. Receipt note distinguishes read-only path misses.

### Historical measurement identity and remaining limits

Original SO07 measured source was **uncommitted atop6b0f532**, manifest
`034effd91bf5c0a05ce9b8dba4a5880afc508766509595dde94245a24920222f` and85member
archive `3b953bfbd8e70821757dff4bd3bdf04a0367d228909f26bc9e0cba3b3183f3b1`.
It was **not** final9dda9a5 or this combined source. Original12primary/6gather/
8memory processes stay isolated historical evidence. Earlier original unlocked
legacy-native durations remain explicitly excluded; later locked runs do not
retroactively fix that caveat. **No new dedicated timing/retention workload** for
the changed combination; native qualification times are not completed-consumer
comparisons. No performance claim for new bytes.

Root check/build/pack, derivative build/types/full suite, formatting/whitespace,
parent-history/scope/protected guards and original seal are rerun at final source;
exact final ordered parents/clean identity, installed-package/source comparison,
complete committed source plus root/experimental dist/native archive, member
readback, actual receipt counts and unique new inventory/digest sidecars recorded
externally after commit to avoid circular identity. Local readback is not remote
durability or independent parent Standards/Spec acceptance.

No browser/100k/1m/final matrix, combined winner/speedup/amortization, exact JS heap/
peak/GC/OS return, arbitrary Proxy/pre-import intrinsic sandbox, representative
biology/rendering/GPU/input-to-frame or production-adoption claim. No nested agents,
GitHub/push/PR/closure, other-worktree writes/cleanup or SO08 implementation. Parent
owns independent review, subsequent integration/push/#29 closure and later SO08.

## 2026-11-12 — SO07 merger integration checkpoint (#29)

### Scope, decisions and preserved source boundaries

Verified clean exact integration `bd7dba7e6bf51e59d7d4477c62bc3336894f97ab`,
incoming clean `5009a22664af9c4e8dc1e5a158713e794a1c1262` and target ancestry.
Incoming ordered parents remain isolated SO07 `9dda9a50ce960c8d04a345dab8ac6fe9d77fa472`
then accepted SO06 `bd7dba7e6bf51e59d7d4477c62bc3336894f97ab`. Applied
`git merge --no-ff --no-commit` only in primary `experiment/selection-optimization`;
no conflicts. Loaded `review-testing` and reviewed new/changed public tests before
numeric implementation. No blocking defect found in this bounded merger review;
not final independent Standards/Spec or parent acceptance.

- Keep all incoming implementation/tests/scripts/README bytes. Only merger-authored
  tracked change is this appended record. All **136 incoming non-log tracked files**
  match; full DEVELOPMENT histories remain verbatim/once/in each parent's order:
  shared base29 sections, original SO07 30, accepted SO06 32, reconciled incoming34.
  Both complete experimental README sections and exact root pointer remain intact.
  Schema/projection/generated types, input checks, generators, fixture/oracles,
  numeric kernels/Rust/count consumers, production/dependency files stay untouched.
- Numeric `rows | columns`, snapshot `control | dense`, result
  `control | indexed-fill` remain independent; rows/control/control defaults stay.
  Direct count traverses marks/index/CSR without selected-output ordinal/row lists;
  Wasm reads three post-call scalars and retains the original selection copy.
  All eager/compact/profiled/count routes and four completed consumers remain.
- Source review traces one Float64-bounds/checked-Uint32-endpoint column allocation
  per exact immutable snapshot. Extraction actually reads its declared numeric
  source. Added consumer payload **16*N + 8*M bytes**, reused **0**; existing kernels
  already have numeric typed arrays, and canonical frozen rows/IDs/metadata remain.
  Column endpoint maps use ordinal keys versus row scoped-string keys; this is not
  pure-load isolation, eliminated rows or zero-copy. No private arrays exported.
- Regular/profiled compact handles retain exact snapshots, captured builders and
  shared private columns independently of prepared/kernel lifetime. Prepared
  disposal releases its references; lazy sibling first extraction still works.
  Selection disposal is permanent/idempotent; previously returned caller-owned
  geometry, immutable rows and seven-scalar frozen counts remain usable.

### Actual combined validation and new evidence

New evidence only `/data/tmp/opencode/synvista-so/evidence/so-07-merge/`; handoff
`/data/tmp/opencode/synvista-so/handoffs/so-07-merge.md`. Retained helper originals
were copied into this new evidence directory **before** path/guard adaptations;
no old helper/evidence/installed consumer was edited. Full stdout/stderr/status
receipts retain failures as well as successes. Initial pack command had an
EEXIST receipt/output-directory collision before packing; preserved unchanged,
rerun with distinct new output. No implementation/test/compiler waiver changed.

- Actual root `npm run check`, `npm run build`, `npm run pack:check`: pass; no root
  biological-test script. Experiment `npm run build`, `npm run typecheck`, full
  `npm test`: **2,251/2,251**, no skips/cancelled/todo. Explicit changed-file Prettier
  check passes. Build verifies unchanged generated contract and offline release
  Wasm/native. Rust `cargo test --offline` and `--offline --release`: **4/4 each**;
  `cargo fmt -- --check` passes. Public count/numeric tracer **48/48** across16cells.
- All full/native commands containing native timing use exclusive
  `flock -x /data/tmp/opencode/synvista-so/measurement.lock`. Native actual ordinal
  and direct-count modes each pass **30 independent-oracle requests**, exact dumps
  and timed-mode checksums. Incidental native/test/profile durations are validation
  diagnostics, not combined performance samples; no dedicated timing/retention run.
- Three fresh offline/scripts-disabled physical installs pass **2,064 numeric**,
  **1,511 coordinate**, **438 retained compact/snapshot/result**, **78 count** tests,
  plus **142 additional count/coordinate/numeric** tests. Counts overlap between
  invocations, not unique totals. All **45 members/install =135 readbacks** equal
  tarball = physical installation = current rebuild; SHA256
  `729e16c6f23b5f5a03b94dd61fc2de4a299be32ac73ee0de25162baa91bfae44`.
- Strict installed positives (`skipLibCheck:false`, exact optionals) pass, including
  a separate no-directive/no-any/no-assertion positive spanning all16cells. Exactly
  **8 coordinate /9 compact /5 result /4 combined /4 snapshot /6 count /8 numeric**
  unsuppressed negatives match exact source/file/line/column/code/category. Complete
  public-method stand-in (including extraction) passes structural shape, then fails
  solely missing private brand **TS2741**. Historical incomplete-fake TS2739 remains
  honestly separate, never renamed as sole-brand proof.
- Fresh untimed installed10k replay uses preserved independent fixture/brute-force/
  completed-consumer references across **16 cells**: **384 eager**, **768 regular +
  384 profiled compact**, **768 direct +384 profiled count queries**; **3,264 count /
  2,496 geometry /768 inspection /768 full-row receipts**. **28,528 partial batches**,
  **384 actual substituted-backing byte-atomic rejections**, recovery/repeated-query
  checks and output poisoning. **960 post-prepared-disposal geometries**, including
  **384 lazy first extractions**;192each first-disposal order. Per-cell sinks:
  count2154837527 /geometry805327418 /inspection2567627776 /fullrows1216504344.
  Retained result replay additionally passes384selections/1,728outputs/384diagnostics,
  sink2449053256each. Same original fixture/workload hashes; sparse/medium still
  coincide at10k and remain labeled. Replay helper itself is an exact retained copy.

### Immutability, historical identity and limits

Read back every incoming **604-entry** inventory record, digest
`2626b7cae657d154e05896b78d6b1e52eb40eb3625a02c78aee3b85e1ea735a3`, all187incoming
source/artifact archive members, original **687-entry** inventory and all original
85measured/177final/169preserved archive members. Original256-file baseline seal
and each file read back; guards preserve109unaffected base files and23nonconflicting
changed-parent files. Final committed checks/source/history/artifact/immutable
readbacks, exact ordered parents/clean state, all-member source+dist/native archive
(root scaffold artifacts labeled separately), receipt counts and new noncircular
inventory/digest are recorded externally after commit. Local readback, not remote
durability. Original/reconciliation inventories and ticket worktree remain untouched.

Original numeric measured source remains **uncommitted atop6b0f532**, manifest
`034effd91bf5c0a05ce9b8dba4a5880afc508766509595dde94245a24920222f`, not isolated9dda9a5,
reconciled5009a226 or this merge. Historical12primary/6gather/8memory processes stay
isolated/unrelabeled; original unlocked-native caveat is not retroactively fixed.
No combined speedup/winner/amortization, browser/100k/1m/final matrix, exact JS heap/
peak/GC/OS return, arbitrary Proxy/pre-import intrinsic sandbox, representative
biology/rendering/GPU/input-to-frame or production-adoption claims. Live selections
pin whole snapshots plus columns. No nested agents, other-worktree writes/cleanup,
OS/dependencies, GitHub/push/PR/closure or SO08 implementation. Parent alone accepts,
pushes/closes #29 and schedules SO08/final independent review.

## 2026-11-12 — SO08 installed qualification and frozen SO09 runner (#30)

### Scope, decisions and preserved boundaries

Started clean parent-created `experiment/so-08-qualified` from explicitly accepted
integration `ddd6707654e92500a67a17abb59f8dd64ada2948`; verified its ancestry before
work. Read architecture, operational #22/#30/#31, prior handoffs and measurement/
protocol notes; loaded `tdd` at the approved installed public consumer seam and
`review-testing`. Parent's bounded accepted-source checkpoint found no substantiated
blocking/required implementation defect. It is not final SO08 acceptance.

- No package implementation, public contract, generated schema/types, selector,
  TS/Rust kernel, consumer, original fixture/oracle or existing test changes.
  Experimental README, new qualification/measurement harnesses, new harness tests,
  frozen protocol and this append are the scoped changes. Complete historical
  DEVELOPMENT bytes remain a verbatim prefix; production/dependency/OS/protected
  inputs and parent-owned integration/context/registry remain untouched.
- Nine explicit candidates preserve attribution: `row-control`, `row-result`,
  `row-snapshot`, `row-reuse`, `compact-row`, `compact-columns`, `direct-count`,
  `row-dense-indexed`, `compact-dense-indexed-columns`. Actual builder/numeric axes
  are stored per ID. Direct count applies only to count; inspection/coordinates/
  full rows are explicit N/A, never substituted. Rows/control/control stay default.
- `scripts/qualify-installed.mjs` physically installs a real tarball offline with
  lifecycle scripts disabled, verifies every member, then imports its package
  exports in an independent consumer. Browser-serving copies originate only from
  that install. Actual HTTP response bytes for executed modules and every built
  declaration/Wasm member are checked against installed inventory, not inferred
  from filesystem equality. Executable/version/flags/process/page identities,
  response failures/page errors and strict declaration receipts are retained.
- Reuse all 15 existing public semantic test modules. Node changes only package
  imports/Wasm resolution. Browser adaptations change host imports/Wasm loading/
  foreign-realm VM to iframe; assertions, fixtures, literal expectations and
  independent references remain unchanged. Browser assertion host compares exact
  typed elements, `Object.is`, absent keys and UTF16; it is not a package/type shim.
- New `bench/scalable-reference.mjs` streams independent BigInt checksums and uses
  nested exact-ID endpoint maps, avoiding the acquired reference's quadratic lookup
  at 1m. It never imports implementation helpers and is independently cross-checked
  against the unchanged small BigInt reference and literal completed checksum.

### Actual installed qualification, pilot and revision identity

All new evidence exclusively `/data/tmp/opencode/synvista-so/evidence/so-08/`;
handoff `/data/tmp/opencode/synvista-so/handoffs/so-08.md`. Failures/partial attempts,
commands, environment, stdout/stderr and original source snapshots are preserved.

- Actual final physical `installed-v2` artifact: **2,206/2,206** unchanged semantic
  tests each in Node, Chromium and Firefox. Strict positive declarations use
  `exactOptionalPropertyTypes:true`, `skipLibCheck:false`, no widening/waivers;
  exactly **18 intended unsuppressed negative diagnostics** checked by position/code.
  Every **45 package members** read back tarball = physical install = rebuilt
  package; actual served implementation/declaration/Wasm responses match.
- Tarball SHA256
  `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c`.
  Earlier `installed-final` tarball
  `fbda5522c44d25b62e1174e9584079f169e729db7148c5f47b515c3b6e358cd6`
  differs only in packaged README, not implementation/declaration/Wasm. Both
  physical identities remain distinct; neither replaces accepted SO07's tarball.
  Retain this exact qualified artifact rather than repacking later documentation.
- Genuine red→green receipts cover missing qualification CLI, scalable reference,
  candidate inventory, artifact boundary and unfrozen-runner rejection. Later
  stale-source/digest guards assert no output-directory creation; assertion-host
  self-tests reject signed-zero/absent-key/UTF16/typed-value mismatches. New harness
  checks pass **9/9** at this checkpoint. Expected diagnostic exit/code and HTTP
  `/`→`index.html` association mistakes, plus one self-test message regex mistake,
  were corrected only in harness expectations; all failed receipts remain.
- Pilot v1 completed **84 primary +108 retention runtimes**, including actual
  **18 1m trials** across all three engines/both backends/control/compact-row/
  compact-columns, exact reference and all useful tasks. Observed preparation
  **11.19–16.03s**, broad independent reference **0.93–3.56s**. Coarse conservative
  primary planning envelope **5.83 hours**, not forecast/final result; startup,
  shared-host load/GC/memory pressure and unobserved candidates add uncertainty.
- Explicit v2 revision, preserved in `pilot-revision-v2.md`: eager raw batch-write
  accounting corrected to zero (compact writes explicit), constant count-summary
  liveness labeled, prepared disposal/host/executable receipts added, requested
  secondary local equal-value sequential/indexed gathers restored. No package
  implementation change. Entire affected feasibility/retention pilot reruns under
  the distinct v2 source/artifact identities before freeze, not pooled with v1.
- Measured source was **uncommitted atop ddd6707**, not identified by base HEAD.
  Pilot v2 plan SHA256
  `31ac7a1968cd7e1eab5d7b5122777dccec1c36cf6baf95f365a21cab98f53147`
  binds **101 measured files**; complete source/dist/native archive SHA256
  `165b643e758239cf40c16a4ccee9538045e9136e4dad69bbd7cd83dc88eb1370`
  independently matches all measured members. Final committed archive and protocol
  identities are recorded externally after completion; no circular self-hash here.

### Frozen measurement, memory and runner contracts

`protocol/so08-qualified-v1.json` plus digest sidecar records executable/source/
artifact/harness/consumer/workload/request/output identities and the exact schedule.
Freeze occurs only after actual final-source pilot preparation/reference/consumer
work. Final required axes remain all three engines, both backends, 10k/100k/1m,
three selectivities, four applicable completed tasks, every named candidate and
**three genuinely independent runtime replicas per applicable primary cell**.
No historical-control replacement, omitted slower candidate or engine waiver.

- **486 primary runtimes /5,346 task-trial cells**, **108 isolated retention
  runtimes**, **54 secondary local-copy gather runtimes**: **648 total** for SO09.
  Fresh Node process or fresh browser process+page per candidate/backend/size/
  replica, only its prepared handle reused across sequential tasks/selectivities.
  Fresh selection/query plus demanded useful consumer/checksum inside each primary
  interval; disposal separate. Import/compile/preparation/column construction/
  output allocation/diagnostics/repeated-existing-selection reads remain separate.
- Four fixed seeded requests/kind, two warmups, eight individual samples, two
  fixed batches (8 sparse/4 medium/2 broad), two diagnostic passes and four reads
  of an existing selection after first use. Direct count has no existing-selection
  scenario. Batch handles/receipts retained until batch end; reusable outputs
  overwritten sequentially. One selectivity's reference arrays scoped at a time.
  Eight-sample p95 is coarse/often maximum; no manufactured significance/CI/precise
  break-even. Batch-amortized p95 is not individual latency; phases nonadditive.
- Deterministic candidate rotation/reversal and alternating backend starts pair
  contemporaneous controls; actual schedule/position counts retained. Nine
  candidates/three replicas leave residual imbalance, not a perfect Latin square.
  Same10k sparse/medium requests coincide and remain separately labeled. Runtime
  independence is not cold OS/module-cache/hardware control or biological diversity.
- Retention uses 10k/all candidates/backends/engines/both disposal orders, **0/1/4**
  results, dropped input/no oracle, identical output/scratch roots even for unused
  direct-count buffers. Constant count summary remains until final output release
  (aliases first direct scalar result, never snapshot). Row results have no dispose
  and survive until reference release. Two Node GC requests per point, no forced
  browser GC; Firefox unsupported metrics **null**, not zero. Heap/RSS/ArrayBuffers,
  ordinal/map/output/scratch payload, canonical references and Wasm committed
  capacity are distinct observations; no exact JS allocation/peak/reclamation claim.
- Columns add **16*N+8*M bytes**, reused0, once per snapshot; canonical rows remain.
  Compact handles pin whole snapshot plus columns. Numeric ordinal versus scoped-
  string lazy map keys are part of this candidate, not pure field-load isolation.
  Secondary gathers use equal-value local row/column copies from public installed
  rows, with address/column/output bytes explicit; not private package columns,
  primary selection or completed useful geometry, never substitute evidence.
- Final runner rejects changed protocol/source/artifact/harness/executable identities,
  uses exclusive destination ownership and stream creation, validates completed
  receipt identities/files/coverage/checksums on resume, and retains failed/partial
  attempts in new attempt directories. Live/stale locks are never auto-stolen.
  Labeled `--pilot-cells` qualification cannot resume as final matrix. SO09 must
  execute the accepted frozen runner without edits; actual measured changes require
  explicit revision and affected requalification/reruns, never silent relabeling.

### Validation, limits and next owner

All full-suite/native/timed/memory work uses common exclusive
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`; measured workloads
sequential. Earlier root check/build/pack during pilot v1 are disclosed as incidental
shared-host CPU activity, not a second timed workload or controlled measurement.
Post-pilot actual root check/build/pack, derivative build/types/full behavior, offline
Rust debug/release/fmt, native count/ordinal parity, frozen-runner fault/resume gates,
source/history/archive/protected readbacks and final clean commit are recorded in
the completion section and external handoff. Root has no biological-test script.

Read back all256original sealed files and historical archive/inventory chain;
accepted tracked files unchanged except README/log. Bounded `review-testing`
self-review is not parent's independent final Standards/Spec acceptance. Evidence
seal excludes itself/sidecars and open streams to avoid circularity; local readback
is not off-machine durability. Exact final commit/ordered parents, integration
ancestry, qualified artifact/protocol IDs and SO09 command are in the handoff.

**No final performance matrix run in SO08**, winner/default/backend/production
approval, Safari/controlled-hardware/representative-biology/rendering/GPU/input-to-
frame, zero-copy, exact memory/GC/OS-return or arbitrary pre-import-intrinsic sandbox
claim. No nested agents, GitHub/push/PR/ticket closure, OS/dependency installation,
other-worktree edits/cleanup or protected evidence mutation. Parent owns acceptance,
integration, independent review, push/closure and separate pre-SO09 gate.

### SO08 completion evidence and explicit runner revision

Final measurement-source pilot v2 (`33` / independent readback `38`) passes **198
serial runtimes**: **84 primary**, **108 retention /864 memory points**, **6
secondary gathers**. Includes **18 actual1m trials** and all9candidates at10k on
both backends/all3engines. Exact full outputs and all sampled checksums pass:
**1,908 primary individual samples**, **954 batches**, **954 diagnostics**,
**936 existing-selection reads**. These remain labeled pilot, not final results.

First protocol freeze/one-cell runner gates (`39`–`42`) succeeded, but stronger
public resume gate (`43`) exposed a real orchestration defect: with an earlier
missing cell and later corrupt completed receipt, earlier work executed before
later corruption was rejected. This violated the pre-resume verification boundary.
Preserved first protocol/sidecar/runner/freezer in `superseded-freeze-v1/`, plus
failed gate and all labeled pilot outputs. **Never run SO09 from that first freeze.**

Explicit protocol **revision2**, same `so08-qualified-v1` protocol family, fixes
global completed-receipt preflight under exclusive destination ownership before
any resumed runtime; per-cell verification remains too. New regression units
(`45`) pass **10/10**. Only measured files changed since measurement pilot are
`scripts/qualification/final-runner.mjs` and `freeze.mjs`; machine-readable revision
records exact before/after identities and requires affected public runner gates.
Freezer verifies pilot plan/hash/file set and rejects any other measured change.
Measurement worker/browser/bench/package bytes remain exact v2 pilot bytes, so
old pilot evidence is retained under its original101-file manifest, **not relabeled
as running revision2 orchestration**. Regenerated four-request exact workload/output
identities and current measured-source freeze (`46`–`48`) retain all648runtimes.

Generated JSON formatting occurs before publication/runner qualification; generated
and published digests both retained with semantic equality receipt. No silent
post-freeze formatter change, package repack or README artifact substitution.

Revision2 affected public runner gates (`49` / `50`) pass: labeled one-cell
execution, duplicate refusal, hash-verified no-rewrite resume, corrupt-output refusal,
exclusive lock refusal without lock removal, preserved partial attempt followed by
new attempt, verified second-attempt resume, and later corruption rejected **before
any earlier missing runtime**. Only copied deliberate faults, never original
qualified artifact/protocol or measured pilot outputs. No final matrix executed.

Final actual checks (`52`) pass root `npm run check`, `npm run build`,
`npm run pack:check`; derivative build/typecheck and full locked **2,261/2,261**
tests (no skips/cancelled/todo), offline Rust debug/release **4/4 each**, Rust fmt,
locked native **30 count +30 ordinal requests**, and whitespace. Native binary
`8ceb36fe7e4eecdd847d95d54ca094cd869015316729c46aeee31283a133c28b` remains exact;
native durations are validation diagnostics, not completed-consumer comparisons.
Explicit latest-accepted merge (`53`) is already up to date atddd6707.

Final source/package/HTTP/adaptation readback (`56`) verifies **135 accepted files**
unchanged, full **194,506-byte** historical log prefix, all101frozen measured files,
all45retained package members and all15unchanged semantic modules. Frozen revision2
protocol SHA256
`f5203bfb86999b0c6fd0681abce91ae14f3dbfe0d95313d690036dfcc509b2cf`.
Protected final check (`54`) verifies original256files/three archives/three clean
protected heads. Historical final check (`55`) reads **16 inventories /16 archives /
7,314 entries**,136legitimately changed historic paths resolved from their original
archives, never replacing historical identities with current files. Final committed
source/dist/native archive, complete command-stream readback and exclusive
noncircular inventory/sidecar follow outside open receipts; exact clean commit,
parents and inventory digest are retained externally in the handoff.

Additional copied-identity guards (`58`) reject all seven changes before creating
results: protocol/workload digest, measured source, executable, tarball, physical
install, served implementation, harness inventory. Final pilot budget readback
(`59`) keeps v1 separate: v2 actual1m preparation **11.73–17.61s**, broad reference
**0.92–4.78s**; same coarse primary planning envelope **6.03h**, not an upper bound
or forecast and excluding startup/exact preflight/gather/retention work. Required
matrix/sampling/order unchanged. Parent should recheck shared-host capacity before
SO09; no cleanup, host-policy change or deletion authorized by these observations.

## SO08 revision3 — parent-required statistics and complete resume namespace

November 12, 2026. Rework incoming `7ca26fce47927c1d37f0765baadc5a8c4415cbd4`
on the same isolated `experiment/so-08-qualified` branch. Parent marked the
incoming revision2 **changes required**; previous completion notes above remain
historical, not revised acceptance. Parent owns acceptance/merger/SO09/push/closure.
New evidence only in `/data/tmp/opencode/synvista-so/evidence/so-08-revision3/`,
new handoff `handoffs/so-08-revision3.md`; original evidence/handoff/protocol/source
archives and original2957-entry seal remain untouched. Full incoming DEVELOPMENT
prefix preserved; this record is append-only.

### Scope and decisions

- Fix exported `bench/qualified-workload.mjs` statistics: conventional arithmetic
  even-sample median, central odd observation, null empty estimates. Nearest-rank
  p95 unchanged. Literal eight-sample test first failed **5 vs4.5** (`02`), then
  passed (`03`). Literal odd/two-batch/empty/quantized/20-observation p95 and input-
  preservation checks do not derive expected values from implementation.
- Fix public runner under exclusive destination ownership: enumerate **all**
  top-level result/attempt entries before any runtime. Reject unknown/out-of-pilot
  IDs, malformed suffixes, symlinks and duplicate completions. Require contiguous
  attempts from base only when no completion exists. Verify all existing unique
  completions' protocol/item/five files/runtime/exact outputs before missing work.
  A valid completion can be orphaned/gapped and must be reused **independently of
  base-directory existence**; never create a duplicate runtime/fill historical gaps.
  Contiguous failed partial streams still resume in a fresh sibling, no overwrite.
- Actual CLI synthetic tests initially reproduced earlier work before invalid
  orphan/gap/unknown/hidden-duplicate namespace rejection (`04`/`05`), then green.
  Parent clarified valid orphan/gap safe reuse during the first rerun. Added both
  tests first; actual red (`13`) proved strict reject-all-gaps policy too strong;
  minimal completion-map skip correction green (`14`). Invalid orphan/gap tests
  now corrupt copied raw receipt files, rather than treating missing history alone
  as invalidity. Parent synthetic probe remains read-only, additional gate only.
- Retained-package qualifier accepts hash-pinned `--tarball ... --sha256 ...`,
  validates hash before creating output, copies exact bytes and never repacks.
  All45installed members equal original retained tarball; executable/declaration/
  Wasm/contract/package bytes also equal rebuilt workspace. Historical README is
  deliberately allowed to differ from revised documentation, not relabeled.
- New Node/browser harness qualification executes the literal median and imports
  primary/gather modules. HTTP verification additionally fetches **every** served
  harness file, alongside package dist/declarations/Wasm and actual module closure.
  Independent readback (`16`) passes: same2206semantic names each Node/Chromium/
  Firefox,116exact HTTP responses/browser,15unchanged semantic modules,strict
  positive and18intended unsuppressed negatives/private-brand check. Exact tarball
  remains `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c`.
- Explicit **revision3** freeze publishes a new
  `protocol/so08-qualified-revision3.json` plus sidecar, preserving old revision2
  `so08-qualified-v1.json` bytes. Records old/new manifests and estimators; final
  schedule/workload expectations must equal historical revision2 exactly. Requires
  fresh revision3 pilot and **zero** pilot-to-freeze measured changes. No old
  runner-only exception, no relabeled/pooled historical pilot timings.

### Qualification and pilot provenance

First new physical qualification/full198pilot/strict-gap freeze (`11`) passed.
Parent safe-reuse clarification arrived during that job; no measured source bytes
changed while it held the shared lock. Preserved intermediate freeze/runner/freezer
in `superseded-strict-gap-freeze/`, pilot in `pilot/`, source in `pilot-source/`.
These are explicit intermediate identities, not the final revised freeze.

Follow-up exact manifest (`safe-reuse-followup-manifest.json`) changes only
`final-runner.mjs`/`freeze.mjs` since that pilot. Installed physical package, served
bench harness and worker/browser measurement bytes remain exact. Nevertheless
rerun **all198pilot runtimes again** from final measured bytes (`15`,
`pilot-final/`, `pilot-source-final/`), avoiding narrowed qualification or a
runner-only exception. New independent raw-statistics readback uses Python
`statistics.median` and nearest-rank p95, not the JS helper. Both pilot runs remain
separate and retain all streams/failed/red evidence.

Unchanged axes: all9named candidates at10k; both backends/all3engines; 100k control/
columns and18actual1m row-control/compact-row/compact-columns trials;108memory
runtimes/864points covering both disposal orders/0–1–4results;6secondary gathers.
Final matrix stays **648runtimes/486primary/5,346task-trial cells**, all tasks/sizes/
requests/candidates/three independent replicas and existing sampling/order rules.
No final matrix executed, no winner/performance/default/production approval.

### Affected boundaries and validation discipline

Affected executable files: workload statistics, final runner, installed/public
qualifier, browser qualification, pilot/freezer. New committed tests and revised
experimental README describe behavior/provenance. Accepted production/candidate/
consumer/kernel/Rust/contracts/original oracle/semantic tests unchanged. Root
dependencies/host policy unchanged. Original256-file baseline/three archives/three
protected clean heads verified (`12`); originalSO08seal2957entries verified before
edits (`01`) and midway (`17`). Parent independent36request brute-force/BigInt
regeneration is explicitly **historical revision2**, not revised acceptance.

Every qualification/full-pilot/full-suite/native/timed/memory workload uses common
exclusive `flock -x /data/tmp/opencode/synvista-so/measurement.lock`; sequential
measurements, no polling. Read-only inventory/documentation work during pilot is
not controlled-host isolation. Final actual checks, public frozen gates, source/
archive/receipt/preservation readbacks and new noncircular seal are recorded in the
completion addendum/handoff after they run. No nested agents, GitHub/push/integration
or parent-context edits, OS/dependency changes, production changes or final matrix.

### Revision3 completion checks and exact new identities

Final-source rerun (`15`) passes **198fresh runtimes**:84primary/108retention/
6gather,864memory points,18actual1m trials,all66distinct process IDs per engine/
132distinct browser pages. Raw samples:1,908individual/954batch/954diagnostic/
936existing-selection reads. Independent readback recomputes **1,932statistics**
with Python arithmetic median/nearest-rank p95; all exact. Final pilot plan
SHA256 `884109d8f8a21a51786577fd6e39fb7d9e7f0376233f05dc79bb89d9ebf0db8b`,
source archive `83594d72024ed45d451e29dfbfbde48d798d6e6e731e71e382c0b25cf8e45ba3`.
This source snapshot is explicitly uncommitted atop incoming7ca26fc at capture,
not falsely identified by its HEAD. Final freeze has **zero** measured differences
from that pilot;7changed measured files vs revision2 are listed with exact old/new
bytes/hashes in protocol and `protocol-readback.json`.

Published new protocol revision3 SHA256
`632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9`;
old `f5203bfb…` protocol remains byte-identical and historical. Regenerated full
36request expected workload objects and648runtime schedule equal revision2,
including all1,782distinct applicable primary cells×3replicas=5,346task-trial cells.
All252final-pilot first-request reference records match new frozen expectations
for applicable tasks (`25`). Readback24 initially compared direct-count's count-
only checksum map to all4tasks; corrected evidence helper, rerun25passed. Original
failed read-only receipt retained; no measured/source/evidence inputs changed.
Observed actual1m preparation10.90–15.88s,broad independent reference0.97–3.58s;
pilot budget observations only, no forecast/upper bound/final performance claim.

Real frozen public gates (`19`) pass:7one-cell/new/duplicate/resume/corrupt/lock/
partial-preservation cases;8namespace negatives with no earlier runtime/all files
unchanged;valid contiguous/orphan/gapped completions reused without duplicate
execution or gap filling;7copied protocol/source/executable/package/install/serve/
harness identity negatives. Parent's read-only synthetic public probe passes
**12/12**, including literal medians, damaged base/orphan/gap/unknown/duplicate
namespace and valid orphan/gap reuse. Synthetic historical receipt copies are
integrity fixtures, not new performance. Post-fix regression sensitivity (`22`)
runs final literal/damaged namespace tests against exact incoming source in a new
copy:6expected failures. It is an additional sensitivity check, not falsely
chronological TDD; actual prior red/green loops remain02–14.

Actual final11checks (`21`, readback23) all pass:root `npm run check`/build/pack;
derivative build/typecheck/full **2,282/2,282tests**,zero skips/cancelled/todo;
offline Rust debug/release **4+4**,fmt;native count30+ordinal30 and whitespace.
Shared lock held once across all11checks; no nested lock descriptors. Retained
native binary/hash and numeric/query/checksums equal prior accepted validation.
Bounded test review covers final safe-reuse/invalid namespace semantics; it is
not parent acceptance. New committed archive/clean HEAD/ordered parent/source/
original-boundary readbacks and final noncircular seal follow outside open streams,
with exact identity in the new handoff. No final matrix, merge, push or closure.

## SO08 merger checkpoint — exact revision3 qualification retained

November 12, 2026. Separate authorized merger of clean ticket
`386537a0b438b734135379ea06fa094136ad3e35` into clean integration
`ddd6707654e92500a67a17abb59f8dd64ada2948`, using
`git merge --no-ff --no-commit` with the exact incoming SHA. No conflicts.
The incoming sole parent is `7ca26fce47927c1d37f0765baadc5a8c4415cbd4`;
target is its ancestor. Preserve the entire 194,506-byte target and 220,753-byte
incoming DEVELOPMENT prefixes; append this checkpoint only. Parent independently
accepted revision3 for this separate merger, not ticket closure or SO09 execution.

### Decisions, scope and identity boundaries

- Read changed/new public tests before qualification implementation; loaded
  `review-testing`. Initial arithmetic-median and incomplete-resume-namespace
  defects have literal/public-CLI regression coverage. No new substantiated
  Blocking/Required correctness or acceptance defect found in this bounded delta.
  Review retained in `evidence/so-08-merge/review-testing.md`; not final whole-branch
  independent Standards/Spec approval.
- No measured source, harness, executable, package, kernel, consumer, schema,
  fixture, oracle or existing semantic test edit. All101 frozen measured files
  and three Node/browser executable hashes read back before merge and after build.
  Protocol `experiments/selection-optimization/protocol/so08-qualified-revision3.json`
  remains SHA256
  `632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9`.
  It still names the accepted revision3 installed directory and its exact original
  manifests, all648 scheduled runtimes and5,346 task-trial cells. No refreeze.
- Keep the exact qualified physical tarball at
  `/data/tmp/opencode/synvista-so/evidence/so-08-revision3/installed/synvista-experiment-selection-optimization-0.0.0.tgz`,
  SHA256 `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c`.
  New combined installed qualification uses retained-artifact mode into the
  distinct `evidence/so-08-merge/installed/`, never repacking README or assigning
  old fetch/runtime receipts to a new artifact. All45 tarball/install members,
  served implementation and rebuilt dist/declarations/Wasm/contract/package
  metadata are exact. Only current documentation README differs from the packed
  historical README, explicitly outside executable identity; both hashes retained.
- No performance/memory/pilot rerun: accepted198 fresh revision3 pilot runtimes
  and memory/gather observations retain their original identity. Byte equality,
  not HEAD equality alone, establishes continued applicability. Full new behavior,
  strict installed and browser HTTP checks below are merger validation, not new
  performance evidence or controlled-host acceptance.

### Actual combined validation and retained failures

New evidence only: `/data/tmp/opencode/synvista-so/evidence/so-08-merge/`.
Outer receipts/separate streams in `commands/`; nested checks/streams in
`checks-final/`, installed commands in `installed/`. Every qualification, full
suite and native-duration workload holds
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`; one outer lock per
suite, no nested descriptor. Existing pinned TypeScript/Prettier/Playwright only;
offline Cargo and scripts-disabled offline physical experimental package install.

- Actual11 checks (`07`, independently read back in `08`): root `npm run check`,
  `npm run build`, `npm run pack:check`; derivative `npm run build`,
  `npm run typecheck`, full **2,282/2,282 tests**, zero failures/skips/cancelled/todo;
  offline Rust debug/release **4+4**, Rust fmt; native **30 ordinal +30 direct-count**
  requests against retained independent oracle; whitespace. Native binary remains
  `8ceb36fe7e4eecdd847d95d54ca094cd869015316729c46aeee31283a133c28b`;
  numeric input/request/checksums match accepted revision3 exactly. Native durations
  are validation diagnostics, not completed-consumer performance comparisons.
- Initial actual attempt (`06`, `checks/`) retained: merger omitted creating the
  configured `SO08_TEST_ROOT` parent. Root/build/types passed; full suite had19
  `ENOENT` setup failures/2,263 passes. Corrected external merger driver, no frozen
  code edit; complete distinct rerun above passed. All failed streams preserved.
- Fresh retained-artifact qualification (`10`, readback `11`): actual Nodev24.19.0,
  headless-shell Chromium158.0.8127.18 and Firefox159.0, **2,206 same named semantic
  tests each**. All15 host-only test adaptations regenerated exactly. Each browser
  hashes **116 actual HTTP responses**, including module closure/all dist/declarations/
  Wasm/served harness files; zero page errors/request failures. Strict positive exit0;
  exactly18 intended unsuppressed negatives with expected locations/codes and one
  sole private-brand rejection. No shims/type waivers/widening.
- Frozen public `--verify` (`12`) passes; actual independent public regression
  probe (`13`) **12/12**, including valid orphan/gapped completion reuse with no
  runtime/gapfill, and invalid namespace all-file preservation before earlier work.
  Historical copied raw records are synthetic integrity fixtures only, not new
  candidate runtime/performance. Seven copied frozen protocol/workload/source/
  executable/tarball/install/served/harness identity negatives (`14`) reject before
  creating results; original protocol/artifact never faulted.
- Original guards (`01`/`02`/`09`/`15`): all256 original sealed baseline files,
  three archives/three clean protected heads; original SO08seal2,957 and revision3
  seal3,610 entries; exact accepted212-member incoming archive and tracked git blobs.
  Historical chain:18 inventories/18archives/10,862 entries, all exact live or
  authenticated original archived bytes. Entire original/revision3 evidence and
  handoff boundary recorded before merge and verified unchanged after builds.

### Completion boundary and follow-up

Only incoming27 scoped files plus this append-only merger checkpoint differ from
target; only DEVELOPMENT differs from incoming. Current committed source/root+
experiment dist/native archive, independent exact current/git-member readback,
receipt-stream index and noncircular merge inventory follow in the external
`handoffs/so-08-merge.md`, including exact merge head/ordered parents/clean status
and archive/index/inventory SHA256s. Seal excludes its own sidecars/open wrapper
streams; source archive identifies the committed merge, not only a parent HEAD.
Final root check/whitespace/frozen/protected/scope readbacks run after this append.

Original revision2 protocol/statistics and2,957-entry evidence remain immutable
historical rejected evidence. No parent context ledger/registry or independent
auditor files changed; unrelated alpha stores untouched. No nested agents, GitHub
writes/push/ticket closure, cleanup, OS/dependency or production changes. No SO09
matrix or authorization, winner/default/backend, Safari/full-Chromium/controlled-
hardware/representative biology/rendering/GPU/input-to-frame/exact-memory/GC/OS-
return/off-machine durability claim. Parent owns merger acceptance and any later
SO09/ticket actions separately.

## SO09 — frozen full-matrix execution and report-only analysis (#31)

### Scope and source-of-truth decisions

The distinct parent execution gate authorizes the full unchanged revision3 matrix
in isolated `/data/tmp/opencode/synvista-so/so-09`, branch
`experiment/so-09-report`, from accepted integration
`689bc7dc6dfdb51a62f959b28a49c07817d7b9f7`. Initial branch clean/integration ancestry
verified before edits. Existing frozen code, full measured file set, qualified
installation and tarball remain authoritative; all new report code/tests live only
in `experiments/selection-optimization/report/`. No measured runtime imports them.

- Protocol SHA256 `632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9`;
  retained tarball SHA256
  `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c` at the original
  protocol-bound revision3 installed location. No README repack, source repair,
  sample reduction, original evidence rewrite or historical timing substitution.
- Restored ignored release/dist/native artifacts using pinned tools; independently
  verified the entire **101-file measured set** and executables, then frozen public
  `--verify`. Preflight shared-host capacity observation at
  **2026-11-12T15:36:11Z**: disk free37,744,144,384bytes,
  MemAvailable10,385,985,536bytes, swap effectively full. Not controlled hardware.
- Launched actual full matrix early with exclusive shared `flock` and retained
  separate streams in new `evidence/so-09/commands/04-full-frozen-matrix.*`;
  destination `evidence/so-09/final/`. Required **648 runtimes** remain
  486primary+108memory+54secondarygather, **5,346 task-trial cells**,1,782applicable
  cells×3independent replicas. No background progress polling, competing full/native/
  timing workload or active-result inspection. Completion/actual result acceptance
  remains pending at this report-methodology checkpoint, not claimed by tooling.

### Report interface and interpretation

`report/analyze.py` uses Python standard library and explicit JSON CLI inputs/new
exclusive outputs. `stats`, `compare`, `matrix` and `tables` keep raw per-trial
individual min/arithmetic median/nearest-rank p95/max separate from fixed-batch
amortized throughput. Three runtimes remain three independent trials; no pooled
confidence interval. Preparation wall is primary; import/compile/startup,
diagnostic phases, output allocations, repeated-existing-selection consumption and
disposal remain separate. Phases are nonadditive; eight-sample p95 is the maximum.

Matched unrounded completed-task screen is >=20% savings AND <=1,000 incremental-
preparation queries in all three replicas. Conservative **report** guards (not a
new measurement protocol) keep zero observations or <=1e-9ms differences timer
unresolved; mixed signs/overlapping trial medians variation unresolved; overlapping
within-trial individual ranges sample-variation unresolved. Such comparisons have
no resolved finite break-even/pass. Disjoint observations still do not imply
significance, future stability or automatic production/backend/language acceptance.
Derived1,000-query startup+prep+median estimates are not timed sessions.

Tables retain each isolated/combined comparison and corresponding optimizedTS-
versus-Wasm candidate, matched compact rows/columns for all four tasks, preparation,
memory and every workload recommendation. Numeric columns add16N+8Mbytes, reuse0,
retain canonical rows and change endpoint-map key representation; original kernels
already typed. Retention is frozen at10k only; both disposal orders/0/1/4selections,
snapshot pinning, output/scratch/ordinal/map/column accounting, GC and unavailable
Firefox metrics remain explicit. Wasm committed capacity is not live JS heap.
Secondary local-copy gathers do not substitute for completed consumer work.

### Lightweight public tests and review checkpoint

Loaded `tdd`/`review-testing`; public subprocess CLI seam and literal/synthetic
fixtures only. No frozen imports or parent-auditor-derived expected values. Tiny
synthetic receipt trees are integrity fixtures, never benchmark/runtime evidence.
Retained initial red/green cycles and all failed command streams under new
`evidence/so-09/`; tests retain explicitly owned input/output trees.

Current **25/25** report tests pass in command37. Beyond arithmetic thresholds,
coverage/hash/request/checksum/identity/statistics/memory/gather/namespace/exclusive
output tests, self-review found and fixed report-only gaps with genuine red first:
dedicated startup/preparation/output tables23/24; liveness readback/nonnegative
kernel capacity25/26; Python boolean-vs-integer replica confusion27/28; readable
every-workload table29/30; readable matched row/columns31/32; unresolved comparisons
cannot expose a heuristic pass34/35; readable full memory-stage table36/37.
`evidence/so-09/report-review.md` records bounded self-
review, not the separate parent's auditor or final Standards/Spec acceptance.

Affected tracked files at this checkpoint: this append, experiment report CLI/
synthetic fixtures/tests/README/methodology. Frozen101files, protocol, package,
source/contract/Rust/bench/scripts/dist unchanged. Full final checks, actual result
readback/decision report, archive/pre-review inventory/clean commit/handoff follow
only after notified matrix completion. No nested agents, pushes, GitHub/PR/closure,
integration edits, OS/dependency/host-policy or production changes authorized here.

### Independent continuation work while matrix is active

Parent reconfirmed continuation through final clean committed handoff, not a stage-
update acceptance. Original full-matrix job and queued lock-serialized readback/
checks remain intact; no polling, sleeping, duplicate run or competing timings.
Queued external driver requires final acceptance/no destination lock after lock
transfer, preserves each stream and stops on any failure without resume/repair.

Separate report presentation CLI `report/decision.py` reads only completed summary/
tables. It renders every matched absolute/relative saving, unresolved classification,
corresponding optimizedTS/Wasm comparisons and startup/preparation ranges; table
paths carry per-trial detail. Literal synthetic public CLI red/green47–52 and54/55
cover presentation, no finite unresolved break-even and secondary local-copy versus
primary timing. Exclusive output preservation additionally tested; all **30/30**
pass in command56 (five presentation plus25analysis tests); no actual-result
or performance conclusions from these fixtures. Prepared external archive/hash/
installed/type/HTTP/closed-command readback tools write only owned SO09 evidence.
They are validation/preservation tools, not frozen runtime changes or parent audit.

### Actual full-matrix completion and decisions

Both original background jobs completed successfully and notified: matrix
`sh_1d067681a001FkRsFNMqrXh0AS`, exit0/no timeout, November12,2026
15:36:40.248581–18:05:38.370070UTC,8,938.121511seconds; queued post-matrix
`sh_1d09464a3001URoKORsJm9lX1o`, exit0/no timeout, end18:06:22.704640UTC.
Closed04/40–46 receipts/streams rehashed59/60. Neither job was polled, duplicated,
resumed or replaced; the queued pipeline acquired the same exclusive flock after
matrix release. Earlier recovery document remains immutable historical unknown-
state evidence, superseded by these closed receipts, not relabeled acceptance.

Actual raw readback43/44: **648runtimes** =486primary+108retention+54gather,
648distinct process identities/432browser pages; **5,346task-trial cells**,
1,782applicable cells×3replicas;42,768individuals,10,692batches/49,896operations,
10,692diagnostics,20,736existing-selection reads,864memory points;
secondary1,728individuals/432batches/3,456operations. **No partial attempts or matrix
resumes.** Protocol-derived expected counts match actual. Warmups remain executed
by unchanged runner, not timed samples:10,692primary/432secondary.

Separate readback61 recomputed all5,346raw primary statistic sets and3,429matched
attribution/backend classifications with exact stored-float Decimal threshold
checks. Host/order readback62 verified every frozen spec/order/nonoverlap and
1,296snapshots. `analysis/summary.json` SHA256
`f2a547ccec12205bb6646a678b407533176c4ec2ec08d8057d9b9d5255d12682`;
per-trial/tables/index readable appendices retained externally. No parent auditor
code/expected extraction used. Generated decision tables67 and descriptive findings68
read completed inputs only. `report/decision-report.md` records full provenance,
coverage, every-workload recommendation table, isolated/combined results, matched
numeric sources, preparation/startup, memory and optimizedTS/Wasm limits.

Decision: retain compatible row/default/production behavior. Signals are workload-
specific, not significance or winners. Matched compact columns improve completed
geometry in21/54workloads, all six1m/broad engine/backend cases; they add16N+8Mbytes,
reuse0, retain canonical rows and change endpoint-map key representation. Compact
rows alone show24/54geometry regressions against eager rows and33/54against matched
reusable rows. Counts/inspection can avoid eager work; direct count has21/54signals
against eager, none against compact. No full-row candidate has a guarded20%signal
against eager. Dense snapshot preparation lower in several large cases, not
universally or purely causal. Optimized corresponding backend comparisons:
64/891signals,44regressions,775unresolved; none for geometry/full rows. No backend/
language/default adoption. 146/216workload rows have no resolved eager-control signal.

Shared host remained a serious constraint: Linux7.0.0-38-generic, RyzenAI MAX+395,
32logical CPUs; MemAvailable5,402,492,928–15,617,454,080bytes,
SwapFree0–21,819,392bytes,1minute load2.51–633.39 across raw snapshots. No policy/
OS/dependency/affinity/load changes. Retention is observed10k only, both orders/
0/1/4results, compact whole-snapshot pinning, approximate/null browser metrics,
TS estimate/Wasm committed capacity, not peaks/exact objects/OS reclamation.
Representative licensed biology, Safari/controlled hardware, renderer/GPU/input-
to-frame, Arrow/Parquet/SQL and production integration need separate scopes.

### Actual validation and preservation boundary

Post-matrix45: rootcheck/build/pack dry-run, derivativebuild/types,
**2,282/2,282behavior tests**, offlineRustdebug/release**4/4each**, fmt,
nativecount/ordinal30requests each, reportanalysis25/25, publicfrozenverify and
whitespace passed. Native command dumps/timed checksums separately re-read against
unchanged independent oracle69; no new native timing. Fresh retained-tarball46:
Node/Chromium/Firefox**2,206tests each**, strictpositiveexit0,
18unsuppressednegative diagnostics/oneprivatebrand,45package/25harnessmembers,
15host-only adaptations,116HTTPresponses/browser. Exact old protocol-bound install
unchanged; only workspaceREADME differs from retained package.

External installed readback63 failed solely because it expected TAP`#` summaries
instead of observed Node spec-reporter`ℹ`. Qualification itself passed; saved
original tool/failed stream and parser-correction record. Readback64 passed with
both exact accepted prefixes. No measured/install/qualification repair or rerun.
All earlier red/green failures and synthetic error trees remain preserved.

Read-only protected65: originalseal/all256files,threecleanheads/threearchives
unchanged. Historical66: pinned20inventories/15,418entries/22archives,
136exact original-path+digest fallbacks; no old seal rewrite. Final after-doc checks
cover all`test_*.py` (30report tests), rootcheck, whitespace, frozenwholeidentity and
latest local accepted integration ancestry. Scoped source commit/archive/root+
experimentdist/native member readback and noncircular **pre-review** inventory are
recorded in external final handoff; no self-referential inventory hash in tracked
source. Parent owns independent exact-head review, merge/push/closures/PRreadiness,
post-reviewseal and registered cleanup. No such action or nested delegation here.

Files to maintain: reportCLIs/tests/syntheticfixtures, reportREADME/methodology/
decision-report; experimentREADME and these append-only notes. Frozencomplete-set
or protocol changes require explicit new identity/requalification/measurement,
never a report-only repair. Rerun reportpublictests after any parser/guard change;
preserve originalraw/failed receipts and use new output namespaces.

## SO09 integration checkpoint — November 13, 2026

### Scope, decision and preserved identities

Merged accepted report head `4d603288a19e89b081db70512d79cef9d05eb79e` into
`experiment/selection-optimization` from exact target
`689bc7dc6dfdb51a62f959b28a49c07817d7b9f7`, with
`git merge --no-ff --no-commit` and no conflicts. Incoming has the target as its
sole parent. Preserve the full 227,977-byte target and 240,484-byte incoming
DEVELOPMENT prefixes; this checkpoint is the only change relative to incoming.
The ten incoming files are this log, the experiment README and eight report files.
No measured implementation, contract, dependency or existing test was edited.

- Loaded `review-testing`; read changed tests before report implementation.
  Literal arithmetic, threshold/zero/variation, corrupt raw/namespace, exclusive
  output, memory, matched-column and presentation cases provide useful public-CLI
  regression protection. No new Blocking/Required defect in this bounded delta;
  `evidence/so-09-merge/review-testing.md` is merger review, not final independent
  whole-branch Standards/Spec approval.
- Read the parent's actual incoming acceptance and linked raw/math/crosslink/
  archive/inventory reports, not handoff totals alone. Parent independently audited
  648 runtimes/648 PIDs/432 pages, 1,782 applicable cells/5,346 task-trials,
  864 memory points, 36 decoded requests and 4,123 input hashes. Separate report
  readback covers 3,429 comparisons, all216 workload actions and162 column rows.
  The parent-only Python file-URL serializer correction (`%40` versus Node `@`)
  remains external to the repository; 118 retained guards pass. All failed prior
  verifiers and old copies remain unchanged. Merger did not rerun that matrix.
- Complete frozen measured set remains exactly101 files, including the full
  `src/contract/rust/bench/scripts/dist` path sets, executable hashes, package and
  original installation bytes. Protocol revision3 SHA256 remains
  `632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9`;
  physical original tarball remains
  `9a8f4a8df4891f81d6b0bb46c835fa189c1f40022244793a3000fc99f1b2618c`.
  Original protocol-bound `evidence/so-08-revision3/installed/` and its qualification
  are still authoritative. Report-only changes require no refreeze or final
  performance/memory/pilot rerun; rebuilt dist/native bytes match frozen values.
- Keep the report's compatible row/default recommendation and its explicit limits:
  severe shared-host load up633.39, synthetic rather than licensed representative
  biology, eight-call p95=max,10k-only retention, whole-snapshot pinning, additional
  column storage16N+8M/reused0 and endpoint-map key confound. Approximate/null memory
  and Wasm capacity do not establish peaks, reclamation or application heap savings.
  No production, backend, language, Safari, renderer/GPU/input-to-frame or controlled-
  hardware approval follows. Arrow/Parquet/SQL require separate scope.

### Actual combined validation and retained receipts

All new evidence: `/data/tmp/opencode/synvista-so/evidence/so-09-merge/`.
Full receipts/streams in `commands/`, nested checks in `checks/`, installed records
in `installed/`; new distinct behavior/report fixture directories. Existing pinned
tool bins/Playwright only; `PYTHONDONTWRITEBYTECODE=1`. Substantial suites,
qualification and native/oracle readback use one outer exclusive
`flock -x /data/tmp/opencode/synvista-so/measurement.lock`, never nested locks.

- `03`, actual13 checks: root `npm run check`, `npm run build`,
  `npm run pack:check`; derivative build/typecheck, **2,282/2,282 tests**, zero
  failures/skips/cancelled/todo; offline Rust debug/release **4/4 each**, Rust fmt;
  native **30 ordinal +30 direct-count requests**; all **30/30 report tests**;
  public frozen `--verify` and whitespace. `12` rehashes full streams/counts.
  Native readback `10` independently reuses the unchanged JS oracle; exact dump/
  checksum parity and binary
  `8ceb36fe7e4eecdd847d95d54ca094cd869015316729c46aeee31283a133c28b`.
  Native durations are diagnostic correctness evidence, not completed-task timings.
- Qualification CLI is actually `scripts/qualify-installed.mjs` (`06 --help`), not
  an assumed `scripts/qualify.mjs`. Fresh `07` uses `--tarball`/`--sha256` against
  the exact original physical tarball, offline/scripts-disabled install, no repack.
  Node24.19.0, Chromium headless-shell158.0.8127.18 and Firefox159.0 each pass
  **2,206** installed semantic tests. Strict positive exit0; exactly18 intended
  unsuppressed negatives exit1 with expected positions/codes and one private-brand
  rejection. All15 host-only adaptations exact;45 package/25 harness members and
  **116 actual HTTP responses per browser** read back in `09`, zero browser errors.
  Current README differs intentionally from the historical packed README; all
  executable/declaration/Wasm/contract/package bytes equal. Fresh merger install
  does not replace the original protocol-bound installation or measured identity.
- Preflight `01` and post-build `13` reread all41,268 pinned incoming inventory
  hashes and23 late-completion hashes, plus complete frozen/root/install identities.
  Protected `04`: original256 files,three clean protected heads/three archives.
  Historical `05`:20 pinned inventories/15,418 entries/22 archives;138 exact
  original-path+digest fallbacks now include integration DEVELOPMENT/README paths
  changed by this report merge. This is expected archive use, not seal modification.
- One external staged-state invocation (`11`) failed because the merger checkpoint
  had not yet been appended: it expected exactly DEVELOPMENT versus incoming, but
  then there was no delta at all. Failed receipt/streams retained, no code or
  assertion weakened. Frozen/boundary mode `13` passed; final staged/committed scope
  checks run after this append. No behavior/qualification/matrix failure.

### Completion boundary and follow-up discipline

Final root check, whitespace, public frozen verification, protected/history and
complete staged/committed scope readbacks follow this appended record. The external
`handoffs/so-09-merge.md` records the exact no-ff merge head/ordered parents/clean
latest branch, actual checks, new committed source/root+experiment dist/native
archive and every-member/current/Git/frozen readback, and a separate noncircular
full merger inventory. Inventory wrappers/open streams, self-digest/readbacks and
late handoff are explicitly excluded then closed in a separate completion sidecar.
Local preservation is not off-machine durability or reproducible-build proof.

No original source/evidence/protocol/qualification overwrite, nested delegation,
OS/dependency edits, GitHub writes/push/closures/PR state, release promotion,
production/backend/language decision or cleanup. Parent owns independent merger
acceptance, push/issue31 closure, final exact-head independent Standards/Spec review,
any authorized fixes/requalification, parent22 closure/PR32 readiness, registered
cleanup and final post-review seal. None is preclaimed by this merge checkpoint.

## PR #32 review amendments — December 4, 2026

### Scope and integrity boundary

Applied targeted post-SO09 PR #32 review amendments strictly outside the frozen
revision3 measured-file roots (`src/`, `contract/`, `rust/`, `bench/`, `scripts/`,
`dist/`) and `protocol/` so `protocol/so08-qualified-revision3.json` and its
101-file measured inventory remain byte-identical.

### Amendments

- **Browser `launchAndPageMs` disclosure and revised harness (`tooling/browser.mjs`):**
  Disclosed in `report/decision-report.md`, `report/methodology.md`,
  `report/README.md`, `report/analyze.py`, and `report/decision.py` that historical
  revision3 browser `launchAndPageMs` includes reading and SHA-256 hashing the
  browser executable (`scripts/qualification/browser.mjs:87`), so derived
  `startup + prep + 1000*individualMedian` browser estimates include that fixed
  instrumentation cost. Added distinct `tooling/browser.mjs` that stops
  `launchAndPageMs` immediately after `page.goto(web.url)`, catches
  `response.body()` rejections inside the response handler, closes `browser`,
  `server`, and `web` independently in `finally`, and resolves the default
  `playwrightModule` relative to the repository root.
- **Schedule-order disclosure:** Named the 6 cells where `compact-row` ran before
  `compact-columns` in all three replicas under `protocol/so08-qualified-revision3.json`
  (`{node, chromium, firefox}` × `{typescript/1000000, rust-wasm/100000}`,
  including the three TypeScript 1m/broad headline rows) in
  `report/decision-report.md`, `report/methodology.md`, and
  `experiments/selection-optimization/README.md`.
- **Revised final runner and freeze helpers (`tooling/final-runner.mjs`, `tooling/freeze.mjs`, `tooling/README.md`):**
  Moved full result/spec/identity/workload-checksum validation before writing
  `completed.json` so failed final checks allow clean `--resume` retries in a new
  attempt directory; fixed `diffMeasuredFiles` to handle newly added measured files
  without throwing `ERR_INVALID_ARG_TYPE`; added regression coverage in
  `test/qualified-revised-runner.test.mjs`.
- **Report CLI hardening, docs, and formatting hygiene:** Rejected symlinked
  `completed.json` in `report/analyze.py`, added duplicate-key JSON rejection and
  `table-index.json` SHA-256 verification in `report/decision.py` (with unit tests
  in `report/test_analyze.py` and `report/test_decision.py`), updated root
  `README.md` to summarize the full selection-optimization scope and SO09 report,
  and added `experiments/selection-optimization/protocol/` to `.prettierignore`.
