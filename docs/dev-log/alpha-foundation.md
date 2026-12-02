# Alpha contracts and bootstrap (November 8–10, 2026)

## META

Use the [root tag and field dictionary](../../DEVELOPMENT.md#meta).

## LOG

2026-11-10 T00-CHECKPOINT[ATB]: D:Date the planning index's bootstrap statement so a frozen publication snapshot cannot become a competing live status. | C:Leave all 19 approved bodies and manifest unchanged; live issue owns integration gates. | F:docs/planning/alpha/README.md | V:byte comparison and workspace check @6be1b76 #6 | L:-

2026-11-10 T00-PUBLISH[ATG]: D:Publish existing scaffold history to main/dev with maintainer authorization; integrate reviewed planning through dev. | C:No history rewrite or agent-skills branch merge; main is release/default. | F:docs/planning/alpha/ | V:remote refs checked; planning PR merged @371784a #6 | L:No product acceptance implied.

2026-11-10 A0-PLAN[AMD]: D:Keep approved publication snapshot local; GitHub Issues own live execution. | C:1 objective, 4 specs, 14 tasks; 18 native sub-issues, 20 acyclic blockers. Specs track evidence rather than blocking all implementation; T09 owns renderer selection, T13 actual-environment sign-off. | F:docs/planning/alpha/manifest.json | V:titles/bodies/labels and all edges verified @8050cc0 #1 | L:Substantive trade-offs return to maintainer.

2026-11-10 S4-CONSUMERS[ATG]: D:Install actual tarballs into clean external Node, TypeScript and browser consumers to catch broken exports and declarations. | C:Two charts, updates, selection, immutability and disposal require behavioral tests; package dry-runs only prove inventory. | F:docs/planning/alpha/ | V:approved plan @8050cc0 #5 | L:Release gate.

2026-11-10 S1-SCHEMA[ACD]: D:Derive TS/JSON Schema from one Zod definition to avoid contract drift; validate cross-record semantics separately. | C:Feature kind is open/nonempty. Own immutable snapshots; portable fingerprints and per-chart revision registry reject changed content under an old revision. Unsupported schema versions need explicit conversion. | F:docs/planning/alpha/spec-data.md | V:reviewed spec @8050cc0 #2 | L:Contract, not implementation.

2026-11-10 S3-RECOVERY[ABD]: D:Keep semantic controls usable if graphics fail. | C:Precommit failure may abort update; postcommit failure keeps observed snapshot. GPU init/loss falls back to Canvas, releases failed resources, drops stale picks, reports backend; Canvas failure leaves accessible controls. Dispose idempotently, ignore late work, diagnose further mutations. | F:docs/architecture.md, docs/planning/alpha/ | V:reviewed plan @8050cc0 #4 | L:PNG/SVG export deferred.

2026-11-10 S1-EXTENTS[ACD]: D:Block-only data must display without inventing sequence lengths. | C:Prefer known full length; otherwise label role extent across features and declared blocks, distinct from observed feature extent. Unknown length and no data stays unavailable. Use shared bp scale, never stretch each row to fit. | F:docs/architecture.md, GLOSSARY.md | V:approved Q53–Q57 @8050cc0 #2 | L:-

2026-11-10 S3-EVENTS[ABD]: D:Send compact revision/block/reason events so hover does not copy evidence. | C:Emit once per committed change, clear or revision refresh. Retain eligible same-dataset block by ID; clear with reason on filter/removal/identity change. Repeat selection/empty clear are no-ops; invalid updates preserve selection, geometry and indexes. | F:docs/architecture.md | V:reviewed lifecycle spec @8050cc0 #4 | L:-

2026-11-10 S1-MEMBERS[ACD]: D:Preserve declared support independently of drawn bounds: 406 lifted pairs in 98 groups fall outside seed spans. | C:Members must match sequences; report contained/overlapping/outside without expanding spans or dropping members. Complete/partial/unavailable distinguishes no members from missing evidence. | F:docs/adr/0005-block-bounds-independent-of-supporting-members.md | V:pinned input audit @8050cc0 #2 | L:-

2026-11-10 S2-MAPPING[ARD]: D:Upstream can drop whole groups, shifting separator-only ordinals between files. | C:Qualify group IDs by artifact; cite verified basis for mapping. Ambiguous groups keep provenance and diagnostics; sequence-compatible coverage becomes partial. Membership can cite observations for zero, one or multiple blocks. | F:docs/research/anchor-provenance.md | V:pinned source and sample audit @8050cc0 #3 | L:Historical generator unknown.

2026-11-10 S1-OBSERVATIONS[ACD]: D:705 shared pairs have different seed/lifted scores; collapsing to one score loses evidence. | C:Unique ordered qualified endpoints define a pair; distinct observations retain raw tokens, tags, groups and scores. Reject duplicate pairs; preserve all matches, ties and unmatched features. Interpret scores only under an explicit definition. | F:docs/adr/0004-anchor-pairs-and-source-observations.md | V:source audit @8050cc0 #2 | L:Best-hit reduction deferred.

2026-11-10 S1-REGIONS[ACD]: D:Block 22's region includes pairs declared in block 23, so bounds cannot imply membership. | C:Block selection follows explicit citations. Region selection requires both endpoints; default full containment, optional positive overlap, no clipping or boundary-touch matches. Return ordered query/subject features, pairs and observations with revision. | F:docs/adr/0003-declared-block-membership-and-region-selection.md | V:41 cross-group pairs @8050cc0 #2 | L:-

2026-11-10 S3-ORDER[ABD]: D:Keep paint/picking order deterministic without hiding occluded blocks from keyboard users. | C:Role sequence-list order is default, sorting explicit. Paint in supplied block order; last hit wins regardless of highlight. Accessible list, pointer and API resolve the same single selection. | F:docs/architecture.md | V:approved plan @8050cc0 #4 | L:-

2026-11-10 S1-BLOCKS[ACD]: D:Separate orientation from ascending genomic bounds and feature strand. | C:One positive contiguous interval on one sequence per role; explicitly split multi-sequence groups and keep origin. Unknown orientation stays visibly labeled; never guess from insufficient evidence. Empty collections remain valid. | F:docs/architecture.md, GLOSSARY.md | V:approved Q28–Q32 @8050cc0 #2 | L:-

2026-11-10 S1-COORDS[ACD]: D:Use nonnegative safe-integer half-open bounds for unambiguous length and adjacency. | C:Feature/block spans positive; overlap is valid, not duplicate identity. Reject coordinates past known lengths and unresolved references with record/field/reason; no silent repair. Preserve explicit feature kind and supplied span. | F:docs/adr/0001-canonical-half-open-intervals.md | V:approved Q23–Q27 @8050cc0 #2 | L:Zero-width sites outside alpha.

2026-11-10 S1-IDENTITY[ACD]: D:Self-comparisons can use different annotations and ordering, so role and assembly cannot be synonyms. | C:Sequence IDs assembly-local, feature IDs annotation-set-local, block IDs dataset-local and stable across reordering. Display names are not keys; dataset identity, revision and schema version are distinct. | F:docs/adr/0002-assembly-annotation-and-role-identities.md | V:approved plan @8050cc0 #2 | L:-

2026-11-10 S3-BENCH[ABG]: D:Compare native Canvas, ZRender/Canvas and PixiJS/WebGL on identical core geometry; choose simplest passing candidate. | C:Two charts × 1k ribbons at DPR2 on integrated GPU; p95 hover ≤50 ms, selection ≤100 ms, first usable ≤1 s. Verify inverted picking, translucent order and keyboard access. | F:docs/research/rendering-backends.md | V:source review @8050cc0 #4 | L:Unmeasured targets; 10k stress, WebGPU optional, no flags.

2026-11-09 A0-SCOPE[AMD]: D:Build a reusable host-neutral library for validated pairwise synteny, with parallel macro chart and accessible/programmatic block selection. | C:Upstream discovers synteny; SynVista preserves supplied evidence. Pinned executed R payloads required; screenshots/reconstructions insufficient. Legacy 30-gene cutoff is an explicit conversion option. | F:docs/architecture.md, GLOSSARY.md | V:interview and workspace checks | L:Production importer follows alpha.

2026-11-08 INIT[AMD]: D:Start with npm workspaces for two real runtime boundaries; add adapters only with implementations. | C:Private 0.0.0 scaffolds; ES modules, declared exports, source/maps shipped; no ambient Node/DOM in core. Keep biology separate from layout. Feature work via dev before main. | F:package.json, packages/, tsconfig.base.json | V:check/build/pack and Node ESM imports @5a0c87b | L:Packaging only; no visualization parity.
