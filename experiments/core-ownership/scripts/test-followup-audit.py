"""Small raw-contract regressions, plus actual-receipt mutations after qualification."""
import argparse
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import sys
spec=importlib.util.spec_from_file_location("followup",Path(__file__).with_name("audit-followup.py"))
f=importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
a=f.a


def run(retained_root=None,browser_root=None):
    results=[]
    def record(name,operation,error=None):
        try:operation()
        except a.AuditError as exc:
            a.need(error is not None and error in str(exc),"unexpected rejection "+name+": "+str(exc))
            results.append(dict(id=name,rejected=True,error=str(exc)))
        else:
            a.need(error is None,"invalid control accepted: "+name)
            results.append(dict(id=name,rejected=False))
    record("seed11-positive-cardinality",lambda:a.need(f.expected_retained(10000)[1]==dict(queryFeatures=1249,subjectFeatures=1246,pairs=1245,observations=2490),"independent cardinality"))
    def progress(events):
        return [dict(event=dict(e,sequence=i),receivedProcessSeconds=e["atSeconds"]+.01) for i,e in enumerate(events)]
    events=progress([dict(type="worker-start",atSeconds=0),dict(type="phase-start",name="prepare",category="processing",startSeconds=.1,atSeconds=.1),dict(type="file-start",name="file-encode-compress-write",operationId=1,table=None,parentPhase="prepare",atSeconds=.2)])
    def interrupted():
        value=f.browser_timing(events,False,process_wall_seconds=1)
        a.need(value["totalProcessingSeconds"] is None and value["fileStages"][0]["wallSeconds"] is None and value["fileStages"][0]["fileDurationLowerBound"]==0,"interrupted full totals null")
        a.need(value["fileStages"][0]["startSeconds"]==.2 and value["fileStages"][0]["parentPhase"]=="prepare","interrupted original start/parent")
    record("interrupted-file-positive",interrupted)
    for name,change,error in [
        ("sequence",lambda x:x[2]["event"].__setitem__("sequence",7),"sequence/clock"),
        ("parent",lambda x:x[2]["event"].__setitem__("parentPhase","OTHER"),"parent binding"),
        ("clock",lambda x:x[2]["event"].__setitem__("atSeconds",.01),"sequence/clock"),
        ("table",lambda x:x[2]["event"].__setitem__("table","UNKNOWN"),"table identity"),
    ]:
        changed=deepcopy(events);change(changed)
        record("invalid-raw-"+name,lambda x=changed:f.browser_timing(x,False,process_wall_seconds=1),error)
    record("unfinished-cannot-pass",lambda:f.browser_timing(events,True,dict(eventCount=3),process_wall_seconds=1),"complete timing inventory")
    input_hashes={}
    if retained_root:
        root=Path(retained_root)
        candidates=[root/r["path"] for r in a.load(root/"results.json")["results"] if r["outcome"]=="pass"]
        a.need(candidates,"actual successful retained baseline required")
        path=candidates[0];baseline=a.load(path);input_hashes[str(path)]=a.sha(path)
        record("actual-retained-baseline",lambda:f.retained_cell(baseline,baseline["spec"]))
        def mutate_output(r,change):
            change(r["output"]);r["stdout"]=json.dumps(r["output"],separators=(",",":"))
        mutations=[
            ("empty-history",lambda o:o["replay"]["historyWitnesses"][0]["counts"].__setitem__("pairs",0),"original-input nonempty history witness"),
            ("wrong-revision",lambda o:o["replay"]["releaseWitnesses"][0].__setitem__("revision","session-9"),"exact history revision witnesses"),
            ("mutable-after-release",lambda o:o["replay"]["releaseWitnesses"][0].__setitem__("deeplyFrozen",False),"original-input nonempty history witness"),
            ("missing-final-release",lambda o:o["replay"].__setitem__("postReleaseVerified",8),"post-release independent verification"),
            ("wrong-request-hash",lambda o:o.__setitem__("retainedRequestSha256","a"*64),"retained request identity"),
            ("history-overretention",lambda o:o["run"].__setitem__("maximumHistory",4),"bounded nonempty history schedule"),
            ("empty-request",lambda o:o["run"]["retainedRequest"]["query"].__setitem__("end",1),"bounded nonempty history schedule"),
        ]
        for name,change,error in mutations:
            r=deepcopy(baseline);mutate_output(r,change)
            record("actual-retained-"+name,lambda r=r:f.retained_cell(r,r["spec"]),error)
    if browser_root:
        root=Path(browser_root)
        successes=[]
        for i,r in enumerate(a.load(root/"results.json")["results"]):
            if r.get("result",{}).get("ok"):
                spec=r["spec"];name=f'{i+1:02}-{spec["host"]}-{spec["format"]}-{spec.get("features",spec["mode"])}-{spec.get("profile",spec.get("control","full"))}'
                successes.append((r,root/name))
        a.need(successes,"actual successful browser baseline required")
        r,folder=next((r,p) for r,p in successes if r["spec"]["mode"]=="capacity")
        path=folder/"progress.jsonl";input_hashes[str(path)]=a.sha(path)
        raw=[json.loads(line) for line in path.read_text().splitlines()]
        record("actual-browser-raw-baseline",lambda:f.browser_timing(raw,True,r["result"]["timing"],process_wall_seconds=r["processWallSeconds"],spec=r["spec"]))
        for name,change,error in [
            ("wrong-parent",lambda e:e.__setitem__("parentPhase","OTHER"),"parent binding"),
            ("duplicate-operation",lambda e:e.__setitem__("operationId",0),"file operation id"),
        ]:
            changed=deepcopy(raw);event=next(p["event"] for p in changed if p.get("event",{}).get("type")=="file-start");change(event)
            record("actual-browser-"+name,lambda x=changed:f.browser_timing(x,True,r["result"]["timing"],process_wall_seconds=r["processWallSeconds"],spec=r["spec"]),error)
        changed=deepcopy(r["result"]["timing"]);changed["totalProcessingSeconds"]+=1
        record("actual-browser-inflated-total",lambda:f.browser_timing(raw,True,changed,process_wall_seconds=r["processWallSeconds"],spec=r["spec"]),"processing total")
        for receipt,folder in successes:
            if receipt["spec"]["mode"]!="control":continue
            spec=receipt["spec"];value=receipt["result"]["receipts"][0]
            if spec["host"]!="chrome":continue
            input_hashes[str(folder/"receipt.json")]=a.sha(folder/"receipt.json")
            record("actual-control-"+spec["format"]+"-"+spec["control"],lambda v=value,s=spec:f.browser_control(v,s))
            changed=deepcopy(value);changed["accepted"]=False
            record("invalid-control-"+spec["format"]+"-"+spec["control"],lambda v=changed,s=spec:f.browser_control(v,s),"control receipt binding")
    for path,digest in input_hashes.items():a.need(a.sha(path)==digest,"original control inputs unchanged")
    return dict(ok=True,tests=len(results),rejected=sum(r["rejected"] for r in results),results=results,inputHashes=input_hashes,auditorHashes={str(p.relative_to(Path(__file__).parent)):a.sha(p) for p in [Path(__file__),Path(f.__file__),*sorted((Path(__file__).parent/"audit-v2").glob("*.py"))]},scope="independent verifier regressions; actual frozen whole-cell baselines where supplied; no qualification retries")


if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("output",type=Path);parser.add_argument("--retained");parser.add_argument("--browser");args=parser.parse_args()
    result=run(args.retained,args.browser);a.save_new(args.output,result)
    print(json.dumps({k:result[k] for k in ["ok","tests","rejected"]}))
