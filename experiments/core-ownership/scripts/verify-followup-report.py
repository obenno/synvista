"""Independent authenticated report derivation; imports no report-writer logic."""
import argparse
from collections import Counter
import csv
from datetime import datetime
import hashlib
import json
import math
from pathlib import Path

COMMON='generation sourceHead cell host candidate features profile seed mode control outcome receipt receiptSha256'.split()
TOTAL_FIELDS='processWallSeconds workerBodyWallSeconds totalProcessingSeconds oracleTotalSeconds overheadTotalSeconds processCpuUserSeconds processCpuSystemSeconds processCpuSeconds sampledCpuUserLowerBoundSeconds sampledCpuSystemLowerBoundSeconds sampledCpuLowerBoundSeconds rootRssBytes treeRssBytes rssGuardScope maximumSampleGapSeconds initialSampleGapSeconds tailSampleGapSeconds maximumSampleDurationSeconds sampleCount failure processCpuScope sampledCpuScope'.split()
PHASE_FIELDS='name category startSeconds endSeconds wallSeconds state elapsedSecondsLowerBound scope'.split()
FILE_FIELDS='operationId name table parentPhase parentOperationId startSeconds endSeconds wallSeconds rawWallSeconds reportedWallSeconds state fileDurationLowerBound startReceivedProcessSeconds lastAliveAfterStartObservationSeconds observationScope clockToleranceSeconds scope'.split()
SUMMARY_FIELDS='generation host candidate kind name category table parentPhase metric observedRows sampleCount medianSeconds sumSeconds states scope'.split()
ROLES={'originalLedger','retained','browser','controls','boundaryControls','legacyFollowupControls','provenanceControls','identityComparison','gate','originalParentAcceptance','missingArtifacts'}
ORIGINAL_LEDGER_SHA='2215673818ea7ccd6357391f58d4477df5a47d87e91d8d9f382a078dc5ab4751'
CAPACITY_PHASES='input-generation request-generation input-serialization input-identity prepare independent-fingerprint summarize count-query-batch-120 independent-summary-counts full-selection-0 independent-oracle-0 full-selection-1 independent-oracle-1 layout independent-geometry snapshot-export snapshot-serialization-hash-validation allocation-inventory harness-fanout-build pinned-selection dispose-prepared pinned-materialization independent-retained-before-release dispose-selection independent-retained-after-release verification-identities harness-fanout-quantiles'.split()
ORACLE_PHASES=set('independent-fingerprint independent-summary-counts independent-oracle-0 independent-oracle-1 independent-geometry independent-retained-before-release independent-retained-after-release'.split())
OVERHEAD_PHASES=set('input-generation request-generation input-serialization input-identity snapshot-serialization-hash-validation harness-fanout-build verification-identities harness-fanout-quantiles'.split())


class ReportError(ValueError):pass


def need(value,message):
    if not value:raise ReportError(message)


def unique(pairs):
    obj={}
    for key,value in pairs:
        need(key not in obj,'duplicate JSON key '+key);obj[key]=value
    return obj


def load(path):return json.loads(Path(path).read_text(),object_pairs_hook=unique)


def same(left,right):
    """JSON equality preserves boolean/null versus numeric distinctions."""
    if type(left) is not type(right):return False
    if isinstance(left,dict):return left.keys()==right.keys() and all(same(v,right[k]) for k,v in left.items())
    if isinstance(left,list):return len(left)==len(right) and all(same(a,b) for a,b in zip(left,right))
    return left==right


def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for b in iter(lambda:stream.read(1024*1024),b''):h.update(b)
    return h.hexdigest()


