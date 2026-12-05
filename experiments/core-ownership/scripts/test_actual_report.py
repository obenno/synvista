"""Synchronized mutation controls against a genuinely completed final report.

Requires a passing independent full verification before making any mutations.
CSVs are rewritten from mutated ledger rows. Embedded-audit attacks preserve
referenced source objects so authentication, not stale CSV hashes, must reject.
"""
import argparse
from copy import deepcopy
from datetime import datetime,timezone
import importlib.util
import json
from pathlib import Path
import shutil
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
v=module('verify-followup-report');w=module('report-followups')


def run(root,destination,gate):
    v.need(v.load(gate).get('ok') is True,'completed frozen dependent-audit gate required')
    baseline_result=v.verify(root)
    baseline=v.load(root/'gap-closure-ledger.json')
    v.need(any(r['generation']=='browser-followup' and r['outcome']=='pass' and r['mode']=='capacity' for r in baseline['totals']),'actual completed browser capacity baseline')
    v.need(any(r['generation']=='nonempty-history' and r['outcome']=='pass' for r in baseline['totals']),'actual completed retained baseline')
    destination.mkdir()
    w.save(destination/'baseline-verification.json',baseline_result)
    input_hashes={str(root/name):digest for name,digest in baseline_result['reportHashes'].items()}
    input_hashes[str(gate)]=v.sha(gate)
    for reference in baseline['auditInputs'].values():input_hashes[reference['path']]=reference['sha256']
    schemas=[('all-cell-totals.csv','totals',v.COMMON+v.TOTAL_FIELDS),('all-api-phases.csv','phases',v.COMMON+v.PHASE_FIELDS),('all-file-stages.csv','fileStages',v.COMMON+v.FILE_FIELDS),('per-implementation-summary.csv','implementationSummaries',v.SUMMARY_FIELDS)]
    results=[dict(id='actual-completed-report-positive',ok=True,rejected=False,cells=baseline_result['cells'])]
    def total(value,generation='nonempty-history'):
        return next(r for r in value['totals'] if r['generation']==generation and r['outcome']=='pass')
    def embedded(value):
        row=next(r for r in value['retained']['rows'] if r['outcome']=='pass')
        row['wallSeconds']+=1
        next(r for r in value['totals'] if r['receipt']==row['receipt'])['processWallSeconds']=row['wallSeconds']
    def dropped(value,key):value[key]=[r for r in value[key] if r['generation'].startswith('original-')]
    changes=[
        ('semantic-cell-identity',lambda x:total(x).update(sourceHead='MUTATION',host='MUTATION',candidate='MUTATION',features=123,profile='MUTATION',seed=123,mode='MUTATION'),'derived cell identity'),
        ('original-cpu-memory-scope',lambda x:total(x,'original-capacity').update(processCpuUserSeconds=0,processCpuSystemSeconds=0,processCpuSeconds=0,rootRssBytes=0,treeRssBytes=0,rssGuardScope='MUTATION'),'derived cell identity'),
        ('omit-all-followup-apis',lambda x:dropped(x,'phases'),'derived exact API phase'),
        ('omit-all-followup-files',lambda x:dropped(x,'fileStages'),'derived exact file stage'),
        ('fabricated-summary',lambda x:next(r for r in x['implementationSummaries'] if r['sampleCount']).update(sampleCount=999999,medianSeconds=0,sumSeconds=0),'recomputed implementation summaries'),
        ('embedded-audit-and-total-synchronized',embedded,'embedded audit differs'),
        ('swapped-cpu-scopes',lambda x:total(x,'original-capacity').__setitem__('processCpuScope',total(x,'original-capacity')['sampledCpuScope']),'derived cell identity'),
        ('sampling-count',lambda x:total(x).__setitem__('sampleCount',-1),'derived cell identity'),
        ('sampling-gap',lambda x:total(x).__setitem__('maximumSampleGapSeconds',-1),'derived cell identity'),
        ('sampling-duration',lambda x:total(x).__setitem__('maximumSampleDurationSeconds',-1),'derived cell identity'),
        ('phase-original-identity',lambda x:x['phases'][0].__setitem__('sourceHead','MUTATION'),'derived exact API phase'),
        ('file-parent-identity',lambda x:x['fileStages'][-1].__setitem__('parentPhase','MUTATION'),'derived exact file stage'),
        ('duplicate-api-row',lambda x:x['phases'].append(deepcopy(x['phases'][-1])),'derived exact API phase'),
        ('summary-state-count',lambda x:x['implementationSummaries'][0].__setitem__('states',{'pass':999999}),'recomputed implementation summaries'),
        ('summary-numeric-boolean',lambda x:x['implementationSummaries'][0].__setitem__('sampleCount',bool(x['implementationSummaries'][0]['sampleCount'])),'recomputed implementation summaries'),
        ('invented-generation-outcomes',lambda x:x['generations'][-1].__setitem__('outcomes',{'pass':67}),'authenticated generation outcomes'),
        ('removed-process-interval',lambda x:x['crossSuiteProcessChronology']['intervals'].pop(),'authenticated cross-suite process chronology'),
        ('missing-input-role',lambda x:x['auditInputs'].pop('browser'),'exact authenticated input roles'),
    ]
    for name,mutate,error in changes:
        value=deepcopy(baseline);mutate(value);folder=destination/name;folder.mkdir()
        # Keep the whole completed report available, then replace all machine
        # tables coherently. The originals are copied, never edited/hardlinked.
        for path in root.iterdir():
            if path.is_file() and path.name not in {'gap-closure-ledger.json',*[s[0] for s in schemas]}:shutil.copyfile(path,folder/path.name)
        w.save(folder/'gap-closure-ledger.json',value)
        for filename,key,columns in schemas:w.csv_file(folder/filename,value[key],columns)
        try:v.verify(folder)
        except v.ReportError as exc:results.append(dict(id=name,ok=error in str(exc),rejected=True,error=str(exc),expected=error))
        else:results.append(dict(id=name,ok=False,rejected=False,expected=error))
    # CSV-only schema/value attacks retain the source-derived ledger unchanged.
    for name in ['missing-cpu-column','duplicate-csv-column','changed-csv-value']:
        folder=destination/name;folder.mkdir()
        for path in root.iterdir():
            if path.is_file():shutil.copyfile(path,folder/path.name)
        path=folder/'all-cell-totals.csv'
        import csv
        with path.open(newline='') as stream:reader=csv.DictReader(stream);columns=reader.fieldnames;rows=list(reader)
        if name=='missing-cpu-column':columns=[c for c in columns if c!='processCpuScope']
        elif name=='duplicate-csv-column':columns=columns+['processCpuScope']
        else:rows[0]['sampleCount']='-123'
        with path.open('w',newline='') as stream:
            writer=csv.DictWriter(stream,fieldnames=columns,extrasaction='ignore');writer.writeheader();writer.writerows(rows)
        error='derived CSV values' if name=='changed-csv-value' else 'exact CSV columns'
        try:v.verify(folder)
        except v.ReportError as exc:results.append(dict(id=name,ok=error in str(exc),rejected=True,error=str(exc),expected=error))
        else:results.append(dict(id=name,ok=False,rejected=False,expected=error))
    for path,digest in input_hashes.items():v.need(v.sha(path)==digest,'actual completed report input unchanged')
    result=dict(ok=all(r['ok'] for r in results),utc=datetime.now(timezone.utc).isoformat(),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,inputHashes=input_hashes,verifierSha256=v.sha(HERE/'verify-followup-report.py'),writerSha256=v.sha(HERE/'report-followups.py'),testSha256=v.sha(Path(__file__)),scope='Actual completed-report mutations with synchronized CSVs and embedded row changes; source audits unchanged; no measurement reruns')
    w.save(destination/'result.json',result);return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('destination',type=Path);p.add_argument('--gate',required=True,type=Path);args=p.parse_args()
    result=run(args.root,args.destination,args.gate);print(json.dumps({k:result[k] for k in ['ok','tests','rejected']}))
    if not result['ok']:raise SystemExit(1)
