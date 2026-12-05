"""Generation-2 frozen campaign auditor. Read-only; emits a new audit file."""
import argparse
from pathlib import Path
from collections import Counter
import audit_common as a


def cell(r, spec):
    a.need(r["spec"] == spec and r["candidate"] in a.IDS, "capacity spec/candidate")
    candidate = r["candidate"]
    expected = [str(a.EXPERIMENT/"scripts/qualify-capacity.mjs"), "--worker", str(spec["features"]), spec["profile"], candidate, str(spec["seed"])]
    a.need(r["command"][1:] == (["--max-old-space-size=5120"] if spec["runtime"] == "node" else [])+expected, "capacity exact worker command")
    if "resourcePolicy" in r:
        a.need(r["resourcePolicy"] == a.POLICY, "capacity resource policy")
    resources = a.resources(r)
    if r["outcome"] == "skip":
        return dict(resources=resources, timing=None, failure="observed-admission-skip")
    timing = a.phases(r, a.CAPACITY_PHASES, candidate in a.IDS[-2:])
    if r["outcome"] == "fail":
        return dict(resources=resources, timing=timing, failure=a.failure_reason(r))
    a.need(r["outcome"] == "pass" and r["status"] == 0 and r["error"] is None and r["signal"] is None, "successful exit")
    a.need(r["observedPeakBytes"] <= a.POLICY["rssCeilingBytes"], "successful sampled RSS")
    # Close can follow the budget by a small pipe-drain tail. A 1s allowance is
    # reporting tolerance, not a longer configured watchdog.
    a.need(r["processWallSeconds"] <= 301, "successful process wall")
    a.need(all(s.get("availableBytes", a.POLICY["hostReserveBytes"]) >= a.POLICY["hostReserveBytes"] for s in r["resourceObservation"]["samples"]), "successful host reserve")
    o = r["output"]
    a.need(o == a.json.loads(r["stdout"]) and o["ok"] is True, "stdout output binding")
    a.need(all(o[k] == spec[k] for k in ["features", "profile", "seed"]) and o["candidate"] == candidate, "output input identity")
    expected_counts = a.counts(spec)
    a.need(o["counts"] == expected_counts, "full input inventory counts")
    a.integer(o["bytes"], "serialized input byte length", 1)
    v = o["verification"]
    for data, keys in [(o, ["sha256", "snapshotSha256", "requestsSha256", "fingerprint"]),
                       (v, ["originalInputSha256", "retainedSha256", "geometrySha256", "requestSha256"])]:
        for key in keys:
            a.digest(data[key], key)
    a.need(o["sha256"] == o["snapshotSha256"] == v["originalInputSha256"], "full snapshot identity binding")
    a.need(v["summaryCountsVerification"] == dict(summary=True, countRequests=120), "summary/count oracle evidence")
    summary = o["summary"]
    a.need(summary["datasetId"] == f'{spec["profile"]}-{spec["features"]}-{spec["seed"]}' and summary["revision"] == "r1", "summary revision")
    a.need(summary["counts"] == {k:expected_counts["anchorPairs" if k == "pairs" else k] for k in ["features", "pairs", "observations", "blocks", "memberships"]}, "summary counts")
    blocks = expected_counts["blocks"]
    a.need(summary["orientationCounts"] == {k:(blocks+2-i)//3 for i,k in enumerate(["forward", "reverse", "unknown"])}, "summary orientations")
    a.need(summary["coverageCounts"] == dict(complete=(blocks+1)//2, partial=blocks//2, unavailable=0), "summary coverage")
    a.need(len(o["selectivity"]) == 120, "count request inventory")
    for count in o["selectivity"]:
        for key in ["queryFeatures", "subjectFeatures", "pairs", "observations"]:
            a.integer(count[key], "count result "+key)
        a.need(count["queryFeatures"] <= spec["features"]//2 and count["subjectFeatures"] <= spec["features"]//2 and count["pairs"] <= expected_counts["anchorPairs"], "count bounds")
        a.need(count["observations"] == count["pairs"]*(4 if spec["profile"] == "evidence-heavy" else 2), "count observation multiplicity")
    g = v["geometryVerification"]
    ribbons = min(1000, blocks)
    a.need(g["fullDTO"] is True and g["scaleChecked"] is True and g["tracks"] == 2, "full geometry oracle")
    a.need(g["ribbons"] == o["layoutBlocks"] == ribbons and g["commands"] == ribbons*5, "full geometry command counts")
    a.need(g["exactLeaves"] == 14+ribbons*12 and g["pixelLeaves"] == 9+ribbons*20, "full geometry leaf counts")
    a.need(g["viewport"] == dict(width=1024, height=400) and g["maximumRowLength"] == spec["features"]*10+1000, "geometry viewport/scale")
    a.need(g["visibleBlockIds"] == [f"b{i}" for i in range(ribbons)], "geometry visible IDs")
    retained = v["retainedVerification"]
    a.need(retained == v["releasedVerification"] and retained["fullEquality"] is True and retained["deeplyFrozen"] is True, "retained full equality/freeze before and after")
    a.need(retained["datasetId"] == summary["datasetId"] and retained["revision"] == "r1", "retained revision")
    a.need(retained["counts"] == {k:o["selectivity"][3][k] for k in ["queryFeatures", "subjectFeatures", "pairs", "observations"]}, "retained versus requested counts")
    a.need(not r["residual"]["files"] and r["residual"]["bytes"] == 0, "successful artifact cleanup")
    usage = o["resourceUsage"]
    for k in ["userCPUTime", "systemCPUTime", "maxRSS"]:
        a.number(usage[k], "reported resource usage "+k)
    last_cpu = timing["lastPhaseCpuMicroseconds"]
    a.need(usage["userCPUTime"] >= last_cpu["user"] and usage["systemCPUTime"] >= last_cpu["system"], "final CPU versus checkpoints")
    resources["processCpuSeconds"] = dict(userSeconds=usage["userCPUTime"]/1e6,
                                         systemSeconds=usage["systemCPUTime"]/1e6,
                                         totalSeconds=(usage["userCPUTime"]+usage["systemCPUTime"])/1e6)
    resources["processCpuScope"] = "process.resourceUsage at final output, includes worker threads; distinct from sampled tree CPU"
    storage = None
    if candidate in a.IDS[-2:]:
        storage = a.storage(o["storeInventory"]["storage"], spec, "arrow" if candidate == "TS-arrow" else "parquet", temp=r.get("environment", {}).get("TMPDIR"))
    return dict(resources=resources, timing=timing, failure=None, storage=storage)


def expected_cases():
    cases = []
    for seed in [11,23,37,51,71]:
        for runtime in ["node", "bun"]:
            for n in [10000,100000,200000]:
                for profile in ["balanced", "evidence-heavy"]:
                    cases.append(dict(id=f"{len(cases)+1:02}-{runtime}-{n}-{profile}-seed{seed}",seed=seed,runtime=runtime,features=n,profile=profile))
    return cases


def audit(folder):
    folder = Path(folder)
    plan, freeze, suite = [a.load(folder/f"{name}.json") for name in ["plan", "freeze", "suite"]]
    expected = expected_cases()
    a.need(plan["cases"] == expected and plan["candidateOrder"] == a.IDS, "frozen matrix/order")
    a.need(plan["attemptsPerCell"] == 1 and plan["retries"] == 0 and plan["concurrentCandidates"] == 1, "single sequential attempts")
    a.need(plan["resourcePolicy"] == a.POLICY and plan["supervision"]["overallWatchdogMs"] >= 60*(5*300000+120000)+plan["supervision"]["buildWatchdogMs"], "resource/watchdog policy")
    a.need(plan["baseline"] == "bb13baaa8be0e026e46d87697c325bafca8f0d98", "baseline pin")
    a.need(plan["expectedHead"] == freeze["expectedHead"] == a.HEAD and freeze["exclusiveHost"] is False, "frozen source generation")
    a.need(freeze["planSha256"] == a.sha(folder/"plan.json") and freeze["trackedBeforeSha256"] == a.sha(folder/"tracked-before.json"), "freeze manifest hashes")
    tracked = a.load(folder/"tracked-before.json")
    a.need(tracked == a.load(folder/"tracked-after.json") == a.committed_blobs(), "before/after immutable source identities")
    a.need(freeze["buildHashes"] == a.load(folder/"build-after.json") and freeze["runtimeHashes"] == a.load(folder/"runtime-after.json"), "before/after executable artifact identities")
    source = dict(head=a.HEAD,status="",exclusiveHost=False,hashes=tracked,
                  build={k.removeprefix("dist/"):v for k,v in freeze["buildHashes"].items()},
                  runtimeHashes=freeze["runtimeHashes"],runtimes=freeze["runtimes"])
    source_check = a.source_receipt(source)
    a.need(a.load(folder/"build.json")["status"] == 0, "campaign build")
    a.need(suite["complete"] is True and suite["caseCount"] == 60 and suite["cellCount"] == 300 and len(suite["cases"]) == 60, "complete case/cell inventory")
    rows, identities, previous = [], {}, None
    for spec, case in zip(expected, suite["cases"], strict=True):
        a.need(case == a.load(folder/spec["id"]/"case.json") and case["spec"] == spec, "case aggregate binding")
        a.need([c["candidate"] for c in case["results"]] == a.IDS, "case candidate inventory")
        for item in case["results"]:
            path = folder/item["receipt"]
            a.need(item["receipt"] == f'{spec["id"]}/{item["candidate"]}.json' and a.sha(path) == item["sha256"], "individual receipt digest")
            r = a.load(path)
            a.need(r["candidate"] == item["candidate"] and r["outcome"] == item["outcome"], "suite outcome binding")
            a.need(r["command"][0] == freeze["runtimes"][spec["runtime"]]["execPath"], "runtime command binding")
            start, end = a.utc(r["utc"]), a.utc(r["endedUTC"])
            a.need(start <= end and (previous is None or previous <= start), "sequential process chronology")
            previous = end
            if r["processWallSeconds"] is not None:
                a.near((end-start).total_seconds(), r["processWallSeconds"], "process wall versus UTC", .2)
            for key in ["stdout", "stderr"]:
                a.need(path.with_suffix(f".{key}.log").read_text() == r[key], "separate output file binding")
            env = r["environment"]
            temp = folder/spec["id"]/(r["candidate"]+"-files")
            a.need(env["TMPDIR"] == env["CO_STORAGE_TEMP_ROOT"] == str(temp), "cell file root")
            a.need(env["TZ"] == "UTC" and env["LANG"] == env["LC_ALL"] == "C.UTF-8" and env["CO_PARQUET_EXTENSION"] == str(a.EXPERIMENT/".local/extensions/wasm_eh.wasm"), "cell environment")
            residual = r["residual"]
            actual = {str(p) for p in temp.rglob("*") if p.is_file()}
            a.need(actual == {f["path"] for f in residual["files"]}, "residual exact inventory")
            for f in residual["files"]:
                p = Path(f["path"])
                a.need(p.is_relative_to(temp) and not p.is_symlink() and a.sha(p) == f["sha256"] and p.stat().st_size == f["bytes"], "residual bytes/hash")
            a.need(sum(f["bytes"] for f in residual["files"]) == residual["bytes"], "residual byte arithmetic")
            details = cell(r, spec)
            if r["outcome"] == "pass":
                o = r["output"]
                identity = {k:o[k] for k in ["sha256", "bytes", "requestsSha256", "fingerprint", "counts", "summary", "selectivity"]}
                identity["verification"] = o["verification"]
                key = (spec["features"], spec["profile"], spec["seed"])
                a.need(identities.setdefault(key, identity) == identity, "cross-candidate/runtime full receipt identity")
            rows.append(dict(**spec,candidate=r["candidate"],outcome=r["outcome"],receipt=str(path),receiptSha256=a.sha(path),wallSeconds=r["processWallSeconds"],error=r["error"],**details))
    for n in [10000,100000,200000]:
        for profile in ["balanced", "evidence-heavy"]:
            hashes = [identities[(n,profile,s)]["sha256"] for s in [11,23,37,51,71] if (n,profile,s) in identities]
            a.need(len(hashes) == len(set(hashes)), "realized seed identities differ")
    return dict(ok=True,auditGeneration=2,measuredHead=a.HEAD,cases=60,cells=300,
                outcomes=dict(Counter(r["outcome"] for r in rows)),rows=rows,source=source_check,
                rssGuardScope="6GiB sampled root-process RSS including threads; sampled descendants reported separately, not rescored as the original guard",
                scope="recorded receipt acceptance, raw phase/resource arithmetic, complete inventories and identities; runtime oracles remain measured implementation evidence, not replayed here",
                limitations=["shared-host sampled memory, not exact retained/process-tree peaks", "successful storage bytes disposed; hashes bound as recorded, not post-run rehashed"],
                auditorHashes={p.name:a.sha(p) for p in [Path(__file__),Path(a.__file__)]})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder")
    parser.add_argument("output")
    args = parser.parse_args()
    result = audit(args.folder)
    a.save_new(args.output, result)
    print(a.json.dumps({k:result[k] for k in ["ok","auditGeneration","cases","cells","outcomes"]}))
