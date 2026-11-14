"""Independent arithmetic/identity audit. No imports from JS measurement helpers."""
import hashlib
import json
import math
from pathlib import Path
import sys
from datetime import datetime
import subprocess

IDS = ["TS-reference", "TS-row-optimized", "TS-store-optimized", "TS-arrow", "TS-parquet-db"]
PHASES = ["input-generation", "request-generation", "input-serialization", "input-identity", "prepare", "independent-fingerprint", "summarize", "count-query-batch-120", "independent-summary-counts", "full-selection-0", "independent-oracle-0", "full-selection-1", "independent-oracle-1", "layout", "independent-geometry", "snapshot-export", "snapshot-serialization-hash-validation", "allocation-inventory", "harness-fanout-build", "pinned-selection", "dispose-prepared", "pinned-materialization", "independent-retained-before-release", "dispose-selection", "independent-retained-after-release", "verification-identities", "harness-fanout-quantiles"]
ORACLE = {"independent-fingerprint", "independent-summary-counts", "independent-oracle-0", "independent-oracle-1", "independent-geometry", "independent-retained-before-release", "independent-retained-after-release"}
OVERHEAD = {"input-generation", "request-generation", "input-serialization", "input-identity", "snapshot-serialization-hash-validation", "harness-fanout-build", "verification-identities", "harness-fanout-quantiles"}
def category(name):
    return "oracle" if name in ORACLE else "overhead" if name in OVERHEAD else "processing"
def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()
def near(a, b):
    assert math.isclose(a, b, rel_tol=1e-10, abs_tol=1e-8), (a, b)
