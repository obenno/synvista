"""Generation-2 ancillary auditor: balanced/seed11, not five-seed coverage."""
import argparse
from collections import Counter
from pathlib import Path
import audit_common as a

NAMES = ["Short", "Interactive100", "Reuse1000", "Revisions10", "Revisions10-retained"]
CHECKPOINTS = ["before-candidate-import", "modules-ready", "16MiB-touched-live", "touched-root-released", "caller-input-live", "prepared-input-live", "caller-input-root-released-expectation-retains-selected-original-rows", "one-selection-live", "four-selections-live", "full-result-live", "prepared-disposed-four-selections-pin", "all-handles-released-full-result-live", "all-roots-released-no-forced-gc"]


def cell(r, spec, probe=False):
    runtime, n, candidate = [spec[k] for k in ["runtime", "features", "candidate"]]
    script = "lifecycle-probe.mjs" if probe else "qualify-lifecycle.mjs"
    args = [runtime]+(["--max-old-space-size=5120"] if runtime == "node" else [])+[str(a.EXPERIMENT/"scripts"/script), "--worker", candidate, str(n)]
    if not probe:
        args.append(spec["name"])
    a.need(r["command"] == args, "lifecycle exact command/runtime/spec")
    a.need(({k:r[k] for k in ["runtime", "features", "candidate"]} if probe else r["spec"]) == spec, "lifecycle receipt spec")
    resource = a.resources(r)
    expected = [f"lifecycle-{i}" for i in range(100 if n == 200 else 1)] if probe else ["module-import", "input", "completed-session", "independent-replay"]
    timing = a.phases(r, expected)
    if r["outcome"] == "skip":
        a.need(not r["residualEntries"], "skip artifacts")
        return dict(resources=resource,timing=timing,failure="observed-admission-skip")
    if r["outcome"] == "fail":
        return dict(resources=resource,timing=timing,failure=a.failure_reason(r))
    a.need(r["outcome"] == "pass" and r["status"] == 0 and r["error"] is None and r["signal"] is None, "lifecycle success status")
    a.need(r["observedPeakBytes"] <= a.POLICY["rssCeilingBytes"] and r["processWallSeconds"] <= 301, "lifecycle success budgets")
    a.need(all(s.get("availableBytes", a.POLICY["hostReserveBytes"]) >= a.POLICY["hostReserveBytes"] for s in r["resourceObservation"]["samples"]), "lifecycle reserve")
    a.need(not r["residualEntries"], "lifecycle successful cleanup")
    o = r["output"]
    a.need(o == a.json.loads(r["stdout"]) and o["ok"] is True and o["id"] == candidate and o["features"] == n, "lifecycle output binding")
    a.need(o["exactPeakQualified"] is False, "lifecycle memory scope")
    if probe:
        a.need(o["cycles"] == len(expected) and o["independentEquality"] is True and o["retainedMemoryQualified"] is False, "probe cycles/equality")
        a.need([p["stage"] for p in o["checkpoints"]] == CHECKPOINTS, "full release checkpoints")
        previous, cpu = a.utc(r["utc"]), dict(user=0,system=0)
        for p in o["checkpoints"]:
            at = a.utc(p["utc"])
            a.need(previous <= at <= a.utc(r["endedUTC"]), "checkpoint time")
            previous = at
            for key in ["user", "system"]:
                a.need(p["cpu"][key] >= cpu[key], "checkpoint cumulative CPU")
            cpu = p["cpu"]
            for key in ["rss", "heapTotal", "heapUsed", "external", "arrayBuffers"]:
                a.number(p["memory"][key], "checkpoint memory "+key)
        coverage = "requests[3] nonempty full retained output, original-input equality and deep freeze after final handles; root release does not establish GC/reclamation"
    else:
        name = spec["name"]
        a.need(o["name"] == name, "session name")
        actions = {"Short":0,"Interactive100":100,"Reuse1000":1000,"Revisions10":200,"Revisions10-retained":200}[name]
        for key in ["run", "replay"]:
            v = o[key]
            a.need(v["name"] == name and v["actions"] == actions and v["completedOutputs"] == actions+3, "full session actions/outputs")
            a.need(v["revisions"] == (10 if name.startswith("Revisions10") else 1), "full session revisions")
            a.need(v["actionsByConsumer"] == ([100,100] if name.startswith("Revisions10") else [actions,0]), "consumer schedule")
            a.need(v["livePreparedAtEnd"] == v["liveSelectionsAtEnd"] == 0, "session released handles")
            a.need(v["maximumSinkEntries"] == 1 and v["sinkLiveAtTimerEnd"] is True and v["concurrency"] == 1, "bounded session sink/concurrency")
            a.need(v["timed"] is (key == "run") and v["startupIncluded"] is False and v["finalMeasurement"] is False, "session timing scope")
            enclosing = next(p for p in timing["completedPhases"] if p["name"] == ("completed-session" if key == "run" else "independent-replay"))
            a.need(0 <= v["elapsedMs"]/1000 <= enclosing["wallSeconds"]+.010, "session time within phase")
        replay = o["replay"]
        a.need(replay["independentOracle"] is True and replay["outputsVerified"] == actions+3 and replay["retainedVerified"] == (24 if name.endswith("retained") else 0), "independent completed replay")
        coverage = "generated persistent/retained selections use requests[0]: EMPTY outputs; pinning/release and revision correctness only. Nonempty previous-three retained content not qualified in this generation."
    return dict(resources=resource,timing=timing,failure=None,coverage=coverage)


