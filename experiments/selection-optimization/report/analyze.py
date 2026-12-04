#!/usr/bin/env python3
"""Report-only CLI. Never imported by the qualified measured runtime."""

import argparse
from collections import Counter
import csv
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys


PROTOCOL_SHA256 = "632366385a3838075b8e3e947545eea0777488200c3b522b004d8e3aba5812f9"


def sha(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def decode(raw):
    def unique(pairs):
        result = {}
        for key,value in pairs:
            require(key not in result, f"duplicate JSON member: {key}")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def read(path):
    return decode(Path(path).read_bytes())


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
        raise ValueError("duration must be finite and nonnegative")
    return value


def stats(values):
    values = sorted(number(value) for value in values)
    return dict(n=len(values), min=values[0] if values else None,
                median=statistics.median(values) if values else None,
                p95=values[math.ceil(.95 * len(values)) - 1] if values else None,
                max=values[-1] if values else None)


def statistics_report(data):
    individual = stats(data["individual"])
    batches = data["batches"]
    for batch in batches:
        if type(batch["operations"]) is not int or batch["operations"] <= 0:
            raise ValueError("positive integer batch operation count required")
        number(batch["elapsedMs"])
    return dict(individual=individual,
                batchTotal=stats([b["elapsedMs"] for b in batches]),
                batchAmortized=stats([b["elapsedMs"] / b["operations"] for b in batches]),
                batchOperations=sum(b["operations"] for b in batches),
                batchMeaning="Fixed-batch amortized throughput, not individual latency")


def comparison_report(data):
    trials = data["trials"]
    require(all(type(t["replica"]) is int for t in trials), "integer runtime replica required")
    if len(trials) != 3 or {t["replica"] for t in trials} != {0, 1, 2}:
        raise ValueError("exactly three unique runtime replicas 0,1,2 required")
    observations = []
    for trial in sorted(trials, key=lambda t: t["replica"]):
        if len(trial["controlSamples"]) != 8 or len(trial["candidateSamples"]) != 8:
            raise ValueError("eight individual samples per trial required")
        control = stats(trial["controlSamples"])
        candidate = stats(trial["candidateSamples"])
        c, k = control["median"], candidate["median"]
        cp, kp = number(trial["controlPrepMs"]), number(trial["candidatePrepMs"])
        cs, ks = number(trial.get("controlStartupMs", 0)), number(trial.get("candidateStartupMs", 0))
        saving, extra = c - k, kp - cp
        timer_unresolved = control["min"] == 0 or candidate["min"] == 0 or abs(saving) <= 1e-9
        resolved_positive = not timer_unresolved and saving > 0
        break_even = max(0, extra) / saving if resolved_positive else None
        relative = saving / c if c > 0 else None
        observations.append(dict(replica=trial["replica"], control=control, candidate=candidate,
                                 controlPrepMs=cp, candidatePrepMs=kp, incrementalPrepMs=extra,
                                 controlStartupMs=cs, candidateStartupMs=ks,
                                 savingMs=saving, relativeSaving=relative,
                                 timerUnresolved=timer_unresolved,
                                 additionalPrepBreakEvenQueries=break_even,
                                 preparationMeaning="no additional prep to amortize" if extra <= 0 else "incremental preparation",
                                 arithmeticScreen=bool(resolved_positive and relative >= .20 and break_even <= 1000),
                                 session1000Ms=dict(control=cs + cp + 1000*c, candidate=ks + kp + 1000*k)))
    cr = [min(t["control"]["median"] for t in observations), max(t["control"]["median"] for t in observations)]
    kr = [min(t["candidate"]["median"] for t in observations), max(t["candidate"]["median"] for t in observations)]
    if any(t["timerUnresolved"] for t in observations):
        status = "unresolved-timer"
    elif all(t["savingMs"] < 0 for t in observations):
        status = "regression-observed"
    elif not all(t["savingMs"] > 0 for t in observations) or kr[1] >= cr[0]:
        status = "unresolved-variation"
    elif any(t["candidate"]["max"] >= t["control"]["min"] for t in observations):
        status = "unresolved-sample-variation"
    elif all(t["arithmeticScreen"] for t in observations):
        status = "expansion-signal-only"
    else:
        status = "below-expansion-heuristic"
    resolved = status in ["expansion-signal-only", "below-expansion-heuristic"]
    if not resolved:
        for observation in observations:
            observation["additionalPrepBreakEvenQueries"] = None
            observation["arithmeticScreen"] = False
    return dict(trials=observations, status=status, controlTrialMedianRangeMs=cr, candidateTrialMedianRangeMs=kr,
                savingRangeMs=[min(t["savingMs"] for t in observations), max(t["savingMs"] for t in observations)],
                relativeSavingRange=[min(t["relativeSaving"] for t in observations), max(t["relativeSaving"] for t in observations)] if all(t["relativeSaving"] is not None for t in observations) else None,
                resolvedBreakEvenRangeQueries=[min(t["additionalPrepBreakEvenQueries"] for t in observations), max(t["additionalPrepBreakEvenQueries"] for t in observations)] if resolved else None,
                heuristic="Unrounded >=20% completed-consumer savings AND <=1000 incremental-preparation queries in all three matched trials. Not production/language/backend acceptance.",
                uncertainty="Conservative report guard: zero samples or <=1e-9ms differences unresolved; mixed signs or overlapping trial-median ranges unresolved variation; overlapping within-trial individual ranges unresolved sample variation. Ranges are descriptive, not significance or confidence intervals. Arithmetic observations remain visible, not a precise amortization forecast.",
                sessionMeaning="Startup + preparation + 1000*individual median: derived estimate, not a measured session or input-to-frame latency; historical revision3 browser launchAndPageMs includes reading and SHA-256 hashing the browser executable (scripts/qualification/browser.mjs:87), so derived browser estimates include that fixed instrumentation cost")


def startup(runtime):
    identity = runtime["identity"]
    if identity["engine"] == "node":
        return dict(importMs=number(identity["importMs"]), moduleMs=number(identity["moduleMs"]))
    outer = runtime["result"]
    return dict(launchAndPageMs=number(identity["launchAndPageMs"]), importMs=number(outer["importMs"]),
                fetchAndCompileMs=number(outer["fetchAndCompileMs"]))


def summarize_cell(cell, spec, expected):
    sampling, task = spec["sampling"], cell["task"]
    require(len(cell["individual"]) == sampling["individual"], "individual sample count")
    require(len(cell["batches"]) == sampling["batches"], "batch count")
    require(len(cell["diagnostics"]) == sampling["diagnostic"], "diagnostic count")
    require(len(cell["repeatedExistingSelection"]) == (0 if spec["candidate"]["representation"] == "direct" else sampling["repeated"]), "repeated count")
    for i, sample in enumerate(cell["individual"]):
        require(sample["request"] == i % sampling["requests"], "individual request index")
        require(sample["checksum"] == expected[sample["request"]]["checksums"][task], "individual checksum")
        require(sample["outputBytes"] == (expected[sample["request"]]["coordinateOutputBytes"] if task == "coordinates" else 0), "output byte count")
        number(sample["disposalMs"])
    for i, sample in enumerate(cell["diagnostics"]):
        require(sample["request"] == i % sampling["requests"], "diagnostic request index")
        require(sample["checksum"] == expected[sample["request"]]["checksums"][task], "diagnostic checksum")
        for key, value in sample.items():
            if key.endswith("Ms"):
                number(value)
    for sample in cell["repeatedExistingSelection"]:
        require(sample["checksum"] == expected[0]["checksums"][task], "existing-selection checksum")
        number(sample["consumerMs"])
    for batch in cell["batches"]:
        require(batch["operations"] == sampling["batchSizes"][cell["kind"]], "fixed batch operations")
        require(batch["checksums"] == [expected[i % sampling["requests"]]["checksums"][task] for i in range(batch["operations"])], "batch checksums")
        require(batch["perOperationMs"] == number(batch["elapsedMs"]) / batch["operations"], "batch amortization")
        number(batch["disposalMs"])
    result = statistics_report(dict(individual=[s["queryPlusConsumerMs"] for s in cell["individual"]], batches=cell["batches"]))
    require(result["individual"] == cell["individualStats"], "raw individual statistics changed")
    require(result["batchAmortized"] == cell["batchAmortizedStats"], "raw batch statistics changed")
    result.update(individualDisposal=stats([s["disposalMs"] for s in cell["individual"]]),
                  batchDisposal=stats([s["disposalMs"] for s in cell["batches"]]),
                  repeatedExistingConsumer=stats([s["consumerMs"] for s in cell["repeatedExistingSelection"]]),
                  diagnosticPhases={key: stats([s[key] for s in cell["diagnostics"]]) for key in cell["diagnostics"][0] if key.endswith("Ms")},
                  individualSamplesMs=[s["queryPlusConsumerMs"] for s in cell["individual"]],
                  expectedCounts=[e["count"] for e in expected],
                  expectedChecksums=[e["checksums"][task] for e in expected])
    return result


def verify_memory(result, spec, protocol):
    compact, direct = spec["candidate"]["representation"] == "compact", spec["candidate"]["representation"] == "direct"
    expected = next(w for w in protocol["workloads"] if w["size"] == spec["size"])["kinds"][2]["expected"][0]
    counts = expected["count"]
    q, s, p = (counts[k] for k in ["queryFeatures", "subjectFeatures", "anchorPairs"])
    columns = result["featureCount"] * 16 + result["pairCount"] * 8 if spec["candidate"]["options"]["numericSource"] == "columns" else 0
    require(result["preparation"]["consumerColumnBytes"] == columns and result["preparation"]["consumerColumnReusedBytes"] == 0, "memory preparation column payload")
    require(result["order"] == spec["order"] and result["several"] == spec["several"] == 4, "memory scenario mismatch")
    require(result["checksum"] == expected["checksums"]["count" if direct else "coordinates"], "memory completed checksum")
    require(result["rawWrittenBytes"] == (16 * (q+s) + 8*p if compact else 0), "memory raw write accounting")
    require(result["geometryWrittenBytes"] == (0 if direct else 32*(q+s+p)), "memory geometry accounting")
    stages = ["zero-results", "one-before-consumer", "one-after-consumer-one-output", "several-after-consumer-one-output"]
    stages += (["prepared-disposed-results-live", "selections-disposed-row-results-still-live"] if spec["order"] == "prepared-first" else ["selections-disposed-prepared-live", "results-released-prepared-live"])
    stages += ["all-handles-released-output-live", "all-references-released"]
    require([p["stage"] for p in result["points"]] == stages, "memory point coverage/order")
    for index, point in enumerate(result["points"]):
        prepared = index < (4 if spec["order"] == "prepared-first" else 6)
        live = [0, 1, 1, 4, 4 if spec["order"] == "prepared-first" or not compact else 0,
                (0 if compact else 4) if spec["order"] == "prepared-first" else 0, 0, 0][index]
        result_refs = [0, 1, 1, 4, 4, 4 if spec["order"] == "prepared-first" else 0, 0, 0][index]
        output_live = index in range(2,7)
        pinned = prepared or (compact and live > 0)
        expectations = dict(inputLive=False, oracleLive=False, preparedLive=prepared, resultReferences=result_refs,
                            liveSelectionsOrResults=live, outputLive=output_live, receiptLive=output_live, countSummaryLive=index in range(1,7),
                            canonicalSnapshotPinned=pinned, canonicalRowsRetained=result["featureCount"] + result["pairCount"] if pinned else None,
                            retainedCanonicalSelectedReferences=live*(q+s+p) if not compact and not direct and index > 0 else 0,
                            consumerColumnBytes=columns if pinned else 0, consumerColumnReusedBytes=0,
                            ordinalPayloadBytes=live*4*(3+q+s+p) if compact and index > 0 else 0,
                            mapEntries=live*(q+s) if compact and output_live and p else 0,
                             mapKeyKind="numeric ordinal" if columns else "scoped exact string",
                             outputCapacityBytes=32*(q+s+p) if output_live else 0,
                             scratchCapacityBytes=spec["coordinateBatchCapacity"]*40 if output_live else 0,
                             livenessReadback=result_refs+(q*4 if output_live else 0))
        for key, value in expectations.items():
            require(point[key] == value, f"memory {point['stage']} {key} mismatch")
        require((point["kernelBytes"] is not None) == prepared, "memory kernel lifetime")
        if point["kernelBytes"] is not None:
            number(point["kernelBytes"])
        for value in point["memory"].values():
            if value is not None:
                number(value)
        if spec["engine"] == "firefox":
            require(all(v is None for v in point["memory"].values()), "unsupported Firefox metric must be null")


def verify_gather(result, spec):
    require(len(result["cells"]) == 4 and {(c["source"],c["access"]) for c in result["cells"]} == {(s,a) for s in ["rows","columns"] for a in ["sequential","indexed"]}, "gather source/access coverage")
    require(result["diagnosticColumnBytes"] == result["features"]*32 + result["pairs"]*16, "secondary duplicated columns")
    require(result["diagnosticAddressBytes"] == (result["features"]+result["pairs"])*4, "secondary address bytes")
    require(result["outputBytes"] == result["features"]*16 + result["pairs"]*8, "secondary output bytes")
    number(result["diagnosticColumnBuildMs"])
    for cell in result["cells"]:
        require(len(cell["individual"]) == spec["sampling"]["individual"] and len(cell["batches"]) == spec["sampling"]["batches"], "gather sample count")
        require(all(s["sum"] == result["expectedSum"] for s in cell["individual"]), "gather sum mismatch")
        for batch in cell["batches"]:
            require(batch["operations"] == 8 and batch["sum"] == result["expectedSum"]*8, "gather fixed batch sum/operations")
            require(batch["perOperationMs"] == number(batch["elapsedMs"])/8, "gather batch amortization")
        calculated = statistics_report(dict(individual=[s["elapsedMs"] for s in cell["individual"]], batches=cell["batches"]))
        require(calculated["individual"] == cell["stats"], "gather raw statistics")
        cell.update(batchAmortizedStats=calculated["batchAmortized"], batchTotalStats=calculated["batchTotal"])


def matrix_report(data):
    protocol_path, final = Path(data["protocol"]).resolve(), Path(data["finalDirectory"]).resolve()
    protocol, digest = read(protocol_path), sha(protocol_path)
    require(Path(str(protocol_path) + ".sha256").read_text().strip() == digest, "protocol sidecar mismatch")
    synthetic = data.get("syntheticFixture") is True
    if not synthetic:
        require(digest == PROTOCOL_SHA256, "accepted revision3 protocol required")
    require(protocol["status"] == "frozen" and protocol["revision"] == 3, "frozen revision3 required")
    items = {item["id"]: item for item in protocol["schedule"]}
    require(len(items) == len(protocol["schedule"]), "duplicate schedule identity")
    require(not (final / "runner.lock").exists(), "matrix is still owned by a runner")
    require(read(final / "identity.json") == dict(protocolHash=digest, protocolId=protocol["id"], artifactHash=protocol["tarballSha256"], label="SO09 final matrix", pilotLimit=None), "final identity mismatch")
    # Only verified unique completions may be used. Partial attempts remain visible.
    attempts, accepted_paths = {}, []
    import re
    for path in final.iterdir():
        require(not path.is_symlink(), "result symlink refused")
        if path.name == "identity.json":
            continue
        if re.fullmatch(r"accepted-[0-9]+\.json", path.name):
            require(path.is_file(), "accepted metadata is not a file")
            accepted_paths.append(path)
            continue
        match = re.fullmatch(r"(.+)\.attempt-([1-9][0-9]*)", path.name)
        name, index = (match[1], int(match[2])) if match else (path.name, 0)
        require(name in items and path.is_dir(), "unknown result attempt")
        attempts.setdefault(name, []).append((index, path))
    require(set(attempts) == set(items), "missing scheduled runtime")
    require(bool(accepted_paths), "no completed final acceptance receipt")
    for path in accepted_paths:
        accepted = read(path)
        require(accepted["protocolHash"] == digest and accepted["finalMatrixComplete"] is True and accepted["label"] == "SO09 final matrix", "accepted identity mismatch")
        require(accepted["completed"] == list(items) and accepted["count"] == len(items), "accepted coverage mismatch")
    primary, runtimes, memory, gathers, partials = [], [], [], [], []
    input_files = [dict(path=str(protocol_path), sha256=digest), dict(path=str(final / "identity.json"), sha256=sha(final / "identity.json"))]
    identities, pages = set(), set()
    for item in protocol["schedule"]:
        group = attempts[item["id"]]
        for _, path in group:
            require(not (path / "completed.json").is_symlink(), "symlink completion record")
        completions = [path for _, path in group if (path / "completed.json").is_file()]
        require(len(completions) == 1, "missing or duplicate completed attempt")
        directory, spec = completions[0], item["spec"]
        partials.extend(str(path) for _, path in group if path != directory)
        completion = read(directory / "completed.json")
        require(completion["protocolHash"] == digest and completion["item"] == item, "completion identity mismatch")
        require([f["path"] for f in completion["files"]] == ["spec.json", "result.json", "command.json", "stdout.txt", "stderr.txt"], "completion file set")
        for entry in completion["files"]:
            path = directory / entry["path"]
            require(path.is_file() and not path.is_symlink() and sha(path) == entry["sha256"], "completion file hash mismatch")
            input_files.append(dict(path=str(path), sha256=entry["sha256"]))
        input_files.append(dict(path=str(directory / "completed.json"), sha256=sha(directory / "completed.json")))
        raw, command = read(directory / "result.json"), read(directory / "command.json")
        require(raw["spec"] == spec and read(directory / "spec.json") == spec and raw["specSha256"] == sha(directory / "spec.json"), "raw spec mismatch")
        require(command["status"] == 0 and command["signal"] is None and command["protocolHash"] == digest and command["item"] == item, "failed runtime command")
        runtime = raw["runtime"]
        identity = runtime["identity"]
        require(identity["engine"] == spec["engine"] and identity["executableSha256"] == protocol["executables"][spec["engine"]]["sha256"], "runtime executable mismatch")
        if spec["engine"] == "node":
            require(identity["version"] == protocol["versions"]["node"], "Node version mismatch")
        else:
            require(identity["browserVersion"] == protocol["browserQualification"][spec["engine"]]["browserVersion"], "browser version mismatch")
            require(not runtime["errors"] and not runtime["failures"], "browser errors")
        key = (spec["engine"], identity.get("pid", identity.get("browserPid")))
        require(key not in identities, "reused process identity")
        identities.add(key)
        if "pageId" in identity:
            require(identity["pageId"] not in pages, "reused page identity")
            pages.add(identity["pageId"])
        result = runtime["result"].get("result", runtime["result"])
        require(result["candidate"] == spec["candidate"] and result["size"] == spec["size"], "candidate/size mismatch")
        base = dict(id=item["id"], source=str(directory / "result.json"), engine=spec["engine"], backend=spec["backend"], size=spec["size"],
                    candidate=spec["candidate"]["id"], replica=spec.get("replica"), mode=spec["mode"], identity=identity,
                    startedAt=command["startedAt"], endedAt=command["endedAt"], commandElapsedMs=command["elapsedMs"])
        runtimes.append(base)
        if spec["mode"] == "trial":
            workload = next(w for w in protocol["workloads"] if w["size"] == spec["size"])
            require(result["workloadIdentity"] == {k: workload[k] for k in ["fixtureSha256", "requestsSha256"]}, "workload identity mismatch")
            require([r["kind"] for r in result["references"]] == ["sparse", "medium", "broad"], "reference kind coverage")
            for reference, frozen in zip(result["references"], workload["kinds"]):
                require(len(reference["outputs"]) == spec["sampling"]["requests"], "reference request count")
                for ref, expected in zip(reference["outputs"], frozen["expected"]):
                    require(ref["count"] == expected["count"] and ref["coordinateBytes"] == expected["coordinateOutputBytes"], "reference counts/bytes mismatch")
                    require(ref["checksums"] == {t: expected["checksums"][t] for t in spec["candidate"]["tasks"]}, "reference checksum mismatch")
            pairs = [(k, t) for k in ["sparse", "medium", "broad"] for t in spec["candidate"]["tasks"]]
            require([(c["kind"], c["task"]) for c in result["cells"]] == pairs, "primary task applicability/order")
            for cell in result["cells"]:
                expected = next(k["expected"] for k in workload["kinds"] if k["kind"] == cell["kind"])
                primary.append(dict(runtimeId=item["id"], source=base["source"], engine=spec["engine"], backend=spec["backend"], size=spec["size"],
                                    replica=spec["replica"], candidate=spec["candidate"]["id"], kind=cell["kind"], task=cell["task"],
                                    preparationWallMs=number(result["preparationWallMs"]), **summarize_cell(cell, spec, expected)))
            base.update(preparationWallMs=number(result["preparationWallMs"]), preparation=result["preparation"], startup=startup(runtime),
                        allocations=result["allocations"], references=result["references"], preparedDisposalMs=number(result["preparedDisposalMs"]),
                        fixtureGenerationMs=number(result["fixtureGenerationMs"]), sink=result["sink"])
        elif spec["mode"] == "memory":
            verify_memory(result, spec, protocol)
            memory.append(dict(runtimeId=item["id"], source=base["source"], engine=spec["engine"], backend=spec["backend"], **result))
        elif spec["mode"] == "gather":
            verify_gather(result, spec)
            gathers.append(dict(runtimeId=item["id"], source=base["source"], engine=spec["engine"], backend=spec["backend"], replica=spec["replica"], **result))
        else:
            raise ValueError("unknown runtime scenario")
    # Completion order follows the frozen schedule; resumed partial intervals stay separate.
    for previous, following in zip(runtimes, runtimes[1:]):
        require(previous["endedAt"] <= following["startedAt"], "runtime command overlap or schedule mismatch")
    coverage = dict(runtimes=len(runtimes), byMode=dict(Counter(r["mode"] for r in runtimes)),
                    independentRuntimeIdentities=len(identities), independentPages=len(pages),
                    primaryTaskTrialCells=len(primary), primaryIndividualSamples=sum(c["individual"]["n"] for c in primary),
                    primaryFixedBatches=sum(c["batchTotal"]["n"] for c in primary), primaryBatchOperations=sum(c["batchOperations"] for c in primary),
                    primaryDiagnostics=sum(next(i["n"] for i in c["diagnosticPhases"].values()) for c in primary),
                    existingSelectionReads=sum(c["repeatedExistingConsumer"]["n"] for c in primary), memoryPoints=sum(len(m["points"]) for m in memory),
                    secondaryGatherIndividualSamples=sum(len(c["individual"]) for g in gathers for c in g["cells"]),
                    secondaryGatherBatches=sum(len(c["batches"]) for g in gathers for c in g["cells"]),
                    secondaryGatherBatchOperations=sum(b["operations"] for g in gathers for c in g["cells"] for b in c["batches"]),
                    partialAttempts=partials)
    return dict(protocolPath=str(protocol_path), protocolSha256=digest, artifactDirectory=protocol["artifactDirectory"], artifactSha256=protocol["tarballSha256"],
                coverage=coverage, runtimes=runtimes, primary=primary, memory=memory, secondaryGather=gathers, inputFiles=input_files,
                syntheticFixture=synthetic, scope="Synthetic CLI integrity fixtures only; not measured evidence" if synthetic else "Report readback of actual frozen SO09 raw files; not independent parent audit or final acceptance")


def table_report(data):
    summary_path, out = Path(data["summary"]).resolve(), Path(data["outputDirectory"]).resolve()
    require(not out.exists(), "exclusive table directory already exists")
    summary = read(summary_path)
    primary, runtimes = summary["primary"], summary["runtimes"]
    groups = {}
    for cell in primary:
        key = tuple(cell[k] for k in ["engine", "backend", "size", "kind", "task", "candidate"])
        groups.setdefault(key, []).append(cell)
    for cells in groups.values():
        require(len(cells) == 3 and {c["replica"] for c in cells} == {0,1,2}, "three trial rows per applicable cell required")
        cells.sort(key=lambda c:c["replica"])
    runtime_by_id = {r["id"]:r for r in runtimes}

    def compare(control_cells, candidate_cells):
        return comparison_report(dict(trials=[dict(replica=c["replica"], controlSamples=c["individualSamplesMs"], candidateSamples=k["individualSamplesMs"],
                                                  controlPrepMs=c["preparationWallMs"], candidatePrepMs=k["preparationWallMs"],
                                                  controlStartupMs=sum(runtime_by_id[c["runtimeId"]]["startup"].values()),
                                                  candidateStartupMs=sum(runtime_by_id[k["runtimeId"]]["startup"].values())) for c,k in zip(control_cells,candidate_cells)]))

    attribution = [
        ("row-control", "row-result", "isolated result-array builder"),
        ("row-control", "row-snapshot", "isolated snapshot-array builder"),
        ("row-control", "row-reuse", "matched reusable coordinate interface, not allocation-only"),
        ("row-control", "compact-row", "compact selection plus completed demanded task"),
        ("row-control", "compact-columns", "compact plus numeric columns, not isolated column attribution"),
        ("row-reuse", "compact-row", "matched reusable outputs, row versus compact"),
        ("compact-row", "compact-columns", "isolated numeric source plus declared map key difference"),
        ("row-control", "direct-count", "direct versus eager count"),
        ("compact-row", "direct-count", "direct versus compact count"),
        ("row-control", "row-dense-indexed", "combined snapshot and result builders"),
        ("row-result", "row-dense-indexed", "snapshot addition conditional on indexed result"),
        ("row-snapshot", "row-dense-indexed", "result addition conditional on dense snapshot"),
        ("compact-columns", "compact-dense-indexed-columns", "combined dense/indexed addition, not isolated column attribution"),
        ("row-control", "compact-dense-indexed-columns", "combined compact/dense/indexed/columns, not single-axis attribution"),
    ]
    comparisons = []
    axes = sorted({key[:5] for key in groups})
    for axis in axes:
        for control, candidate, meaning in attribution:
            if axis+(control,) not in groups or axis+(candidate,) not in groups:
                continue
            if control == "row-reuse" and candidate == "compact-row" and axis[4] != "coordinates":
                continue
            comparisons.append(dict(engine=axis[0], backend=axis[1], size=axis[2], kind=axis[3], task=axis[4],
                                    control=control, candidate=candidate, attribution=meaning,
                                    controlRuntimeIds=[c["runtimeId"] for c in groups[axis+(control,)]], candidateRuntimeIds=[c["runtimeId"] for c in groups[axis+(candidate,)]],
                                    **compare(groups[axis+(control,)],groups[axis+(candidate,)])))
    backends = []
    for key,cells in groups.items():
        engine,backend,size,kind,task,candidate = key
        other=(engine,"rust-wasm",size,kind,task,candidate)
        if backend == "typescript" and other in groups:
            backends.append(dict(engine=engine,size=size,kind=kind,task=task,candidate=candidate,
                                 controlBackend="typescript", candidateBackend="rust-wasm", **compare(cells,groups[other])))
    recommendations=[]
    for axis in axes:
        matching = [c for c in comparisons if tuple(c[k] for k in ["engine","backend","size","kind","task"]) == axis and c["control"] == "row-control"]
        signals = [c["candidate"] for c in matching if c["status"] == "expansion-signal-only"]
        unresolved = [c["candidate"] for c in matching if c["status"].startswith("unresolved")]
        regressions = [c["candidate"] for c in matching if c["status"] == "regression-observed"]
        below = [c["candidate"] for c in matching if c["status"] == "below-expansion-heuristic"]
        action = ("Retain the compatible row path; separately scoped representative-workload validation may examine " + ", ".join(signals) + ".") if signals else "Retain the compatible row path; no resolved expansion signal in this workload."
        recommendations.append(dict(engine=axis[0],backend=axis[1],size=axis[2],kind=axis[3],task=axis[4],
                                    expansionCandidates=signals, inconclusiveCandidates=unresolved, observedRegressions=regressions,
                                    belowHeuristicCandidates=below, action=action,
                                    minimumNextAction="Specify intended consumer, dataset/lifetime and preparation/query budget before a bounded follow-up; no automatic default, language or backend change."))
    trial_rows=[]
    for c in primary:
        trial_rows.append({**{k:c[k] for k in ["engine","backend","size","kind","task","candidate","replica","runtimeId","source"]},
                           "preparation_wall_ms":c["preparationWallMs"],
                           **{f"individual_{k}_ms":v for k,v in c["individual"].items() if k != "n"}, "individual_n":c["individual"]["n"],
                           **{f"batch_amortized_{k}_ms":v for k,v in c["batchAmortized"].items() if k != "n"},
                           "batch_n":c["batchTotal"]["n"],"batch_operations":c["batchOperations"],
                           "existing_consumer_median_ms":c["repeatedExistingConsumer"]["median"],
                           "individual_samples_ms":json.dumps(c["individualSamplesMs"]),
                           "diagnostic_phases":json.dumps(c["diagnosticPhases"],separators=(",",":"))})
    aggregate_rows=[]
    for key,cells in groups.items():
        aggregate_rows.append(dict(zip(["engine","backend","size","kind","task","candidate"],key)) | dict(
            trial_medians_ms=[c["individual"]["median"] for c in cells],
            median_of_trial_medians_ms=statistics.median(c["individual"]["median"] for c in cells),
            trial_median_min_ms=min(c["individual"]["median"] for c in cells),trial_median_max_ms=max(c["individual"]["median"] for c in cells),
            trial_individual_p95_ms=[c["individual"]["p95"] for c in cells],
            trial_observed_min_ms=[c["individual"]["min"] for c in cells],trial_observed_max_ms=[c["individual"]["max"] for c in cells],
            trial_batch_amortized_medians_ms=[c["batchAmortized"]["median"] for c in cells],
            trial_batch_amortized_p95_ms=[c["batchAmortized"]["p95"] for c in cells],
            trial_preparation_ms=[c["preparationWallMs"] for c in cells]))
    row_columns=[]
    for axis in sorted({key[:4] for key in groups}):
        if axis+("coordinates","compact-row") not in groups or axis+("coordinates","compact-columns") not in groups:
            continue
        matched = [c for c in comparisons if tuple(c[k] for k in ["engine","backend","size","kind"]) == axis and c["control"]=="compact-row" and c["candidate"]=="compact-columns"]
        for replica in range(3):
            row=groups[axis+("coordinates","compact-row")][replica]
            col=groups[axis+("coordinates","compact-columns")][replica]
            rr,cc=runtime_by_id[row["runtimeId"]],runtime_by_id[col["runtimeId"]]
            record=dict(engine=axis[0],backend=axis[1],size=axis[2],kind=axis[3],replica=replica,
                        rowPreparationMs=rr["preparationWallMs"],columnPreparationMs=cc["preparationWallMs"],
                        rowPreparationPhases=rr["preparation"],columnPreparationPhases=cc["preparation"],
                        addedColumnBytes=cc["preparation"]["consumerColumnBytes"],reusedColumnBytes=cc["preparation"]["consumerColumnReusedBytes"],
                        canonicalRows="retained in both",mapKeyDifference="scoped exact strings versus numeric ordinals", tasks={})
            for task in ["coordinates","inspect","count","full-rows"]:
                r=groups[axis+(task,"compact-row")][replica]
                c=groups[axis+(task,"compact-columns")][replica]
                match=next(m for m in matched if m["task"]==task)
                record["tasks"][task]=dict(row=r["individual"],columns=c["individual"],status=match["status"], arithmetic=match["trials"][replica])
            row_columns.append(record)
    out.mkdir(parents=True)
    def save(name,value):
        with (out/name).open("x") as stream:
            json.dump(value,stream,indent=2,allow_nan=False)
            stream.write("\n")
    def csv_save(name,rows):
        with (out/name).open("x",newline="") as stream:
            writer=csv.DictWriter(stream,fieldnames=list(rows[0]) if rows else ["empty"])
            writer.writeheader()
            for row in rows:
                writer.writerow({k:json.dumps(v,separators=(",",":")) if isinstance(v,(list,dict)) else v for k,v in row.items()})
    save("comparisons.json",comparisons)
    save("backend-comparisons.json",backends)
    save("recommendations.json",recommendations)
    save("aggregate.json",aggregate_rows)
    save("row-columns.json",row_columns)
    lines = ["# Every completed-consumer workload", "",
             "Synthetic CLI fixture only." if summary.get("syntheticFixture") else "Actual SO09 frozen-matrix report readback.",
             "", "Three independent runtimes per applicable cell; samples within a trial are not independent replicas.",
             "Statuses use unrounded JSON values; rounded display never changes the heuristic. No production/backend approval.",
             "", "| Engine | Backend | Features | Selectivity | Task | Expansion signal only | Inconclusive | Regression observed | Below heuristic | Minimum action |",
             "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for recommendation in recommendations:
        values = [recommendation[key] for key in ["engine", "backend", "size", "kind", "task"]]
        values += [", ".join(recommendation[key]) or "—" for key in ["expansionCandidates", "inconclusiveCandidates", "observedRegressions", "belowHeuristicCandidates"]]
        values += [recommendation["action"]]
        lines.append("| " + " | ".join(str(value).replace("|", "\\|") for value in values) + " |")
    with (out / "workloads.md").open("x") as stream:
        stream.write("\n".join(lines) + "\n")
    lines = ["# Matched compact rows versus numeric consumer columns", "",
             "Synthetic CLI fixture only." if summary.get("syntheticFixture") else "Actual SO09 per-trial readback; milliseconds.",
             "", "Columns add payload once; canonical rows retained in both. Reused kernel bytes = 0.",
             "Numeric ordinal versus scoped-string endpoint-map keys also differ. Display rounds only; JSON arithmetic is unrounded.",
             "Memory: memory.csv retains every 10k stage/order observation, null unavailable metrics and distinct payload/capacity accounting.",
             "No observed 100k/1m retention, exact map/heap/peak-size or reclamation claim.", "",
             "Each task cell gives row median → column median; preparation wall is not a phase sum.", "",
             "| Engine | Backend | Features | Selectivity | Replica | Preparation rows → columns | Coordinates | Inspect | Count | Full rows | Added columns bytes | Reused bytes |",
             "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for record in row_columns:
        values = [record[key] for key in ["engine", "backend", "size", "kind", "replica"]]
        values += [f'{record["rowPreparationMs"]:.6g} → {record["columnPreparationMs"]:.6g}']
        values += [f'{record["tasks"][task]["row"]["median"]:.6g} → {record["tasks"][task]["columns"]["median"]:.6g}'
                   for task in ["coordinates", "inspect", "count", "full-rows"]]
        values += [record["addedColumnBytes"], record["reusedColumnBytes"]]
        lines.append("| " + " | ".join(str(value) for value in values) + " |")
    with (out / "row-columns.md").open("x") as stream:
        stream.write("\n".join(lines) + "\n")
    setup_rows = [{**{key:r[key] for key in ["id", "source", "engine", "backend", "size", "candidate", "replica",
                                             "startup", "preparationWallMs", "preparation", "allocations",
                                             "fixtureGenerationMs", "preparedDisposalMs"]},
                   "referenceMsByKind":{reference["kind"]:reference["elapsedMs"] for reference in r["references"]}}
                  for r in runtimes if r["mode"] == "trial"]
    save("setup.json",setup_rows)
    csv_save("trials.csv",trial_rows)
    csv_save("aggregate.csv",aggregate_rows)
    memory_rows=[]
    for case in summary["memory"]:
        for point in case["points"]:
            memory_rows.append(dict(engine=case["engine"],backend=case["backend"],candidate=case["candidate"]["id"],order=case["order"],size=case["size"],
                                    **{k:v for k,v in point.items() if k!="memory"},**{f"observed_{k}":v for k,v in point["memory"].items()}))
    # Metrics differ by runtime; use the union with null rather than inventing zero.
    if memory_rows:
        names=list(dict.fromkeys(k for row in memory_rows for k in row))
        memory_rows=[{k:row.get(k) for k in names} for row in memory_rows]
    csv_save("memory.csv",memory_rows)
    lines = ["# Retention observations and explicit payloads", "",
             "Synthetic CLI fixture only." if summary.get("syntheticFixture") else "Actual SO09 frozen retention observations.",
             "", "Frozen retention: 10k only, zero/one/four results, both disposal orders; no 100k/1m observed retention.",
             "All values are bytes, map entries are counts. Null means unavailable, not zero. Kernel: TS estimate or committed Wasm capacity, not live JS heap.",
             "Columns shared once per snapshot; canonical rows retained. Point heap/RSS is not exact object size, peak memory or reclamation proof.",
             "Node requests GC twice per observation; browser requests are no-ops. Output/scratch roots intentionally retained even for direct counts.", "",
             "| Engine | Backend | Candidate | Order | Stage | Heap used | RSS | External | ArrayBuffer | Kernel | Columns | Ordinals | Map entries | Output capacity | Scratch capacity | Snapshot pinned |",
             "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for row in memory_rows:
        values = [row[key] for key in ["engine", "backend", "candidate", "order", "stage"]]
        values += [row.get("observed_" + key) for key in ["heapUsed", "rss", "external", "arrayBuffers"]]
        values += [row[key] for key in ["kernelBytes", "consumerColumnBytes", "ordinalPayloadBytes", "mapEntries",
                                       "outputCapacityBytes", "scratchCapacityBytes", "canonicalSnapshotPinned"]]
        lines.append("| " + " | ".join("null" if value is None else str(value) for value in values) + " |")
    with (out / "memory.md").open("x") as stream:
        stream.write("\n".join(lines) + "\n")
    return dict(summary=str(summary_path),summarySha256=sha(summary_path),outputDirectory=str(out),trialRows=len(trial_rows),aggregateRows=len(aggregate_rows),
                comparisonRows=len(comparisons),backendComparisonRows=len(backends),recommendationRows=len(recommendations),rowColumnTrialRows=len(row_columns),
                files=[dict(path=str(p),sha256=sha(p),bytes=p.stat().st_size) for p in sorted(out.iterdir())])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["stats", "compare", "matrix", "tables"])
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.exists():
        raise ValueError("exclusive output already exists")
    raw = args.input.read_bytes()
    result = {"stats": statistics_report, "compare": comparison_report, "matrix": matrix_report, "tables": table_report}[args.command](decode(raw))
    result["inputSha256"] = hashlib.sha256(raw).hexdigest()
    with args.out.open("x") as stream:
        json.dump(result, stream, indent=2, allow_nan=False)
        stream.write("\n")


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, KeyError, OSError, TypeError, ValueError) as error:
        print(f"Report refused: {error}", file=sys.stderr)
        sys.exit(1)
