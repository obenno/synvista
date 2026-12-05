"""Report-only generation: auditable per-cell totals/tables and requirement ledger.

Requires complete generation-2 audits; never turns unfinished work into a pass.
Outputs to a fresh external report directory while measured source is frozen.
"""
import argparse
import csv
import statistics
from collections import Counter, defaultdict
from pathlib import Path
import audit_common as a


def status_outcomes(outcomes):
    return "closed" if outcomes.get("fail",0) == outcomes.get("skip",0) == 0 else "partial"


def requirement(id, requirement, status, code, tests, receipts, remaining, scope):
    a.need(status in ["closed","partial","blocked"], "requirement status")
    return dict(id=id,requirement=requirement,status=status,code=code,tests=tests,receipts=receipts,
                remainingCondition=remaining,evidenceScope=scope)


def requirement_map(capacity,browser,lifecycle,controls,evidence):
    r = []
    def add(*args):
        r.append(requirement(*args))
    cap = [str(evidence/"audit-v2/capacity.json")]
    life = [str(evidence/"audit-v2/lifecycle.json")]
    web = [str(evidence/"audit-v2/browser.json")]
    add("G01-full-oracles","Full input-derived equality, summary/all120 counts, geometry, fingerprint and retained freezing before/after final release",
        status_outcomes(capacity["outcomes"]),["consumers/capacity-oracle.mjs","scripts/qualify-capacity.mjs","scripts/json-identity.mjs"],
        ["test/capacity-oracle.test.mjs","test/generator.test.mjs"],cap,
        "Every frozen cell must complete under unchanged budgets; failures retain incomplete qualification.","Node/Bun five-seed campaign; browser identities/timing separately mapped")
    add("G02-five-seeds","Seeds11/23/37/51/71 realized end-to-end; unsupported workload rejects before allocation","closed",
        ["consumers/benchmark-input.mjs","consumers/generate.mjs","scripts/gap-campaign-plan.mjs"],
        ["test/gap-campaign.test.mjs","test/generator.test.mjs","test/amendment-cap.test.mjs"],cap,"None for admission/plan implementation; outcome qualification remains G01/G04.","60 planned cases/300 single attempts; realized hashes cross-checked where completed")
    add("G03-arrow-allocation","Avoid repeated Arrow Vector/sparse-view allocations and construction-time backing decodes without caching demanded rows","closed",
        ["adapters/arrow.mjs","src/core.ts"],["test/arrow-vector-access.test.mjs","test/arrow-decoded-ownership.test.mjs"],
        [str(evidence/"logs"),*cap],"None for regression fix; this does not assert 200k-heavy capacity closure.","Red/green allocation boundary regressions plus backing-read semantic checks")
    add("G04-capacity","Complete original full semantics and compressed storage under6GiB/300s fixed policy",
        status_outcomes(capacity["outcomes"]),["scripts/capacity-process.mjs","scripts/gap-campaign.mjs","adapters/storage-node.mjs","adapters/parquet.mjs"],
        ["test/file-storage.test.mjs","test/capacity-timing.test.mjs"],cap,"All failed/skipped cells require separately frozen new-generation measurements; no budget/workload/compression reductions.","Shared-host correctness/capacity diagnostics; no performance winner")
    add("G05-owned-files","OS-file borrowed isolation, immutable retained results, compressed close/reopen and cleanup","closed",
        ["adapters/storage-node.mjs","adapters/files-node.mjs","adapters/arrow-ipc.mjs"],
        ["test/file-storage.test.mjs","test/arrow-file-prefix.test.mjs","test/storage.test.mjs"],
        [str(evidence/"logs/private-test-node-01.log"),str(evidence/"logs/private-test-bun-01.log"),*cap],
        "Capacity failures remain separate; successful disposed bytes cannot be rehashed post-run.","Node/Bun fixture contracts; recorded success inventories versus retained failure rehash")
    add("G06-resource-observer","Raw procfs process/thread scope, cadence, CPU lower bounds, cancellation settlement and bounded lifecycle observation","closed",
        ["scripts/resource-observer.mjs","scripts/capacity-process.mjs","scripts/calibrate-resources.mjs"],
        ["test/resource-observer.test.mjs","test/capacity-timing.test.mjs"],[str(evidence/"lifecycle/calibration-01"),*cap,*life],
        "None for sampled instrumentation; exact memory qualification is G07.","RSS includes threads; tree sums may double-count shared pages; never add overlapping heap/external/Wasm counters")
    add("G07-exact-memory","Qualified exact retained/process-tree peak memory","blocked",
        ["scripts/resource-observer.mjs"],["test/resource-observer.test.mjs"],[str(evidence/"lifecycle/calibration-01"),*cap],
        "Provide controlled host/private delegated controller and validated peak/retention instrumentation with cache/swap/short-lived-process scope.","Shared host, uncontrolled caches/swap, sampled gaps and tail; released roots do not imply GC")
    add("G08-sessions","Full unshortened Short/Interactive100/Reuse1000/Revisions10 sessions and independent completed replay",
        status_outcomes(lifecycle["sessionOutcomes"]),["consumers/completed-session.mjs","consumers/completed-replay.mjs","scripts/qualify-lifecycle.mjs"],
        ["test/completed-session.test.mjs"],life,"Failed/skipped sessions need new source-generation evidence with original action schedule; five-seed/all-profile lifecycle qualification absent.","150 cells, balanced/seed11 only; per-session API details not emitted, completed-session/replay phases only")
    add("G09-nonempty-history","Useful nonempty previous-three retained revisions and full result equality/immutability through final release","partial",
        ["consumers/completed-session.mjs:52-57,110-129,135-139","consumers/completed-replay.mjs:46-53","scripts/lifecycle-probe.mjs:49-75"],
        ["test/completed-session.test.mjs","test/capacity-oracle.test.mjs"],life+web,
        "Later frozen ancillary generation: explicit nonempty retainedRequest, positive cardinality witnesses, unchanged action schedule, input-derived equality and deep freeze across previous3 and after final release at all declared scales/candidates.",
        "c2161ec generated requests[0] empty at every scale; proves store pinning/release and empty revision outputs. Tiny broad replay and requests[3] probes separately prove nonempty content.")
    add("G10-installed-server","Packed Node ESM, Bun ESM/source TS and positive/negative declarations","closed",
        ["scripts/qualify-storage-hosts.mjs","scripts/audit-v2/installed_contract.py"],["test/declarations.test.mjs","scripts/audit-v2/test_installed_provenance.py"],[str(evidence/"installed/server-01/qualification.json"),str(evidence/"audit-v2/installed.json")],
        "Recorded functional checks accepted; complete executed-byte provenance remains partial (G19).",
        "Exact2642 recorded identities, frozen literal-generated consumers, full commands/tar/source/build/calibration inventory and2 location-bound negative diagnostics. Current compiler config equality does not supply absent historical hashes.")
    add("G11-opfs-engines","Actual compressed worker OPFS, full equality/geometry, borrowed mutation isolation and cleanup",status_outcomes(browser["outcomes"]),
        ["adapters/storage-browser.mjs","adapters/files-browser.mjs","consumers/opfs-worker.mjs"],["test/files-browser-io.test.mjs"],web,
        "Complete failed engines/cells with new frozen measurements; native Safari separate; broaden seeds/candidates if claiming full host qualification.","Chrome/Firefox; Arrow/Parquet only; capacity seed11 only; browser mocks do not qualify engines")
    add("G12-browser-timing","Browser per-API and per-file stage timing","partial",["consumers/opfs-worker.mjs","adapters/storage-browser.mjs"],[],web,
        "Implement stage hooks/disjoint timers and newly measure; elapsedMs alone cannot supply API/file tables.","Current browser has worker elapsed/process wall and sampled CPU only")
    add("G13-browser-identity","Independent browser fingerprint and serialized-input/snapshot identity acceptance","partial",
        ["consumers/opfs-worker.mjs:117-152"],[],web,"Add independent input-only acceptance then newly measure; recording p.fingerprint is not validation.","Full snapshot equality genuinely checked; independent fingerprint/serialized identity absent")
    add("G14-browser-ownership","Browser valid-hash malformed projection/prefix/manifest/overcap and accepted-work/disposal coverage","partial",
        ["consumers/opfs-worker.mjs:41-103"],["test/files-browser-io.test.mjs"],web,
        "New actual-engine tests for bounds/ordinal/citation projection mutations, clipped-prefix length, absent/duplicate tables, overcap admission and prepared-operation/selection-acquisition disposal races.",
        "Already covered: borrowed mutation isolation, delivery-hash rejection, valid-hash truncated format rejection and pending materialization before selection disposal at65-68. Do not inherit Node-only fixture coverage.")
    add("G15-native-safari","Native Safari installed OPFS qualification","blocked",["scripts/qualify-opfs.mjs"],[],web,
        "Native macOS/Safari host and fresh real-engine receipts.","Linux host; no emulated Safari claim")
    add("G16-historical","Original immutable provenance, local-study approval and canonical biological artifacts","blocked",
        ["scripts/reacquire-history.py","provenance.json"],[],[str(evidence/"historical/missing-handoff.json")],
        "Supply exact24 original IDs/hash-bound bytes in a new external evidence directory, then requalify representative dataset. No replacement approvals or reconstructed pins.","97/121 verified; search permissions and older unverified seals disclosed")
    add("G17-independent-audit","Hardened failure/source/resource/raw-phase/file/individual-receipt acceptance and count-preserving mutation regressions","closed",
        ["scripts/audit-v2/audit_common.py","scripts/audit-v2/audit_capacity.py","scripts/audit-v2/audit_lifecycle.py","scripts/audit-v2/audit_browser.py"],
        ["scripts/audit-v2/test_auditors.py"],cap+life+web+[controls],
        "None for recorded generation2 acceptance; missing runtime telemetry and source after-seals remain explicit limits.","Parent's5 INVALID SYNTHETIC regressions rejected plus actual-receipt mutations; earlier auditor outputs preserved")
    add("G18-reporting","Per-implementation CPU/API/file-stage tables, formal mappings and complete machine ledger","closed",
        ["scripts/audit-v2/report_gap_v2.py"],["scripts/audit-v2/test_auditors.py"],cap+life+web,
        "Evidence seal and separate report commit finalized after all writes.","Failed full totals null; sampled failure CPU lower bounds; nested file detail never added to APIs; missing browser telemetry null")
    add("G19-executed-provenance","Complete consumed page/consumer/declaration/config/tool/dependency byte identities and before/after inventories","partial",
        ["scripts/qualify-storage-hosts.mjs","scripts/qualify-opfs.mjs","scripts/audit-v2/audit_installed.py","scripts/audit-v2/installed_contract.py","scripts/audit-v2/audit_browser.py"],
        ["scripts/audit-v2/test_installed_provenance.py"],[str(evidence/"audit-v2/installed.json"),*web],
        "Later frozen runners must record every consumed generated/config/tool/dependency identity before and after. Original absent pins cannot be retrofitted.",
        "Server:3 compiler configs and invoked compiler/npm/build tooling absent from original hash map; selected dependency coverage only. Browser:index.html written after identities; declaration TS/configs and compiler/build tools omitted. Rehashing recorded keys does not mean complete executed-byte provenance.")
    return r


