# Fixture integrity and provenance

T03 actual executed fixtures now live in [`reference/`](reference/README.md):
compact self-authored input/R evidence and full app metadata with external raw
biological captures. `node tools/reference/check-recorded.mjs` checks compact
reviewed semantic assertions read-only; integrity alone still is not biology.
[`canonical/`](canonical/README.md) contains T05's validated datasets, reviewed
behavior assertions, correction ledger and reproducible full-sample audit totals.

**Integrity is not biological truth.** The committed `synthetic/integrity`
sentinel is hand-authored ASCII/JSON for testing the checker, not a canonical
dataset, R capture, ShinySyn parity assertion, or selection oracle. The temporary
capture/conversion examples in CLI tests also assert only bookkeeping integrity;
they are explicitly fabricated, not retained reference evidence.

## Check (read-only)

```sh
npm test
npm run fixtures:check
npm run fixtures:check -- --root /path/to/temporary/fixtures
npm run fixtures:check -- --require-external
```

Every fixture directory has `manifest.json`; discovery is sorted and recursive,
except `.external` payload directories. The CLI validates the strict manifest,
cross-references, SHA-256 of exact bytes, and JSON syntax for `format: "json"`.
No manifests, invalid/unsupported versions, duplicate fixture IDs, corruption,
missing required files and malformed JSON fail with nonzero exit and a path,
diagnostic code and corrective action. Hash mismatch includes expected/actual
digests. Validation never fetches, executes recorded commands, refreshes hashes,
rewrites expectations, or claims canonical dataset/semantic validity. T05's
conversion tests exercise S1 validation and the selection assertions separately.

## Manifest v1 conventions (T03/T05 handoff)

`scripts/fixtures/manifest.mjs` is the sole executable structural contract.
Objects are strict; no coercion/default repair. Unknown producer metadata and
accessions are explicitly `null`, never invented. Field additions require a
contract/test/documentation change, not silent unvalidated extension fields.

| Field                  | Contract                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `manifestVersion`      | Integer `1`, independent of biological schema/package versions.                                                          |
| `fixtureId`, `purpose` | Nonblank identity (unique over the checked tree) and reason for the fixture.                                             |
| `evidenceClass`        | Exactly `synthetic`, `source-inspection`, or `executed-reference`. Reconstructions are not executed reference.           |
| `recordedAt`           | UTC ISO timestamp when this manifest/evidence record was created; not an invented capture date.                          |
| `provenance`           | Required `description`, nullable `source`, nullable `capture`; conditional rules below.                                  |
| `context`              | Role/input/witness account or `null` when not applicable; mandatory for executed capture.                                |
| `conversion`           | Version/options/output-artifact account or `null` before conversion.                                                     |
| `artifacts`            | Nonempty array of uniquely identified and independently stored artifacts (below).                                        |
| `expectations`         | Nonempty reviewed-output account. Every `expected` artifact must have one and no input can stand in for expected output. |

The committed sentinel is the minimal complete example. Keep compact routine
inputs and reviewed expected outputs local; add reference manifests only after
real capture. For a capture-only fixture, retain raw messages/results plus a
separate reviewed stable expected artifact. Equal bytes in independent copies are
allowed; the checker cannot establish the independence or truth of scientific
expectations. Review their basis and later compare real public operations to them.

### Artifacts and expectations

Each artifact requires:

```json
{
  "id": "input-bed",
  "kind": "input",
  "format": "text",
  "path": "input.bed",
  "sha256": "<64 lowercase hexadecimal characters>",
  "attribution": "Actual data author/terms, or explicit unknown status",
  "producer": { "name": null, "version": null },
  "retrieval": null
}
```

`kind`: `input`, `expected`, `source`, `instrumentation`, `environment-lock`,
`session-info`, `raw-messages`, `raw-results`, `action-log`, `canonical`,
`diagnostics`, `correction-ledger`, or `screenshot`. `format`: `json`, `text`, or
`binary`. Hashes include whitespace/newlines; do not use platform newline
conversion on fixtures. Formatting excludes hashed fixture artifacts (not their
manifests/README files) to avoid rewriting evidence. Input paths are relative to the manifest's directory,
slash-separated, contained, and have no dot/parent/empty/drive/backslash components.
Artifact/manifest symlinks and symlink ancestors are forbidden; regular files only.
Hard-linked aliases of the manifest or another artifact also fail, preventing an
input file from serving as its own expectation. The CLI is a local repository
integrity tool, not a sandbox against a concurrently hostile filesystem writer.
The ignored `.external` directory is reserved at the fixture root; nested
`.external` components cannot disguise required local artifacts as reviewable files.

An expectation contains `artifactId` referencing an `expected` artifact, `basis`
(`hand-authored`, `source-inspection`, or `executed-reference`), `description`, and
optional `evidenceArtifactIds`. Inspection/capture bases match the manifest's
evidence class and cite independent `source` or `raw-messages`/`raw-results`
artifacts respectively. A description must explain the oracle, not say "whatever
the current implementation emits". The expected artifact hash protects reviewed
bytes; it cannot prove that an author chose the right answer.

