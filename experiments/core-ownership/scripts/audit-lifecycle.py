"""Independently enumerate ancillary matrices and verify full lifetimes / receipts."""
import json
import sys
from pathlib import Path
import importlib.util

module = importlib.util.spec_from_file_location("capacity_audit", Path(__file__).with_name("audit-gap-campaign.py"))
a = importlib.util.module_from_spec(module)
module.loader.exec_module(a)

def resources(r):
    obs=r["resourceObservation"];samples=obs["samples"]
    assert len(samples)==obs["sampleCount"]
    assert not obs["exactPeakQualified"] and not obs["retainedMemoryQualified"]
    assert obs["admission"]["requiredBytes"]==9*1024**3
    assert max([0]+[sum(p["rssBytes"] for p in s["processes"]) for s in samples])==obs["sampledTreePeakBytes"]
    counters={}
    for s in samples:
        assert 0<=s["startedSeconds"]<=s["completedSeconds"]<=r["processWallSeconds"]+.02
        for p in s["processes"]:
            key=p["pid"],p["startTicks"]
            if key not in counters or p["userSeconds"]+p["systemSeconds"]>=counters[key]["userSeconds"]+counters[key]["systemSeconds"]:counters[key]=p
    for k in ["userSeconds","systemSeconds"]:a.near(obs["failureCpuLowerBound"][k],sum(p[k] for p in counters.values()))
    if r["outcome"]=="skip":return
    t=r["phaseTiming"]
    for k in ["processing","oracle","overhead"]:a.near(t["completedCategoryWallSeconds"][k],sum(p["wallSeconds"] for p in t["completedPhases"] if p["category"]==k))
    if r["outcome"]=="pass":
        assert t["completedPhases"]==r["output"]["timing"]["phases"] and not t["errors"] and t["complete"]
        assert r["observedPeakBytes"]<=6*1024**3
    else:assert t["totalProcessingSeconds"] is None and t["workerBodyWallSeconds"] is None

def audit(root):
    root=Path(root)
    expected=[]
    for runtime in ["node","bun"]:
        for n in [10000,100000,200000]:
            for candidate in a.IDS:
                for name in ["Short","Interactive100","Reuse1000","Revisions10","Revisions10-retained"]:
                    expected.append(dict(runtime=runtime,features=n,candidate=candidate,name=name))
    sessions=root/"sessions-01"
    plan=json.loads((sessions/"plan.json").read_text())
    results=json.loads((sessions/"results.json").read_text())
    assert plan["plan"]==expected and results["complete"] and len(results["results"])==150
    rows=[]
    for spec, item in zip(expected,results["results"],strict=True):
        assert item["spec"]==spec
        r=json.loads((sessions/item["path"]).read_text());assert r["spec"]==spec and r["outcome"]==item["outcome"]
        resources(r)
        if r["outcome"]=="pass":
            o=r["output"];run=o["run"];replay=o["replay"]
            actions={"Short":0,"Interactive100":100,"Reuse1000":1000,"Revisions10":200,"Revisions10-retained":200}[spec["name"]]
            for v in [run,replay]:
                assert v["actions"]==actions and v["completedOutputs"]==actions+3
                assert not v["livePreparedAtEnd"] and not v["liveSelectionsAtEnd"]
                assert v["revisions"]==(10 if spec["name"].startswith("Revisions10") else 1)
            assert replay["outputsVerified"]==replay["completedOutputs"] and replay["independentOracle"]
            assert replay["retainedVerified"]==(24 if spec["name"]=="Revisions10-retained" else 0)
            assert not r["error"] and r["status"]==0 and r["phaseTiming"]["complete"] and not r["residualEntries"]
        else: assert r["error"] or r["status"]!=0 or r["residualEntries"]
        rows.append(dict(**spec,outcome=r["outcome"],wallSeconds=r["processWallSeconds"],rssBytes=r["observedPeakBytes"],error=r["error"],receipt=item["path"]))
    probes=root/"probes-01";probe_rows=[]
    for runtime in ["node","bun"]:
        for n in [200,10000,100000,200000]:
            for candidate in a.IDS:
                path=probes/f"{runtime}-{n}-{candidate}"/"receipt.json"
                r=json.loads(path.read_text());assert (r["runtime"],r["features"],r["candidate"])==(runtime,n,candidate)
                resources(r)
                if r["outcome"]=="pass":
                    o=r["output"];assert o["cycles"]==(100 if n==200 else 1) and o["independentEquality"]
                    assert len(o["checkpoints"])==13 and o["checkpoints"][-1]["stage"]=="all-roots-released-no-forced-gc"
                    assert not o["exactPeakQualified"] and not o["retainedMemoryQualified"]
                    assert not r["residualEntries"] and r["phaseTiming"]["complete"]
                probe_rows.append(dict(runtime=runtime,features=n,candidate=candidate,outcome=r["outcome"],wallSeconds=r["processWallSeconds"],rssBytes=r["observedPeakBytes"],error=r["error"]))
    return dict(ok=True,scope="independent full-session output/action/revision/replay and lifecycle matrix audit; no exact memory claim",sessions=rows,probes=probe_rows,sessionOutcomes={k:sum(x["outcome"]==k for x in rows) for k in ["pass","fail","skip"]},probeOutcomes={k:sum(x["outcome"]==k for x in probe_rows) for k in ["pass","fail","skip"]})

if __name__=="__main__":
    out=audit(sys.argv[1]);Path(sys.argv[2]).write_text(json.dumps(out,indent=2)+"\n");print(json.dumps({k:v for k,v in out.items() if k not in ["sessions","probes"]}))