def fmt(v):
    return "null" if v is None else f"{v:.6f}" if isinstance(v,float) else str(v)


def md_table(lines,heads,rows):
    lines += ["| "+" | ".join(heads)+" |","|"+"|".join("---" for _ in heads)+"|"]
    for row in rows:
        lines.append("| "+" | ".join(fmt(v).replace("|","\\|").replace("\n"," ") for v in row)+" |")


def write_csv(path,fields,rows):
    with path.open("x",newline="") as f:
        writer = csv.DictWriter(f,fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def file_stage_rows(r):
    """Preserve open file-start evidence; never fabricate a completed duration.

    Only zero is asserted as a file-operation duration lower bound when no end
    event exists. The parent can establish a positive process-observation interval
    after receiving file-start, but liveness cannot prove that the file operation
    itself continued for that interval (end telemetry might be lost at a kill).
    Report that interval separately, with its own scope, rather than relabelling
    it as elapsed file work. The original raw/audited start is retained exactly.
    """
    t = r["timing"] or {}
    completed = {f["name"]:f for f in t.get("fileStages",[])}
    unfinished = t.get("unfinishedFileStage")
    base = {k:r[k] for k in ["id","runtime","features","profile","seed","candidate","outcome"]}
    reception = last_live = None
    if unfinished:
        receipt = a.load(r["receipt"])
        a.need(a.sha(r["receipt"]) == r["receiptSha256"], "report raw receipt identity")
        raw = receipt["phaseTiming"]
        matching = [record for record in raw["records"] if record["event"] == unfinished]
        a.need(len(matching) == 1 and unfinished["type"] == "file-start", "unfinished file raw start binding")
        a.need(r["outcome"] == "fail" and unfinished["name"] not in completed, "unfinished file cannot be completed or successful")
        parent = t.get("interruptedPhase")
        a.need(parent and parent["name"] == unfinished["parentPhase"], "unfinished file parent binding")
        reception = matching[0]["receivedProcessSeconds"]
        last_live = raw["lastObservedAliveProcessSeconds"]
    rows = []
    for name in ["file-encode-compress-write","file-reopen-read-decode","file-cleanup"]:
        f = completed.get(name)
        open_stage = unfinished if unfinished and unfinished["name"] == name else None
        observation = max(0,last_live-reception) if open_stage and last_live is not None else None
        rows.append(dict(**base,stage=name,parentPhase=f["parentPhase"] if f else open_stage["parentPhase"] if open_stage else None,
                         state=f["state"] if f else "interrupted" if open_stage else "not-reached" if r["candidate"] in a.IDS[-2:] else "not-applicable",
                         startSeconds=f["startSeconds"] if f else open_stage["atSeconds"] if open_stage else None,
                         endSeconds=f["endSeconds"] if f else None,
                         reportedWallSeconds=f["reportedWallSeconds"] if f else None,
                         rawWallSeconds=f["rawWallSeconds"] if f else None,
                         interruptedSecondsLowerBound=0 if open_stage else None,
                         lowerBoundBasis="zero only: file-start observed, no end; process liveness does not establish continued file work" if open_stage else None,
                         startReceivedProcessSeconds=reception if open_stage else None,
                         lastAliveAfterStartObservationSeconds=observation,
                         observationScope="parent start reception to last positive-RSS sample; not a file-duration lower bound" if open_stage else None,
                         clockToleranceSeconds=f["clockToleranceSeconds"] if f else None,receipt=r["receipt"]))
    return rows


def report(evidence,output):
    evidence,output = Path(evidence),Path(output)
    paths = {name:evidence/"audit-v2"/(name+".json") for name in ["capacity","lifecycle","browser"]}
    audits = {key:a.load(path) for key,path in paths.items()}
    a.need(all(v["ok"] is True and v["auditGeneration"] == 2 and v["measuredHead"] == a.HEAD for v in audits.values()), "complete hardened audits required")
    capacity,lifecycle,browser = [audits[k] for k in ["capacity","lifecycle","browser"]]
    installed_audit,calibration_audit = [a.load(evidence/"audit-v2"/(name+".json")) for name in ["installed","calibration"]]
    a.need(installed_audit["ok"] and calibration_audit["ok"] and all(v["fullArtifactRehash"] for v in [installed_audit,calibration_audit,browser]), "complete rehash of recorded installed/calibration/browser artifact scopes required")
    a.need(installed_audit["fullExecutedByteProvenance"] is False and browser["fullExecutedByteProvenance"] is False,
           "original missing executed-byte provenance must remain explicit")
    a.need(capacity["cells"] == 300 and browser["cells"] == 28 and len(lifecycle["sessions"]) == 150 and len(lifecycle["probes"]) == 40, "full matrices before final report")
    controls_path = evidence/"audit-v2/controls-final.json"
    controls = a.load(controls_path)
    a.need(controls["ok"] is True and controls["fullCampaignControls"] is True, "hardened actual-campaign regression controls")
    for audit in audits.values():
        for name,digest in audit["auditorHashes"].items():
            a.need(a.sha(Path(__file__).parent/name) == digest, "auditor generation drift")
    for audit in [installed_audit,calibration_audit]:
        for name,digest in audit["auditorHashes"].items():
            a.need(a.sha(Path(__file__).parent/name) == digest, "ancillary auditor generation drift")
    for name,digest in controls["auditorHashes"].items():
        a.need(a.sha(Path(__file__).parent/name) == digest, "control generation drift")
    output.mkdir()
    history,installed,checks = [a.load(evidence/p) for p in ["historical/missing-handoff.json","installed/server-01/qualification.json","logs/final-checks.json"]]
    requirements = requirement_map(capacity,browser,lifecycle,str(controls_path),evidence)
    totals,api_rows,file_rows = [],[],[]
    for r in capacity["rows"]:
        t = r["timing"]
        resources = r["resources"]
        cpu = resources.get("processCpuSeconds")
        lower = resources["sampledCpuSeconds"]
        base = {k:r[k] for k in ["id","runtime","features","profile","seed","candidate","outcome"]}
        totals.append(dict(**base,processWallSeconds=r["wallSeconds"],workerBodyWallSeconds=(t or {}).get("workerBodyWallSeconds"),
                           apiTotalSeconds=(t or {}).get("totalProcessingSeconds"),
                           oracleTotalSeconds=t["completedCategoryWallSeconds"]["oracle"] if r["outcome"] == "pass" else None,
                           overheadTotalSeconds=t["completedCategoryWallSeconds"]["overhead"] if r["outcome"] == "pass" else None,
                           processCpuUserSeconds=cpu["userSeconds"] if cpu else None,processCpuSystemSeconds=cpu["systemSeconds"] if cpu else None,
                           processCpuTotalSeconds=cpu["totalSeconds"] if cpu else None,
                           sampledTreeCpuUserLowerBound=lower["userSeconds"],sampledTreeCpuSystemLowerBound=lower["systemSeconds"],
                           sampledTreeCpuTotalLowerBound=lower["totalSeconds"],sampledRootRssBytes=resources["rootPeakBytes"],sampledTreeRssBytes=resources["treePeakBytes"],rssGuardScope=resources["rssGuardScope"],
                           initialGapSeconds=resources["initialGapSeconds"],maxGapSeconds=resources["maxGapSeconds"],tailGapSeconds=resources["tailGapSeconds"],failure=r["failure"],receipt=r["receipt"]))
        done = {p["name"]:p for p in (t or {}).get("completedPhases",[])}
        interrupted = (t or {}).get("interruptedPhase") or {}
        for name in a.CAPACITY_PHASES:
            p = done.get(name)
            api_rows.append(dict(**base,phase=name,category=a.category(name),state="completed" if p else interrupted.get("state","not-reached") if name == interrupted.get("name") else "not-reached",
                                 wallSeconds=p["wallSeconds"] if p else None,interruptedSecondsLowerBound=interrupted.get("elapsedSecondsLowerBound") if name == interrupted.get("name") else None,receipt=r["receipt"]))
        file_rows.extend(file_stage_rows(r))
    write_csv(output/"capacity-totals.csv",list(totals[0]),totals)
    write_csv(output/"capacity-phases.csv",list(api_rows[0]),api_rows)
    write_csv(output/"capacity-file-stages.csv",list(file_rows[0]),file_rows)
    ledger = dict(version=2,dateLabel="November 15, 2026",measuredHead=a.HEAD,baseline="bb13baaa8be0e026e46d87697c325bafca8f0d98",
                  implementationCommits=["1a0523aad0e760bbf691341c3cf4f780bc6f7992","906e8bb","c2161ec13ea361f7381b14fe1b7aa8c20ad9fde7"],
                  evidenceRoot=str(evidence),scope="Complete recorded matrices; nonexclusive-host diagnostics; no storage winner/production adoption claim",
                  requirements=requirements,capacity=capacity,lifecycle=lifecycle,browser=browser,totals=totals,phases=api_rows,fileStages=file_rows,
                  history=history,checks=checks,installedAudit=installed_audit,calibrationAudit=calibration_audit,installedReceipts=[{k:r.get(k) for k in ["id","exit","expected","error"]} for r in installed["receipts"]],
                  originalGuardScopes=dict(server="6GiB sampled root-process RSS, including threads; descendants reported separately",browser="6GiB summed sampled process-tree RSS; shared pages may be counted repeatedly",rescored=False),
                  auditControls=controls,auditHashes={str(p):a.sha(p) for p in [*paths.values(),controls_path,evidence/"audit-v2/installed.json",evidence/"audit-v2/calibration.json"]},
                  actualTimeScope=a.load(evidence/"setup/date-scope.json"),evidenceSeal="Generated only after all evidence writes; verifier output outside sealed tree")
    a.save_new(output/"gap-closure-ledger.json",ledger)
    lines = ["# CO-A isolated gap closure — November 15, 2026","",f"Measured source: `{a.HEAD}`. Baseline: `{ledger['baseline']}`.","",
             f"**Frozen capacity: 60 cases / 300 cells; {capacity['outcomes']}.**",
             f"Lifecycle:150 sessions {lifecycle['sessionOutcomes']};40 probes {lifecycle['probeOutcomes']}. Browser:28 cells {browser['outcomes']}.","",
             "All measurements are shared-host diagnostics. Failures remain failures. No storage winner, exact-memory qualification or production-adoption conclusion.","",
             "## Scope and material limitations","",
             "- Capacity:five fixed seeds × Node/Bun ×10k/100k/200k ×balanced/heavy ×five candidates, one fresh attempt/cell, fixed order, no retries.",
             "- Lifecycle:balanced/seed11 only. Generated retained-history selections use empty requests[0]; useful previous-three content remains partial. Tiny broad replay and requests[3] probes separately verify nonempty content.",
             "- Browser:Chrome/Firefox, Arrow/Parquet, capacity seed11 only. Full equality/geometry implemented. API/file timing and independent fingerprint/serialized identity acceptance absent.",
             "- Browser tests include pending materialization versus selection disposal; prepared-handle operation/selection-acquisition races and malformed projection/prefix/manifest/overcap cases remain unproven.",
             "- Native Safari unavailable;24 original historical artifacts missing. Exact retained/process-tree peaks blocked by shared-host/instrumentation scope.","",
             "- Original executed-byte provenance remains partial: server compiler/config/npm and some dependencies lack original pins; browser page/declaration/config/compiler/build-tool identities omitted. Recorded-file rehashes do not replace absent historical identities.","",
             "## Requirement ledger","", "Paths below relative to `experiments/core-ownership/`; evidence paths are absolute. Closed is scoped to its stated requirement, not blanket qualification.",""]
    md_table(lines,["Gap","Requirement","Status","Code / tests","Receipts","Remaining condition / scope"],
             [[r["id"],r["requirement"],r["status"],"; ".join(r["code"]+r["tests"]),"; ".join(r["receipts"]),r["remainingCondition"]+" "+r["evidenceScope"]] for r in requirements])
    lines += ["","## Checks","",f"Hardened auditor regressions:{controls['tests']} checks;{controls['rejected']} invalid controls rejected. Parent synthetic controls are verifier tests only. Older auditor outputs remain earlier-generation evidence.",""]
    md_table(lines,["Check","Exit","Log"],[[c["name"],c["exit"],c["log"]] for c in checks])
    lines += ["","## Frozen capacity outcomes","","Server guard:6GiB sampled root-process RSS, threads included. Descendant RSS is observed separately and was not added to this guard. Browser guard:6GiB summed process-tree RSS, potentially double-counting shared pages. Original attempts are not rescored across these scopes.",
              "3GiB reserve/admission≥9GiB;100ms target;300000ms/candidate;Node old-space5120MiB. DuckDB512MB/one thread/no spill/30000ms command watchdog. Actual cadence in ledger/CSV.",""]
    groups = defaultdict(list)
    for r in capacity["rows"]:
        groups[(r["runtime"],r["features"],r["profile"],r["candidate"])].append(r)
    matrix_rows = []
    for runtime in ["node","bun"]:
        for n in [10000,100000,200000]:
            for profile in ["balanced","evidence-heavy"]:
                row = [runtime,n,profile]
                for candidate in a.IDS:
                    values = groups[(runtime,n,profile,candidate)]
                    a.need(len(values) == 5,"report five-seed group")
                    c = Counter(v["outcome"] for v in values)
                    row.append(f"{c['pass']}P/{c['fail']}F/{c['skip']}S")
                matrix_rows.append(row)
    md_table(lines,["Runtime","Features","Profile",*a.IDS],matrix_rows)
    lines += ["","## Per-implementation CPU and elapsed totals","",
              "Successful process CPU is final process.resourceUsage (threads included), not sampled tree CPU. Failed full totals are null; only sampled cumulative CPU lower bounds are shown. Medians below include successes only and cannot rank implementations on this shared host.",""]
    cpu_rows = []
    for runtime in ["node","bun"]:
        for candidate in a.IDS:
            rows = [r for r in totals if r["runtime"] == runtime and r["candidate"] == candidate]
            passed = [r for r in rows if r["outcome"] == "pass"]
            failed = [r for r in rows if r["outcome"] == "fail"]
            med = lambda key:statistics.median(r[key] for r in passed) if passed else None
            cpu_rows.append([runtime,candidate,len(passed),len(failed),sum(r["outcome"] == "skip" for r in rows),med("processWallSeconds"),med("apiTotalSeconds"),med("processCpuUserSeconds"),med("processCpuSystemSeconds"),med("processCpuTotalSeconds"),sum(r["sampledTreeCpuTotalLowerBound"] for r in failed)])
    md_table(lines,["Runtime","Candidate","Pass","Fail","Skip","Median wall s","Median API s","Median CPU user s","Median CPU system s","Median CPU total s","Failed sampled CPU Σ lower bound s"],cpu_rows)
    lines += ["","### Complete per-cell totals","","All300 rows; machine-exact numbers and scopes in `capacity-totals.csv` and ledger. Failed oracle/overhead/API/worker totals are null even when some phases completed.",""]
    md_table(lines,["Case","Candidate","Outcome","Wall s","Worker s","API s","Oracle s","Overhead s","CPU user s","CPU system s","Sampled tree CPU lower bound s","Root RSS bytes"],
             [[r[k] for k in ["id","candidate","outcome","processWallSeconds","workerBodyWallSeconds","apiTotalSeconds","oracleTotalSeconds","overheadTotalSeconds","processCpuUserSeconds","processCpuSystemSeconds","sampledTreeCpuTotalLowerBound","sampledRootRssBytes"]] for r in totals])
    lines += ["","## Per-implementation API / oracle / overhead phases","","Completed-phase samples include completed prefixes of failures; they are not full failed totals. Every cell ×27phase state/value retained in `capacity-phases.csv` (8100rows).",""]
    for runtime in ["node","bun"]:
        lines += ["",f"### {runtime}",""]
        phase_table = []
        for phase in a.CAPACITY_PHASES:
            row = [phase,a.category(phase)]
            for candidate in a.IDS:
                values = [r["wallSeconds"] for r in api_rows if r["runtime"] == runtime and r["candidate"] == candidate and r["phase"] == phase and r["state"] == "completed"]
                row.append(f"n={len(values)}; median={statistics.median(values):.6f}s; sum={sum(values):.6f}s" if values else "n=0; null")
            phase_table.append(row)
        md_table(lines,["Phase","Category",*a.IDS],phase_table)
    lines += ["","## Per-implementation file stages","","Nested nonexclusive detail within prepare/dispose-selection; never add to API or worker totals. Adapter and fd3 clocks have different callback boundaries; audit tolerance10ms+0.1% of raw interval, both values retained. Node DuckDB upstream call sizes are distinct from64KiB adapter/hash chunks.",
              "An unmatched file-start is interrupted, not not-reached. Start/parent are preserved; completed end/durations are null. Its conservative file-duration lower bound is0: process liveness alone cannot prove continued file work. Start-reception to last-alive observation interval is retained separately in CSV/ledger and is not file duration.",""]
    md_table(lines,["Case","Candidate","Outcome","Stage","Parent","State","Start s","End s","Reported s","Raw fd3 s","Interrupted lower bound s"],
             [[r[k] for k in ["id","candidate","outcome","stage","parentPhase","state","startSeconds","endSeconds","reportedWallSeconds","rawWallSeconds","interruptedSecondsLowerBound"]] for r in file_rows if r["candidate"] in a.IDS[-2:]])
    lines += ["","## Lifecycle and probes","",lifecycle["scope"],"",lifecycle["retainedHistoryStatus"],""]
    md_table(lines,["Runtime","Features","Candidate","Session","Outcome","Wall s","Sampled CPU lower bound s","Failure"],
             [[r["runtime"],r["features"],r["candidate"],r["name"],r["outcome"],r["wallSeconds"],r["resources"]["sampledCpuSeconds"]["totalSeconds"],r["failure"]] for r in lifecycle["sessions"]])
    md_table(lines,["Runtime","Features","Candidate","Outcome","Wall s","Sampled CPU lower bound s","Failure"],
             [[r["runtime"],r["features"],r["candidate"],r["outcome"],r["wallSeconds"],r["resources"]["sampledCpuSeconds"]["totalSeconds"],r["failure"]] for r in lifecycle["probes"]])
    lines += ["","## Browser actual outcomes","",browser["scope"],"","Per-API/per-file stages are null (unmeasured). CPU is sampled process-tree lower bound on all cells, never an exact total. Individual receipts, aggregate results, runner, tarball, recorded module/executable identities and admission are bound by audit. The6GiB guard uses summed process-tree RSS.",
              "Historical provenance omissions: index.html is created after identities.json; declaration TS/config files and compiler/npm/Vite/build-tool identities are outside the recorded inventory. No before/after inventory pair. These omissions remain partial even when every recorded key rehashes.",""]
    md_table(lines,["Host","Format","Mode","Features","Profile","Outcome","Wall s","Worker s","CPU sampled lower bound s","Failure","Version"],
             [[r["host"],r["format"],r["mode"],r.get("features"),r.get("profile"),r["outcome"],r["wallSeconds"],r.get("workerElapsedSeconds"),(r.get("resources") or {}).get("sampledCpuSeconds",{}).get("totalSeconds"),r["failure"],r.get("version")] for r in browser["rows"]])
    lines += ["","## Exact missing-artifact handoff","",f"Verified{history['verified']}/{history['total']}; missing{len(history['missing'])}. Supply original bytes in a new external evidence directory. No substituted approval, live text or reconstructed canonical artifact satisfies original hashes.",""]
    md_table(lines,["ID","Expected SHA256","Original path"],[[r["id"],r["expectedSha256"],r["originalPath"]] for r in history["missing"]])
    lines += ["","## Source, evidence and handoff boundaries","",f"Evidence root:`{evidence}`. Auditor generation2 is external during frozen measurements; its hashes are recorded in each audit. Historical audits/failed attempts preserved.",
              "Installed server acceptance binds exact recorded inventory, all shipped tracked members to immutable blobs, shipped build members to recorded hashes/current dist, generated consumers to frozen literals, and exact pack/install/compiler commands. Compiler configs match current frozen-runner semantics but lack original recorded digests. Compiler/npm/build tools and some transitive dependencies lack historical byte identities; complete executed-byte provenance is not claimed.",
              "Successful storage files were disposed; inventory digest consistency is not a post-run rehash. Failed residual bytes are independently rehashed. Ancillary source.json is a pre-run seal; no absent after-seal is invented.",
              "Report label follows local November15,2026 instructions; host-emitted UTC timestamps are preserved exactly in receipts/date-scope.json. Final implementation/audit/report commits and all-evidence manifest/SHA256SUMS digests belong in the completion handoff after all writes.",""]
    (output/"GAP-CLOSURE-2026-11-15.md").write_text("\n".join(lines))
    return dict(ok=True,report=str(output),capacity=capacity["outcomes"],browser=browser["outcomes"],sessions=lifecycle["sessionOutcomes"],probes=lifecycle["probeOutcomes"],requirements=dict(Counter(r["status"] for r in requirements)),tables=dict(totals=len(totals),phases=len(api_rows),fileStages=len(file_rows)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("evidence")
    parser.add_argument("output")
    args = parser.parse_args()
    print(a.json.dumps(report(args.evidence,args.output)))
