"""Explicit staging for reviewed captures; never called by tests/checks.

Expected artifacts must already exist and are NEVER generated or overwritten.
Review the capture, expectations and manifest/hash diff together before committing.
"""

import argparse
import csv
import json
import pathlib
import shutil

from reference import ROOT, PIN, record_json, sha256, verify_checkout


HARNESS_FILES = ["capture.py", "browser.mjs", "controlled.R", "capture-app.R", "reconcile.py", "reference.py", "smoke.R", "source-pin.json"]


def stage(run, store, checkout, replace):
    verify_checkout(checkout)
    capture = json.loads((run / "capture.json").read_text())
    captured_at = capture["capturedAt"].replace("+00:00", "Z")
    if capture["status"] != "passed" or capture["suite"] != "all":
        raise ValueError("stage requires a completed full capture")
    for relative, digest in capture["artifacts"].items():
        if sha256(run / relative) != digest:
            raise ValueError(f"capture artifact changed after execution: {relative}")
    instrumentation = json.loads((run / "instrumentation.json").read_text())
    if set(instrumentation["files"]) != set(HARNESS_FILES):
        raise ValueError("capture harness inventory differs; capture again before staging")
    for name in HARNESS_FILES:
        if sha256(ROOT / "tools/reference" / name) != instrumentation["files"][name]:
            raise ValueError(f"capture harness differs: {name}; capture again before staging")
    for mode, name in [("controlled-harness", "compact"), ("app-session", "full")]:
        directory = ROOT / "fixtures/reference" / name
        expected = directory / "expected.json"
        if not expected.is_file():
            raise ValueError(f"first author/review independent expectations: {expected}")
        if (directory / "manifest.json").exists() and not replace:
            raise ValueError("refusing to replace a recorded manifest; use a separately reviewed fixture revision")
        directory.mkdir(parents=True, exist_ok=True)
        artifacts = []

        def add(artifact_id, kind, source, path, fmt="text", external=False, attribution=None):
            digest = sha256(source)
            if external:
                path = f".external/{digest}/{pathlib.Path(path).name}"
                stored = store / digest / pathlib.Path(path).name
                stored.parent.mkdir(parents=True, exist_ok=True)
                if stored.exists() and sha256(stored) != digest:
                    raise ValueError(f"changed content-store artifact: {stored}")
                if not stored.exists():
                    shutil.copyfile(source, stored)
                retrieval = {"required": False, "uri": None, "command":
                    f"pixi run --locked python tools/reference/artifacts.py retrieve --manifest fixtures/reference/{name}/manifest.json --artifact {artifact_id} --store /data/tmp/opencode/synvista-alpha/t03-content"}
            else:
                destination = directory / path
                destination.parent.mkdir(parents=True, exist_ok=True)
                if source.resolve() != destination.resolve():
                    if destination.exists() and not replace:
                        raise ValueError(f"refusing to overwrite fixture artifact: {destination}")
                    shutil.copyfile(source, destination)
                retrieval = None
            artifacts.append({"id": artifact_id, "kind": kind, "format": fmt, "path": path,
                              "sha256": digest, "attribution": attribution or "SynVista contributors; MIT; capture harness/output over self-authored compact inputs.",
                              "producer": {"name": None, "version": None}, "retrieval": retrieval})
            return artifact_id

        sources = []
        notice = "ShinySyn copyright (c) 2021 obenno, MIT; LICENSE retained; readable JavaScript retains original D3/SynVisio/Observable attribution comments."
        for source in ["LICENSE", "README.md", "app.R", "utils.R", "server/main_view.server.R", "server/pipeline.server.R", "ui/main_view.ui.R", "www/js/synteny.js", "www/js/synteny.min.js"]:
            artifact_id = "source-" + source.replace("/", "-").replace(".", "-")
            add(artifact_id, "source", checkout / source, "source/" + source, attribution=notice)
            sources.append({"path": source, "artifactId": artifact_id})
        add("pixi-lock", "environment-lock", ROOT / "pixi.lock", "environment/pixi.lock")
        subdirectory = "compact" if name == "compact" else "app"
        add("session-info", "session-info", run / subdirectory / "sessionInfo.txt", "environment/sessionInfo.txt")
        add("r-packages", "session-info", run / subdirectory / "r-packages.tsv", "environment/r-packages.tsv")
        add("instrumentation", "instrumentation", run / "instrumentation.json", "instrumentation.json", "json")
        for source in HARNESS_FILES:
            add("harness-" + source, "instrumentation", ROOT / "tools/reference" / source, "harness/" + source,
                "json" if source.endswith(".json") else "text")
        add("commands", "action-log", run / "commands.json", "commands.json", "json")
        add("capture-report", "diagnostics", run / "capture.json", "capture-report.json", "json")
        if name == "compact":
            for source in sorted((ROOT / "tools/reference/inputs").iterdir()):
                add("input-" + source.name, "input", source, "inputs/" + source.name,
                    "json" if source.suffix == ".json" else "text")
            for artifact_id, kind, source, path, fmt in [
                ("raw-messages", "raw-messages", "compact/messages.json", "raw/messages.json", "json"),
                ("raw-results", "raw-results", "compact/results.json", "raw/results.json", "json"),
                ("action-log", "action-log", "compact/actions.json", "raw/actions.json", "json"),
                ("r-log", "diagnostics", "compact/r.log", "raw/r-output.txt", "text"),
                ("baseline-results", "raw-results", "baseline/results.json", "raw/untapped-results.json", "json"),
            ]:
                add(artifact_id, kind, run / source, path, fmt)
            roles = (["Q2", "Q1"], ["S2", "S1"])
            witnesses = [{"artifactId": "input-lifted.anchors", "rows": list(range(2, 10)), "groups": ["1"],
                          "description": "Self-authored alternatives/ties/repeated rows and L tokens; case-specific choices in cases.json."}]
        else:
            for source in PIN["files"]:
                if source.startswith("test_data/"):
                    add("input-" + pathlib.Path(source).name, "input", checkout / source, pathlib.Path(source).name, external=True,
                        attribution="Bundled ShinySyn sample; dataset author/redistribution terms and generating JCVI version unknown. Retrieve pinned repository; do not infer MIT data license.")
            for artifact_id, kind, source, path, fmt in [
                ("raw-messages", "raw-messages", "app/transport.json", "transport.json", "json"),
                ("raw-results", "raw-results", "app/results.json", "results.json", "json"),
                ("r-results", "raw-results", "app/r-results.json", "r-results.json", "json"),
                ("action-log", "action-log", "app/actions.json", "actions.json", "json"),
                ("r-log", "diagnostics", "app/shiny.log", "r-output.txt", "text"),
                ("reconciliation", "raw-results", "reconciliation.json", "reconciliation.json", "json"),
                ("semantic", "raw-results", "semantic.json", "semantic.json", "json"),
                ("untapped-results", "raw-results", "app-untapped/results.json", "untapped-results.json", "json"),
            ]:
                add(artifact_id, kind, run / source, path, fmt, external=True,
                    attribution="Executed ShinySyn sample capture, source copyright 2021 obenno/MIT; biological sample redistribution terms unknown; external only.")
            for source in sorted((run / "app").glob("*.png")):
                add("screenshot-" + source.stem, "screenshot", source, source.name, "binary", external=True,
                    attribution="Actual Chromium screenshot of pinned ShinySyn sample; biological data redistribution terms unknown; external only.")
            app = json.loads((run / "app/results.json").read_text())
            roles = (app["order"]["query"], app["order"]["subject"])
            witnesses = [{"artifactId": "input-Athaliana167.Alyrata384.lifted.anchors", "rows": [120, 175, 7886, 7905, 38026],
                          "groups": ["1", "23", "140"], "description": "Recruited/outside, differing scores, cross-group regional and group140 outside audit witnesses."}]
            add("served-replay", "raw-results", run / "served-replay/results.json", "served-replay.json", "json")
            add("served-replay-actions", "action-log", run / "served-replay/actions.json", "served-replay-actions.json", "json")
            for source in sorted((run / "served-replay").glob("*.png")):
                add("compact-screenshot-" + source.stem, "screenshot", source, "screenshots/" + source.name, "binary")
        add("expected", "expected", expected, "expected.json", "json")
        inventory = list(csv.DictReader((run / subdirectory / "r-packages.tsv").open(), delimiter="\t"))
        r_environment = json.loads((run / subdirectory / "r-environment.json").read_text())
        browser = json.loads((run / "app/results.json").read_text())["browser"]
        manifest = {
            "manifestVersion": 1, "fixtureId": "reference-" + name + "-2026-11-10",
            "purpose": "Actual pinned R/served-asset reference behavior; not canonical conversion or parity by reconstruction.",
            "evidenceClass": "executed-reference", "recordedAt": captured_at,
            "provenance": {"description": "Reviewed actual command results; no source patches; untapped baseline equality; biological arrays never normalized.",
                "source": {"repository": PIN["repository"], "revision": PIN["revision"], "files": sources},
                "capture": {"capturedAt": captured_at, "mode": mode,
                    "commands": ["pixi run --locked --no-config capture-reference --output " + str(run)],
                    "instrumentation": {"artifactId": "instrumentation", "description": "All harness hashes/hooks recorded; upstream source untouched; tapped/untapped exact state/result equality."},
                    "environment": {"platform": capture["platform"], "pixiVersion": capture["pixiVersion"],
                        "pixiLockArtifactId": "pixi-lock", "rVersion": r_environment["rVersion"],
                        "rPackages": [{"name": row["Package"], "version": row["Version"]} for row in inventory],
                        "sessionInfoArtifactId": "session-info", "browser": browser if name == "full" else {"name": "not used; controlled R/Shiny harness", "version": "not applicable"},
                        "assets": [{"role": "served", "artifactId": "source-www-js-synteny-min-js", "version": None},
                                   {"role": "readable", "artifactId": "source-www-js-synteny-js", "version": None}]},
                    "rawMessagesArtifactId": "raw-messages", "rawResultsArtifactId": "raw-results", "actionLogArtifactId": "action-log",
                    "serialization": "Exact column-oriented arrays; null unmatched joins; numeric inferred scores; source raw tokens retained separately.",
                    "transportNormalization": {"description": "None within biological results; raw session IDs/ports/upload RPCs retained separately. Semantic projection excludes transport envelopes, never sorts/drops biological rows.", "removedFields": []}}},
            "context": {"query": {"assemblyId": "self-authored-query" if name == "compact" else "sample-Athaliana167", "assemblyAccession": None,
                         "annotationSetId": "self-authored-query-features" if name == "compact" else "sample-Athaliana167-annotation", "sequenceIds": roles[0]},
                        "subject": {"assemblyId": "self-authored-subject" if name == "compact" else "sample-Alyrata384", "assemblyAccession": None,
                         "annotationSetId": "self-authored-subject-features" if name == "compact" else "sample-Alyrata384-annotation", "sequenceIds": roles[1]},
                        "inputScope": "subset" if name == "compact" else "full",
                        "options": {"generateDotPlot": False, "macroPlotMode": "Parallel", "oneBestSubject": "on/off per logged action", "fullSequenceLengths": None},
                        "witnesses": witnesses},
            "conversion": None, "artifacts": artifacts,
            "expectations": [{"artifactId": "expected", "basis": "executed-reference", "description": "Separately reviewed literal assertions and exact semantic hashes; authored only after inspecting raw execution; staging never writes expected bytes.",
                              "evidenceArtifactIds": ["raw-results", "raw-messages"]}],
        }
        record_json(directory / "manifest.json", manifest)
        print(f"Staged {directory / 'manifest.json'}; review expected/provenance/hash diff")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=pathlib.Path)
    parser.add_argument("--store", required=True, type=pathlib.Path)
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument("--replace-recording", action="store_true", help="Explicitly replace recorded artifacts/manifest for diff review, NEVER expected.json")
    args = parser.parse_args()
    try:
        stage(args.run.resolve(), args.store.resolve(), args.checkout.resolve(), args.replace_recording)
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
