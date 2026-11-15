"""Installed generation-2 receipt acceptance; incomplete historical pins explicit."""
import argparse
import base64
import hashlib
import tarfile
from pathlib import Path
import audit_common as a
import installed_contract as contract

CHECKS = ["pack", "install", "node-packed", "bun-packed", "bun-direct-ts", "positive-declarations", "negative-declarations", "source-declarations"]
SESSION_NAMES = ["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"]
ROW_CANDIDATES = ["TS-reference", "TS-dense", "TS-coordinates-typed", "TS-indexes-typed", "TS-adjacency-typed", "TS-selections-typed", "TS-row-optimized", "TS-store-ordinary", "TS-store-optimized", "table-rows-serialized", "table-rows-cached", "table-rows-ordinal", "table-ordinary-serialized", "table-ordinary-cached", "table-ordinary-ordinal", "table-typed-serialized", "table-typed-cached", "table-typed-ordinal"]


def commands(folder, r, tarball):
    node = contract.EXECUTABLES[0]["path"]
    compiler = str(a.EXPERIMENT / "node_modules/typescript/bin/tsc")
    expected = dict(pack=["npm", "pack", "--json", "--pack-destination", str(folder)],
                    install=["npm", "install", "--offline", "--ignore-scripts", "--no-audit", str(tarball)])
    expected.update({name:["node" if name == "node-packed" else "bun", "run.ts" if name == "bun-direct-ts" else "run.mjs"] for name in CHECKS[2:5]})
    expected.update({name + "-declarations":[node, compiler, "-p", name + ".json"] for name in ["positive", "negative", "source"]})
    for receipt in r["receipts"]:
        a.need(receipt["command"] == expected[receipt["id"]], "installed exact command " + receipt["id"])
    return dict(path=compiler, invocationNode=node, historicalToolDigestRecorded=False,
                intendedVersion=a.json.loads(contract.frozen_text("package.json"))["devDependencies"]["typescript"],
                scope="exact frozen compiler path/arguments/config semantics; original compiler executable/library hashes absent")


def supplemental_source(folder, r, compiler, verify_files):
    # This is a distinct, already completed ancillary source receipt, later than
    # installed/server-01. It corroborates build/compiler bytes, never supplies
    # missing at-execution server pins or a fabricated server before/after seal.
    path = folder.parent.parent / "lifecycle/calibration-01/source.json"
    a.need(a.sha(path) == "b832e04e95cc18e1c2eb46be729844c36013cc83c4c4e2be1f091b18aff140fd", "installed supplementary source receipt pin")
    source = a.load(path)
    a.source_receipt(source, False)
    a.need(a.utc(r["date"]) < a.utc(source["utc"]), "supplementary source must remain later evidence")
    for name in ["node", "bun"]:
        expected = next(v for v in contract.EXECUTABLES if v["name"] == name)
        actual = source["runtimes"][name]
        a.need(actual["execPath"] == expected["path"] and actual["sha256"] == expected["sha256"], "installed supplementary runtime binding")
    compiler_names = {name for name in source["runtimeHashes"]
                      if name.startswith(("node_modules/typescript/", "node_modules/@typescript/typescript-linux-x64/"))}
    required = {"node_modules/typescript/bin/tsc", "node_modules/typescript/lib/tsc.js", "node_modules/typescript/lib/getExePath.js",
                "node_modules/typescript/package.json", "node_modules/@typescript/typescript-linux-x64/package.json",
                "node_modules/@typescript/typescript-linux-x64/lib/tsc"}
    a.need(required <= compiler_names, "supplementary compiler launcher/native executable pins")
    current_names = {prefix + "/" + name for prefix in ["node_modules/typescript", "node_modules/@typescript/typescript-linux-x64"]
                     for name in contract.regular_tree(a.EXPERIMENT / prefix)}
    a.need(current_names == compiler_names, "supplementary exact compiler package inventory")
    for name in ["node_modules/typescript/package.json", "node_modules/@typescript/typescript-linux-x64/package.json"]:
        metadata = a.json.loads(contract.read_artifact(a.EXPERIMENT / name))
        a.need(metadata["version"] == compiler["intendedVersion"], "supplementary compiler version metadata")
    if verify_files:
        for name in compiler_names:
            a.need(a.sha(a.EXPERIMENT / name) == source["runtimeHashes"][name], "supplementary compiler artifact rehash " + name)
    compiler["supplementaryLaterObservation"] = dict(sourceReceipt=str(path), sourceReceiptSha256=a.sha(path), utc=source["utc"],
                                                    hashes={name:source["runtimeHashes"][name] for name in sorted(compiler_names)},
                                                    currentArtifactsRehashed=verify_files,
                                                    scope="distinct later calibration source receipt; original server execution-time compiler hashes remain absent")
    return source