def audit_cell(r, spec):
    assert r["spec"] == spec
    assert r["candidate"] in IDS
    assert r["command"][-5:] == ["--worker", str(spec["features"]), spec["profile"], r["candidate"], str(spec["seed"])]
    if spec["runtime"] == "node": assert "--max-old-space-size=5120" in r["command"]
    obs = r["resourceObservation"]
    assert obs["admission"]["requiredBytes"] == 9 * 1024**3
    assert not obs["exactPeakQualified"] and not obs["retainedMemoryQualified"]
    samples = obs["samples"]
    assert len(samples) == obs["sampleCount"]
    counters = {}
    peak = 0
    for s in samples:
        assert 0 <= s["startedSeconds"] <= s["completedSeconds"] <= r["processWallSeconds"] + .02
        assert len({p["pid"] for p in s["processes"]}) == len(s["processes"])
        peak = max(peak, sum(p["rssBytes"] for p in s["processes"]))
        for p in s["processes"]:
            key = (p["pid"], p["startTicks"])
            if key not in counters or p["userSeconds"] + p["systemSeconds"] >= counters[key]["userSeconds"] + counters[key]["systemSeconds"]:
                counters[key] = p
    assert peak == obs["sampledTreePeakBytes"]
    nonempty = [s for s in samples if s["processes"]]
    if nonempty:
        root = nonempty[0]["processes"][0]["pid"]
        assert r["observedPeakBytes"] == max((p["rssBytes"] for s in samples for p in s["processes"] if p["pid"] == root), default=0)
    for kind in ["userSeconds", "systemSeconds"]: near(obs["failureCpuLowerBound"][kind], sum(p[kind] for p in counters.values()))
    if len(samples) > 1: near(obs["maxGapSeconds"], max(b["startedSeconds"] - a["startedSeconds"] for a, b in zip(samples, samples[1:])))
    if samples:
        near(obs["initialGapSeconds"], samples[0]["startedSeconds"])
        near(obs["tailGapSeconds"], r["processWallSeconds"] - samples[-1]["startedSeconds"])
        near(obs["maxSampleDurationSeconds"], max(s["completedSeconds"]-s["startedSeconds"] for s in samples))
    if r["outcome"] == "skip":
        assert r["error"]["message"] == "host-memory-preflight" and r["status"] is None
        assert r["processWallSeconds"] is None and r["phaseTiming"] is None and not samples
        assert obs["admission"]["availableBytes"] < 9 * 1024**3
        return
    assert obs["admission"]["availableBytes"] >= 9 * 1024**3
    assert obs["sampleErrors"] == sum("error" in s for s in samples)
    assert obs["lastProcessCounters"] == list(counters.values())
    t = r["phaseTiming"]
    assert not t["errors"]
    # Reconstruct from the raw fd3 stream rather than trusting JS phase totals.
    reconstructed, active, end, clock, reception = [], None, None, -1, -1
    for i, record in enumerate(t["records"]):
        e = record["event"]
        assert clock <= e["atSeconds"] and end is None
        assert reception <= record["receivedProcessSeconds"] <= r["processWallSeconds"]
        clock, reception = e["atSeconds"], record["receivedProcessSeconds"]
        if i == 0:
            assert e == dict(type="worker-start", atSeconds=0)
        elif e["type"].startswith("file-"):
            assert active and e["parentPhase"] == active["name"]
        elif e["type"] == "phase-start":
            assert active is None
            assert e["name"] == PHASES[len(reconstructed)] and e["category"] == category(e["name"])
            assert e["atSeconds"] == e["startSeconds"]
            active = dict(name=e["name"], category=e["category"], startSeconds=e["atSeconds"])
        elif e["type"] == "phase-complete":
            assert active and active["name"] == e["name"]
            reconstructed.append(dict(**active, endSeconds=e["atSeconds"], wallSeconds=e["atSeconds"]-active["startSeconds"]))
            active = None
        elif e["type"] == "phase-error":
            assert active and active["name"] == e["name"]
        elif e["type"] == "worker-complete":
            assert active is None and len(reconstructed) == len(PHASES)
            end = e["atSeconds"]
        else:
            raise AssertionError("Unknown raw progress event")
    assert reconstructed == t["completedPhases"]
    previous = 0
    sums = {"processing":0, "oracle":0, "overhead":0}
    for p in t["completedPhases"]:
        assert p["startSeconds"] >= previous and p["endSeconds"] >= p["startSeconds"]
        near(p["wallSeconds"], p["endSeconds"] - p["startSeconds"])
        sums[p["category"]] += p["wallSeconds"]
        previous = p["endSeconds"]
    for k in sums: near(sums[k], t["completedCategoryWallSeconds"][k])
    if r["outcome"] == "fail":
        assert r["status"] != 0 or r["error"]
        assert t["totalProcessingSeconds"] is None and t["workerBodyWallSeconds"] is None
        if active:
            interrupted=t["interruptedPhase"]
            assert interrupted["name"]==active["name"] and interrupted["category"]==active["category"]
            near(interrupted["startSeconds"],active["startSeconds"])
            if interrupted["errorAtSeconds"] is not None:
                near(interrupted["elapsedSecondsLowerBound"],interrupted["errorAtSeconds"]-active["startSeconds"])
            else:
                near(interrupted["elapsedSecondsLowerBound"],max(0,(t["lastObservedAliveProcessSeconds"] or interrupted["receivedProcessSeconds"])-interrupted["receivedProcessSeconds"]))
        return
    assert r["outcome"] == "pass" and r["status"] == 0 and not r["error"] and not r["signal"]
    assert r["observedPeakBytes"] <= 6 * 1024**3 and r["processWallSeconds"] < 301
    assert not t["errors"] and t["complete"] and t["interruptedPhase"] is None
    assert samples and obs["sampleErrors"] == 0
    near(end, t["workerBodyWallSeconds"])
    o = r["output"]
    assert o == json.loads(r["stdout"])
    assert [p["name"] for p in t["completedPhases"]] == PHASES
    assert t["completedPhases"] == o["timing"]["phases"]
    for k in sums: near(sums[k], o["timing"]["categoryWallSeconds"][k])
    near(t["totalProcessingSeconds"], sums["processing"])
    near(t["unattributedWorkerSeconds"], t["workerBodyWallSeconds"] - sum(sums.values()))
    assert r["processWallSeconds"] >= t["workerBodyWallSeconds"]
    for k in ["features", "profile", "seed"]: assert o[k] == spec[k]
    assert o["candidate"] == r["candidate"]
    assert o["sha256"] == o["snapshotSha256"] == o["verification"]["originalInputSha256"]
    v = o["verification"]
    assert v["summaryCountsVerification"] == {"summary":True, "countRequests":120}
    assert len(o["selectivity"]) == 120
    g = v["geometryVerification"]
    assert g["fullDTO"] and g["scaleChecked"] and g["pixelLeaves"] > 0 and g["exactLeaves"] > 0
    assert g["ribbons"] == o["layoutBlocks"] == min(1000, spec["features"] * (.02 if spec["profile"] == "evidence-heavy" else .01))
    assert v["retainedVerification"] == v["releasedVerification"]
    assert v["releasedVerification"]["fullEquality"] and v["releasedVerification"]["deeplyFrozen"]
    assert not r["residual"]["files"]
    if r["candidate"] in IDS[-2:]:
        s = o["storeInventory"]["storage"]
        assert s["format"] == ("arrow" if r["candidate"] == "TS-arrow" else "parquet")
        assert s["retainedSerializedBytes"] == 0
        if r["candidate"] == "TS-parquet-db":
            assert s["codec"] == "ZSTD" and s["compressionLevel"] == 3
        else:
            assert s["codec"]["name"] == "LZ4_FRAME"

