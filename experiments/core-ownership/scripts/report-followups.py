"""Join audited generations without replacing any original attempt.

Run only after all measurements/audits/controls; output directory must be new.
"""
import argparse
from collections import Counter
from copy import deepcopy
import csv
import hashlib
import json
from pathlib import Path
import statistics

BASE=Path('/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01')
def load(path):return json.loads(Path(path).read_text())
def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for b in iter(lambda:stream.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def save(path,value):
    with Path(path).open('x') as stream:json.dump(value,stream,indent=2,allow_nan=False);stream.write('\n')
def table(headers,rows):
    return ['| '+' | '.join(headers)+' |','|'+'|'.join(['---']*len(headers))+'|',*['| '+' | '.join('null' if x is None else str(x).replace('|','\\|').replace('\n',' ') for x in row)+' |' for row in rows]]
def number(x):return 'null' if x is None else f'{x:.6f}'
def csv_file(path,rows,fields):
    with Path(path).open('x',newline='') as stream:
        writer=csv.DictWriter(stream,fieldnames=fields,extrasaction='ignore');writer.writeheader();writer.writerows(rows)


def implementation_summaries(totals,phases,files):
    """Success-only totals and completed prefixes are explicitly different sets."""
    rows=[]
    for kind,values in [('totals',totals),('api',phases),('file',files)]:
        groups={}
        for row in values:
            key=tuple(row.get(k) for k in ['generation','host','candidate','name','category','table','parentPhase']) if kind!='totals' else tuple(row.get(k) for k in ['generation','host','candidate'])
            groups.setdefault(key,[]).append(row)
        for key,members in groups.items():
            names=['generation','host','candidate','name','category','table','parentPhase'] if kind!='totals' else ['generation','host','candidate']
            identity=dict(zip(names,key,strict=True))
            complete=[r for r in members if r.get('state') in ['complete','completed','file-complete']] if kind!='totals' else [r for r in members if r['outcome']=='pass']
            metrics=['processWallSeconds','totalProcessingSeconds','oracleTotalSeconds','overheadTotalSeconds','processCpuUserSeconds','processCpuSystemSeconds','processCpuSeconds'] if kind=='totals' else ['wallSeconds']
            for metric in metrics:
                samples=[r[metric] for r in complete if r.get(metric) is not None]
                rows.append(dict(identity,kind=kind,metric=metric,observedRows=len(members),sampleCount=len(samples),medianSeconds=statistics.median(samples) if samples else None,sumSeconds=sum(samples) if samples else None,states=dict(Counter(r.get('state',r['outcome']) for r in members)),scope='successful-only completed totals; shared host, no ranking' if kind=='totals' else 'completed prefixes may belong to failed cells; nested file/table values nonexclusive and never summed across stages'))
    return rows


def phase_rows(generation,row,identity,old):
    """Preserve the complete original 27-phase table and honest later prefixes."""
    timing=row.get('timing') or {}
    completed=timing.get('phases',timing.get('completedPhases',[]))
    by_name={p['name']:p for p in completed}
    interrupted=timing.get('interruptedPhase')
    if generation=='original-capacity':
        original=[p for p in old['phases'] if p['receipt']==row['receipt']]
        assert len(original)==27
        for p in original:
            value=by_name.get(p['phase']) or {}
            yield dict(identity,name=p['phase'],category=p['category'],state=p['state'],startSeconds=value.get('startSeconds',interrupted.get('startSeconds') if interrupted and interrupted['name']==p['phase'] else None),endSeconds=value.get('endSeconds'),wallSeconds=p['wallSeconds'],elapsedSecondsLowerBound=p['interruptedSecondsLowerBound'],scope='original audited phase state; completed prefixes are not full failed totals')
        return
    for p in completed:
        yield {**identity,**p,'state':p.get('state','complete')}
    if interrupted:
        yield dict(identity,name=interrupted['name'],category=interrupted['category'],state=interrupted['state'],startSeconds=interrupted['startSeconds'],endSeconds=None,wallSeconds=None,elapsedSecondsLowerBound=interrupted.get('elapsedSecondsLowerBound'),scope=interrupted.get('basis','original audited interrupted-phase observation bound'))
    if generation=='browser-followup' and row['mode']=='capacity':
        expected=old['phases'][:27]
        present=set(by_name)|({interrupted['name']} if interrupted else set())
        for p in expected:
            if p['phase'] not in present:
                yield dict(identity,name=p['phase'],category=p['category'],state='not-reached',startSeconds=None,endSeconds=None,wallSeconds=None,elapsedSecondsLowerBound=None)


def file_rows(generation,row,identity,old):
    timing=row.get('timing') or {}
    if generation=='original-capacity':
        original=[f for f in old['fileStages'] if f['receipt']==row['receipt']]
        assert len(original)==3
        for f in original:
            yield dict(identity,name=f['stage'],parentPhase=f['parentPhase'],state=f['state'],startSeconds=f['startSeconds'],endSeconds=f['endSeconds'],wallSeconds=f['reportedWallSeconds'],reportedWallSeconds=f['reportedWallSeconds'],rawWallSeconds=f['rawWallSeconds'],fileDurationLowerBound=f['interruptedSecondsLowerBound'],startReceivedProcessSeconds=f['startReceivedProcessSeconds'],lastAliveAfterStartObservationSeconds=f['lastAliveAfterStartObservationSeconds'],observationScope=f['observationScope'],clockToleranceSeconds=f['clockToleranceSeconds'],scope='original nested nonexclusive file detail; never summed with API totals')
        return
    for f in timing.get('fileStages',[]):
        yield dict(identity,**f)
    unfinished=timing.get('unfinishedFileStage')
    if unfinished:
        yield dict(identity,name=unfinished['name'],parentPhase=unfinished['parentPhase'],startSeconds=unfinished['atSeconds'],endSeconds=None,wallSeconds=None,state='interrupted',fileDurationLowerBound=0,scope='unfinished file operation; no completed duration')


def report_rows(groups,old):
    totals,phases,files=[],[],[]
    for generation,source,rows in groups:
        for i,row in enumerate(rows):
            resources=row.get('resources') or {};timing=row.get('timing') or {}
            host=row.get('runtime',row.get('host'));candidate=row.get('candidate',row.get('format'))
            identity=dict(generation=generation,sourceHead=source,cell=i+1,host=host,candidate=candidate,features=row.get('features'),profile=row.get('profile','balanced' if generation=='nonempty-history' else None),seed=row.get('seed',11 if generation=='nonempty-history' else None),mode=row.get('mode',row.get('name')),control=row.get('control'),outcome=row['outcome'],receipt=row['receipt'],receiptSha256=row['receiptSha256'])
            assert sha(row['receipt'])==row['receiptSha256']
            sampled=resources.get('sampledCpuSeconds',{});cpu=resources.get('processCpuSeconds',{})
            cpu=cpu or {}
            successful=row['outcome']=='pass'
            category=timing.get('completedCategoryWallSeconds')
            if category is None and timing.get('complete'):
                receipt=load(row['receipt']);category=receipt['result']['timing']['categoryWallSeconds']
            category=category or {}
            if not successful:
                assert timing.get('totalProcessingSeconds') is None and timing.get('workerBodyWallSeconds') is None
            totals.append(dict(identity,processWallSeconds=row.get('wallSeconds'),workerBodyWallSeconds=timing.get('workerBodyWallSeconds'),totalProcessingSeconds=timing.get('totalProcessingSeconds'),oracleTotalSeconds=category.get('oracle') if successful else None,overheadTotalSeconds=category.get('overhead') if successful else None,processCpuUserSeconds=cpu.get('userSeconds'),processCpuSystemSeconds=cpu.get('systemSeconds'),processCpuSeconds=cpu.get('totalSeconds'),sampledCpuUserLowerBoundSeconds=sampled.get('userSeconds'),sampledCpuSystemLowerBoundSeconds=sampled.get('systemSeconds'),sampledCpuLowerBoundSeconds=sampled.get('totalSeconds'),rootRssBytes=resources.get('rootPeakBytes'),treeRssBytes=resources.get('treePeakBytes'),rssGuardScope=resources.get('rssGuardScope'),maximumSampleGapSeconds=resources.get('maxGapSeconds'),initialSampleGapSeconds=resources.get('initialGapSeconds'),tailSampleGapSeconds=resources.get('tailGapSeconds'),maximumSampleDurationSeconds=resources.get('maxSampleDurationSeconds'),sampleCount=resources.get('sampleCount'),failure=row.get('failure'),processCpuScope=resources.get('processCpuScope'),sampledCpuScope=resources.get('cpuScope')))
            phases.extend(phase_rows(generation,row,identity,old))
            files.extend(file_rows(generation,row,identity,old))
    assert len(totals)==614 and len({r['receipt'] for r in totals})==614
    assert sum(r['generation']=='original-capacity' for r in phases)==8100
    assert sum(r['generation']=='original-capacity' for r in files)==900
    return totals,phases,files


def main(retained_path,browser_path,controls_path,destination,boundary_path,legacy_controls_path,gate_path,provenance_path,identity_path):
    old_path=BASE/'report-v2-01/gap-closure-ledger.json'
    old=load(old_path);retained=load(retained_path);browser=load(browser_path);controls=load(controls_path)
    boundaries=load(boundary_path);legacy_controls=load(legacy_controls_path);gate=load(gate_path)
    provenance=load(provenance_path);identity_comparison=load(identity_path)
    assert all(v['ok'] is True for v in [retained,browser,controls,boundaries,legacy_controls,gate,provenance,identity_comparison])
    assert retained['cells']==30 and browser['cells']==66 and len(controls['capacityRepresentativeCoverage'])>0
    assert any(r['id'].startswith('whole-cell-baseline-') and r['measuredOutcome']=='pass' for r in controls['results'])
    assert any(r['id'].endswith('all-file-events-omitted') and r['ok'] and r['rejected'] for r in controls['results'])
    accepted_auditor=browser['auditorHashes']['audit-followup.py']
    assert retained['auditorHashes']['audit-followup.py']==controls['auditorHashes']['audit-followup.py']==boundaries['auditorSha256']==legacy_controls['auditorHashes']['audit-followup.py']==accepted_auditor
    assert provenance['auditorSha256']==identity_comparison['auditorSha256']==accepted_auditor
    assert identity_comparison['inputHashes'][str(browser_path)]==sha(browser_path)
    assert retained['source']['head']==browser['source']['head']
    head=retained['source']['head']
    assert head=='c14ca98ef051b4a1e3b235b36253f5f9bf33b2b2'
    groups=[('original-capacity',old['measuredHead'],old['capacity']['rows']),('original-sessions',old['measuredHead'],old['lifecycle']['sessions']),('original-probes',old['measuredHead'],old['lifecycle']['probes']),('original-browser',old['measuredHead'],old['browser']['rows']),('nonempty-history',head,retained['rows']),('browser-followup',head,browser['rows'])]
    totals,phases,files=report_rows(groups,old)
    implementation=implementation_summaries(totals,phases,files)
    intervals=[]
    for row in totals:
        receipt=load(row['receipt'])
        if row['processWallSeconds'] is not None:
            intervals.append(dict(receipt=row['receipt'],generation=row['generation'],start=receipt['utc'],end=receipt['endedUTC']))
    from datetime import datetime
    parse=lambda value:datetime.fromisoformat(value.replace('Z','+00:00'))
    intervals.sort(key=lambda row:parse(row['start']))
    assert all(parse(row['start'])<=parse(row['end']) for row in intervals)
    assert all(parse(left['end'])<=parse(right['start']) for left,right in zip(intervals,intervals[1:]))
    parent_path=BASE/'parent-original-acceptance-verification-01.json'
    parent=load(parent_path)
    assert parent['ok'] and parent['files']==66
    requirements=deepcopy(old['requirements'])
    by_id={r['id']:r for r in requirements}
    updates={
      'G02-five-seeds':('partial','Five-seed admission/generation implemented; original 190 admission skips mean seeds37/51/71 have no completed measurements. Full five-seed qualification remains absent.'),
      'G09-nonempty-history':('closed' if retained['outcomes'].get('pass')==30 else 'partial','Implemented explicit request3, positive four-category witnesses, 24 previous-three observations and nine full/deep-frozen final-release checks. Separate balanced/seed11 30-cell outcomes: '+str(retained['outcomes'])+'. Broader lifecycle profiles/seeds remain partial.'),
      'G12-browser-timing':('closed','New generation reconstructs finite nonnegative, reception/process-bounded disjoint API/oracle phases and exact successful root/19-write/19-read table inventories. Strict nested stages preserve legitimate parent overlap, rejected/interrupted states and null full failure totals. Hardened whole-cell completed-receipt controls reject synchronized timing/omission mutations. Scope is telemetry acceptance, not universal capacity completion.'),
      'G13-browser-identity':('partial','Independent incremental SHA256/serialization/canonical input oracle implemented; literal/Node/WebCrypto controls. Completed successful capacity comparisons against sealed original expectations: '+str(identity_comparison['successfulComparisons'])+'/24; failures/skips preserved. Prepared original byte identities are captured runtime witnesses; scalar semantics separately verified. Broader host/seed qualification remains partial.'),
      'G14-browser-ownership':('closed' if all(r['outcome']=='pass' for r in browser['rows'] if r['mode']=='control') else 'partial','38 separately declared real-engine ownership/identity controls, preserving original full fixture cells. Recorded control outcomes: '+str(dict(Counter(r['outcome'] for r in browser['rows'] if r['mode']=='control')))+'. Projection/bounds/ordinal/citation, clipped prefix, admission/manifest and accepted operation/acquisition disposal are implemented; skipped or failed cells do not qualify those behaviors.'),
      'G19-executed-provenance':('partial','New source/installed before-after inventories include consumed page/declaration/config bytes, compiler/private/root build dependency trees, npm tree and runtime/browser executables. Original missing historical pins remain absent; OS libraries/host state are not an exclusive executed-byte capture.'),
    }
    for key,(status,text) in updates.items():
        row=by_id[key];row['originalGenerationStatus']=row['status'];row['originalRemainingCondition']=row['remainingCondition'];row['status']=status;row['followupEvidenceScope']=text;row['remainingCondition']=text
        row['receipts']+= [str(retained_path)] if key=='G09-nonempty-history' else [str(old_path)] if key=='G02-five-seeds' else [str(browser_path)]
    by_id['G09-nonempty-history']['code']=['consumers/completed-session.mjs','consumers/completed-replay.mjs','scripts/qualify-lifecycle.mjs']
    by_id['G09-nonempty-history']['tests']=['test/nonempty-history.test.mjs','scripts/test-followup-audit.py']
    by_id['G12-browser-timing']['code']=['consumers/browser-timing.mjs','consumers/browser-capacity.mjs','adapters/storage-stages.mjs','adapters/storage-browser.mjs']
    by_id['G12-browser-timing']['code']+=['scripts/audit-followup.py']
    by_id['G12-browser-timing']['tests']=['test/browser-timing.test.mjs','scripts/test-followup-audit.py','scripts/test_timing_boundaries.py','scripts/test_actual_browser_cells.py']
    by_id['G13-browser-identity']['code']=['consumers/browser-identity.mjs','consumers/browser-capacity.mjs']
    by_id['G13-browser-identity']['tests']=['test/browser-identity.test.mjs','consumers/browser-controls.mjs']
    by_id['G14-browser-ownership']['code']=['consumers/browser-controls.mjs','adapters/storage-browser.mjs']
    by_id['G14-browser-ownership']['tests']=['consumers/browser-controls.mjs','scripts/test-followup-audit.py']
    by_id['G17-independent-audit']['followupEvidenceScope']='Parent original acceptance is complete and scoped. Four follow-up timing false acceptances corrected externally; synthetic boundary controls and completed whole-cell mutations accepted by the same pinned hardened helper. No final parent follow-up/integration approval claimed.'
    by_id['G17-independent-audit']['code']+=['scripts/audit-followup.py']
    by_id['G17-independent-audit']['tests']+=['scripts/test_timing_boundaries.py','scripts/test_actual_browser_cells.py']
    by_id['G17-independent-audit']['receipts']+=[str(parent_path),str(boundary_path),str(controls_path)]
    by_id['G17-independent-audit']['receipts']+=[str(provenance_path),str(identity_path)]
    by_id['G17-independent-audit']['followupEvidenceScope']+=' Provenance and report false acceptances separately corrected; exact installed/source roles and available chronology checked, with historical invocation/missing-clock limitations retained.'
    by_id['G13-browser-identity']['receipts']+=[str(identity_path)]
    by_id['G19-executed-provenance']['receipts']+=[str(provenance_path)]
    by_id['G18-reporting']['code']+=['scripts/report-followups.py']
    by_id['G18-reporting']['receipts']+=[str(retained_path),str(browser_path)]
    by_id['G18-reporting']['followupEvidenceScope']='614 distinct attempts; original 8100 phase/900 file rows preserved with interrupted observations; new API/file table rows and per-cell CPU/user/system/sampling scopes included. Separate report commit and all-evidence seal complete the handoff.'
    refs={str(p):sha(p) for p in [old_path,retained_path,browser_path,controls_path,boundary_path,legacy_controls_path,provenance_path,identity_path,gate_path,parent_path,BASE/'historical/missing-handoff.json']}
    inputs={role:dict(path=str(p),sha256=sha(p)) for role,p in [('originalLedger',old_path),('retained',retained_path),('browser',browser_path),('controls',controls_path),('boundaryControls',boundary_path),('legacyFollowupControls',legacy_controls_path),('provenanceControls',provenance_path),('identityComparison',identity_path),('gate',gate_path),('originalParentAcceptance',parent_path),('missingArtifacts',BASE/'historical/missing-handoff.json')]}
    ledger=dict(version=3,dateLabel='November 15, 2026',baseline=old['baseline'],generations=[dict(name=n,sourceHead=h,cells=len(rows),outcomes=dict(Counter(r['outcome'] for r in rows))) for n,h,rows in groups],requirements=requirements,originalLedger=dict(path=str(old_path),sha256=sha(old_path)),audits=refs,retained=retained,browser=browser,controls=controls,boundaryControls=boundaries,legacyFollowupControls=legacy_controls,originalParentAcceptance=parent,totals=totals,phases=phases,fileStages=files,implementationSummaries=implementation,crossSuiteProcessChronology=dict(intervals=intervals,sequential=True,scope='All executed original and follow-up measurement intervals; skipped cells have no process interval'),missingArtifacts=old['history'],limits=['Original outcomes unchanged; no retries or result substitution','No storage winner or production adoption conclusion','Sampled CPU lower bounds and overlapping memory counters are not exclusive peaks','Successful disposed file digests are recorded identities, not post-run byte rehashes','Original compiler/config/page/tool identity omissions cannot be retrofitted','Native Safari, missing24 original artifacts and exclusive-host peak memory remain blocked','Five-seed/all-profile lifecycle and all-host/control/five-seed browser capacity remain partial'],seal='all-evidence.json and SHA256SUMS created after all evidence writers finish; verifier output outside evidence root')
    ledger['auditInputs']=inputs
    ledger['provenanceControls']=provenance
    ledger['identityComparison']=identity_comparison
    ledger['limits']+=retained['source']['provenanceLimitations']+browser['installed']['chronology']['limitations']
    destination.mkdir()
    save(destination/'gap-closure-ledger.json',ledger)
    common=['generation','sourceHead','cell','host','candidate','features','profile','seed','mode','control','outcome','receipt','receiptSha256']
    csv_file(destination/'all-cell-totals.csv',totals,common+[k for k in totals[0] if k not in common])
    csv_file(destination/'all-api-phases.csv',phases,common+['name','category','startSeconds','endSeconds','wallSeconds','state','elapsedSecondsLowerBound','scope'])
    csv_file(destination/'all-file-stages.csv',files,common+['operationId','name','table','parentPhase','parentOperationId','startSeconds','endSeconds','wallSeconds','rawWallSeconds','reportedWallSeconds','state','fileDurationLowerBound','startReceivedProcessSeconds','lastAliveAfterStartObservationSeconds','observationScope','clockToleranceSeconds','scope'])
    csv_file(destination/'per-implementation-summary.csv',implementation,['generation','host','candidate','kind','name','category','table','parentPhase','metric','observedRows','sampleCount','medianSeconds','sumSeconds','states','scope'])
    lines=['# CO-A isolated gap closure — November 15, 2026','',f'Original measured source: `{old["measuredHead"]}`. Follow-up measured source: `{head}`.','', '**Implementation and audited evidence handoff; qualification remains partial.** Original attempts, failures and admission skips are preserved.','', '## Audited generation outcomes','']
    lines+=table(['Generation','Cells','Pass','Fail','Skip'],[[n,len(rows),Counter(r['outcome'] for r in rows)['pass'],Counter(r['outcome'] for r in rows)['fail'],Counter(r['outcome'] for r in rows)['skip']] for n,h,rows in groups])
    control_counts=dict(Counter(r['outcome'] for r in browser['rows'] if r['mode']=='control'))
    lines+=['',f'**New browser ownership/identity control outcomes: {control_counts}.** Admission skips provide no real-engine control qualification. The {identity_comparison["successfulComparisons"]} completed successful browser capacity cells independently match sealed original identity expectations; failures and skips are not replaced.','']
    lines+=['','## Implementation and acceptance','', '- Explicit nonempty retained request; unchanged 200 actions/203 outputs, maximum history3, 24 historical equality/freeze checks and nine final-release checks. Original-input witnesses, bounded retention, corruption controls.','- Browser full 27-phase capacity workload, independent bounded identity oracle, per-API/oracle/nested file-table telemetry. Borrowed malformed valid-hash projection/prefix controls and preallocation/disposal cases execute in actual Chrome/Firefox.','- Generated page/declaration/configs recorded before execution; full private/root/npm tool trees, packed/install/build/runtime identities and distinct before/after inventories. Original missing pins remain partial.',f'- Original hardened audit controls:118 checks /97 invalid rejected. New timing boundaries:{boundaries["tests"]} checks /{boundaries["rejected"]} invalid rejected. Whole-cell completed-receipt controls:{controls["tests"]} checks /{controls["rejected"]} invalid rejected. Synthetic/mutated controls are verifier tests, never measurements.','- Parent original acceptance reconciled all518cells,328sequential process intervals, original installed2642 recorded identities and bitwise report reproduction. Original66-file review seal verified. This is original-scope acceptance; final parent follow-up/integration approval remains unclaimed.','- Original follow-up auditor and four reproduced false acceptances are preserved. Hardened external acceptance requires bounded monotonic reception, nonoverlapping API starts/sums, nonnegative finite timings, exact successful file/table inventories and legitimate nested overlap.','', '## Fixed measurement policy','', '6 GiB RSS;3 GiB reserve;≥9 GiB admission;100 ms sampling target;300000 ms per candidate;Node old-space5120 MiB. DuckDB512MB, one thread, no spill,30000 ms commands. One fresh process/attempt per cell; no retries. Server guard=root-process RSS including threads. Browser guard=summed process-tree RSS, potentially double-counting shared pages. Never rescore across scopes.','', '## Formal requirement mapping','']
    lines+=table(['Gap','Status','Code/tests','Evidence and remaining condition'],[[r['id'],r['status'],'; '.join(r['code']+r['tests']),r.get('followupEvidenceScope',r['remainingCondition'])] for r in requirements])
    lines=[line.replace('Borrowed malformed valid-hash projection/prefix controls and preallocation/disposal cases execute in actual Chrome/Firefox.','Borrowed malformed valid-hash projection/prefix and preallocation/disposal controls are implemented for Chrome/Firefox; their measured control outcomes above govern qualification.') for line in lines]
    lines+=['',f'Actual source/installed provenance controls: {provenance["tests"]} checks / {provenance["rejected"]} invalid rejected. Actual browser identity comparison controls: {identity_comparison["tests"]} mutations / {identity_comparison["rejected"]} rejected. Embedded audits and exact CSV rows are independently reconstructed by `verify-followup-report.py`; synchronized completed-report mutation results accompany the final report.','']
    lines+=['','## Follow-up outcomes by implementation','', 'Sampled CPU values are lower bounds. Successful-only elapsed medians do not rank implementations on this shared host. Complete API/file stage and all614-cell tables are in the CSVs and machine ledger.','']
    grouped={}
    for row in totals:
        if row['generation'] in ['nonempty-history','browser-followup']:grouped.setdefault((row['generation'],row['host'],row['candidate']),[]).append(row)
    summary=[]
    for key,rows in grouped.items():
        counts=Counter(r['outcome'] for r in rows)
        values=[r['totalProcessingSeconds'] for r in rows if r['outcome']=='pass' and r['totalProcessingSeconds'] is not None]
        summary.append([*key,counts['pass'],counts['fail'],counts['skip'],number(statistics.median(values) if values else None),number(sum(r['sampledCpuLowerBoundSeconds'] or 0 for r in rows))])
    lines+=table(['Generation','Host','Candidate','Pass','Fail','Skip','Median complete API s','Σ sampled CPU lower bound s'],summary)
    lines+=['','### Per-implementation CPU and phases','', 'CPU user/system/total medians below use recorded final process CPU where audited, not sampled counters. Empty cells are unavailable, not zero. `per-implementation-summary.csv` includes every API/oracle/file/table group, including completed prefixes of failed cells. File parent and table times overlap and must never be summed together.','']
    cpu_summary=[r for r in implementation if r['kind']=='totals' and r['metric'].startswith('processCpu')]
    lines+=table(['Generation','Host','Candidate','CPU metric','n','Median s'],[[r.get(k) for k in ['generation','host','candidate','metric','sampleCount']]+[number(r['medianSeconds'])] for r in cpu_summary])
    lines+=['','### Individual follow-up attempts','']
    lines+=table(['Generation','Host/candidate','Features/mode/control','Outcome','Wall s','Complete API s','Failure'],[[r['generation'],str(r['host'])+'/'+str(r['candidate']),str(r['features'])+'/'+str(r['mode'])+'/'+str(r['control']),r['outcome'],number(r['processWallSeconds']),number(r['totalProcessingSeconds']),r['failure']] for r in totals if r['generation'] in ['nonempty-history','browser-followup']])
    missing=load(BASE/'historical/missing-handoff.json');save(destination/'missing-original-artifacts.json',missing)
    lines+=['','## Exact missing-artifact handoff','', '97/121 original targets verified;24 remain missing. Supply the original hash-matching bytes in a newly named permitted evidence directory, including the original local-study approval. No recreated approval, substitute biological data or revised hash qualifies these historical pins.','']
    lines+=table(['ID','Original SHA256','Original path'],[[r['id'],r['expectedSha256'],r['originalPath']] for r in missing['missing']])
    lines+=['','## Remaining boundaries','',*['- '+text for text in ledger['limits']],'','Evidence root: `'+str(BASE)+'`. All evidence seal includes diagnostics, failed cells, skipped receipts, raw telemetry, package/dependency trees, original and later audits, and exact handoff files. Symlinks seal target strings only; no atomic snapshot claim. Verification output stays outside the sealed evidence root.','']
    (destination/'GAP-CLOSURE-2026-11-15.md').write_text('\n'.join(lines))
    print(json.dumps(dict(cells=len(totals),phaseRows=len(phases),fileRows=len(files),report=str(destination))))

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('retained',type=Path);p.add_argument('browser',type=Path);p.add_argument('controls',type=Path);p.add_argument('destination',type=Path);p.add_argument('--boundaries',required=True,type=Path);p.add_argument('--legacy-controls',required=True,type=Path);p.add_argument('--gate',required=True,type=Path);p.add_argument('--provenance-controls',required=True,type=Path);p.add_argument('--identity-comparison',required=True,type=Path);args=p.parse_args();main(args.retained,args.browser,args.controls,args.destination,args.boundaries,args.legacy_controls,args.gate,args.provenance_controls,args.identity_comparison)
