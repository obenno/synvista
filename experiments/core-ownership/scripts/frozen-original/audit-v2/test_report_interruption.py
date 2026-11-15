"""Report-boundary regression only; synthetic interrupted stream is NOT evidence."""
from copy import deepcopy
from pathlib import Path
import tempfile
import audit_common as a
import report_gap_v2 as report


def run():
    base = Path("/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01")
    source = base/"diagnostics/arrow-construction-200k-heavy/receipt.json"
    original = a.load(source)
    # Count-preserving negative control below mutates an emitted report row.
    # Synthetic truncation provides the missing-event boundary and is explicitly
    # not qualified by the capacity/resource auditor or written as a measurement.
    start_index = next(i for i,v in enumerate(original["phaseTiming"]["records"])
                       if v["event"]["type"] == "file-start")
    raw = deepcopy(original)
    raw["scope"] = "EXPLICIT SYNTHETIC report regression, not a measurement receipt"
    raw["phaseTiming"]["records"] = raw["phaseTiming"]["records"][:start_index+1]
    start = raw["phaseTiming"]["records"][-1]
    raw["phaseTiming"]["lastObservedAliveProcessSeconds"] = start["receivedProcessSeconds"]+2
    with tempfile.TemporaryDirectory(prefix="report-boundary-",dir=base/"tmp") as folder:
        path = Path(folder)/"invalid-synthetic-boundary.json"
        a.save_new(path,raw)
        row = dict(id="EXPLICIT-SYNTHETIC",runtime="node",features=200000,profile="evidence-heavy",seed=11,
                   candidate="TS-arrow",outcome="fail",receipt=str(path),receiptSha256=a.sha(path),
                   timing=dict(fileStages=[],unfinishedFileStage=start["event"],interruptedPhase=dict(name="prepare")))
        expected_start = start["event"]["atSeconds"]

        def validate(rows):
            a.need(len(rows) == 3, "report file-stage row inventory")
            f = rows[0]
            a.need(f["state"] == "interrupted", "unmatched file-start must not report not-reached")
            a.need(f["parentPhase"] == "prepare" and f["startSeconds"] == expected_start, "interrupted parent/start")
            a.need(all(f[key] is None for key in ["endSeconds","reportedWallSeconds","rawWallSeconds","clockToleranceSeconds"]), "no fabricated complete file duration")
            a.need(f["interruptedSecondsLowerBound"] == 0, "no liveness-derived file duration claim")
            a.near(f["lastAliveAfterStartObservationSeconds"],2,"separate parent observation interval")
            a.need(all(f["state"] == "not-reached" for f in rows[1:]), "later stages remain not-reached")

        rows = report.file_stage_rows(row)
        validate(rows)
        rejected = []
        for name,key,value in [("lost-interrupted-state","state","not-reached"),
                               ("invented-duration","reportedWallSeconds",2),
                               ("lost-parent","parentPhase",None),
                               ("invented-positive-lower-bound","interruptedSecondsLowerBound",2)]:
            changed = deepcopy(rows)
            changed[0][key] = value
            try:
                validate(changed)
            except a.AuditError as error:
                rejected.append(dict(id=name,rejected=True,error=str(error),invariant="three rows and original raw event counts unchanged"))
            else:
                raise a.AuditError("report regression not caught: "+name)
        raw["phaseTiming"]["lastObservedAliveProcessSeconds"] = start["receivedProcessSeconds"]-1
        second = Path(folder)/"no-later-observation.json"
        a.save_new(second,raw)
        changed = {**row,"receipt":str(second),"receiptSha256":a.sha(second)}
        a.need(report.file_stage_rows(changed)[0]["lastAliveAfterStartObservationSeconds"] == 0,"negative observation interval clamped")
    return dict(ok=True,scope="report boundary regression only; synthetic truncated stream is not qualification evidence",tests=6,rejected=4,
                controls=rejected,sourceReceiptSha256=a.sha(source),sourceReceipt=str(source),
                reportSha256=a.sha(Path(report.__file__)))


if __name__ == "__main__":
    import sys
    result = run()
    a.save_new(sys.argv[1],result)
    print(a.json.dumps({k:result[k] for k in ["ok","tests","rejected","scope"]}))