def authenticate_inputs(ledger):
    references=ledger.get('auditInputs')
    need(isinstance(references,dict) and set(references)==ROLES,'exact authenticated input roles')
    need(len({r['path'] for r in references.values()})==len(ROLES),'distinct authenticated input paths')
    need(ledger['audits']=={r['path']:r['sha256'] for r in references.values()},'audit reference inventory')
    inputs={}
    for role,reference in references.items():
        need(set(reference)=={'path','sha256'},'input reference schema '+role)
        need(sha(reference['path'])==reference['sha256'],'authenticated input hash '+role)
        inputs[role]=load(reference['path'])
        if role not in ['gate','originalLedger']:
            need(same(ledger[role],inputs[role]),'embedded audit differs from authenticated file: '+role)
    need(ledger['originalLedger']==references['originalLedger'],'original reference binding')
    need(references['originalLedger']['sha256']==ORIGINAL_LEDGER_SHA,'accepted immutable original ledger pin')
    return inputs


def check_original_audits(old):
    # The accepted original ledger embeds audited objects too. Bind them back to
    # its own pinned files rather than treating a nested report as new authority.
    objects={}
    for path,digest in old['auditHashes'].items():
        need(sha(path)==digest,'original audit hash '+path)
        need(Path(path).name not in objects,'duplicate original audit basename')
        objects[Path(path).name]=load(path)
    for key,filename in [('capacity','capacity.json'),('lifecycle','lifecycle.json'),('browser','browser.json'),('auditControls','controls-final.json'),('installedAudit','installed.json'),('calibrationAudit','calibration.json')]:
        need(same(old[key],objects[filename]),'original embedded audit '+key)


def original_slots(row,raw):
    """Derive historical slots directly from audited timing and raw reception."""
    t=row.get('timing') or {};done={p['name']:p for p in t.get('completedPhases',[])}
    unfinished=t.get('interruptedPhase') or {}
    phase_rows=[];file_rows=[]
    for name in CAPACITY_PHASES:
        p=done.get(name);interrupted=unfinished if unfinished.get('name')==name else {}
        phase_rows.append(dict(name=name,category='oracle' if name in ORACLE_PHASES else 'overhead' if name in OVERHEAD_PHASES else 'processing',state='completed' if p else interrupted.get('state','not-reached'),startSeconds=p['startSeconds'] if p else interrupted.get('startSeconds'),endSeconds=p['endSeconds'] if p else None,wallSeconds=p['wallSeconds'] if p else None,elapsedSecondsLowerBound=interrupted.get('elapsedSecondsLowerBound'),scope='original audited phase state; completed prefixes are not full failed totals'))
    completed={f['name']:f for f in t.get('fileStages',[])};pending=t.get('unfinishedFileStage')
    reception=last_live=None
    if pending:
        matches=[r for r in raw['phaseTiming']['records'] if same(r['event'],pending)]
        need(len(matches)==1 and pending['type']=='file-start','original unfinished raw start')
        need(row['outcome']=='fail' and pending['name'] not in completed and unfinished.get('name')==pending['parentPhase'],'original unfinished semantic parent')
        reception=matches[0]['receivedProcessSeconds'];last_live=raw['phaseTiming']['lastObservedAliveProcessSeconds']
    for name in ['file-encode-compress-write','file-reopen-read-decode','file-cleanup']:
        p=completed.get(name);active=pending if pending and pending['name']==name else None
        file_rows.append(dict(name=name,parentPhase=p['parentPhase'] if p else active['parentPhase'] if active else None,state=p['state'] if p else 'interrupted' if active else 'not-reached' if row['candidate'] in ['TS-arrow','TS-parquet-db'] else 'not-applicable',startSeconds=p['startSeconds'] if p else active['atSeconds'] if active else None,endSeconds=p['endSeconds'] if p else None,wallSeconds=p['reportedWallSeconds'] if p else None,reportedWallSeconds=p['reportedWallSeconds'] if p else None,rawWallSeconds=p['rawWallSeconds'] if p else None,fileDurationLowerBound=0 if active else None,startReceivedProcessSeconds=reception if active else None,lastAliveAfterStartObservationSeconds=max(0,last_live-reception) if active and last_live is not None else None,observationScope='parent start reception to last positive-RSS sample; not a file-duration lower bound' if active else None,clockToleranceSeconds=p['clockToleranceSeconds'] if p else None,scope='original nested nonexclusive file detail; never summed with API totals'))
    return phase_rows,file_rows


