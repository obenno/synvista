"""Actual installed receipt controls; original artifacts are read-only.

Uses the public structural audit boundary. No candidate, engine, compiler or
package manager runs. Parent controls are verifier inputs, never measurements.
"""
import argparse
from copy import deepcopy
from pathlib import Path
import audit_common as a
import audit_installed as installed
import installed_contract as contract

EVIDENCE = Path("/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01/installed/server-01")
PARENT = Path("/data/tmp/opencode/synvista-co-a-gap-parent-provenance-review-01")


def run():
    path = EVIDENCE / "qualification.json"
    before = a.sha(path)
    original = a.load(path)
    original_load = a.load
    original_read = contract.read_artifact
    results = []
    input_hashes = {str(path): before, str(PARENT / "findings.json"): a.sha(PARENT / "findings.json")}
    supplementary = EVIDENCE.parent.parent / "lifecycle/calibration-01/source.json"
    input_hashes[str(supplementary)] = a.sha(supplementary)
    cases = [
        ("actual-completed-installed-baseline", original, None, {}),
        ("parent-missing-consumer-hashes", a.load(PARENT / "invalid-missing-consumer-hashes.json"), "installed exact recorded identity inventory", {}),
        ("parent-runner-only-hash-inventory", a.load(PARENT / "invalid-runner-only-hash-inventory.json"), "installed exact recorded identity inventory", {}),
        ("parent-positive-declaration-command", a.load(PARENT / "invalid-positive-declaration-command.json"), "installed exact command positive-declarations", {}),
        ("parent-pack-command", a.load(PARENT / "invalid-pack-command.json"), "installed exact command pack", {}),
        ("parent-missing-parquet-calibration", a.load(PARENT / "invalid-missing-parquet-calibration.json"), "installed exact calibration candidates", {}),
    ]
    for file in PARENT.glob("invalid-*.json"):
        input_hashes[str(file)] = a.sha(file)
    def receipt_case(name, mutate, error):
        changed = deepcopy(original)
        mutate(changed)
        cases.append((name, changed, error, {}))

    def check_receipt(r, name):
        return next(v for v in r["receipts"] if v["id"] == name)

    def output_change(r, mutate, name="node-packed"):
        receipt = check_receipt(r, name)
        output = a.json.loads(receipt["stdout"])
        mutate(output)
        receipt["stdout"] = a.json.dumps(output)

    for name in ["install", "negative-declarations", "source-declarations"]:
        receipt_case("wrong-command-" + name,
                     lambda r, n=name:check_receipt(r,n).__setitem__("command", ["EXPLICIT_INVALID_NO_COMMAND_EXECUTED"]),
                     "installed exact command " + name)
    for name in ["run.mjs", "run.ts", "positive.ts", "negative.ts", "browser.mjs"]:
        raw = original_read(EVIDENCE / name)
        input_hashes[str(EVIDENCE / name)] = a.sha(EVIDENCE / name)
        changed_raw = raw.replace(b"qualify(core)", b"qualify(null)") if name in ["run.mjs", "run.ts", "browser.mjs"] else raw + b"\n// altered declaration\n"
        a.need(changed_raw != raw, "generated-content control differs")
        changed = deepcopy(original)
        changed["hashes"][name] = contract.sha_bytes(changed_raw)
        cases.append(("synchronized-generated-content-" + name, changed,
                      "installed frozen generated content " + name, {name:changed_raw}))
    for name, mutate in [
        ("positive.json", lambda c:c["compilerOptions"].__setitem__("strict", False)),
        ("negative.json", lambda c:c.__setitem__("files", ["positive.ts"])),
        ("source.json", lambda c:c.__setitem__("exclude", ["**/*"])),
    ]:
        raw = original_read(EVIDENCE / name)
        input_hashes[str(EVIDENCE / name)] = a.sha(EVIDENCE / name)
        value = a.json.loads(raw)
        mutate(value)
        cases.append(("weakened-compiler-config-" + name, deepcopy(original),
                      "installed compiler config semantics " + name,
                      {name:a.json.dumps(value, separators=(",", ":")).encode()}))
    receipt_case("retrofit-original-config-hash", lambda r:r["hashes"].__setitem__("positive.json", a.sha(EVIDENCE / "positive.json")), "installed exact recorded identity inventory")
    receipt_case("count-preserving-identity-key-substitution", lambda r:r["hashes"].__setitem__("EXPLICIT_INVALID_KEY", r["hashes"].pop("run.ts")), "installed exact recorded identity inventory")
    receipt_case("recorded-source-hash", lambda r:r["hashes"].__setitem__("src/core.ts", "a" * 64), "installed/source binding src/core.ts")
    receipt_case("recorded-build-hash", lambda r:r["hashes"].__setitem__("dist/core.js", "a" * 64), "installed recorded/current build binding dist/core.js")
    receipt_case("extension-pin", lambda r:r["hashes"].__setitem__(contract.EXTENSION_NAME, "a" * 64), "installed copied extension pin")
    receipt_case("tarball-digest", lambda r:r.__setitem__("tarballSha256", "a" * 64), "installed tarball identity")
    receipt_case("missing-executable", lambda r:r["executables"].pop(), "installed exact executable inventory")
    receipt_case("executable-digest", lambda r:r["executables"][0].__setitem__("sha256", "a" * 64), "installed executable recorded identity node")
    receipt_case("count-preserving-executable-duplicate", lambda r:r["executables"].__setitem__(1, deepcopy(r["executables"][0])), "installed executable recorded identity bun")
    receipt_case("wrong-negative-location", lambda r:check_receipt(r,"negative-declarations").__setitem__("stdout", check_receipt(r,"negative-declarations")["stdout"].replace("(1,552)", "(1,553)")), "installed exact negative diagnostics/locations")
    receipt_case("count-preserving-calibration-key-substitution", lambda r:output_change(r, lambda o:o["calibration"].__setitem__("EXPLICIT_INVALID", o["calibration"].pop("parquet"))), "installed exact calibration candidates")
    receipt_case("calibration-missing-session", lambda r:output_change(r, lambda o:o["calibration"]["parquet"]["sessions"].pop()), "installed calibration session inventory")
    receipt_case("calibration-incomplete-replay", lambda r:output_change(r, lambda o:o["calibration"]["parquet"]["sessions"][-1]["replay"].__setitem__("outputsVerified", 202)), "installed calibration independent replay")
    receipt_case("calibration-count-preserving-task-substitution", lambda r:output_change(r, lambda o:o["calibration"]["arrow"]["tasks"][0].__setitem__("id", "EXPLICIT_INVALID")), "installed calibration task inventory")
    def pack_change(r):
        pack = check_receipt(r, "pack")
        output = a.json.loads(pack["stdout"])
        output[0]["files"][0]["path"] = "EXPLICIT_INVALID_MEMBER"
        pack["stdout"] = a.json.dumps(output)
    receipt_case("pack-count-preserving-member-substitution", pack_change, "installed pack reported member inventory")
    for name, mutate in [
        ("node_modules/typescript/package.json", lambda c:c.__setitem__("version", "0.0.0")),
        ("node_modules/@typescript/typescript-linux-x64/package.json", lambda c:c.__setitem__("version", "0.0.0")),
    ]:
        target = a.EXPERIMENT / name
        input_hashes[str(target)] = a.sha(target)
        value = a.json.loads(original_read(target))
        mutate(value)
        cases.append(("wrong-supplemental-compiler-metadata-" + name, deepcopy(original),
                      "supplementary compiler version metadata", {str(target):a.json.dumps(value).encode()}))
    parent_generated = a.load(PARENT / "generated-consumer-verification.json")
    input_hashes[str(PARENT / "generated-consumer-verification.json")] = a.sha(PARENT / "generated-consumer-verification.json")
    try:
        for name, value, expected_error, byte_changes in cases:
            def load(p, changed=value):
                return deepcopy(changed) if Path(p) == path else original_load(p)
            def read(p, overrides=byte_changes):
                p = Path(p)
                if str(p) in overrides:
                    return overrides[str(p)]
                if p.parent == EVIDENCE and p.name in overrides:
                    return overrides[p.name]
                return original_read(p)
            a.load = load
            contract.read_artifact = read
            try:
                accepted = installed.audit(EVIDENCE, verify_files=False)
            except (a.AuditError, KeyError, ValueError, TypeError, FileNotFoundError) as error:
                if expected_error is None:
                    raise
                a.need(expected_error in str(error), "wrong installed provenance rejection for " + name + ": " + str(error))
                results.append(dict(id=name, ok=True, rejected=True, reason=str(error)))
            else:
                if expected_error is None:
                    bindings = {v["path"]:v for v in accepted["provenance"]["generatedArtifacts"]}
                    for positive in parent_generated["files"]:
                        field = "currentSha256" if positive["path"].endswith(".json") else "sha256"
                        a.need(bindings[positive["path"]][field] == positive["sha256"], "independent parent generated-content baseline")
                    a.need(accepted["fullExecutedByteProvenance"] is False and accepted["provenance"]["status"] == "partial", "no complete provenance claim")
                    a.need(accepted["provenance"]["compiler"]["historicalToolDigestRecorded"] is False
                           and accepted["provenance"]["compiler"]["supplementaryLaterObservation"]["sourceReceipt"] == str(supplementary),
                           "distinct later source receipt must not retrofit historical compiler identity")
                results.append(dict(id=name, ok=expected_error is None, rejected=False, artifactCount=accepted["artifactCount"]))
    finally:
        a.load = original_load
        contract.read_artifact = original_read
    for filename, digest in input_hashes.items():
        a.need(a.sha(filename) == digest, "installed provenance control altered original input")
    result = dict(ok=all(r["ok"] for r in results), tests=len(results), rejected=sum(r["rejected"] for r in results),
                  results=results, inputHashes=input_hashes,
                  scope="actual completed installed receipt, parent's five invalid mutations, synchronized generated-content/receipt and config/command/inventory controls; structural acceptance with real tar/member reads, bulk dependency/executable rehash deferred; no candidate execution",
                  auditorHashes={p.name:a.sha(p) for p in [Path(__file__), Path(installed.__file__), Path(a.__file__), Path(contract.__file__)]})
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("--record-red", action="store_true")
    args = parser.parse_args()
    result = run()
    a.save_new(args.output, result)
    print(a.json.dumps({k:result[k] for k in ["ok", "tests", "rejected"]}))
    if not args.record_red:
        a.need(result["ok"], "invalid installed provenance accepted")
