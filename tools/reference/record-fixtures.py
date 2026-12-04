"""Explicit staging for reviewed captures; never called by tests/checks.

Expected artifacts must already exist and are NEVER generated or overwritten.
Review the capture, expectations and manifest/hash diff together before committing.
"""

import argparse
import csv
import hashlib
import json
import os
import pathlib
import shlex
import tempfile

from reference import ROOT, PIN, sha256, verify_checkout


HARNESS_FILES = ["capture.py", "browser.mjs", "controlled.R", "capture-app.R", "reconcile.py", "reference.py", "smoke.R", "source-pin.json"]


def check_destination(path):
    if any(p.is_symlink() for p in (path, *path.parents)):
        raise ValueError(f"symlink in staging destination: {path}")
    if any(p.exists() and not p.is_dir() for p in path.parents):
        raise ValueError(f"non-directory staging ancestor: {path}")
    if path.exists() and (not path.is_file() or path.stat().st_nlink != 1):
        raise ValueError(f"staging destination must be an independent regular file (no hard links): {path}")


def publish(path, data, replace):
    check_destination(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Replace directory entries, never truncate an existing inode/expectation.
    temporary = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    staged = pathlib.Path(temporary.name)
    try:
        with temporary:
            temporary.write(data)
        if replace:
            os.replace(staged, path)
        else:
            os.link(staged, path)
    finally:
        staged.unlink(missing_ok=True)


def canonical_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def verify_expectations(semantic, expectations):
    if not isinstance(expectations, dict) or not isinstance(expectations.get("assertions"), list) or not expectations["assertions"]:
        raise ValueError("reviewed expectations must contain assertions")
    for assertion in expectations["assertions"]:
        if not isinstance(assertion, dict) or not isinstance(assertion.get("id"), str) or not assertion["id"].strip():
            raise ValueError("reviewed expectation assertion must have a non-empty id")
        if not any(key in assertion for key in ("equals", "sha256", "length")):
            raise ValueError(f"assertion requires a comparison: {assertion['id']}")
        path = assertion.get("path")
        if not isinstance(path, list):
            raise ValueError(f"expectation path failed: {assertion.get('id')} at {path}")
        value = semantic
        try:
            for key in path:
                if type(key) is bool:
                    raise TypeError("boolean path index")
                value = value[key]
        except (KeyError, IndexError, TypeError) as error:
            raise ValueError(f"expectation path failed: {assertion.get('id')} at {path}") from error
        if "equals" in assertion and canonical_json(value) != canonical_json(assertion["equals"]):
            raise ValueError(f"expectation failed: {assertion['id']} at {path}")
        if "sha256" in assertion and hashlib.sha256(canonical_json(value)).hexdigest() != assertion["sha256"]:
            raise ValueError(f"expectation hash failed: {assertion['id']} at {path}")
        if "length" in assertion and (type(assertion["length"]) is not int or not isinstance(value, (list, dict, str))
                                      or len(value) != assertion["length"]):
            raise ValueError(f"expectation length failed: {assertion['id']} at {path}")


def witness_groups(data, artifact_id, rows, description):
    """One witness per source group, so the row/group association is explicit."""
    selected = set(rows)
    groups = {}
    group = 0
    for number, line in enumerate(data.splitlines(), 1):
        if line.strip() == b"###":
            group += 1
        elif number in selected and group and len(line.split()) == 3:
            groups.setdefault(group, []).append(number)
            selected.remove(number)
    if selected:
        raise ValueError(f"missing physical observation rows in {artifact_id}: {sorted(selected)}")
    return [{"artifactId": artifact_id, "rows": members, "groups": [str(group)], "description": description}
            for group, members in groups.items()]


def stage(run, store, checkout, replace):
    verify_checkout(checkout)
    report_bytes = (run / "capture.json").read_bytes()
    capture = json.loads(report_bytes)
    captured_at = capture["capturedAt"].replace("+00:00", "Z")
    if capture["status"] != "passed" or capture["suite"] != "all":
        raise ValueError("stage requires a completed full capture")
    identities = {}
    for relative, digest in capture["artifacts"].items():
        path = pathlib.PurePosixPath(relative)
        if path.is_absolute() or ".." in path.parts or str(path) != relative or relative == "capture.json":
            raise ValueError(f"invalid capture artifact path: {relative}")
        if sha256(run / relative) != digest:
            raise ValueError(f"capture artifact changed after execution: {relative}")
        identities[run / relative] = digest

    # Snapshot each selected file once: metadata, witnesses and published bytes
    # must describe the very same buffer, even if the source changes afterwards.
    snapshots = {run / "capture.json": report_bytes}

    def content(path):
        if path not in snapshots:
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != identities.get(path):
                raise ValueError(f"missing or mismatched capture identity: {path}")
            snapshots[path] = data
        return snapshots[path]

    instrumentation = json.loads(content(run / "instrumentation.json"))
    if set(instrumentation["files"]) != set(HARNESS_FILES):
        raise ValueError("capture harness inventory differs; capture again before staging")
    for name in HARNESS_FILES:
        hook = ROOT / "tools/reference" / name
        identities[hook] = instrumentation["files"][name]
        if sha256(hook) != identities[hook]:
            raise ValueError(f"capture harness differs: {name}; capture again before staging")
    inputs = ROOT / "tools/reference/inputs"
    names = sorted(path.name for path in inputs.iterdir() if path.is_file())
    input_hashes = capture.get("inputHashes")
    if not isinstance(input_hashes, dict) or not names or set(input_hashes) != set(names):
        raise ValueError("capture inputHashes must contain the complete compact input inventory")
    identities.update({inputs / name: input_hashes[name] for name in names})
    if not capture.get("pixiLockSha256"):
        raise ValueError("capture lacks pixiLockSha256")
    identities[ROOT / "pixi.lock"] = capture["pixiLockSha256"]
    if capture.get("sourceHashes") != PIN["files"] or capture.get("sourceRevision") != PIN["revision"]:
        raise ValueError("capture sourceHashes/sourceRevision differ from the pinned checkout")
    identities.update({checkout / name: sha for name, sha in capture["sourceHashes"].items()})

    def screenshots(folder):
        return sorted(run / p for p in map(pathlib.Path, capture["artifacts"])
                      if p.parent == pathlib.Path(folder) and p.suffix == ".png")

    semantic = json.loads(content(run / "semantic.json"))
    # Plan BOTH variants, including every destination, before publishing either.
    writes = {}
    manifests = {}
    for mode, name in [("controlled-harness", "compact"), ("app-session", "full")]:
        directory = ROOT / "fixtures/reference" / name
        expected = directory / "expected.json"
        check_destination(expected)
        if not expected.is_file():
            raise ValueError(f"first author/review independent expectations: {expected}")
        manifest_path = directory / "manifest.json"
        check_destination(manifest_path)
        if manifest_path.exists() and not replace:
            raise ValueError("refusing to replace a recorded manifest; use a separately reviewed fixture revision")
        expected_bytes = expected.read_bytes()
        try:
            expectations = json.loads(expected_bytes)
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValueError(f"invalid reviewed expectations: {expected}") from error
        verify_expectations(semantic, expectations)
        snapshots[expected] = expected_bytes
        artifacts = []

        def add(artifact_id, kind, source, path, fmt="text", external=False, attribution=None):
            data = content(source)
            digest = hashlib.sha256(data).hexdigest()
            if external:
                path = f".external/{digest}/{pathlib.Path(path).name}"
                stored = store / digest / pathlib.Path(path).name
                check_destination(stored)
                if stored.exists() and sha256(stored) != digest:
                    raise ValueError(f"changed content-store artifact: {stored}")
                if not stored.exists():
                    writes[stored] = (data, False)
                retrieval = {"required": False, "uri": None, "command": shlex.join([
                    "pixi", "run", "--locked", "python", "tools/reference/artifacts.py", "retrieve", "--manifest",
                    f"fixtures/reference/{name}/manifest.json", "--artifact", artifact_id, "--store", str(store)])}
            else:
                destination = directory / path
                check_destination(destination)
                if kind != "expected":
                    if destination.exists() and not replace:
                        raise ValueError(f"refusing to overwrite fixture artifact: {destination}")
                    writes[destination] = (data, replace)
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
            for filename in names:
                source = inputs / filename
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
            witnesses = witness_groups(content(inputs / "lifted.anchors"), "input-lifted.anchors", range(2, 10),
                                       "Self-authored alternatives/ties/repeated rows and L tokens; case-specific choices in cases.json.")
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
            for source in screenshots("app"):
                add("screenshot-" + source.stem, "screenshot", source, source.name, "binary", external=True,
                    attribution="Actual Chromium screenshot of pinned ShinySyn sample; biological data redistribution terms unknown; external only.")
            app = json.loads(content(run / "app/results.json"))
            roles = (app["order"]["query"], app["order"]["subject"])
            lifted = "Athaliana167.Alyrata384.lifted.anchors"
            witnesses = witness_groups(content(checkout / "test_data" / lifted), "input-" + lifted,
                                       [120, 175, 7886, 7905, 38026],
                                       "Recruited/outside, differing scores, cross-group regional and group140 outside audit witnesses.")
            add("served-replay", "raw-results", run / "served-replay/results.json", "served-replay.json", "json")
            add("served-replay-actions", "action-log", run / "served-replay/actions.json", "served-replay-actions.json", "json")
            for source in screenshots("served-replay"):
                add("compact-screenshot-" + source.stem, "screenshot", source, "screenshots/" + source.name, "binary")
        add("expected", "expected", expected, "expected.json", "json")
        inventory = list(csv.DictReader(content(run / subdirectory / "r-packages.tsv").decode().splitlines(), delimiter="\t"))
        r_environment = json.loads(content(run / subdirectory / "r-environment.json"))
        browser = json.loads(content(run / "app/results.json"))["browser"]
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
        manifests[manifest_path] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    for path, (data, overwrite) in writes.items():
        publish(path, data, overwrite)
    for path, data in manifests.items():
        publish(path, data, replace)
        print(f"Staged {path}; review expected/provenance/hash diff")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", required=True, type=pathlib.Path)
    parser.add_argument("--store", required=True, type=pathlib.Path)
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument("--replace-recording", action="store_true", help="Explicitly replace recorded artifacts/manifest for diff review, NEVER expected.json")
    args = parser.parse_args()
    try:
        stage(args.run.resolve(), args.store.absolute(), args.checkout.resolve(), args.replace_recording)
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