def resources(r):
    """Standalone acceptance entry, including raw success phases; no vacuous pass."""
    result = a.resources(r)
    expected = ["module-import", "input", "completed-session", "independent-replay"]
    a.phases(r, expected)
    return result


def audit(root):
    root = Path(root)
    sessions, probes = root/"sessions-01", root/"probes-01"
    sources = {name:a.source_receipt(a.load(folder/"source.json")) for name,folder in [("sessions",sessions),("probes",probes)]}
    expected = [dict(runtime=runtime,features=n,candidate=candidate,name=name)
                for runtime in ["node","bun"] for n in [10000,100000,200000]
                for candidate in a.IDS for name in NAMES]
    plan, aggregate = a.load(sessions/"plan.json"), a.load(sessions/"results.json")
    a.need(plan["plan"] == expected and plan["profile"] == "balanced" and plan["seed"] == 11 and plan["resourcePolicy"] == a.POLICY, "lifecycle exact plan")
    a.need(aggregate["complete"] is True and len(aggregate["results"]) == 150, "full session matrix inventory")
    rows, previous = [], None
    for i,(spec,item) in enumerate(zip(expected,aggregate["results"],strict=True)):
        folder = f'{i+1:03}-{spec["runtime"]}-{spec["features"]}-{spec["candidate"]}-{spec["name"]}'
        a.need(item["spec"] == spec and item["path"] == folder+"/receipt.json", "session path/spec binding")
        path = sessions/item["path"]
        r = a.load(path)
        a.need(all(item[k] == r[k] for k in ["outcome","status","error"]), "session aggregate binding")
        a.need(r["environment"] == dict(TMPDIR=str(path.parent),CO_STORAGE_TEMP_ROOT=str(path.parent)), "session environment binding")
        start,end = a.utc(r["utc"]),a.utc(r["endedUTC"])
        a.need(start <= end and (previous is None or previous <= start), "session chronology")
        previous = end
        if r["processWallSeconds"] is not None:
            a.near((end-start).total_seconds(),r["processWallSeconds"],"session UTC/process wall",.2)
        actual = {p.name for p in path.parent.iterdir()}-{"receipt.json"}
        a.need(actual == set(r["residualEntries"]), "session residual exact inventory")
        rows.append(dict(**spec,profile="balanced",seed=11,outcome=r["outcome"],wallSeconds=r["processWallSeconds"],receipt=str(path),receiptSha256=a.sha(path),error=r["error"],**cell(r,spec)))
    expected_probes = [dict(runtime=runtime,features=n,candidate=candidate)
                       for runtime in ["node","bun"] for n in [200,10000,100000,200000] for candidate in a.IDS]
    recorded = a.load(probes/"results.json")
    a.need(len(recorded) == len(expected_probes), "full probe matrix inventory")
    probe_rows, previous = [], None
    for spec,item in zip(expected_probes,recorded,strict=True):
        a.need({k:item[k] for k in spec} == spec, "probe aggregate spec")
        path = probes/f'{spec["runtime"]}-{spec["features"]}-{spec["candidate"]}'/"receipt.json"
        r = a.load(path)
        a.need(all(item[k] == r[k] for k in ["outcome","status","error"]), "probe aggregate outcome binding")
        start,end = a.utc(r["utc"]),a.utc(r["endedUTC"])
        a.need(start <= end and (previous is None or previous <= start), "probe chronology")
        previous = end
        if r["processWallSeconds"] is not None:
            a.near((end-start).total_seconds(),r["processWallSeconds"],"probe UTC/process wall",.2)
        actual = {p.name for p in path.parent.iterdir()}-{"receipt.json"}
        a.need(actual == set(r["residualEntries"]), "probe residual exact inventory")
        probe_rows.append(dict(**spec,profile="balanced",seed=11,outcome=r["outcome"],wallSeconds=r["processWallSeconds"],receipt=str(path),receiptSha256=a.sha(path),error=r["error"],**cell(r,spec,True)))
    return dict(ok=True,auditGeneration=2,measuredHead=a.HEAD,scope="balanced/seed11 only; 150 unshortened sessions and 40 probes; no five-seed/all-profile claim",sources=sources,
                sessions=rows,probes=probe_rows,sessionOutcomes=dict(Counter(r["outcome"] for r in rows)),probeOutcomes=dict(Counter(r["outcome"] for r in probe_rows)),
                retainedHistoryStatus="partial: generated Revisions10-retained uses empty requests[0]; tiny broad replay and requests[3] probes demonstrate separate nonempty behavior",
                rssGuardScope="6GiB sampled root-process RSS including threads; descendants observed separately, not used to rescore original attempts",
                sourceSealLimit="source.json recorded before matrix; current available executed artifacts checked, no recorded after-manifest invented",
                auditorHashes={p.name:a.sha(p) for p in [Path(__file__),Path(a.__file__)]})


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root")
    p.add_argument("output")
    args = p.parse_args()
    result = audit(args.root)
    a.save_new(args.output,result)
    print(a.json.dumps({k:result[k] for k in ["ok","auditGeneration","sessionOutcomes","probeOutcomes"]}))
