"""Completed-receipt whole-cell tamper controls; never runs a candidate.

Run only after the frozen supervisor/dependent-audit gate. In-memory mutations
synchronize individual/aggregate receipts, event sequence/count and raw telemetry
hash/size so structural timing checks, rather than stale hashes, reject them.
"""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
module = importlib.util.spec_from_file_location("followup_actual", HERE/"audit-followup.py")
f = importlib.util.module_from_spec(module)
module.loader.exec_module(f)
a = f.a


def encode(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(value).hexdigest()


def run(root, destination, gate):
    gate_bytes = gate.read_bytes()
    gate_value = json.loads(gate_bytes)
    a.need(gate_value["ok"] is True, "completed frozen dependent-audit gate required")
    destination.mkdir()
    hashes = {str(gate):digest(gate_bytes)}
    aggregate_path = root/"results.json"
    aggregate_bytes = aggregate_path.read_bytes()
    aggregate = json.loads(aggregate_bytes)
    hashes[str(aggregate_path)] = digest(aggregate_bytes)
    a.need([r["spec"] for r in aggregate["results"]] == f.browser_plan(), "actual complete browser matrix")
    results = []
    representatives = {}

    def check(name, operation, expected=None, **metadata):
        try:
            details = operation()
        except a.AuditError as exc:
            accepted = False
            error = str(exc)
        else:
            accepted = True
            error = None
        ok = (accepted and expected is None) or (not accepted and expected is not None and expected in error)
        results.append(dict(id=name,ok=ok,rejected=not accepted,error=error,expected=expected,**metadata))
        return ok

    for index, receipt in enumerate(aggregate["results"]):
        spec = receipt["spec"]
        name = f'{index+1:02}-{spec["host"]}-{spec["format"]}-{spec.get("features",spec["mode"])}-{spec.get("profile",spec.get("control","full"))}'
        folder = root/name
        receipt_bytes = (folder/"receipt.json").read_bytes()
        hashes[str(folder/"receipt.json")] = digest(receipt_bytes)
        if receipt.get("skipped"):
            check("whole-cell-baseline-"+name,lambda r=receipt,s=spec,p=folder,i=index,b=receipt_bytes:f.browser_cell(r,s,p,i,b),measuredOutcome="skip",receipt=str(folder/"receipt.json"),receiptSha256=digest(receipt_bytes))
            continue
        present = (folder/"progress.jsonl").exists()
        raw_bytes = (folder/"progress.jsonl").read_bytes() if present else b""
        if present:
            hashes[str(folder/"progress.jsonl")] = digest(raw_bytes)
        binding = next(p for p in aggregate["progress"] if p["token"] == str(index))
        # Includes failed prefixes: accepting faithful failure reporting does not
        # qualify the measured operation as successful.
        ok = check("whole-cell-baseline-"+name, lambda r=receipt,s=spec,p=folder,i=index,b=receipt_bytes,t=raw_bytes,g=binding,present=present:f.browser_cell(r,s,p,i,b,t,g,telemetry_file_present=present), measuredOutcome="pass" if receipt["result"].get("ok") else "fail", receipt=str(folder/"receipt.json"), receiptSha256=digest(receipt_bytes))
        if ok and receipt["result"].get("ok") is True and spec["mode"] == "capacity":
            representatives.setdefault((spec["host"],spec["format"]),(index,folder,receipt,raw_bytes))

    if not representatives:
        results.append(dict(id="actual-successful-capacity-baseline-required",ok=False,rejected=False,error="No accepted completed capacity cell; no actual mutation evidence can be manufactured"))
    for (host,format),(index,folder,baseline,raw_bytes) in representatives.items():
        original_progress = [json.loads(line) for line in raw_bytes.splitlines()]

        def first(progress, kind, **identity):
            return next(p for p in progress if p.get("event",{}).get("type") == kind and all(p["event"].get(k) == v for k,v in identity.items()))

        def remove(progress, receipt, predicate):
            progress[:] = [p for p in progress if not predicate(p.get("event",{}))]

        def backward(progress, receipt):
            row = first(progress,"phase-complete")
            at = progress.index(row)
            row["receivedProcessSeconds"] = progress[at-1]["receivedProcessSeconds"]-.001

        def retroactive(progress, receipt):
            row = first(progress,"phase-start",name="prepare")
            row["event"]["startSeconds"] = 0
            reported = next(p for p in receipt["result"]["timing"]["phases"] if p["name"] == "prepare")
            reported["startSeconds"] = 0
            reported["wallSeconds"] = reported["endSeconds"]
            recount(receipt)

        def recount(receipt):
            timing = receipt["result"]["timing"]
            timing["categoryWallSeconds"] = {k:sum(p["wallSeconds"] for p in timing["phases"] if p["category"] == k) for k in ["processing","oracle","overhead"]}
            timing["totalProcessingSeconds"] = timing["categoryWallSeconds"]["processing"]

        def duplicate_table(progress, receipt):
            for p in progress:
                e = p.get("event",{})
                if e.get("name") == "table-encode-compress-write" and e.get("table") == "citations":
                    e["table"] = "features"

        def wrong_api_parent(progress, receipt):
            for p in progress:
                e = p.get("event",{})
                if e.get("name") == "file-cleanup":
                    e["parentPhase"] = "dispose-prepared"

        def wrong_table_parent(progress, receipt):
            for p in progress:
                e = p.get("event",{})
                if e.get("name") == "table-encode-compress-write" and e.get("table") == "features":
                    e["name"] = "table-reopen-read-decode"

        def crossed_table_end(progress, receipt):
            outer = first(progress,"file-complete",name="file-encode-compress-write")
            begin = first(progress,"file-start",name="file-encode-compress-write")
            table_end = first(progress,"file-complete",name="table-encode-compress-write",table="schemaVersion")
            progress.remove(outer)
            outer["event"]["atSeconds"] = table_end["event"]["atSeconds"]
            outer["event"]["wallSeconds"] = outer["event"]["atSeconds"]-begin["event"]["atSeconds"]
            outer["receivedProcessSeconds"] = table_end["receivedProcessSeconds"]
            outer["utc"] = table_end["utc"]
            progress.insert(progress.index(table_end),outer)

        changes = [
            ("backward-reception", backward, "reception monotonic"),
            ("retroactive-api-overlap", retroactive, "phase start"),
            ("negative-file-wall", lambda p,r:first(p,"file-complete")["event"].__setitem__("wallSeconds",-.001), "file wallSeconds"),
            ("all-file-events-omitted", lambda p,r:remove(p,r,lambda e:e.get("type","").startswith("file-")), "capacity exact root file stages"),
            ("all-table-events-omitted", lambda p,r:remove(p,r,lambda e:e.get("type","").startswith("file-") and e.get("table") is not None), "capacity exact write table inventory"),
            ("one-write-table-omitted", lambda p,r:remove(p,r,lambda e:e.get("name") == "table-encode-compress-write" and e.get("table") == "features"), "capacity exact write table inventory"),
            ("one-read-table-omitted", lambda p,r:remove(p,r,lambda e:e.get("name") == "table-reopen-read-decode" and e.get("table") == "citations"), "capacity exact read table inventory"),
            ("cleanup-omitted", lambda p,r:remove(p,r,lambda e:e.get("name") == "file-cleanup"), "capacity exact root file stages"),
            ("duplicate-write-table", duplicate_table, "capacity exact write table inventory"),
            ("wrong-table-parent", wrong_table_parent, "file strict nesting/table parent"),
            ("crossed-root-table-end", crossed_table_end, "file strict nesting/end order"),
            ("wrong-cleanup-api", wrong_api_parent, "nested parent binding"),
            ("reception-past-process", lambda p,r:p[-1].__setitem__("receivedProcessSeconds",r["processWallSeconds"]+.1), "reception process bound"),
            ("event-past-process", lambda p,r:first(p,"worker-complete")["event"].__setitem__("atSeconds",r["processWallSeconds"]+.1), "event process bound"),
            ("negative-reported-phase", lambda p,r:r["result"]["timing"]["phases"][0].__setitem__("wallSeconds",-.001), "reported phase wallSeconds"),
            ("negative-reported-body", lambda p,r:r["result"]["timing"].__setitem__("workerBodyWallSeconds",-.001), "reported body"),
            ("negative-reported-category", lambda p,r:r["result"]["timing"]["categoryWallSeconds"].__setitem__("oracle",-.001), "reported category"),
        ]
        for label, change, expected in changes:
            progress, receipt = deepcopy(original_progress),deepcopy(baseline)
            change(progress,receipt)
            events = [p["event"] for p in progress if p.get("event")]
            for sequence,event in enumerate(events):
                event["sequence"] = sequence
            receipt["result"]["timing"]["eventCount"] = len(events)
            mutated_raw = b"".join(encode(p)+b"\n" for p in progress)
            receipt["telemetry"].update(sha256=digest(mutated_raw),bytes=len(mutated_raw),events=len(progress))
            binding = dict(token=str(index),path=folder.name+"/progress.jsonl",**receipt["telemetry"])
            mutated_receipt = encode(receipt)
            control_name = host+"-"+format+"-"+label
            # Preserve reconstructible mutation artifacts without duplicating
            # unchanged, potentially large resource sample arrays per control.
            artifact = dict(scope="EXPLICIT MUTATION of a completed receipt; not measurement",baselineReceipt=str(folder/"receipt.json"),baselineReceiptSha256=hashes[str(folder/"receipt.json")],baselineProgressSha256=digest(raw_bytes),mutation=label,mutatedReceiptSha256=digest(mutated_receipt),replacementTiming=receipt["result"]["timing"],replacementTelemetry=receipt["telemetry"],replacementAggregateProgress=binding)
            a.save_new(destination/(control_name+".json"),artifact)
            with (destination/(control_name+".jsonl")).open("xb") as out:
                out.write(mutated_raw)
            check("whole-cell-mutation-"+control_name,lambda r=receipt,p=mutated_raw,b=mutated_receipt,g=binding:f.browser_cell(r,baseline["spec"],folder,index,b,p,g),expected,mutatedReceiptSha256=digest(mutated_receipt),artifact=str(destination/(control_name+".json")))
    for path, expected in hashes.items():
        a.need(digest(Path(path).read_bytes()) == expected, "actual original input unchanged "+path)
    result = dict(ok=all(r["ok"] for r in results),utc=datetime.now(timezone.utc).isoformat(),tests=len(results),rejected=sum(r["rejected"] for r in results),results=results,inputHashes=hashes,capacityRepresentativeCoverage=[dict(host=h,format=t) for h,t in representatives],auditorHashes={p.name:digest(p.read_bytes()) for p in [Path(f.__file__),Path(__file__),Path(a.__file__),Path(f.legacy_browser.__file__)]},scope="Whole-cell byte/receipt/timing/resource acceptance controls from completed frozen measurements; no workload retries; mutations are not measurement evidence")
    a.save_new(destination/"result.json",result)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root",type=Path)
    parser.add_argument("destination",type=Path)
    parser.add_argument("--gate",required=True,type=Path)
    args = parser.parse_args()
    result = run(args.root,args.destination,args.gate)
    print(json.dumps({k:result[k] for k in ["ok","tests","rejected","capacityRepresentativeCoverage"]}))
    if not result["ok"]:
        raise SystemExit(1)
