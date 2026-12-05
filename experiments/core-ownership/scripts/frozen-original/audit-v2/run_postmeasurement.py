"""Run read-only hardened acceptance only after the original supervisor exits.

pidfd exit notification, no polling and no concurrent candidate processes. An
incomplete original suite stops this audit stage; never retries measurement cells.
"""
import argparse
import datetime
import os
from pathlib import Path
import select
import subprocess
import sys
import audit_common as a


def main(pid):
    base = Path("/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01")
    root = Path(__file__).resolve().parent
    try:
        fd = os.pidfd_open(pid)
    except ProcessLookupError:
        fd = None
    if fd is not None:
        try:
            select.select([fd],[],[])
        finally:
            os.close(fd)
    expected = ["resource-calibration-01","lifecycle-probes-01","lifecycle-sessions-01","lifecycle-audit-01","opfs-matrix-01","opfs-audit-01","campaign-01","campaign-audit-01"]
    records = a.load(base/"suite-supervision.json")
    a.need([r["name"] for r in records] == expected, "original supervisor stopped before all suites; investigate/resume only unattempted work")
    a.need(all(r["exit"] == 0 for r in records if r["name"] != "opfs-matrix-01"), "original supervisor unexpected failure")
    a.need(a.load(base/"campaign/frozen-01/suite.json")["complete"] is True, "complete frozen matrix required")
    stages = [
        ("calibration",["audit_calibration.py",str(base/"lifecycle/calibration-01"),str(root/"calibration.json")]),
        ("installed",["audit_installed.py",str(base/"installed/server-01"),str(root/"installed.json")]),
        ("lifecycle",["audit_lifecycle.py",str(base/"lifecycle"),str(root/"lifecycle.json")]),
        ("browser",["audit_browser.py",str(base/"browser/opfs-matrix-01"),str(root/"browser.json")]),
        ("capacity",["audit_capacity.py",str(base/"campaign/frozen-01"),str(root/"capacity.json")]),
        ("controls",["test_auditors.py",str(root/"controls-final.json"),"--campaign",str(base/"campaign/frozen-01")]),
        ("report",["report_gap_v2.py",str(base),str(base/"report-v2-01")]),
    ]
    outcomes = []
    env = dict(os.environ,PYTHONDONTWRITEBYTECODE="1",TMPDIR=str(base/"tmp"))
    for name,args in stages:
        start = datetime.datetime.now(datetime.timezone.utc).isoformat()
        with (root/f"{name}-postmeasurement.log").open("x") as log:
            r = subprocess.run([sys.executable,*args],cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT)
        outcome = dict(stage=name,exit=r.returncode,startedUTC=start,endedUTC=datetime.datetime.now(datetime.timezone.utc).isoformat())
        outcomes.append(outcome)
        a.save_new(root/f"postmeasurement-{name}.json",outcome)
        print(a.json.dumps(outcome),flush=True)
        a.need(r.returncode == 0,"hardened acceptance failed: "+name)
    a.save_new(root/"postmeasurement-complete.json",dict(ok=True,stages=outcomes,scope="read-only audit/report completion; measured source remains frozen; no final seal/commit claimed"))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--after-pid",type=int,required=True)
    args = p.parse_args()
    main(args.after_pid)
