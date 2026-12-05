"""Generate the handoff from independently audited receipts, never expected wins."""
import json
from pathlib import Path
import sys
import hashlib
from collections import Counter, defaultdict

evidence=Path(sys.argv[1]).resolve()
campaign=Path(sys.argv[2]).resolve()
root=Path(__file__).resolve().parents[1]
load=lambda p:json.loads(p.read_text())
capacity=load(campaign/"audit.json")
freeze=load(campaign/"freeze.json")
browser=load(evidence/"browser/opfs-matrix-01/audit.json")
lifetimes=load(evidence/"lifecycle/audit.json")
history=load(evidence/"historical/missing-handoff.json")
installed=load(evidence/"installed/server-01/qualification.json")
checks=load(evidence/"logs/final-checks.json")
assert capacity["ok"] and browser["ok"] and lifetimes["ok"]
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
ledger=dict(version=1,scope="CO-A isolated gap closure; actual complete matrices; nonexclusive-host diagnostic evidence",baseline="bb13baaa8be0e026e46d87697c325bafca8f0d98",implementationCommit=freeze["expectedHead"],evidenceRoot=str(evidence),campaignRoot=str(campaign),capacity=capacity,browser=browser,lifetimes=lifetimes,checks=checks,installedReceipts=[{k:r.get(k) for k in ["id","exit","ok","expected","error"]} for r in installed["receipts"]],history=history,blockers=["Native Safari unavailable: Linux execution host, no native macOS host supplied.","Exact retained/process-tree peaks unqualified: shared host, uncontrolled caches/swap, sampled cadence and missing short-lived processes; no established private delegated memory controller.","Representative biological requalification blocked by original approval/canonical dataset/report/output-manifest identities.","Capacity/lifecycle/browser failures remain failed gates; no shortened replacement, storage winner or production-adoption claim."],auditHashes={str(p.relative_to(evidence)):sha(p) for p in [campaign/"audit.json",evidence/"browser/opfs-matrix-01/audit.json",evidence/"lifecycle/audit.json"]})
(root/"gap-closure-ledger.json").write_text(json.dumps(ledger,indent=2)+"\n")
lines=["# CO-A isolated gap closure — November 15, 2026","",f"Measured implementation: `{freeze['expectedHead']}`. Baseline: `{ledger['baseline']}`.","",f"**Frozen capacity campaign: {capacity['cases']} cases / {capacity['cells']} cells; {capacity['outcomes']['pass']} passed, {capacity['outcomes']['fail']} failed, {capacity['outcomes']['skip']} skipped.**", "", "Independent Python audit reconstructed raw fd3 phases and checked arithmetic, identities, chronology, residual files and the frozen matrix. Shared-host diagnostics do not establish a performance winner, exact memory peak or adoption approval.","",f"Evidence: `{evidence}`. Campaign: `{campaign}`. Machine ledger: `gap-closure-ledger.json`.","", "## Implementation and validation", "", "- Full original-input retained equality/deep freezing before/after final release; complete geometry, all 120 counts and summary; input-only fingerprint, snapshots and five fixed seeds.","- Arrow payload wrappers/collection views reused; indexes built from validated construction rows. No decoded-row cache. Parquet full snapshot reconstructed in 2048-row batches.","- Actual installed worker-only OPFS, LZ4/ZSTD3, bounded IO, delivery-hash and malformed-format rejection, borrowed mutation isolation, full retained replay.","- Raw process-tree/cadence/failure-CPU observations, cancellation/process-group ownership, unshortened lifetime sessions and bounded calibration. Overlapping counters are never added to assert exact peaks.","", "### Checks", "", "| Check | Exit | Log |", "|---|---:|---|"]
for c in checks:lines.append(f"| {c['name']} | {c['exit']} | `{c['log']}` |")
lines += ["","## Frozen capacity matrix","","Policy: 6 GiB sampled RSS; 3 GiB reserve / admission ≥9 GiB; 100 ms target; 300000 ms/candidate; Node 5120 MiB old-space; DuckDB512MB/one thread/no spill/30000ms commands. Five seeds × two runtimes × three sizes × two profiles × five candidates; sequential fresh processes, one attempt/cell, zero retries.","","| Runtime / size / profile | Reference | Row optimized | Store optimized | Arrow | Parquet |","|---|---:|---:|---:|---:|---:|"]
ids=["TS-reference","TS-row-optimized","TS-store-optimized","TS-arrow","TS-parquet-db"]
group=defaultdict(list)
for r in capacity["rows"]:group[(r["runtime"],r["features"],r["profile"],r["candidate"])].append(r)
for runtime in ["node","bun"]:
    for n in [10000,100000,200000]:
        for p in ["balanced","evidence-heavy"]:
            row=[]
            for id in ids:
                values=group[(runtime,n,p,id)];assert len(values)==5
                counts=Counter(x["outcome"] for x in values)
                row.append(f"{counts['pass']} P / {counts['fail']} F / {counts['skip']} S")
            lines.append(f"| {runtime} / {n:,} / {p} | "+" | ".join(row)+" |")
