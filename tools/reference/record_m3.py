"""Explicit staging for reviewed M3 reference captures; never called by tests/checks.

Reviewed expected.json and correction-ledger.json must already exist and are
NEVER generated or overwritten by staging.
"""

import argparse
import csv
import hashlib
import importlib
import json
import pathlib

from capture_m3 import HARNESS_FILES_M3
from reference import ROOT, PIN, sha256, verify_checkout

_base_recorder = importlib.import_module("record-fixtures")
check_destination = _base_recorder.check_destination
publish = _base_recorder.publish
verify_expectations = _base_recorder.verify_expectations
witness_groups = _base_recorder.witness_groups

REQUIRED_LEDGER_DIVERGENCES = (
    "half-open-genomic-intervals",
    "shared-circular-base-pair-scale",
    "explicit-one-best-hit-rules",
    "always-renderable-density-continuous-brush",
    "explicit-unknown-strand-and-orientation-styling",
    "compact-dotplot-viewport-payloads",
    "pure-vector-svg-export",
)


def verify_correction_ledger(ledger, assertion_ids, artifact_ids):
    if not isinstance(ledger, dict) or ledger.get("ledgerVersion") != 1 or ledger.get("milestone") != "M3":
        raise ValueError("correction-ledger.json must be a version-1 M3 ledger object")
    entries = ledger.get("entries")
    if not isinstance(entries, dict):
        raise ValueError("correction-ledger.json must contain an entries object")
    for required in REQUIRED_LEDGER_DIVERGENCES:
        if required not in entries:
            raise ValueError(f"M3 correction ledger missing required divergence: {required}")
    for key, entry in entries.items():
        if not isinstance(entry, dict) or entry.get("id") != key:
            raise ValueError(f"M3 correction ledger entry id mismatch: {key}")
        if entry.get("evidenceClass") != "executed-reference":
            raise ValueError(f"M3 correction ledger entry must cite executed-reference evidence: {key}")
        if not isinstance(entry.get("rationale"), str) or not entry["rationale"].strip():
            raise ValueError(f"M3 correction ledger entry requires non-empty rationale: {key}")
        if not isinstance(entry.get("legacy"), dict) or not isinstance(entry.get("synvista"), dict):
            raise ValueError(f"M3 correction ledger entry requires legacy and synvista objects: {key}")
        evidence = entry.get("evidence")
        if not isinstance(evidence, dict):
            raise ValueError(f"M3 correction ledger entry requires evidence metadata: {key}")
        cited_artifacts = evidence.get("artifactIds")
        cited_assertions = evidence.get("assertions")
        if not isinstance(cited_artifacts, list) or not cited_artifacts:
            raise ValueError(f"M3 correction ledger entry requires cited artifactIds: {key}")
        if not isinstance(cited_assertions, list) or not cited_assertions:
            raise ValueError(f"M3 correction ledger entry requires cited assertions: {key}")
        for artifact_id in cited_artifacts:
            if artifact_id not in artifact_ids:
                raise ValueError(f"M3 correction ledger entry {key} cites unknown artifact: {artifact_id}")
        for assertion_id in cited_assertions:
            if assertion_id not in assertion_ids:
                raise ValueError(f"M3 correction ledger entry {key} cites unknown assertion: {assertion_id}")


