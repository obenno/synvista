# Alpha specification and execution plan — publication snapshot

**Status:** confirmed and published on November 10, 2026 to `obenno/synvista`: objective #1, specifications #2–#5, and execution tickets #6–#19. All 18 native sub-issue relationships and 20 native blocking dependencies were verified. Alpha functionality remains unimplemented. `manifest.json` records the publication inventory and dependency snapshot.

## Objective

Deliver an internally usable TypeScript alpha: a developer supplies a canonical pairwise synteny dataset, validates it, renders a parallel macro view, and selects a block through pointer, keyboard, or API with the same core-resolved biological result. Library semantics govern adapter behavior; intentional legacy corrections require explicit fixtures.

## Reading order and source of truth

1. `objective.md`: milestone outcome, gates, and later objectives.
2. `spec-data.md` (S1): canonical records, validation, summaries, and selection.
3. `spec-reference.md` (S2): Pixi capture, source evidence, and fixture conversion.
4. `spec-browser.md` (S3): pure layout, lifecycle, accessibility, and recovery.
5. `spec-evaluation.md` (S4): benchmark, environment, packaging, and acceptance.
6. `tickets/`: scoped execution bodies; `manifest.json` supplies relationships.

GitHub Issues are the operational specs/tickets. The objective, specification and ticket files here are the frozen approved publication bodies; GitHub adds an approval header and generated relationship footer. Subsequent scope changes belong in the relevant issue, with repository glossary/ADRs/development notes updated when appropriate. Do not silently maintain two competing live specifications.

Issue bodies retain stable local keys (`A0`, `S1`–`S4`, `T00`–`T13`); the manifest and GitHub relationship footers map them to real issue numbers. Exact field/function names, diagnostic vocabulary, and test organization were delegated drafting choices under Q57 and approved with the consolidated plan. New substantive conflicts must return to the user.

The approved baseline specifies Zod-derived structural contracts, portable immutable-snapshot fingerprints, native HTML selection controls, Vitest/Playwright test seams, and calibrated presentation timing. S4 makes the support matrix concrete: native Chrome/Firefox on Linux, Windows and macOS, Safari on macOS, with numeric performance gates on a recorded Linux integrated-GPU baseline. Exact installed versions are frozen before measurement. These details were approved in the final confirmation rather than separately during the interview.

## Published issue hierarchy

One objective issue A0, four specification sub-issues, and fourteen execution sub-issues. Parentage groups scope; `blockedBy` represents execution prerequisites. Specification issues are reference requirements, not artificial blockers that must close before implementation starts.

| Key | GitHub issue | Scope                                              |
| --- | ------------ | -------------------------------------------------- |
| A0  | #1           | Internal-alpha objective and complete issue index  |
| S1  | #2           | Canonical dataset, validation and core operations  |
| S2  | #3           | Executed reference evidence and fixture conversion |
| S3  | #4           | Parallel geometry and browser lifecycle            |
| S4  | #5           | Renderer decision, acceptance and delivery         |

| Key | GitHub issue | Execution outcome                                                | Blocked by | Owner role |
| --- | ------------ | ---------------------------------------------------------------- | ---------- | ---------- |
| T00 | #6           | Establish reviewed remote `dev` and integrate approved planning  | —          | Maintainer |
| T01 | #7           | Behavioral test/CI and fixture infrastructure                    | T00        | Agent      |
| T02 | #8           | Pixi-managed pinned R reference environment                      | T00        | Agent      |
| T03 | #9           | Capture R payloads and browser selection baseline                | T01, T02   | Agent      |
| T04 | #10          | Canonical schemas, validation, and immutable snapshots           | T01        | Agent      |
| T05 | #11          | Reproducible reference-to-canonical fixture conversion           | T03, T04   | Agent      |
| T06 | #12          | Indexed summaries, block and region operations                   | T04        | Agent      |
| T07 | #13          | Pure shared-scale parallel layout                                | T06        | Agent      |
| T08 | #14          | Equivalent Canvas/ZRender/PixiJS benchmark and correctness study | T05, T07   | Agent      |
| T09 | #15          | Accept a measured backend decision                               | T08        | Maintainer |
| T10 | #16          | Instance renderer, sizing, disposal, and backend recovery        | T09, T07   | Agent      |
| T11 | #17          | Atomic updates, selection events, and accessible interaction     | T10, T06   | Agent      |
| T12 | #18          | Runnable demo, packed consumers, and automated alpha acceptance  | T05, T11   | Agent      |
| T13 | #19          | Actual-browser/hardware verification and internal-alpha sign-off | T12, T08   | Maintainer |

```mermaid
flowchart LR
  T00 --> T01
  T00 --> T02
  T01 --> T03
  T02 --> T03
  T01 --> T04
  T03 --> T05
  T04 --> T05
  T04 --> T06
  T06 --> T07
  T05 --> T08
  T07 --> T08
  T08 --> T09
  T09 --> T10
  T07 --> T10
  T10 --> T11
  T06 --> T11
  T05 --> T12
  T11 --> T12
  T12 --> T13
  T08 --> T13
```

T01/T02 can proceed independently after repository publication; T05 and T06 can proceed independently after their respective prerequisites. The renderer spike is an explicitly disposable research artifact, not an implicit production backend commitment.

## Publication and execution conventions

- Publish only after the user confirms this consolidated plan. Create A0, then S1–S4, then tasks; add real issue references and link native sub-issues/dependencies. Use documented text fallbacks if native relationships are unavailable. Persist each created issue number in the manifest before continuing, so an interrupted publication resumes without duplicate issues.
- Use existing `ready-for-agent` / `ready-for-human` labels for fully specified tasks; open blockers still prevent execution. Do not invent additional triage labels. Spec/parent issues need no readiness label.
- Each task names its spec, acceptance evidence, dependencies, affected responsibility, and checks. Claim before execution; deliver a feature branch from `dev` and a PR targeting `dev`. Record substantive changes in root `DEVELOPMENT.md`. Implementation chooses concrete file placement within the agreed package boundaries.
- A task is complete when its acceptance evidence is attached and changes are integrated through review. An unavailable required platform or failed benchmark remains a blocker, not a silently waived acceptance criterion.
- T00 establishes remote branches only through a separately authorized maintainer action. This planning change does not push branches, commit unrelated work, or merge the existing agent-configuration branch.

At publication, append a generated relationship footer to each body listing the actual parent, specifications, blockers, and dependents. Keep local keys as stable names and pair each with its issue number; expand ranges such as S1–S4/T00–T13 in the footer rather than relying on ambiguous global string replacement. Parent A0 lists all children. Re-read remote bodies/relationships and reconcile the manifest before marking publication complete. Check existing issues by recorded key/title before retrying any uncertain create result.

Specs close when their implementing tasks' acceptance evidence is complete: S1 → T04/T06, S2 → T02/T03/T05, S3 → T07/T10/T11, S4 → T01/T08/T09/T12/T13. A0 closes after T13 and these spec gates. Parentage does not block execution or require specs to close first.

## Review checkpoints

Final confirmation approved publication and the delegated implementation details, not a rendering winner or unmeasured performance claim. T09 (#15) requires a decision based on evidence. T13 (#19) requires actual reference captures, functioning independent packed consumers, browser/hardware results, and documented limitations before internal alpha completion. At publication on November 10, 2026, T00 (#6) was the first actionable task; remote branches were absent and bootstrap authorization was still required. For current execution status, including authorization, branch publication, and the required planning review and integration gates, see the T00 record in root `DEVELOPMENT.md` and live issue #6.