def audit(folder):
    folder = Path(folder)
    plan = json.loads((folder / "plan.json").read_text())
    freeze = json.loads((folder / "freeze.json").read_text())
    suite = json.loads((folder / "suite.json").read_text())
    expected = []
    for seed in [11, 23, 37, 51, 71]:
        for runtime in ["node", "bun"]:
            for n in [10000, 100000, 200000]:
                for profile in ["balanced", "evidence-heavy"]:
                    expected.append(dict(id=f"{len(expected)+1:02}-{runtime}-{n}-{profile}-seed{seed}", seed=seed, runtime=runtime, features=n, profile=profile))
    assert plan["cases"] == expected and plan["candidateOrder"] == IDS
    assert plan["attemptsPerCell"] == 1 and plan["retries"] == 0 and plan["concurrentCandidates"] == 1
    assert plan["supervision"]["overallWatchdogMs"] >= 60 * (5 * 300000 + 120000) + plan["supervision"]["buildWatchdogMs"]
    assert plan["resourcePolicy"] == dict(rssCeilingBytes=6*1024**3, hostReserveBytes=3*1024**3, sampleMs=100, timeoutMs=300000, nodeOldSpaceMiB=5120)
    assert plan["expectedHead"] == freeze["expectedHead"] and len(freeze["expectedHead"]) == 40
    assert plan["baseline"] == "bb13baaa8be0e026e46d87697c325bafca8f0d98"
    assert not freeze["exclusiveHost"]
    assert freeze["runtimeHashes"]["parquet-extension"] == "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55"
    assert sha(folder / "plan.json") == freeze["planSha256"]
    assert sha(folder / "tracked-before.json") == freeze["trackedBeforeSha256"]
    assert json.loads((folder / "tracked-before.json").read_text()) == json.loads((folder / "tracked-after.json").read_text())
    assert freeze["runtimeHashes"] == json.loads((folder / "runtime-after.json").read_text())
    assert freeze["buildHashes"] == json.loads((folder / "build-after.json").read_text())
    # Check the asserted clean source against immutable Git blobs, not only
    # matching before/after manifests that could both contain the same drift.
    repo=Path(__file__).resolve().parents[3]
    source=json.loads((folder/"tracked-before.json").read_text())
    tree=subprocess.check_output(["git","ls-tree","-rz",freeze["expectedHead"]],cwd=repo).split(b"\0")
    blobs={}
    for entry in filter(None,tree):
        meta,path=entry.split(b"\t",1);mode,kind,oid=meta.split()
        assert kind==b"blob"
        blobs[path.decode()]=hashlib.sha256(subprocess.check_output(["git","cat-file","blob",oid.decode()],cwd=repo)).hexdigest()
    assert blobs==source
    experiment=repo/"experiments/core-ownership"
    for name,digest in freeze["buildHashes"].items():assert sha(experiment/name)==digest
    for name,digest in freeze["runtimeHashes"].items():
        path=experiment/(".local/extensions/wasm_eh.wasm" if name=="parquet-extension" else name)
        assert sha(path)==digest
    for runtime in freeze["runtimes"].values():assert sha(runtime["execPath"])==runtime["sha256"]
    assert suite["complete"] and suite["caseCount"] == 60 and suite["cellCount"] == 300
    rows = []
    identities = {}
    previous_end = None
    for spec, case in zip(expected, suite["cases"], strict=True):
        assert case["spec"] == spec and [r["candidate"] for r in case["results"]] == IDS
        for cell in case["results"]:
            path = folder / cell["receipt"]
            assert sha(path) == cell["sha256"]
            r = json.loads(path.read_text())
            assert r["candidate"] == cell["candidate"] and r["outcome"] == cell["outcome"]
            assert cell["receipt"] == f'{spec["id"]}/{cell["candidate"]}.json'
            assert r["command"][0] == freeze["runtimes"][spec["runtime"]]["execPath"]
            start, end = (datetime.fromisoformat(r[k].replace("Z", "+00:00")) for k in ["utc", "endedUTC"])
            assert start <= end and (previous_end is None or previous_end <= start)
            previous_end = end
            assert (path.with_suffix(".stdout.log")).read_text() == r["stdout"]
            assert (path.with_suffix(".stderr.log")).read_text() == r["stderr"]
            assert r["environment"]["TMPDIR"] == r["environment"]["CO_STORAGE_TEMP_ROOT"]
            assert Path(r["environment"]["TMPDIR"]).resolve() == (folder/spec["id"]/f'{r["candidate"]}-files').resolve()
            for f in r["residual"]["files"]:
                assert Path(f["path"]).is_relative_to(Path(r["environment"]["TMPDIR"]))
                assert sha(f["path"]) == f["sha256"] and Path(f["path"]).stat().st_size == f["bytes"]
            assert sum(f["bytes"] for f in r["residual"]["files"]) == r["residual"]["bytes"]
            audit_cell(r, spec)
            if r["outcome"] == "pass":
                o = r["output"]
                key = (spec["features"], spec["profile"], spec["seed"])
                identity = {k:o[k] for k in ["sha256", "requestsSha256", "fingerprint"]}
                identity.update({k:o["verification"][k] for k in ["retainedSha256", "geometrySha256", "requestSha256"]})
                assert identities.setdefault(key, identity) == identity
            rows.append({**spec, "candidate":r["candidate"], "outcome":r["outcome"], "wallSeconds":r["processWallSeconds"], "sampledRssBytes":r["observedPeakBytes"], "maxGapSeconds":r["resourceObservation"]["maxGapSeconds"], "error":r["error"], "receipt":cell["receipt"]})
    for n in [10000,100000,200000]:
        for profile in ["balanced", "evidence-heavy"]:
            hashes = [identities[(n,profile,s)]["sha256"] for s in [11,23,37,51,71] if (n,profile,s) in identities]
            assert len(set(hashes)) == len(hashes)
    return dict(ok=True, cases=60, cells=len(rows), outcomes={k:sum(r["outcome"]==k for r in rows) for k in ["pass", "fail", "skip"]}, rows=rows, independent="Python standard-library auditor; no JS harness arithmetic imports", exactPeakQualified=False)

if __name__ == "__main__":
    if sys.argv[1] == "--diagnostic":
        path = Path(sys.argv[2]); r=json.loads(path.read_text());audit_cell(r,r["spec"])
        result=dict(ok=True,scope="noncampaign single diagnostic arithmetic/identity audit",receipt=str(path),sha256=sha(path),outcome=r["outcome"])
        output = sys.argv[3]
    else:
        result = audit(sys.argv[1]);output=sys.argv[2]
    Path(output).write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({k:v for k,v in result.items() if k != "rows"}))