def stage(run, checkout, replace):
    verify_checkout(checkout)
    report_bytes = (run / "capture.json").read_bytes()
    capture = json.loads(report_bytes)
    captured_at = capture["capturedAt"].replace("+00:00", "Z")
    if capture["status"] != "passed" or capture["suite"] != "m3":
        raise ValueError("stage requires a completed M3 capture")

    identities = {}
    for relative, digest_hex in capture["artifacts"].items():
        path = pathlib.PurePosixPath(relative)
        if path.is_absolute() or ".." in path.parts or str(path) != relative or relative == "capture.json":
            raise ValueError(f"invalid capture artifact path: {relative}")
        if sha256(run / relative) != digest_hex:
            raise ValueError(f"capture artifact changed after execution: {relative}")
        identities[run / relative] = digest_hex

    snapshots = {run / "capture.json": report_bytes}

    def content(path):
        if path not in snapshots:
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != identities.get(path):
                raise ValueError(f"missing or mismatched capture identity: {path}")
            snapshots[path] = data
        return snapshots[path]

    instrumentation = json.loads(content(run / "instrumentation.json"))
    if set(instrumentation["files"]) != set(HARNESS_FILES_M3):
        raise ValueError("M3 capture harness inventory differs; capture again before staging")
    for name in HARNESS_FILES_M3:
        hook = ROOT / "tools/reference" / name
        identities[hook] = instrumentation["files"][name]
        if sha256(hook) != identities[hook]:
            raise ValueError(f"capture harness differs: {name}; capture again before staging")

    inputs = ROOT / "tools/reference/inputs-m3"
    input_names = sorted(path.name for path in inputs.iterdir() if path.is_file())
    input_hashes = capture.get("inputHashes")
    if not isinstance(input_hashes, dict) or not input_names or set(input_hashes) != set(input_names):
        raise ValueError("capture inputHashes must contain the complete M3 input inventory")
    identities.update({inputs / name: input_hashes[name] for name in input_names})

    if not capture.get("pixiLockSha256"):
        raise ValueError("capture lacks pixiLockSha256")
    identities[ROOT / "pixi.lock"] = capture["pixiLockSha256"]
    if capture.get("sourceHashes") != PIN["files"] or capture.get("sourceRevision") != PIN["revision"]:
        raise ValueError("capture sourceHashes/sourceRevision differ from the pinned checkout")
    identities.update({checkout / name: sha for name, sha in capture["sourceHashes"].items()})

    directory = ROOT / "fixtures/reference/m3"
    expected_path = directory / "expected.json"
    ledger_path = directory / "correction-ledger.json"
    manifest_path = directory / "manifest.json"
    for reviewed in (expected_path, ledger_path, manifest_path):
        check_destination(reviewed)
    if not expected_path.is_file():
        raise ValueError(f"first author/review independent expectations: {expected_path}")
    if not ledger_path.is_file():
        raise ValueError(f"first author/review M3 correction ledger: {ledger_path}")
    if manifest_path.exists() and not replace:
        raise ValueError("refusing to replace a recorded M3 manifest; pass --replace-recording for diff review")

    expected_bytes = expected_path.read_bytes()
    ledger_bytes = ledger_path.read_bytes()
    try:
        expectations = json.loads(expected_bytes)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"invalid reviewed expectations: {expected_path}") from error
    try:
        ledger = json.loads(ledger_bytes)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"invalid M3 correction ledger: {ledger_path}") from error

    semantic = json.loads(content(run / "semantic.json"))
    verify_expectations(semantic, expectations)
    assertion_ids = {item["id"] for item in expectations["assertions"]}
    snapshots[expected_path] = expected_bytes
    snapshots[ledger_path] = ledger_bytes

    writes = {}
    artifacts = []

    def add(artifact_id, kind, source, path, fmt="text", attribution=None, reviewed=False):
        data = content(source)
        digest_hex = hashlib.sha256(data).hexdigest()
        destination = directory / path
        check_destination(destination)
        if not reviewed:
            if destination.exists() and not replace:
                raise ValueError(f"refusing to overwrite fixture artifact: {destination}")
            writes[destination] = (data, replace)
        artifacts.append(
            {
                "id": artifact_id,
                "kind": kind,
                "format": fmt,
                "path": path,
                "sha256": digest_hex,
                "attribution": attribution
                or "SynVista contributors; MIT; M3 capture harness/output over self-authored redistributable inputs.",
                "producer": {"name": None, "version": None},
                "retrieval": None,
            }
        )
        return artifact_id

    sources = []
    notice = "ShinySyn copyright (c) 2021 obenno, MIT; LICENSE retained; readable JavaScript retains original D3/SynVisio/Observable attribution comments."
    source_list = [
        "LICENSE",
        "README.md",
        "app.R",
        "utils.R",
        "server/main_view.server.R",
        "server/pipeline.server.R",
        "ui/main_view.ui.R",
        "ui/dot_view.ui.R",
        "www/js/synteny.js",
        "www/js/synteny.min.js",
    ]
    for source in source_list:
        artifact_id = "source-" + source.replace("/", "-").replace(".", "-")
        add(artifact_id, "source", checkout / source, "source/" + source, attribution=notice)
        sources.append({"path": source, "artifactId": artifact_id})

    add("pixi-lock", "environment-lock", ROOT / "pixi.lock", "environment/pixi.lock")
    add("session-info", "session-info", run / "app/sessionInfo.txt", "environment/sessionInfo.txt")
    add("r-packages", "session-info", run / "app/r-packages.tsv", "environment/r-packages.tsv")
    add("instrumentation", "instrumentation", run / "instrumentation.json", "instrumentation.json", "json")
    for source in HARNESS_FILES_M3:
        add(
            "harness-" + source,
            "instrumentation",
            ROOT / "tools/reference" / source,
            "harness/" + source,
            "json" if source.endswith(".json") else "text",
        )
    add("commands", "action-log", run / "commands.json", "commands.json", "json")
    add("capture-report", "diagnostics", run / "capture.json", "capture-report.json", "json")

    for filename in input_names:
        source = inputs / filename
        add("input-" + source.name, "input", source, "inputs/" + source.name, "text")

    for artifact_id, kind, source, path, fmt in [
        ("raw-messages", "raw-messages", "app/transport.json", "raw/transport.json", "json"),
        ("raw-results", "raw-results", "app/results.json", "raw/results.json", "json"),
        ("r-results", "raw-results", "app/r-results.json", "raw/r-results.json", "json"),
        ("action-log", "action-log", "app/actions.json", "raw/actions.json", "json"),
        ("r-log", "diagnostics", "app/shiny.log", "raw/r-output.txt", "text"),
        ("untapped-results", "raw-results", "app-untapped/results.json", "raw/untapped-results.json", "json"),
    ]:
        add(artifact_id, kind, run / source, path, fmt)

    add("expected", "expected", expected_path, "expected.json", "json", reviewed=True)
    add("m3-correction-ledger", "correction-ledger", ledger_path, "correction-ledger.json", "json", reviewed=True)

    artifact_ids = {item["id"] for item in artifacts}
    verify_correction_ledger(ledger, assertion_ids, artifact_ids)

    inventory = list(csv.DictReader(content(run / "app/r-packages.tsv").decode().splitlines(), delimiter="\t"))
    r_environment = json.loads(content(run / "app/r-environment.json"))
    app = json.loads(content(run / "app/results.json"))
    witnesses = witness_groups(
        content(inputs / "lifted.anchors"),
        "input-lifted.anchors",
        [12, 13, 122, 123, 124, 128, 129, 130],
        "Self-authored M3 lifted multi-hit, higher-score override, and equal-score tie witnesses in Block 1.",
    )

    manifest = {
        "manifestVersion": 1,
        "fixtureId": "reference-m3-extended-2026-12-20",
        "purpose": "Actual pinned ShinySyn R/served-browser M3 reference evidence across circular macro, density+brush, microsynteny+centering, and dotplot, paired with the M3 intentional-correction ledger.",
        "evidenceClass": "executed-reference",
        "recordedAt": captured_at,
        "provenance": {
            "description": "Reviewed actual M3 app-session capture over self-authored redistributable inputs; zero source patches; untapped control equality; type-strict R-vs-browser validation across all four views.",
            "source": {"repository": PIN["repository"], "revision": PIN["revision"], "files": sources},
            "capture": {
                "capturedAt": captured_at,
                "mode": "app-session",
                "commands": [
                    "pixi run --locked python tools/reference/capture_m3.py capture --output " + str(run)
                ],
                "instrumentation": {
                    "artifactId": "instrumentation",
                    "description": "All M3 harness hashes/hooks recorded; upstream source untouched; tapped/untapped exact browser result equality.",
                },
                "environment": {
                    "platform": capture["platform"],
                    "pixiVersion": capture["pixiVersion"],
                    "pixiLockArtifactId": "pixi-lock",
                    "rVersion": r_environment["rVersion"],
                    "rPackages": [{"name": row["Package"], "version": row["Version"]} for row in inventory],
                    "sessionInfoArtifactId": "session-info",
                    "browser": app["browser"],
                    "assets": [
                        {"role": "served", "artifactId": "source-www-js-synteny-min-js", "version": None},
                        {"role": "readable", "artifactId": "source-www-js-synteny-js", "version": None},
                    ],
                },
                "rawMessagesArtifactId": "raw-messages",
                "rawResultsArtifactId": "raw-results",
                "actionLogArtifactId": "action-log",
                "serialization": "Exact column-oriented R payloads, served DOM geometry/data, and passive WebSocket frames without biological normalization.",
                "transportNormalization": {
                    "description": "None within biological or DOM geometry results; session IDs, ports, and upload RPCs remain isolated in raw/transport.json.",
                    "removedFields": [],
                },
            },
        },
        "context": {
            "query": {
                "assemblyId": "self-authored-m3-query",
                "assemblyAccession": None,
                "annotationSetId": "self-authored-m3-query-features",
                "sequenceIds": app["order"]["query"],
            },
            "subject": {
                "assemblyId": "self-authored-m3-subject",
                "assemblyAccession": None,
                "annotationSetId": "self-authored-m3-subject-features",
                "sequenceIds": app["order"]["subject"],
            },
            "inputScope": "subset",
            "options": {
                "generateDotPlot": True,
                "macroPlotModes": ["Circular", "Parallel"],
                "oneBestSubject": "on/off per logged action",
                "fullSequenceLengths": None,
            },
            "witnesses": witnesses,
        },
        "conversion": None,
        "artifacts": artifacts,
        "expectations": [
            {
                "artifactId": "expected",
                "basis": "executed-reference",
                "description": "Separately reviewed M3 literal assertions and exact semantic hashes authored only after inspecting live R/browser capture across all four views.",
                "evidenceArtifactIds": ["raw-results", "r-results", "raw-messages"],
            }
        ],
    }

    manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    for path, (data, overwrite) in writes.items():
        publish(path, data, overwrite)
    publish(manifest_path, manifest_bytes, replace)
    print(f"Staged {manifest_path}; review expected/ledger/provenance/hash diff")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=pathlib.Path)
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument(
        "--replace-recording",
        action="store_true",
        help="Explicitly replace recorded M3 artifacts/manifest for diff review, NEVER expected.json or correction-ledger.json",
    )
    args = parser.parse_args()
    try:
        stage(args.run.resolve(), args.checkout.resolve(), args.replace_recording)
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
