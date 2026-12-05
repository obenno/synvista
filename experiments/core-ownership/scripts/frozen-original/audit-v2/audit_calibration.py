"""Touched-parent/thread/child calibration; its2s watchdog is NOT capacity policy."""
import argparse
from pathlib import Path
import audit_common as a


def audit(folder,verify_files=True):
    folder = Path(folder)
    source = a.source_receipt(a.load(folder/"source.json"),verify_files)
    receipt = a.load(folder/"receipt.json")
    expected = [(runtime,mode) for runtime in ["node","bun"] for mode in ["exit","timeout"]]
    a.need([(r["runtime"],r["mode"]) for r in receipt["runs"]] == expected, "calibration cell inventory")
    a.need(receipt["cgroup"]["delegatedPrivateCgroup"] is False, "private controller remains unqualified")
    rows = []
    for r in receipt["runs"]:
        a.need(r["knownTouchedBytes"] == dict(parent=32*1024**2,workerThread=32*1024**2,child=32*1024**2), "calibration touched sizes")
        resource = a.resources(r)
        lines = [a.json.loads(line) for line in r["stdout"].splitlines()]
        a.need(len(lines) == 2, "parent/child calibration witnesses")
        parent = next(line for line in lines if "parent" in line)
        child = next(line for line in lines if "child" in line)
        a.need(parent["workerThread"] is True and parent["touched"] == child["touched"] == 32*1024**2, "touched page witnesses")
        samples = r["resourceObservation"]["samples"]
        together = [s for s in samples if {parent["parent"],child["child"]}.issubset({p["pid"] for p in s["processes"]})]
        a.need(together, "observed child process discovery")
        a.need(any(p["threads"] > 1 for s in together for p in s["processes"] if p["pid"] == parent["parent"]), "worker thread not separate process")
        a.need(all(len(s["processes"]) == 2 for s in together), "no thread RSS duplication")
        a.need(resource["sampledCpuSeconds"]["totalSeconds"] > 0, "calibration sampled CPU")
        a.need(not r["phaseTiming"]["records"] and not r["phaseTiming"]["complete"], "calibration has no capacity phase protocol")
        if r["mode"] == "exit":
            a.need(r["status"] == 0 and r["signal"] is None and r["error"] is None, "calibration normal exit")
        else:
            a.need(r["error"] == dict(message="capacity timeout") and r["signal"] == "SIGKILL" and r["processWallSeconds"] >= 1.99, "calibration2s explicit watchdog")
        rows.append(dict(runtime=r["runtime"],mode=r["mode"],calibrationTimeoutMs=2000,
                         wallSeconds=r["processWallSeconds"],resources=resource))
    return dict(ok=True,auditGeneration=2,fullArtifactRehash=verify_files,source=source,runs=rows,receiptSha256=a.sha(folder/"receipt.json"),
                scope="2s touched-allocation calibration, not300s capacity qualification; process RSS includes threads; shared tree RSS not exact peak",
                cgroup=receipt["cgroup"],auditorHashes={p.name:a.sha(p) for p in [Path(__file__),Path(a.__file__)]})


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder")
    p.add_argument("output")
    args = p.parse_args()
    result = audit(args.folder)
    a.save_new(args.output,result)
    print(a.json.dumps(dict(ok=result["ok"],runs=len(result["runs"]),scope=result["scope"])))
