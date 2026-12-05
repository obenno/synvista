"""Read-only actual-receipt mutations and parent's INVALID SYNTHETIC regressions.

No candidate execution. Old diagnostic schemas exercise individual supported
audit layers only; missing fields are never fabricated into qualification data.
"""
import argparse
from copy import deepcopy
from pathlib import Path
import audit_common as a
import audit_capacity as capacity
import audit_lifecycle as lifecycle
import audit_browser as browser
import audit_calibration as calibration
import test_report_interruption as report_interruption
import test_installed_provenance as installed_provenance

EVIDENCE = Path("/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01")
PARENT = Path("/data/tmp/opencode/synvista-co-a-gap-parent-review-01/auditor-negative-controls-c2161ec")


def run(campaign=None):
    receipts, results = {}, []

    def read(path):
        path = Path(path)
        receipts[str(path)] = a.sha(path)
        return a.load(path)

    def record(name, action, reject=False, scope="actual-receipt mutation", invariant=None, error_contains=None):
        try:
            action()
        except (a.AuditError, KeyError, ValueError, TypeError, FileNotFoundError) as error:
            if not reject:
                raise
            if error_contains:
                a.need(error_contains in str(error), f"wrong rejection for {name}: {error}")
            results.append(dict(id=name,ok=True,rejected=True,error=str(error),scope=scope,invariant=invariant))
        else:
            a.need(not reject, "invalid control was accepted: "+name)
            results.append(dict(id=name,ok=True,rejected=False,scope=scope))

    # Capacity success schema differs before c2161ec, so phase/storage baselines
    # are deliberately accepted at those boundaries, not as campaign cells.
    storage_receipts = {}
    for name,format in [("arrow-view-100k-heavy","arrow"),("parquet-200k-heavy","parquet")]:
        original = read(EVIDENCE/"diagnostics"/name/"receipt.json")
        output = a.json.loads(original["stdout"])
        spec = {k:output[k] for k in ["features","profile","seed"]}
        view = {**original,"output":output,"outcome":"pass"}
        record(name+"-real-phases",lambda v=view:a.phases(v,a.CAPACITY_PHASES,True),scope="actual diagnostic raw phase baseline; no whole-receipt qualification")
        record(name+"-real-inventory",lambda s=output["storeInventory"]["storage"],p=spec,f=format:a.storage(s,p,f),scope="actual diagnostic inventory baseline; no missing resource fields synthesized")
        storage_receipts[format] = (view,spec)
    arrow,spec = storage_receipts["arrow"]
    parquet,pspec = storage_receipts["parquet"]
    for name,mutate in [
        ("file-end-name",lambda e:e.__setitem__("name","file-cleanup")),
        ("file-wall",lambda e:e.__setitem__("wallSeconds",e["wallSeconds"]+1)),
        ("file-parent",lambda e:e.__setitem__("parentPhase","snapshot-export")),
        ("file-duplicate-start",lambda e:e.__setitem__("type","file-start")),
    ]:
        changed = deepcopy(arrow)
        events = [r["event"] for r in changed["phaseTiming"]["records"] if r["event"]["type"] == "file-complete"]
        mutate(events[0])
        # Synchronize duplicated telemetry so rejection cannot be credited merely
        # to a raw/aggregate mismatch; preserve event/phase/sample counts.
        changed["phaseTiming"]["fileDetails"] = [{**r["event"],"receivedProcessSeconds":r["receivedProcessSeconds"]} for r in changed["phaseTiming"]["records"] if r["event"]["type"].startswith("file-")]
        changed["output"]["timing"]["fileDetails"] = [r["event"] for r in changed["phaseTiming"]["records"] if r["event"]["type"].startswith("file-")]
        record(name,lambda r=changed:a.phases(r,a.CAPACITY_PHASES,True),True,invariant="raw event, file-detail, phase and sample counts unchanged; duplicated file streams synchronized")
    for name,format,mutate in [
        ("duplicate-table","arrow",lambda s:s["files"][1].__setitem__("name",s["files"][0]["name"])),
        ("swapped-row-counts","arrow",lambda s:(s["files"][8].__setitem__("rows",s["files"][8]["rows"]+1),s["files"][9].__setitem__("rows",s["files"][9]["rows"]-1))),
        ("auxiliary-flag","arrow",lambda s:s["files"][-1].__setitem__("auxiliary",False)),
        ("file-hash","arrow",lambda s:s["files"][8].__setitem__("sha256","x"*64)),
        ("arrow-batches","arrow",lambda s:s["verification"][8].__setitem__("recordBatches",1)),
        ("arrow-no-compression","arrow",lambda s:[v.__setitem__("compressedBuffers",0) for v in s["verification"]]),
        ("parquet-group-codec","parquet",lambda s:s["verification"][8]["groups"][0].__setitem__("compression","UNCOMPRESSED")),
        ("parquet-reader-binding","parquet",lambda s:s["readerIO"][0].__setitem__("path",s["readerIO"][1]["path"])),
        ("parquet-writer-bytes","parquet",lambda s:s["files"][8]["writerIO"].__setitem__("writeBytes",1)),
    ]:
        original,specification = storage_receipts[format]
        changed = deepcopy(original["output"]["storeInventory"]["storage"])
        mutate(changed)
        record(name,lambda s=changed,p=specification,f=format:a.storage(s,p,f),True,invariant="19 inventory and verification entries retained; cardinality mutation preserves combined row count")
    failed = read(EVIDENCE/"diagnostics/arrow-construction-200k-heavy/receipt.json")
    record("actual-rss-failure",lambda:a.failure_reason(failed),scope="actual failed receipt baseline")
    for name,message in [("rss-to-timeout","capacity timeout"),("rss-to-reserve","host memory reserve"),("rss-to-invented-reason","unexplained allocation failure")]:
        changed = deepcopy(failed)
        changed["error"]["message"] = message
        expected = {"rss-to-timeout":"elapsed 300-second budget","rss-to-reserve":"low-memory sample","rss-to-invented-reason":"unsupported failure attribution"}[name]
        record(name,lambda r=changed:a.failure_reason(r),True,invariant="all raw resource samples, times, phases and outcome unchanged",error_contains=expected)
    reference = read(EVIDENCE/"diagnostics/audit-reference-10k/receipt.json")
    record("actual-reference-resource",lambda:a.resources(reference),scope="actual resource baseline")
    def guard_scopes():
        server = a.resources(reference)
        folder = EVIDENCE/"browser/opfs-fixtures-04/01-chrome-arrow-fixture-full"
        web = a.resources(read(folder/"receipt.json"),True)
        a.need(server["rssGuardCeilingBytes"] == web["rssGuardCeilingBytes"] == 6*1024**3, "original numeric RSS ceilings")
        a.need(server["rssGuardScope"] == "root-process RSS, threads included; descendants observed but not added to this guard", "original server root guard scope")
        a.need(web["rssGuardScope"] == "summed process-tree RSS, including shared-page double counting", "original browser tree guard scope")
    record("original-distinct-rss-guard-scopes",guard_scopes,scope="actual completed receipts; reporting scopes only, no rescoring")
    for name,mutate in [
        ("resource-cpu",lambda r:r["resourceObservation"]["failureCpuLowerBound"].__setitem__("userSeconds",0)),
        ("resource-admission",lambda r:r["resourceObservation"]["admission"].__setitem__("availableBytes",1)),
        ("resource-cadence",lambda r:r["resourceObservation"].__setitem__("maxGapSeconds",.00001)),
        ("resource-root-peak",lambda r:r.__setitem__("observedPeakBytes",0)),
    ]:
        changed = deepcopy(reference)
        mutate(changed)
        record(name,lambda r=changed:a.resources(r),True,invariant="raw sample count, process count, phase count and outcome unchanged")
    probe_path = EVIDENCE/"lifecycle/probes-01/node-200-TS-reference/receipt.json"
    probe = read(probe_path)
    pspec = dict(runtime="node",features=200,candidate="TS-reference")
    record("actual-probe",lambda:lifecycle.cell(probe,pspec,True),scope="actual c2161ec probe baseline")
    changed = deepcopy(probe)
    changed["command"][-1] = "10000"
    record("probe-command-spec",lambda:lifecycle.cell(changed,pspec,True),True,invariant="all receipt array sizes unchanged")
    changed = deepcopy(probe)
    changed["phaseTiming"]["records"][1]["event"]["category"] = "oracle"
    record("probe-raw-phase",lambda:lifecycle.cell(changed,pspec,True),True,invariant="raw event/phase/sample counts unchanged")
    changed = deepcopy(probe)
    changed["phaseTiming"]["records"] = []
    changed["phaseTiming"]["completedPhases"] = []
    changed["phaseTiming"]["completedCategoryWallSeconds"] = dict(processing=0,oracle=0,overhead=0)
    changed["output"]["timing"]["phases"] = []
    record("actual-probe-empty-phases",lambda:lifecycle.cell(changed,pspec,True),True,invariant="valid actual resource samples retained; distinct empty-phase control")
    source = read(EVIDENCE/"lifecycle/probes-01/source.json")
    record("actual-source-blobs",lambda:a.source_receipt(source,False),scope="actual pre-run manifest versus immutable blobs")
    changed = deepcopy(source)
    path = "experiments/core-ownership/scripts/lifecycle-probe.mjs"
    changed["hashes"][path] = "a"*64
    record("source-count-preserving-hash",lambda:a.source_receipt(changed,False),True,invariant="tracked/build/runtime manifest entry counts unchanged")
    session_path = EVIDENCE/"lifecycle/sessions-01/005-node-10000-TS-reference-Revisions10-retained/receipt.json"
    session = read(session_path)
    record("actual-full-retained-session-empty-content-scope",lambda:lifecycle.cell(session,session["spec"]),scope="actual150-matrix cell; only empty generated retained content, not useful-history qualification")
    for name,mutate in [
        ("session-incomplete-replay",lambda r:r["output"]["replay"].__setitem__("outputsVerified",202)),
        ("session-retained-check-count",lambda r:r["output"]["replay"].__setitem__("retainedVerified",23)),
        ("session-consumer-action-swap",lambda r:r["output"]["run"].__setitem__("actionsByConsumer",[101,99])),
    ]:
        changed = deepcopy(session)
        mutate(changed)
        changed["stdout"] = a.json.dumps(changed["output"])+"\n"
        record(name,lambda r=changed:lifecycle.cell(r,r["spec"]),True,invariant="sample/phase/output inventory sizes unchanged; total actions200 unchanged; stdout synchronized")
    installed_controls = installed_provenance.run()
    a.need(installed_controls["ok"], "installed provenance regression controls")
    results.extend({**control,"scope":installed_controls["scope"]} for control in installed_controls["results"])
    receipts.update(installed_controls["inputHashes"])
    record("actual-calibration-structure",lambda:calibration.audit(EVIDENCE/"lifecycle/calibration-01",False),scope="actual2s calibration resources; never a capacity timeout control")
    root = EVIDENCE/"browser/opfs-fixtures-04"
    record("actual-browser-fixtures",lambda:browser.audit(root,True,False),scope="actual complete fixture structure/runner/tar binding; full dependency rehash deferred")
    def partial_browser_provenance():
        source = browser.bindings(root,False)
        a.need(source["fullExecutedByteProvenance"] is False and source["provenanceStatus"] == "partial", "browser missing provenance cannot close")
        a.need(any("index.html" in v for v in source["limitations"])
               and any("positive.ts" in v for v in source["limitations"])
               and any("TypeScript" in v for v in source["limitations"]), "browser historical missing scopes retained")
    record("original-browser-provenance-scope",partial_browser_provenance,scope="actual completed installed browser inventory; missing historical page/config/tool identities remain partial")
    folder = root/"01-chrome-arrow-fixture-full"
    browser_receipt = read(folder/"receipt.json")
    spec = browser_receipt["spec"]
    for name,mutate in [
        ("browser-cpu",lambda r:r["resourceObservation"]["failureCpuLowerBound"].__setitem__("systemSeconds",0)),
        ("browser-command-spec",lambda r:r["command"].__setitem__(-1,r["command"][-1].replace("arrow","parquet"))),
        ("browser-table-count",lambda r:r["result"]["receipts"][0]["inventory"]["storage"]["files"][8].__setitem__("rows",6)),
        ("browser-empty-proof-object",lambda r:r["result"]["receipts"].__setitem__(0,{})),
    ]:
        changed = deepcopy(browser_receipt)
        mutate(changed)
        record(name,lambda r=changed:browser.cell(r,spec,folder,0,False),True,invariant="operation receipt count, sample count and result.ok unchanged")
    changed = deepcopy(browser_receipt)
    changed["result"]["receipts"] = []
    record("actual-browser-vacuous-list",lambda:browser.cell(changed,spec,folder,0,False),True,invariant="actual receipt with list removed; separate vacuity control",error_contains="nonempty operation receipts")
    changed = deepcopy(browser_receipt)
    changed.update(skipped=True,ok=False,reason="host-memory-preflight",admission={**changed["resourceObservation"]["admission"],"availableBytes":10*1024**3})
    record("actual-browser-false-admission-skip",lambda:browser.cell(changed,spec,folder,0,False),True,invariant="actual samples/operation arrays retained; invalid skip flag only,10GiB available",error_contains="skip admission evidence")
    # Full auditor individual/aggregate and runner checks exercised without any
    # writes: intercept decoded JSON only, leave the original evidence untouched.
    original_load = a.load
    for name,target,mutate in [
        ("browser-individual-binding",folder/"receipt.json",lambda r:r["result"].__setitem__("elapsedMs",1)),
        ("browser-runner-binding",root/"identities.json",lambda r:r.__setitem__("runner","a"*64)),
    ]:
        def altered(path, target=target, mutate=mutate):
            value = original_load(path)
            if Path(path) == target:
                mutate(value)
            return value
        try:
            a.load = altered
            record(name,lambda:browser.audit(root,True,False),True,invariant="all matrix/sample/file inventory counts unchanged; originals read-only")
        finally:
            a.load = original_load
    for name,file,action,error in [
        ("parent-one-second-timeout","invalid-one-second-timeout.json",a.failure_reason,"elapsed 300-second budget"),
        ("parent-zero-sample-rss","invalid-zero-sample-rss-failure.json",a.failure_reason,"threshold crossing"),
        ("parent-vacuous-lifecycle","invalid-empty-lifecycle-resource-pass.json",lifecycle.resources,"nonempty resource samples"),
    ]:
        invalid = read(PARENT/file)
        record(name,lambda r=invalid,f=action:f(r),True,scope="parent INVALID SYNTHETIC verifier regression only",error_contains=error)
    for name in ["synthetic-opfs","synthetic-opfs-empty-success"]:
        for path in (PARENT/name).iterdir():
            if path.is_file():
                receipts[str(path)] = a.sha(path)
        record("parent-"+name,lambda p=PARENT/name:browser.audit(p),True,scope="parent INVALID SYNTHETIC verifier regression only")
    report_controls = report_interruption.run()
    a.need(report_controls["ok"], "interrupted-file report controls")
    results.append(dict(id="report-interrupted-file-boundary",ok=True,rejected=False,scope=report_controls["scope"]))
    results.append(dict(id="report-no-later-liveness-boundary",ok=True,rejected=False,scope=report_controls["scope"]))
    results.extend({**control,"ok":True,"scope":report_controls["scope"]} for control in report_controls["controls"])
    unavailable = []
    if campaign:
        campaign = Path(campaign)
        suite = read(campaign/"suite.json")
        a.need(suite["complete"] is True and suite["cellCount"] == 300, "actual full campaign controls require completed matrix")
        positives = {}
        for case in suite["cases"]:
            for item in case["results"]:
                if item["outcome"] == "pass" and item["candidate"] not in positives:
                    positives[item["candidate"]] = read(campaign/item["receipt"])
        for candidate in a.IDS:
            if candidate not in positives:
                unavailable.append(candidate)
                continue
            original = positives[candidate]
            record("frozen-actual-success-"+candidate,lambda r=original:capacity.cell(r,r["spec"]),scope="actual frozen campaign successful whole-cell baseline")
            for name,mutate in [
                ("inventory-count-transfer",lambda r:(r["output"]["counts"].__setitem__("features",r["output"]["counts"]["features"]+1),r["output"]["counts"].__setitem__("observations",r["output"]["counts"]["observations"]-1))),
                ("snapshot-identity",lambda r:r["output"].__setitem__("snapshotSha256","a"*64)),
                ("retained-revision",lambda r:(r["output"]["verification"]["retainedVerification"].__setitem__("revision","wrong"),r["output"]["verification"]["releasedVerification"].__setitem__("revision","wrong"))),
                ("geometry-command-count",lambda r:r["output"]["verification"]["geometryVerification"].__setitem__("commands",1)),
            ]:
                changed = deepcopy(original)
                mutate(changed)
                changed["stdout"] = a.json.dumps(changed["output"])+"\n"
                record("frozen-"+candidate+"-"+name,lambda r=changed:capacity.cell(r,r["spec"]),True,
                       invariant="all receipt sample/event/inventory list counts unchanged; stdout synchronized; original receipt preserved")
    for path,digest in receipts.items():
        a.need(a.sha(path) == digest, "control modified original receipt")
    return dict(ok=True,auditGeneration=2,tests=len(results),rejected=sum(r["rejected"] for r in results),
                scope="auditor regressions only; no synthetic control is qualification evidence",results=results,
                inputHashes=receipts,fullCampaignControls=bool(campaign),unavailableActualBaselines=unavailable,
                reportInterruptionControls=report_controls,
                installedProvenanceControls=installed_controls,
                auditorHashes={p.name:a.sha(p) for p in Path(__file__).parent.glob("*.py")})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("--campaign")
    args = parser.parse_args()
    result = run(args.campaign)
    a.save_new(args.output,result)
    print(a.json.dumps({k:result[k] for k in ["ok","tests","rejected","scope"]}))
