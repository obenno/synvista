"""Parent reproduction plus precise temporal/nesting controls.

Synthetic verifier contracts only; these are never measurement evidence. Actual
whole-cell controls are added separately after the frozen supervisor completes.
"""
import argparse
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parent


def load_module(path):
    spec=importlib.util.spec_from_file_location("followup_timing_test",path)
    f=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(f)
    return f


def run(f,red=False,inputs=ROOT):
    results=[]
    def invoke(progress,successful,reported=None,wall=1.02,spec=None):
        if red:return f.browser_timing(progress,successful,reported)
        return f.browser_timing(progress,successful,reported,process_wall_seconds=wall,spec=spec)
    def record(name,operation,error=None):
        try:operation()
        except f.a.AuditError as exc:
            ok=error is not None and error in str(exc)
            results.append(dict(id=name,ok=ok,rejected=True,error=str(exc),expected=error))
        else:results.append(dict(id=name,ok=error is None,rejected=False,expected=error))
    parent=inputs/"parent-review-inputs"
    findings=json.loads((parent/"timing-boundary-findings.json").read_text())
    expected={"backwards-reception":"reception monotonic", "overlapping-disjoint-apis":"phase start", "negative-file-duration":"file wallSeconds"}
    for item in findings["results"]:
        case=json.loads((parent/("timing-control-"+item["id"]+".json")).read_text())
        if item["id"]=="omitted-file-telemetry":
            # Parent explicitly scoped this to generic helper plus static outer
            # finding. Test omission with the actual capacity contract separately.
            continue
        record("parent-"+item["id"],lambda c=case:invoke(c["progress"],True,c["reported"]),expected.get(item["id"]))
    baseline=json.loads((parent/"timing-control-valid-completed-nested-phase.json").read_text())
    for name,change,error in [
        ("negative-worker",lambda p,r:p[0]["event"].__setitem__("atSeconds",-.001),"event atSeconds"),
        ("nan-worker",lambda p,r:p[0]["event"].__setitem__("atSeconds",float('nan')),"event atSeconds"),
        ("infinite-worker",lambda p,r:p[0]["event"].__setitem__("atSeconds",float('inf')),"event atSeconds"),
        ("bool-worker",lambda p,r:p[0]["event"].__setitem__("atSeconds",False),"event atSeconds"),
        ("reception-beyond-process",lambda p,r:p[-1].__setitem__("receivedProcessSeconds",1.021),"reception process bound"),
        ("event-beyond-process",lambda p,r:p[-1]["event"].__setitem__("atSeconds",1.021),"event process bound"),
        ("negative-reception",lambda p,r:p[0].__setitem__("receivedProcessSeconds",-.001),"reception clock"),
        ("nan-reception",lambda p,r:p[0].__setitem__("receivedProcessSeconds",float('nan')),"reception clock"),
        ("infinite-reception",lambda p,r:p[0].__setitem__("receivedProcessSeconds",float('inf')),"reception clock"),
        ("nan-file-wall",lambda p,r:p[3]["event"].__setitem__("wallSeconds",float('nan')),"file wallSeconds"),
        ("infinite-file-wall",lambda p,r:p[3]["event"].__setitem__("wallSeconds",float('inf')),"file wallSeconds"),
        ("bool-file-wall",lambda p,r:p[3]["event"].__setitem__("wallSeconds",False),"file wallSeconds"),
        ("negative-api-reported",lambda p,r:r["phases"][0].__setitem__("wallSeconds",-.001),"reported phase wallSeconds"),
        ("nan-api-reported",lambda p,r:r["phases"][0].__setitem__("endSeconds",float('nan')),"reported phase endSeconds"),
        ("negative-body",lambda p,r:r.__setitem__("workerBodyWallSeconds",-.001),"reported body"),
        ("negative-total",lambda p,r:r.__setitem__("totalProcessingSeconds",-.001),"reported processing"),
        ("negative-category",lambda p,r:r["categoryWallSeconds"].__setitem__("oracle",-.001),"reported category"),
        ("retroactive-first-start",lambda p,r:p[1]["event"].__setitem__("startSeconds",0),"phase start"),
        ("unknown-file-stage",lambda p,r:p[2]["event"].__setitem__("name","UNDECLARED"),"file stage name"),
    ]:
        value=deepcopy(baseline);change(value["progress"],value["reported"])
        record(name,lambda v=value:invoke(v["progress"],True,v["reported"]),error)

    # Complete 27-phase capacity template, all19 table writes and reads. Nested
    # parent/table sums intentionally exceed outer duration; legitimate overlap.
    events=[dict(type="worker-start",atSeconds=0)]
    phases=[];clock=.02;operation_id=0
    def event(kind,at,**fields):events.append(dict(type=kind,atSeconds=at,**fields))
    for name in f.a.CAPACITY_PHASES:
        start=clock
        event("phase-start",start,name=name,category=f.a.category(name),startSeconds=start)
        if name=="prepare":
            for root_stage,table_stage in [("file-encode-compress-write","table-encode-compress-write"),("file-reopen-read-decode","table-reopen-read-decode")]:
                operation_id+=1;outer=operation_id;outer_start=clock+.001
                event("file-start",outer_start,name=root_stage,parentPhase=name,table=None,operationId=outer)
                for table in f.a.TABLES:
                    operation_id+=1;begin=clock+.002
                    event("file-start",begin,name=table_stage,parentPhase=name,table=table,operationId=operation_id)
                    clock+=.006
                    event("file-complete",clock,name=table_stage,parentPhase=name,table=table,operationId=operation_id,wallSeconds=clock-begin)
                clock+=.001
                event("file-complete",clock,name=root_stage,parentPhase=name,table=None,operationId=outer,wallSeconds=clock-outer_start)
        elif name=="dispose-selection":
            operation_id+=1
            event("file-start",clock+.001,name="file-cleanup",parentPhase=name,table=None,operationId=operation_id)
            clock+=.006
            event("file-complete",clock,name="file-cleanup",parentPhase=name,table=None,operationId=operation_id,wallSeconds=.005)
        clock+=.01
        event("phase-complete",clock,name=name)
        phases.append(dict(name=name,category=f.a.category(name),startSeconds=start,endSeconds=clock,wallSeconds=clock-start))
        clock+=.01
    event("worker-complete",clock)
    progress=[dict(event=dict(e,sequence=i),receivedProcessSeconds=e["atSeconds"]+.01) for i,e in enumerate(events)]
    category={c:sum(p["wallSeconds"] for p in phases if p["category"]==c) for c in ["processing","oracle","overhead"]}
    reported=dict(eventCount=len(events),phases=phases,rejectedPhases=[],categoryWallSeconds=category,totalProcessingSeconds=category['processing'],workerBodyWallSeconds=clock)
    capacity_spec=dict(mode="capacity",format="arrow")
    record("positive-full-nonexclusive-capacity",lambda:invoke(progress,True,reported,clock+.02,capacity_spec))
    record("positive-full-parquet-capacity",lambda:invoke(progress,True,reported,clock+.02,dict(mode="capacity",format="parquet")))
    def renumber(p,r):
        for i,v in enumerate(p):v["event"]["sequence"]=i
        r["eventCount"]=len(p)
    for name,predicate,error in [
        ("all-file-events",lambda e:e["type"].startswith("file-"),"capacity exact root file stages"),
        ("all-table-events",lambda e:e["type"].startswith("file-") and e.get("table") is not None,"capacity exact write table inventory"),
        ("one-write-table",lambda e:e.get("name")=="table-encode-compress-write" and e.get("table")=="features","capacity exact write table inventory"),
        ("one-read-table",lambda e:e.get("name")=="table-reopen-read-decode" and e.get("table")=="citations","capacity exact read table inventory"),
        ("cleanup",lambda e:e.get("name")=="file-cleanup","capacity exact root file stages"),
    ]:
        p,r=deepcopy(progress),deepcopy(reported);p[:]=[x for x in p if not predicate(x["event"])];renumber(p,r)
        record("omit-"+name,lambda p=p,r=r:invoke(p,True,r,clock+.02,capacity_spec),error)
    p,r=deepcopy(progress),deepcopy(reported)
    for row in p:
        if row["event"].get("table")=="citations" and row["event"].get("name")=="table-encode-compress-write":row["event"]["table"]="features"
    record("duplicate-table-count-preserving",lambda:invoke(p,True,r,clock+.02,capacity_spec),"capacity exact write table inventory")
    p,r=deepcopy(progress),deepcopy(reported)
    outer=next(x for x in p if x["event"]["type"]=="file-complete" and x["event"]["name"]=="file-encode-compress-write")
    p.remove(outer);index=next(i for i,x in enumerate(p) if x["event"]["type"]=="file-complete" and x["event"].get("table")=="schemaVersion")
    outer["event"]["atSeconds"]=p[index]["event"]["atSeconds"];outer["receivedProcessSeconds"]=p[index]["receivedProcessSeconds"]
    outer_begin=next(x["event"]["atSeconds"] for x in p if x["event"]["type"]=="file-start" and x["event"]["operationId"]==outer["event"]["operationId"])
    outer["event"]["wallSeconds"]=outer["event"]["atSeconds"]-outer_begin
    p.insert(index,outer);renumber(p,r)
    record("crossed-file-parent-table-ends",lambda:invoke(p,True,r,clock+.02,capacity_spec),"file strict nesting")

    # All values remain individually plausible; only the disjoint/raw body sum
    # exposes the event-end tail. The old <=10ms equality tolerance admits it.
    short_events=[dict(type="worker-start",atSeconds=0),dict(type="phase-start",name="prepare",category="processing",startSeconds=0,atSeconds=0),dict(type="phase-complete",name="prepare",atSeconds=1.005),dict(type="worker-complete",atSeconds=1.005)]
    short_progress=[dict(event=dict(e,sequence=i),receivedProcessSeconds=e["atSeconds"]+.01) for i,e in enumerate(short_events)]
    short_report=dict(eventCount=4,phases=[dict(name="prepare",category="processing",startSeconds=0,endSeconds=1,wallSeconds=1)],rejectedPhases=[],categoryWallSeconds=dict(processing=1,oracle=0,overhead=0),totalProcessingSeconds=1,workerBodyWallSeconds=1)
    record("raw-disjoint-sum-exceeds-body",lambda:invoke(short_progress,True,short_report,1.02),"raw disjoint sum within body")

    for name,change,error in [
        ("reception-bool",lambda p,r:p[0].__setitem__("receivedProcessSeconds",False),"reception clock"),
        ("nan-start",lambda p,r:p[1]["event"].__setitem__("startSeconds",float('nan')),"phase startSeconds"),
        ("negative-start",lambda p,r:p[1]["event"].__setitem__("startSeconds",-.0001),"phase startSeconds"),
        ("infinite-end-report",lambda p,r:r["phases"][0].__setitem__("endSeconds",float('inf')),"reported phase endSeconds"),
        ("negative-reported-start",lambda p,r:r["phases"][0].__setitem__("startSeconds",-.0001),"reported phase startSeconds"),
        ("infinite-body",lambda p,r:r.__setitem__("workerBodyWallSeconds",float('inf')),"reported body"),
        ("nan-total",lambda p,r:r.__setitem__("totalProcessingSeconds",float('nan')),"reported processing"),
        ("nan-category",lambda p,r:r["categoryWallSeconds"].__setitem__("processing",float('nan')),"reported category"),
        ("sequence-bool",lambda p,r:p[0]["event"].__setitem__("sequence",False),"sequence/clock"),
        ("operation-bool",lambda p,r:p[2]["event"].__setitem__("operationId",True),"file operation id"),
        ("root-with-table",lambda p,r:p[2]["event"].__setitem__("table","features"),"stage table binding"),
        ("completion-before-reported-end",lambda p,r:r["phases"][0].update(endSeconds=.805,wallSeconds=.705),"reported end"),
    ]:
        value=deepcopy(baseline);change(value["progress"],value["reported"])
        record(name,lambda v=value:invoke(v["progress"],True,v["reported"]),error)
    for label,wall in [("negative",-1),("nan",float('nan')),("infinite",float('inf')),("bool",True)]:
        record("invalid-process-wall-"+label,lambda w=wall:invoke(baseline['progress'],True,baseline['reported'],w),"process wallSeconds")
    value=deepcopy(baseline)
    value['progress'].insert(2,dict(progress='fixture-marker',receivedProcessSeconds=.1))
    record("nontiming-reception-backwards",lambda:invoke(value['progress'],True,value['reported']),"reception monotonic")

    def nested_rejection():
        es=[dict(type="worker-start",atSeconds=0),dict(type="phase-start",name="malformed",category="processing",startSeconds=.1,atSeconds=.1)]
        def emit(kind,at,op,name,table=None,**kw):es.append(dict(type=kind,atSeconds=at,operationId=op,name=name,table=table,parentPhase="malformed",**kw))
        emit("file-start",.2,1,"file-reopen-read-decode")
        emit("file-start",.21,2,"table-reopen-read-decode","features")
        emit("file-error",.3,2,"table-reopen-read-decode","features",wallSeconds=.09)
        emit("file-start",.31,3,"file-cleanup")
        emit("file-complete",.4,3,"file-cleanup",wallSeconds=.09)
        emit("file-error",.5,1,"file-reopen-read-decode",wallSeconds=.3)
        es += [dict(type="phase-error",name="malformed",atSeconds=.6),dict(type="phase-start",name="verify-rejection",category="oracle",startSeconds=.65,atSeconds=.65),dict(type="phase-complete",name="verify-rejection",atSeconds=.8),dict(type="worker-complete",atSeconds=1)]
        ps=[dict(event=dict(e,sequence=i),receivedProcessSeconds=e['atSeconds']+.01) for i,e in enumerate(es)]
        rep=dict(eventCount=len(ps),phases=[dict(name="verify-rejection",category="oracle",startSeconds=.65,endSeconds=.8,wallSeconds=.15)],rejectedPhases=[dict(name="malformed",category="processing",startSeconds=.1,endSeconds=.6,wallSeconds=.5,state="rejected")],categoryWallSeconds=dict(processing=0,oracle=.15,overhead=0),totalProcessingSeconds=0,workerBodyWallSeconds=1)
        value=invoke(ps,True,rep)
        f.a.need([x['state'] for x in value['fileStages']]==['rejected','complete','rejected'],"rejected stages preserved")
        f.a.need(value['phases'][0]['state']=='rejected' and value['totalProcessingSeconds']==0,"rejected durations excluded from completed processing total")
        partial=invoke(ps[:4],False)
        f.a.need(len(partial['fileStages'])==2 and all(x['state']=='interrupted' and x['endSeconds'] is None and x['wallSeconds'] is None and x['fileDurationLowerBound']==0 for x in partial['fileStages']),"interrupted nested stages null")
        f.a.need(partial['fileStages'][1].get('parentOperationId')==1,"interrupted parent operation retained")
    record("positive-rejection-nested-cleanup-and-interruption",nested_rejection)

    partial=deepcopy(progress[:4])
    def interrupted():
        value=invoke(partial,False,wall=clock+.02)
        # Initial phases may not contain file stages: use explicit prepare tail.
        f.a.need(value['totalProcessingSeconds'] is None and value['workerBodyWallSeconds'] is None,"failed totals remain null")
    record("positive-partial-worker",interrupted)
    result=dict(ok=all(v["ok"] for v in results),tests=len(results),rejected=sum(v["rejected"] for v in results),results=results,scope="EXPLICIT SYNTHETIC verifier boundary tests, never qualification evidence",auditorSha256=hashlib.sha256(Path(f.__file__).read_bytes()).hexdigest(),testSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
    return result


if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument('output',type=Path);parser.add_argument('--red',action='store_true');parser.add_argument('--inputs',type=Path,default=ROOT);args=parser.parse_args()
    f=load_module(args.inputs/'frozen-original/audit-followup.py' if args.red else ROOT/'audit-followup.py')
    result=run(f,args.red,args.inputs)
    with args.output.open('x') as stream:json.dump(result,stream,indent=2,allow_nan=False)
    print(json.dumps({k:result[k] for k in ['ok','tests','rejected']}))
    if not result['ok'] and not args.red:raise SystemExit(1)