### Source and executed capture account

`provenance.source` is required for inspection and executed reference:

```json
{
  "repository": "<source repository identity>",
  "revision": "<complete 40-character lowercase source commit SHA>",
  "files": [{ "path": "www/js/synteny.js", "artifactId": "readable-js" }]
}
```

Each file cites a hashed `source` artifact, retaining the original repository path
separately from its fixture path. Repository paths are unique within the pinned
revision; one source file cannot claim conflicting artifact hashes. S2's reference pin remains
`0d48d7b9778084a5c3ec5488926e4b49c33c7e8b`. A valid generic manifest does not prove
this pin or an execution; T03 must establish it from the actual checkout/run.

Only `executed-reference` carries `provenance.capture`; it requires:

- `capturedAt` UTC timestamp, `mode` (`app-session` or `controlled-harness`),
  nonempty `commands` including the actual `pixi run --locked ...` command.
- `instrumentation: { artifactId, description }` citing an `instrumentation`
  patch artifact, including a reviewed empty/no-op patch if no patch was applied.
- `environment`: `platform`, `pixiVersion`, `pixiLockArtifactId`
  (`environment-lock`), `rVersion`, nonempty `rPackages: [{ name, version }]`,
  `sessionInfoArtifactId` (`session-info`), `browser: { name, version }`, and
  `assets: [{ role, artifactId, version }]`. Both `served` and `readable` roles
  cite `source` artifact hashes; unknown asset versions are `null`.
- `rawMessagesArtifactId`, `rawResultsArtifactId`, `actionLogArtifactId` citing
  the respective typed artifacts. Retain warnings/errors in raw results, including
  legitimate legacy failures. Do not replace them with constructed successes.
- `serialization` describes columnar arrays/nulls/number/string behavior;
  `transportNormalization: { description, removedFields: string[] }` records only
  transport cleanup. Preserve raw artifacts; no biological sorting/removal under
  transport normalization. The checker validates this account, not its truth.

`context` contains `query` and `subject`, each with `assemblyId`,
`assemblyAccession: string | null`, `annotationSetId` and unique ordered
`sequenceIds`; `inputScope` (`full` or `subset`); JSON-object `options`; and
`witnesses: [{ artifactId, rows, groups, description }]`. Witnesses cite
input/source artifacts; physical rows are positive one-based integers, group IDs
are source-local strings. Arrays may be empty when no witness/order applies.

### Conversion account

`conversion` contains `name`, exact `version`, nonempty `commands`, JSON-object
`options`, and typed `canonicalArtifactId`, `diagnosticsArtifactId`,
`correctionLedgerArtifactId`. This retains hashes/provenance; it does not implement
the S2 conversion or certify canonical JSON. T05 supplies actual versioned
conversion, semantic validity and a correction ledger citing assertions/reasons.
Keep stable expected semantic results separately reviewed under `expectations`.

## External artifacts: retrieval is manual and status is explicit

Larger artifacts use a content-addressed path within the fixture directory:
`.external/<sha256>/<name>`, plus non-null retrieval metadata:

```json
{
  "required": false,
  "command": "<exact retrieval command for approved artifact storage and destination>",
  "uri": null
}
```

The `.external` directories are ignored by git and formatting; do not commit large
captures or their downloads. Record actual attribution/redistribution permission;
a source-code license does not establish bundled dataset rights. Commands are
documentation, never executed by the checker. Do not use mutable URLs as content
identity; the hash must match after retrieval. No remote dataset is distributed
or retrieved by T01.

- Missing `required: false` external artifacts report `external-unavailable`,
  retrieval instructions, and an unavailable count without failing the compact
  routine check. This is **not a passing capture** or a verified artifact.
- Missing `required: true` artifacts fail. `--require-external` requires all
  declared external artifacts, including optional ones, for reproducibility runs.
- Present external artifacts are always hashed; corrupt present artifacts fail
  even when optional. Hash-matching ones report `external-verified`.
- `expected` outputs must remain local/required: external metadata cannot turn a
  missing reviewed expectation into a skipped check. Retain a small complete
  routine fixture set even when full captures are external.

## Regeneration and review rules

1. `npm test`, `fixtures:check`, and CI are read-only. Unknown flags including
   `--update` fail; there is no snapshot/hash-refresh shortcut.
2. Capture/conversion regeneration is explicit and separate. Use the locked T03
   capture or the T05 `fixtures:convert` command with a new output directory;
   changing a checked-in expectation or hash requires explicit review.
3. Preserve raw input/capture files, source/environment/instrumentation hashes,
   exact commands/options, producer unknowns, diagnostics and correction ledger.
4. Review changed expected outputs **and** provenance/hash diffs together. Explain
   semantic changes and link independent assertions; never fix a failed test by
   blindly copying its current output or recomputing expected values inside it.
5. Run integrity plus the relevant real public behavior assertions; compare repeat
   captures only after documented transport normalization. An integrity pass alone
   cannot close biological/reference acceptance.