lines += ["","### Failed capacity cells","","| Case | Candidate | Failure | Last phase | Wall s | Sampled RSS bytes |","|---|---|---|---|---:|---:|"]
for x in capacity["rows"]:
    if x["outcome"]=="pass":continue
    r=load(campaign/x["receipt"]);phase=(r.get("phaseTiming") or {}).get("interruptedPhase") or {}
    lines.append(f"| {x['id']} | {x['candidate']} | {(x['error'] or {}).get('message',x['outcome'])} | {phase.get('name','—')} | {x['wallSeconds']} | {x['sampledRssBytes']} |")
lines += ["","## Installed and browser qualification","","Installed package receipts:"]
for r in ledger["installedReceipts"]:lines.append(f"- `{r['id']}`: exit {r['exit']}, expected-negative assertion {r['expected']}.")
lines += ["",f"Browser actual matrix: {browser['cells']} cells, {browser['outcomes']}. Seed11 only; native Safari blocked.","","| Host | Format | Mode / size / profile | Outcome | Failure |","|---|---|---|---|---|"]
for r in browser["rows"]:lines.append(f"| {r['host']} | {r['format']} | {r['mode']} / {r.get('features','fixture')} / {r.get('profile','full')} | {r['outcome']} | {r['error'] or '—'} |")
lines += ["","## Lifetimes and resource evidence","",f"150 unshortened session/replay cells: {lifetimes['sessionOutcomes']}. Forty root-release probes (including ten 100-cycle cells): {lifetimes['probeOutcomes']}.","","| Runtime | Candidate | Session passes / failures / skips (15 each) | Probe passes / failures / skips (4 each) |","|---|---|---|---|"]
for runtime in ["node","bun"]:
    for id in ids:
        a=Counter(r["outcome"] for r in lifetimes["sessions"] if r["runtime"]==runtime and r["candidate"]==id)
        b=Counter(r["outcome"] for r in lifetimes["probes"] if r["runtime"]==runtime and r["candidate"]==id)
        lines.append(f"| {runtime} | {id} | {a['pass']} / {a['fail']} / {a['skip']} | {b['pass']} / {b['fail']} / {b['skip']} |")
lines += ["","The machine ledger retains every cell, actual completed work, source identities and failures. Timed session and independent replay phases are distinct. Timeout is failure. Calibration touches parent/thread/child allocations; RSS includes worker threads and summed process-tree RSS may double-count shared pages. Sampling may miss short-lived processes/peaks. Failure CPU is a lower bound; released roots do not establish allocator reclamation.","","## Historical identity handoff","",f"Verified {history['verified']}/{history['total']} targets; {len(history['missing'])} missing. Search errors and unverifiable older seals remain in the ledger.","","| Missing ID | SHA256 | Original path |","|---|---|---|"]
for r in history["missing"]:lines.append(f"| {r['id']} | `{r['expectedSha256']}` | `{r['originalPath']}` |")
lines += ["","Supply these original bytes in a new external evidence directory. New live text, replacement approval or reconstructed canonical content cannot satisfy historical hashes. Biological files remain external.","","## Remaining gates","",*[f"- {x}" for x in ledger["blockers"]],"","All failed/diagnostic attempts are preserved. Earlier dirty-source runs are separately identified and are not campaign cells. Final evidence seal and report commit are recorded in the handoff after report generation.",""]
(root/"GAP-CLOSURE-2026-11-15.md").write_text("\n".join(lines))
print(json.dumps(dict(report=str(root/"GAP-CLOSURE-2026-11-15.md"),capacity=capacity["outcomes"],browser=browser["outcomes"],sessions=lifetimes["sessionOutcomes"],probes=lifetimes["probeOutcomes"])))