def packed_binding(folder, r, tarball, blobs, supplementary):
    package = folder / "node_modules/@synvista-experiment/core-ownership"
    a.need(a.sha(tarball) == r["tarballSha256"], "installed tarball identity")
    packed_list = a.json.loads(r["receipts"][0]["stdout"])
    a.need(isinstance(packed_list, list) and len(packed_list) == 1, "installed pack output inventory")
    packed = packed_list[0]
    metadata = a.json.loads(contract.frozen_text("package.json"))
    raw = contract.read_artifact(tarball)
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
    a.need(packed["filename"] == tarball.name and packed["name"] == metadata["name"] and packed["version"] == metadata["version"]
           and packed["id"] == metadata["name"] + "@" + metadata["version"], "installed pack package identity")
    a.need(packed["size"] == len(raw) and packed["shasum"] == hashlib.sha1(raw).hexdigest() and packed["integrity"] == integrity,
           "installed pack archive digests/size")
    tracked = {name.removeprefix(contract.PREFIX) for name in blobs if name.startswith(contract.PREFIX)}
    expected = {name for name in tracked if name.startswith(("src/", "adapters/", "schemas/"))}
    expected |= {"LICENSE", "README.md", "package.json", "consumers/benchmark-input.mjs"}
    expected |= {name for name in r["hashes"] if name.startswith("dist/")}
    with tarfile.open(tarball, "r:gz") as tar:
        members = tar.getmembers()
        names = [member.name.removeprefix("package/") for member in members]
        a.need(len(names) == len(set(names)) and set(names) == expected, "installed exact packed member inventory")
        a.need(set(contract.regular_tree(package)) == expected, "installed exact package member inventory")
        reported = packed["files"]
        a.need(len(reported) == len(expected) == packed["entryCount"] and len({v["path"] for v in reported}) == len(expected), "installed pack file inventory")
        by_name = {v["path"]:v for v in reported}
        a.need(set(by_name) == expected and packed["bundled"] == [], "installed pack reported member inventory")
        a.need(packed["unpackedSize"] == sum(v.size for v in members), "installed unpacked byte count")
        for member, name in zip(members, names, strict=True):
            a.need(member.isfile() and member.name.startswith("package/") and ".." not in Path(member.name).parts, "installed regular tar member")
            digest = hashlib.sha256(tar.extractfile(member).read()).hexdigest()
            a.need(a.sha(package / name) == digest, "tar/installed identity " + name)
            a.need(by_name[name]["size"] == member.size and by_name[name]["mode"] == member.mode, "pack member metadata " + name)
            if name.startswith("dist/"):
                a.need(digest == r["hashes"][name] == supplementary["build"][name.removeprefix("dist/")] == a.sha(a.EXPERIMENT / name), "installed recorded/current build binding " + name)
            else:
                a.need(digest == blobs[contract.PREFIX + name], "installed packed immutable source " + name)
    lock_path = folder / "package-lock.json"
    lock_bytes = contract.read_artifact(lock_path)
    a.need(contract.sha_bytes(lock_bytes) == r["hashes"]["package-lock.json"], "installed lock recorded digest")
    lock = a.json.loads(lock_bytes)
    key = "node_modules/" + metadata["name"]
    a.need(lock["lockfileVersion"] == 3 and lock["packages"][""]["dependencies"] == {metadata["name"]:"file:" + tarball.name}, "installed root dependency lock")
    entry = lock["packages"][key]
    a.need(entry["version"] == metadata["version"] and entry["resolved"] == "file:" + tarball.name and entry["integrity"] == integrity
           and entry["dependencies"] == metadata["dependencies"] and entry["engines"] == metadata["engines"], "installed lock tar/source binding")
    root_package = a.json.loads(contract.read_artifact(folder / "package.json"))
    a.need(root_package == dict(private=True, type="module", dependencies={metadata["name"]:"file:" + tarball.name}), "installed current consumer package semantics")
    return dict(members=len(expected), sha256=r["tarballSha256"], integrity=integrity,
                sourceScope="all tracked packed members match immutable c2161ec blobs",
                buildScope="all28 shipped build members match original installed digests, tar bytes, distinct later completed calibration source seal and current measured dist; no independent compiler rebuild",
                buildHashes={name:digest for name,digest in r["hashes"].items() if name.startswith("dist/")}), lock