def derive_rows(inputs):
    """Reconstruct every identity/value from authenticated audit rows/receipts."""
    old=inputs['originalLedger'];retained=inputs['retained'];browser=inputs['browser']
    groups=[('original-capacity',old['measuredHead'],old['capacity']['rows']),('original-sessions',old['measuredHead'],old['lifecycle']['sessions']),('original-probes',old['measuredHead'],old['lifecycle']['probes']),('original-browser',old['measuredHead'],old['browser']['rows']),('nonempty-history',retained['source']['head'],retained['rows']),('browser-followup',browser['source']['head'],browser['rows'])]
    need([len(rows) for _,_,rows in groups]==[300,150,40,28,30,66],'exact six generation counts')
    old_phases={};old_files={}
    for p in old['phases']:old_phases.setdefault(p['receipt'],[]).append(p)
    for p in old['fileStages']:old_files.setdefault(p['receipt'],[]).append(p)
    totals=[];phases=[];files=[];intervals=[];seen=set()
    for generation,head,rows in groups:
        for index,row in enumerate(rows):
            need(row['receipt'] not in seen,'duplicate source receipt')
            seen.add(row['receipt'])
            need(sha(row['receipt'])==row['receiptSha256'],'report receipt hash binding')
            raw=load(row['receipt'])
            ident={'generation':generation,'sourceHead':head,'cell':index+1,'host':row.get('runtime',row.get('host')),'candidate':row.get('candidate',row.get('format')),'features':row.get('features'),'profile':row.get('profile','balanced' if generation=='nonempty-history' else None),'seed':row.get('seed',11 if generation=='nonempty-history' else None),'mode':row.get('mode',row.get('name')),'control':row.get('control'),'outcome':row['outcome'],'receipt':row['receipt'],'receiptSha256':row['receiptSha256']}
            t=row.get('timing') or {};res=row.get('resources') or {}
            process=res.get('processCpuSeconds') or {};sampled=res.get('sampledCpuSeconds') or {}
            categories=t.get('completedCategoryWallSeconds')
            if categories is None and t.get('complete'):
                categories=raw['result']['timing']['categoryWallSeconds']
            categories=categories or {}
            success=row['outcome']=='pass'
            total=dict(ident)
            values=[row.get('wallSeconds'),t.get('workerBodyWallSeconds'),t.get('totalProcessingSeconds'),categories.get('oracle') if success else None,categories.get('overhead') if success else None,process.get('userSeconds'),process.get('systemSeconds'),process.get('totalSeconds'),sampled.get('userSeconds'),sampled.get('systemSeconds'),sampled.get('totalSeconds'),res.get('rootPeakBytes'),res.get('treePeakBytes'),res.get('rssGuardScope'),res.get('maxGapSeconds'),res.get('initialGapSeconds'),res.get('tailGapSeconds'),res.get('maxSampleDurationSeconds'),res.get('sampleCount'),row.get('failure'),res.get('processCpuScope'),res.get('cpuScope')]
            total.update(zip(TOTAL_FIELDS,values,strict=True));totals.append(total)
            if not success:need(all(total[k] is None for k in ['workerBodyWallSeconds','totalProcessingSeconds','oracleTotalSeconds','overheadTotalSeconds','processCpuSeconds']),'failed full totals null')
            for key,value in total.items():
                if key.endswith('Seconds') and value is not None:
                    need(type(value) in (int,float) and math.isfinite(value) and value>=0,'finite nonnegative report field '+key)
            if total['processWallSeconds'] is not None:
                intervals.append(dict(receipt=row['receipt'],generation=generation,start=raw['utc'],end=raw['endedUTC']))
            completed=t.get('phases',t.get('completedPhases',[]));unfinished=t.get('interruptedPhase')
            complete_by_name={p['name']:p for p in completed}
            if generation=='original-capacity':
                need(len(old_phases[row['receipt']])==27 and len(old_files[row['receipt']])==3,'original 27/3 slots')
                source_phases,source_files=original_slots(row,raw)
                for original,p in zip(old_phases[row['receipt']],source_phases,strict=True):
                    need(same({k:original[k] for k in ['phase','category','state','wallSeconds','interruptedSecondsLowerBound']},dict(phase=p['name'],category=p['category'],state=p['state'],wallSeconds=p['wallSeconds'],interruptedSecondsLowerBound=p['elapsedSecondsLowerBound'])),'original phase independently derived from audit')
                    phases.append({**ident,**p})
                for original,p in zip(old_files[row['receipt']],source_files,strict=True):
                    compare={k:p[k] for k in ['parentPhase','state','startSeconds','endSeconds','reportedWallSeconds','rawWallSeconds','startReceivedProcessSeconds','lastAliveAfterStartObservationSeconds','observationScope','clockToleranceSeconds']}
                    compare.update(stage=p['name'],interruptedSecondsLowerBound=p['fileDurationLowerBound'])
                    need(same({k:original[k] for k in compare},compare),'original file independently derived from audit')
                    files.append({**ident,**p})
                continue
            for p in completed:phases.append({**ident,**p,'state':p.get('state','complete')})
            if unfinished:
                phases.append(dict(ident,name=unfinished['name'],category=unfinished['category'],state=unfinished['state'],startSeconds=unfinished['startSeconds'],endSeconds=None,wallSeconds=None,elapsedSecondsLowerBound=unfinished.get('elapsedSecondsLowerBound'),scope=unfinished.get('basis','original audited interrupted-phase observation bound')))
            if generation=='browser-followup' and row['mode']=='capacity':
                present=set(complete_by_name)|({unfinished['name']} if unfinished else set())
                for name in CAPACITY_PHASES:
                    if name not in present:phases.append(dict(ident,name=name,category='oracle' if name in ORACLE_PHASES else 'overhead' if name in OVERHEAD_PHASES else 'processing',state='not-reached',startSeconds=None,endSeconds=None,wallSeconds=None,elapsedSecondsLowerBound=None))
            for p in t.get('fileStages',[]):files.append({**ident,**p})
            pending=t.get('unfinishedFileStage')
            if pending:files.append(dict(ident,name=pending['name'],parentPhase=pending['parentPhase'],startSeconds=pending['atSeconds'],endSeconds=None,wallSeconds=None,state='interrupted',fileDurationLowerBound=0,scope='unfinished file operation; no completed duration'))
    parse=lambda s:datetime.fromisoformat(s.replace('Z','+00:00'))
    intervals.sort(key=lambda r:parse(r['start']))
    need(all(parse(r['start'])<=parse(r['end']) for r in intervals),'report process interval ordering')
    need(all(parse(a['end'])<=parse(b['start']) for a,b in zip(intervals,intervals[1:])),'report cross-suite chronology')
    generations=[dict(name=n,sourceHead=h,cells=len(rows),outcomes=dict(Counter(r['outcome'] for r in rows))) for n,h,rows in groups]
    return totals,phases,files,intervals,generations


