#!/usr/bin/env python3
"""Local fixture conversion/acquisition CLI. Full biological artifacts stay external."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import platform
import subprocess
import sys

from converter import VERSION, ConversionError, convert_fixture, encoded, fail, sha256
from reference import compare_reference


def read_json(content):
    def object_pairs(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                fail("invalid-json", [key], "Duplicate JSON object key")
            obj[key] = value
        return obj
    return json.loads(content, object_pairs_hook=object_pairs,
                      parse_constant=lambda value: fail("invalid-json", [], "Nonfinite JSON value: " + value))


def read_verified(path, expected):
    content = path.read_bytes()
    actual = sha256(content)
    if actual != expected:
        fail("hash-mismatch", [str(path)], "Expected " + str(expected) + "; received " + actual)
    return content


def file_receipt(path):
    content = path.read_bytes()
    return {"path": str(path), "sha256": sha256(content), "bytes": len(content)}


def converter_receipt():
    root = Path(__file__).parent
    files = [file_receipt(root / name) for name in ("converter.py", "cli.py", "reference.py", "t03-lock.json")]
    for f in files:
        f["path"] = Path(f["path"]).name
    return {"version": VERSION, "files": files, "bundleSha256": sha256(encoded(files))}


def write_result(output, result, inputs, extra=None, attachments=None):
    if not result["ok"]:
        return result
    output.mkdir(parents=True, exist_ok=False)
    # The manifest is a completion marker, written only after every artifact.
    receipt = converter_receipt()
    (output / "converter").mkdir()
    for f in receipt["files"]:
        (output / "converter" / f["path"]).write_bytes(read_verified(Path(__file__).parent / f["path"], f["sha256"]))
    for name, content in (attachments or {}).items():
        path = output / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as file:
            file.write(content)
    outputs = []
    for name, value in (("dataset.json", result["dataset"]), ("report.json", result["report"])):
        path = output / name
        path.write_bytes(encoded(value) + b"\n")
        outputs.append({**file_receipt(path), "path": name})
    collections = {k: {"rows": len(v), "encodedBytes": len(encoded(v)), "sha256": sha256(encoded(v))}
                   for k, v in result["dataset"].items() if isinstance(v, list)}
    manifest = {"manifestVersion": 1, "completion": "complete", "evidenceClass": "source-conversion", "rRecapture": False,
                "createdAt": datetime.now(timezone.utc).isoformat(), "converter": receipt,
                "environment": {"python": platform.python_version(), "platform": platform.platform()},
                "inputs": inputs, "outputs": outputs, "collections": collections,
                "counts": result["report"]["counts"], "options": result["dataset"]["provenance"]["transformations"][0]["options"],
                "encoding": "ASCII-escaped sorted-key compact JSON plus final LF; hashes of exact file bytes, not S1 fingerprints",
                "canonicalValidation": "S1 rows emitted; validate with the independently implemented CO-A authority before qualification",
                **(extra or {})}
    (output / "manifest.json").write_bytes(encoded(manifest) + b"\n")
    return {"ok": True, "manifest": str(output / "manifest.json"), "counts": manifest["counts"]}


def convert_request(args):
    request_path = Path(args.request).resolve()
    request = read_json(request_path.read_bytes())
    artifacts, inputs = [], [file_receipt(request_path)]
    for entry in request["artifacts"]:
        path = request_path.parent / entry["path"]
        content = read_verified(path, entry["sha256"])
        artifacts.append({**entry, "text": content.decode("utf-8")})
        inputs.append({"id": entry["id"], **file_receipt(path)})
    result = convert_fixture(artifacts, request["options"])
    if result["ok"] and "reference" in request:
        reference = request["reference"]
        entry = reference["rResults"]
        path = request_path.parent / entry["path"]
        captures = read_json(read_verified(path, entry["sha256"]))
        inputs.append(file_receipt(path))
        compare_reference(result, captures, artifacts, reference["minimumContainedFeaturesPerSide"])
    return write_result(Path(args.output), result, inputs)


def acquire_t03(args):
    lock_path = Path(__file__).with_name("t03-lock.json")
    lock = read_json(lock_path.read_bytes())
    manifest_path = Path(args.manifest).resolve()
    raw_manifest = read_verified(manifest_path, lock["manifestSha256"])
    manifest = read_json(raw_manifest)
    approval_path = Path(args.approval).resolve()
    read_verified(approval_path, lock["approvalSha256"])
    output = Path(args.output).resolve()
    repository = Path(__file__).resolve().parents[3]
    if output.is_relative_to(repository):
        fail("external-output-required", [str(output)], "Full biological evidence must be outside the repository")
    checkout = Path(args.checkout).resolve()
    revision = subprocess.check_output(["git", "-C", str(checkout), "rev-parse", "HEAD"], text=True).strip()
    if revision != lock["sourceRevision"] or manifest["provenance"]["source"]["revision"] != revision:
        fail("source-revision-mismatch", [str(checkout)], "Expected the locked ShinySyn source revision")
    inventory, contents, entries = [], {}, {}
    for entry in manifest["artifacts"]:
        path = manifest_path.parent / entry["path"]
        content = read_verified(path, entry["sha256"])
        contents[entry["id"]] = content
        entries[entry["id"]] = entry
        inventory.append({"id": entry["id"], "path": str(path), "sha256": entry["sha256"], "bytes": len(content),
                          "attribution": entry["attribution"], "acquiredPath": "acquired/" + entry["sha256"] + "/" + path.name})
    checkout_files = []
    for source in manifest["provenance"]["source"]["files"]:
        path = checkout / source["path"]
        read_verified(path, entries[source["artifactId"]]["sha256"])
        checkout_files.append(file_receipt(path))
    artifacts = []
    for spec in lock["inputs"]:
        entry = entries[spec["id"]]
        path = checkout / "test_data" / spec["file"]
        read_verified(path, entry["sha256"])
        checkout_files.append(file_receipt(path))
        artifacts.append({"id": spec["id"], "kind": spec["kind"], "role": spec["role"], "label": spec["file"],
                          "text": contents[spec["id"]].decode("utf-8"), "sha256": entry["sha256"],
                          "uri": manifest["provenance"]["source"]["repository"] + "#" + revision + ":test_data/" + spec["file"],
                          "producer": entry["producer"]})
    options = lock["options"]
    options["provenance"] = {
        "sourceRevision": revision, "captureManifestSha256": lock["manifestSha256"],
        "sourceConversion": True, "rRecapture": False, "approvalSha256": lock["approvalSha256"],
        "permittedUse": lock["permittedUse"], "datasetRedistributionLicense": None,
        "capture": {"timestamp": manifest["provenance"]["capture"]["capturedAt"],
                    "mode": manifest["provenance"]["capture"]["mode"],
                    "environment": manifest["provenance"]["capture"]["environment"]},
        "identity": {"algorithm": "SHA-256 over versioned JSON tuple; collision checked", "lineageMap": None},
        "fullSequenceLengths": None, "featureKindBasis": "No verified gene/transcript designation; unknown",
        "scorePolicy": {"numericDefinition": None, "tags": "Preserve terminal L literally without interpreting or stripping score"},
        "orientation": "Sign of exact integer centered rank covariance; distinct seed pairs; start/end/UTF-16 ID ranks",
    }
    result = convert_fixture(artifacts, options)
    if not result["ok"]:
        return result
    compare_reference(result, read_json(contents["r-results"]), artifacts,
                      lock["referenceComparisonMinimumContainedFeaturesPerSide"], read_json(contents["reconciliation"]))
    for side in ("query", "subject"):
        if result["dataset"]["comparison"][side]["sequenceIds"] != manifest["context"][side]["sequenceIds"]:
            fail("reference-mismatch", ["sequenceOrder", side], "First-appearance BED sequence order differs from recorded T03 context")
    inputs = [file_receipt(manifest_path), file_receipt(approval_path), file_receipt(lock_path), *inventory]
    attachments = {item["acquiredPath"]: contents[item["id"]] for item in inventory}
    attachments["historical-manifest.json"] = raw_manifest
    attachments["approval.md"] = read_verified(approval_path, lock["approvalSha256"])
    return write_result(output, result, inputs, {
        "sourceRevision": revision, "checkoutFiles": checkout_files, "permittedUse": lock["permittedUse"],
        "attribution": {"sourceCode": lock["sourceCodeLicense"], "datasetRedistributionLicense": None},
        "historicalManifest": {"path": str(manifest_path), "sha256": lock["manifestSha256"]},
        "referenceComparison": {"capturedMacroRibbons": result["report"]["referenceComparison"]["capturedMacroRibbons"],
                                "orientationDifferences": result["report"]["referenceComparison"]["orientationDifferences"],
                                "witnessChecks": result["report"]["referenceComparison"]["witnessChecks"]},
    }, attachments)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    convert = commands.add_parser("convert", help="Convert a self-authored fixture request with exact source hashes")
    convert.add_argument("--request", required=True)
    convert.add_argument("--output", required=True, help="New directory; existing evidence is never overwritten")
    acquire = commands.add_parser("acquire-t03", help="Verify the locked full T03 sources and captures; local-use conversion")
    acquire.add_argument("--manifest", required=True)
    acquire.add_argument("--checkout", required=True)
    acquire.add_argument("--approval", required=True)
    acquire.add_argument("--output", required=True, help="New external evidence directory")
    args = parser.parse_args()
    try:
        if Path(args.output).exists():
            fail("output-exists", [args.output], "Choose a new output namespace; historical artifacts are immutable")
        result = acquire_t03(args) if args.command == "acquire-t03" else convert_request(args)
    except ConversionError as exc:
        result = {"ok": False, "diagnostics": [exc.diagnostic]}
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as exc:
        result = {"ok": False, "diagnostics": [{"code": "acquisition-error", "severity": "error", "path": [], "message": str(exc)}]}
    print(json.dumps(result), file=sys.stdout if result["ok"] else sys.stderr)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