def calibration(value, candidate):
    a.need(value["retainedResultSurvives"] is True and value["applicationPeakQualified"] is False
           and value["finalMeasurement"] is False and value["concurrency"] == 1, "installed calibration scope")
    a.need(value["counts"] == a.counts(dict(features=200, profile="evidence-heavy", seed=11)), "installed calibration input inventory")
    a.need(value["touchedBytes"] == 16 * 1024**2, "installed calibration touched allocation")
    a.need([v["id"] for v in value["tasks"]] == ["P-canonical", "V", "lookup-cold", "lookup-warm", "S", "R", "B", "detail", "I"], "installed calibration task inventory")
    for task in value["tasks"]:
        a.need(task["complete"] is True and task["verificationOutsideTimer"] is True, "installed calibration task completion")
        a.number(task["elapsedMs"], "installed calibration elapsed time")
    a.need([v["stage"] for v in value["stages"]] == ["module-ready-after-corpus", "16MiB-touched-buffer-live", "probe-buffer-released-no-forced-gc", "caller-input-live", "prepared-input-live", "caller-root-released-no-forced-gc", "one-selection-live", "four-selections-live", "full-result-live", "prepared-disposed-selections-pin-engine", "all-handles-disposed-result-live", "all-roots-released-no-forced-gc"], "installed calibration lifecycle inventory")
    a.need([s["name"] for s in value["sessions"]] == SESSION_NAMES, "installed calibration session inventory")
    for session in value["sessions"]:
        name = session["name"]
        actions = {"Short":0, "Interactive100":100, "Reuse1000":1000, "Revisions10":200, "Revisions10-retained":200}[name]
        for part in [session, session["replay"]]:
            a.need(part["name"] == name and part["actions"] == actions and part["completedOutputs"] == actions + 3, "installed calibration unshortened session")
            a.need(part["livePreparedAtEnd"] == part["liveSelectionsAtEnd"] == 0 and part["revisions"] == (10 if name.startswith("Revisions10") else 1), "installed calibration released session")
        replay = session["replay"]
        a.need(replay["outputsVerified"] == actions + 3 and replay["independentOracle"] is True
               and replay["retainedVerified"] == (24 if name.endswith("retained") else 0), "installed calibration independent replay")
    a.need(len(value["persisted"]) == (0 if candidate == "rows" else 1), "installed calibration persisted inventory")
    timer = value["timer"]
    a.need(timer["name"] == "performance.now" and len(timer["deltas"]) == 1000, "installed calibration timer inventory")
    for delta in timer["deltas"]:
        a.number(delta, "installed timer delta")
    a.near(timer["minPositiveMs"], min(d for d in timer["deltas"] if d > 0), "installed minimum timer delta")