def summaries(totals,phases,files):
    """Independent grouping/counts and sorted-order median, no writer imports."""
    output=[]
    for kind,rows in [('totals',totals),('api',phases),('file',files)]:
        labels=['generation','host','candidate']+([] if kind=='totals' else ['name','category','table','parentPhase'])
        groups={}
        for r in rows:groups.setdefault(tuple(r.get(k) for k in labels),[]).append(r)
        for key,members in groups.items():
            metrics=['processWallSeconds','totalProcessingSeconds','oracleTotalSeconds','overheadTotalSeconds','processCpuUserSeconds','processCpuSystemSeconds','processCpuSeconds'] if kind=='totals' else ['wallSeconds']
            for metric in metrics:
                selected=[r[metric] for r in members if r.get(metric) is not None and (r['outcome']=='pass' if kind=='totals' else r.get('state') in {'complete','completed','file-complete'})]
                ordered=sorted(selected);n=len(ordered)
                median=ordered[n//2] if n%2 else (ordered[n//2-1]+ordered[n//2])/2 if n else None
                state_counts={}
                for r in members:
                    state=r.get('state',r['outcome']);state_counts[state]=state_counts.get(state,0)+1
                output.append(dict(zip(labels,key,strict=True))|dict(kind=kind,metric=metric,observedRows=len(members),sampleCount=n,medianSeconds=median,sumSeconds=sum(selected) if n else None,states=state_counts,scope='successful-only completed totals; shared host, no ranking' if kind=='totals' else 'completed prefixes may belong to failed cells; nested file/table values nonexclusive and never summed across stages'))
    return output


def check_csv(path,rows,fields):
    with path.open(newline='') as stream:
        reader=csv.DictReader(stream)
        need(reader.fieldnames==fields,'exact CSV columns '+path.name)
        actual=list(reader)
    need(len(actual)==len(rows),'exact CSV row count '+path.name)
    for given,expected in zip(actual,rows,strict=True):
        need(given=={k:'' if expected.get(k) is None else str(expected[k]) for k in fields},'derived CSV values '+path.name)


def verify_derivations(root,ledger,inputs):
    """Also exercised with explicitly synthetic report-only templates."""
    totals,phases,files,intervals,generations=derive_rows(inputs)
    need(same(ledger['totals'],totals),'derived cell identity/resource/CPU/sampling rows')
    need(same(ledger['phases'],phases),'derived exact API phase inventory/values')
    need(same(ledger['fileStages'],files),'derived exact file stage inventory/values')
    recomputed=summaries(totals,phases,files)
    need(same(ledger['implementationSummaries'],recomputed),'independently recomputed implementation summaries')
    need(same(ledger['generations'],generations),'authenticated generation outcomes')
    need(same(ledger['crossSuiteProcessChronology'],dict(intervals=intervals,sequential=True,scope='All executed original and follow-up measurement intervals; skipped cells have no process interval')),'authenticated cross-suite process chronology')
    for name,rows,fields in [('all-cell-totals.csv',totals,COMMON+TOTAL_FIELDS),('all-api-phases.csv',phases,COMMON+PHASE_FIELDS),('all-file-stages.csv',files,COMMON+FILE_FIELDS),('per-implementation-summary.csv',recomputed,SUMMARY_FIELDS)]:check_csv(root/name,rows,fields)
    need(load(root/'missing-original-artifacts.json')==ledger['missingArtifacts']==inputs['missingArtifacts']==inputs['originalLedger']['history'],'authenticated missing handoff')
    return dict(cells=len(totals),phaseRows=len(phases),fileRows=len(files),summaryRows=len(recomputed))


def verify(root):
    ledger=load(root/'gap-closure-ledger.json');inputs=authenticate_inputs(ledger)
    check_original_audits(inputs['originalLedger'])
    need(not ledger.get('synthetic') and ledger.get('version')==3,'final report generation, not synthetic')
    for role in ROLES-{'originalLedger','missingArtifacts'}:need(inputs[role]['ok'] is True and not inputs[role].get('synthetic'),'accepted actual/final input '+role)
    old=inputs['originalLedger'];retained=inputs['retained'];browser=inputs['browser']
    need(old['measuredHead']=='c2161ec13ea361f7381b14fe1b7aa8c20ad9fde7','original measured head')
    need(retained['source']['head']==browser['source']['head']=='c14ca98ef051b4a1e3b235b36253f5f9bf33b2b2','followup measured head')
    audited=browser['auditorHashes']['audit-followup.py']
    need(audited==retained['auditorHashes']['audit-followup.py']==inputs['controls']['auditorHashes']['audit-followup.py']==inputs['boundaryControls']['auditorSha256']==inputs['legacyFollowupControls']['auditorHashes']['audit-followup.py'],'accepted helper identity agreement')
    need(audited==sha(Path(__file__).with_name('audit-followup.py'))==inputs['provenanceControls']['auditorSha256']==inputs['identityComparison']['auditorSha256'],'current hardened helper/provenance/comparison identity')
    for role in ['retained','browser']:
        need(inputs[role]['cells']==len(inputs[role]['rows']) and inputs[role]['outcomes']==dict(Counter(r['outcome'] for r in inputs[role]['rows'])),'source outcome counters '+role)
    for role in ['controls','boundaryControls','legacyFollowupControls','provenanceControls']:
        control=inputs[role]
        need(control['tests']==len(control['results']) and control['rejected']==sum(r['rejected'] for r in control['results']) and all(r.get('ok',True) is True for r in control['results']),'complete control results '+role)
    need(any(r['id'].startswith('whole-cell-baseline-') and r.get('measuredOutcome')=='pass' and r['ok'] for r in inputs['controls']['results']),'actual successful whole-cell baseline')
    need(any(r['id'].endswith('all-file-events-omitted') and r['ok'] and r['rejected'] for r in inputs['controls']['results']),'actual synchronized omission control')
    for role in ['provenanceControls','identityComparison']:
        need(inputs[role]['inputHashes'].get(ledger['auditInputs']['gate']['path'])==ledger['auditInputs']['gate']['sha256'],'actual controls gate binding '+role)
    for role in ['controls','legacyFollowupControls','provenanceControls','identityComparison']:
        for path,digest in inputs[role]['inputHashes'].items():need(sha(path)==digest,'completed control source hash '+role)
    comparison=inputs['identityComparison']
    need(comparison['inputHashes'].get(ledger['auditInputs']['browser']['path'])==ledger['auditInputs']['browser']['sha256'],'comparison actual browser audit binding')
    compared={r['receipt']:r for r in comparison['comparisons']}
    capacity=[r for r in browser['rows'] if r['mode']=='capacity']
    need(len(compared)==len(comparison['comparisons'])==len(capacity)==24,'actual identity comparison inventory')
    for row in capacity:
        c=compared[row['receipt']]
        need(c['receiptSha256']==row['receiptSha256'] and c['measuredOutcome']==row['outcome'] and all(c[k]==row[k] for k in ['host','format','features','profile','seed']),'actual comparison identity/outcome')
        need(c['compared'] is (row['outcome']=='pass') and c['equal'] is (True if row['outcome']=='pass' else None),'comparison cannot replace failed attempt')
    need(comparison['successfulComparisons']==sum(r['outcome']=='pass' for r in capacity) and comparison['outcomes']==dict(Counter(r['outcome'] for r in capacity)),'actual comparison coverage')
    need(comparison['tests']==len(comparison['controls']) and comparison['rejected']==sum(r['rejected'] for r in comparison['controls']) and all(r['ok'] is True for r in comparison['controls']),'completed identity mutation results')
    result=verify_derivations(root,ledger,inputs)
    need(len(ledger['requirements'])==19 and len({r['id'] for r in ledger['requirements']})==19,'requirement inventory')
    statuses={r['id']:r['status'] for r in ledger['requirements']}
    expected={r['id']:r['status'] for r in old['requirements']}
    ownership=[r for r in browser['rows'] if r['mode']=='control']
    need(len(ownership)==38,'actual ownership control inventory')
    expected.update({'G02-five-seeds':'partial','G09-nonempty-history':'closed' if sum(r['outcome']=='pass' for r in retained['rows'])==30 else 'partial','G12-browser-timing':'closed','G13-browser-identity':'partial','G14-browser-ownership':'closed' if all(r['outcome']=='pass' for r in ownership) else 'partial','G19-executed-provenance':'partial'})
    need(statuses==expected,'independently derived requirement statuses')
    return dict(ok=True,**result,originalSlotsPreserved=dict(phases=8100,files=900),reportHashes={p.name:sha(p) for p in sorted(root.iterdir()) if p.is_file()},scope='Authenticated source objects; independently derived all identities/resources/CPU/sampling and exact phase/file rows; recomputed summaries and full CSV schema/values. No new measurement qualification.')


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('output',type=Path);args=p.parse_args()
    result=verify(args.root)
    with args.output.open('x') as stream:json.dump(result,stream,indent=2,allow_nan=False)
    print(json.dumps({k:v for k,v in result.items() if k!='reportHashes'}))