def audit(folder, verify_files=True):
    folder = Path(folder)
    path = folder / "qualification.json"
    r = a.load(path)
    a.need([v["id"] for v in r["receipts"]] == CHECKS, "installed full receipt inventory")
    blobs, hashes = a.committed_blobs(), r["hashes"]
    a.need(hashes["qualification-runner"] == contract.RUNNER_SHA256 == blobs[contract.RUNNER], "exact installed runner bytes")
    paths = contract.recorded_inventory(folder, hashes, blobs)
    tarballs = list(folder.glob("*.tgz"))
    a.need(len(tarballs) == 1 and tarballs[0].name == "synvista-experiment-core-ownership-0.0.0.tgz", "installed exact tarball inventory")
    compiler = commands(folder, r, tarballs[0])
    # Reject missing maps before relying on any supplied calibration values.
    outputs = {v["id"]:a.json.loads(v["stdout"]) for v in r["receipts"] if v["id"] in CHECKS[2:5]}
    for out in outputs.values():
        a.need(set(out["calibration"]) == {"rows", "arrow", "parquet"}, "installed exact calibration candidates")
    generated = contract.generated_bindings(folder, hashes)
    supplementary = supplemental_source(folder, r, compiler, verify_files)
    packed, lock = packed_binding(folder, r, tarballs[0], blobs, supplementary)
    a.need(len(r["executables"]) == len(contract.EXECUTABLES), "installed exact executable inventory")
    for actual, expected in zip(r["executables"], contract.EXECUTABLES, strict=True):
        a.need(actual == {**expected, "hashScope":"resolved executable; launcher and Chrome engine separately named"}, "installed executable recorded identity " + expected["name"])
        if verify_files:
            a.need(a.sha(actual["path"]) == actual["sha256"], "installed executable rehash " + actual["name"])
    executables = {v["name"]:v for v in r["executables"]}
    if verify_files:
        for name, artifact in paths.items():
            a.need(a.sha(artifact) == hashes[name], "installed recorded artifact rehash " + name)
        extension = a.EXPERIMENT / ".local/extensions/wasm_eh.wasm"
        a.need(extension.stat().st_size == 3045039 and a.sha(extension) == a.EXTENSION, "installed command extension bytes")
    negative = contract.generated()["files"]["negative.ts"].decode()
    diagnostic = (f"negative.ts(1,{negative.index('start=2') + 1}): error TS2540: Cannot assign to 'start' because it is a read-only property.\n"
                  f"negative.ts(1,{negative.index('invalid:') + 1}): error TS2322: Type 'boolean' is not assignable to type 'string'.\n")
    outcomes = []
    for v in r["receipts"]:
        name = v["id"]
        a.need(v["exit"] == (1 if name == "negative-declarations" else 0) and v["signal"] is None and v["error"] is None, "installed check outcome")
        if name in ["positive-declarations", "negative-declarations"]:
            a.need(v["expected"] is True, "installed declaration expected outcome")
        if name == "negative-declarations":
            a.need(v["stdout"] == diagnostic and not v["stderr"], "installed exact negative diagnostics/locations")
        elif name in ["positive-declarations", "source-declarations"]:
            a.need(not v["stdout"] and not v["stderr"], "installed successful compiler diagnostics")
        if name in outputs:
            out = outputs[name]
            runtime = "node" if name == "node-packed" else "bun"
            a.need(out["runtime"][runtime] == executables[runtime]["version"].removeprefix("v"), "installed runtime version")
            corpus = out["corpus"]
            a.need(set(corpus) == {"rows", "arrow", "parquet"}, "installed candidates")
            a.need(corpus["rows"] == dict(ok=True, candidates=ROW_CANDIDATES, assertions=121,
                                        syntheticProfiles=["balanced200", "evidence-heavy200"], oracleRequests=480, finalMeasurement=False), "installed full row corpus")
            for candidate in ["arrow", "parquet"]:
                c = corpus[candidate]
                a.need(c["ok"] is True and c["requestsChecked"] == 240 and c["literals"] is True, "installed storage corpus")
                a.need(c["replay"]["outputsVerified"] == c["replay"]["completedOutputs"] == 103 and c["replay"]["independentOracle"] is True, "installed replay")
            for candidate, value in out["calibration"].items():
                calibration(value, candidate)
        outcomes.append({k:v.get(k) for k in ["id", "exit", "expected", "error"]})
    a.need(r["fullMatrixQualified"] is False and r["finalMeasurement"] is False and r["missingRequests"] == [], "installed original scope")
    recorded_paths = set(paths.values())
    missing_package_metadata = [name for name in lock["packages"] if name.startswith("node_modules/")
                                and name != "node_modules/@synvista-experiment/core-ownership"
                                and folder / name / "package.json" not in recorded_paths]
    provenance = dict(status="partial", exactRecordedIdentityInventory=True, recordedIdentityCount=len(hashes),
                      generatedArtifacts=generated, compiler=compiler, tarAndBuild=packed,
                      originalUnrecordedFiles=["positive.json", "negative.json", "source.json", "package.json", "browser.html"],
                      dependencyPackageMetadataWithoutHistoricalHashes=missing_package_metadata,
                      originalUnrecordedToolIdentities=["npm executable and npm modules", "invoked private TypeScript compiler launcher and libraries", "compiler/build tools that produced shipped dist"],
                      limitations=["Recorded dependency footprint is selected trees, not all consumed transitive bytes; @noble/hashes lacks original byte pins",
                                   "Three current compiler configs match frozen-runner semantics; original hashes absent",
                                   "Browser compatibility files generated but not executed by this server-only suite",
                                   "Original runner has one post-run identity inventory, no before/after pair; no missing historical seal invented"],
                      rehashScope="all originally recorded artifact/executable bytes when fullArtifactRehash=true; not complete executed-byte provenance")
    return dict(ok=True, auditGeneration=2, fullArtifactRehash=verify_files, fullExecutedByteProvenance=False,
                scope="installed Node/Bun/TS/declaration receipt acceptance; original incomplete tool/config/dependency provenance explicit; not capacity/performance qualification",
                receipt=str(path), receiptSha256=a.sha(path), runnerSha256=hashes["qualification-runner"],
                tarballSha256=r["tarballSha256"], artifactCount=len(hashes), receipts=outcomes, executables=executables,
                provenance=provenance, auditorHashes={p.name:a.sha(p) for p in [Path(__file__), Path(a.__file__), Path(contract.__file__)]})


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder")
    p.add_argument("output")
    args = p.parse_args()
    result = audit(args.folder)
    a.save_new(args.output, result)
    print(a.json.dumps({k:result[k] for k in ["ok", "artifactCount", "runnerSha256", "fullExecutedByteProvenance"]}))
