"""Synchronized report tamper controls; 96 later rows EXPLICITLY SYNTHETIC.

Uses actual original518 read-only evidence. Positive report derivation is separate
from final qualification gates; the synthetic template must fail final acceptance.
"""
import argparse
from collections import Counter
from copy import deepcopy
import csv
from datetime import datetime,timedelta,timezone
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
BASE=Path('/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01')
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
report=module('report-followups');verify=module('verify-followup-report')
SCOPE='EXPLICIT SYNTHETIC REPORT CONTROL; NOT MEASUREMENT OR QUALIFICATION'


def run(destination):
    destination.mkdir()
    old_path=BASE/'report-v2-01/gap-closure-ledger.json';old=report.load(old_path);old_hash=report.sha(old_path)
    inputs={'originalLedger':old};refs={'originalLedger':dict(path=str(old_path),sha256=old_hash)}
    now=datetime(2026,11,16,tzinfo=timezone.utc)
    for role,count in [('retained',30),('browser',66)]:
        rows=[]
        for i in range(count):
            path=destination/'SYNTHETIC-INPUTS'/role/f'{i:03}.json';path.parent.mkdir(parents=True,exist_ok=True)
            raw=dict(synthetic=True,scope=SCOPE,utc=(now+timedelta(seconds=i*2)).isoformat(),endedUTC=(now+timedelta(seconds=i*2+1)).isoformat())
            report.save(path,raw)
            row=dict(receipt=str(path),receiptSha256=report.sha(path),outcome='fail',wallSeconds=1.0,host='EXPLICIT-SYNTHETIC-HOST',candidate='EXPLICIT-SYNTHETIC-CANDIDATE',features=10000,profile='balanced',seed=11,mode='capacity',resources=dict(rootPeakBytes=123456,treePeakBytes=234567,sampledCpuSeconds=dict(userSeconds=.1,systemSeconds=.2,totalSeconds=.3),cpuScope='synthetic sampled scope',rssGuardScope='synthetic guard scope',sampleCount=1,maxGapSeconds=.1,initialGapSeconds=.1,tailGapSeconds=.1,maxSampleDurationSeconds=.01),timing=dict(totalProcessingSeconds=None,workerBodyWallSeconds=None,phases=[dict(name='input-generation',category='overhead',startSeconds=0,endSeconds=.5,wallSeconds=.5,state='complete')],fileStages=[dict(name='file-encode-compress-write',parentPhase='prepare',state='interrupted',startSeconds=.6,endSeconds=None,wallSeconds=None,fileDurationLowerBound=0)]))
            rows.append(row)
        now+=timedelta(hours=1)
        inputs[role]=dict(ok=True,synthetic=True,scope=SCOPE,source=dict(head='EXPLICIT-SYNTHETIC-NONMEASUREMENT'),cells=count,rows=rows)
    for role in ['controls','boundaryControls','legacyFollowupControls','provenanceControls','identityComparison','gate','originalParentAcceptance']:
        inputs[role]=dict(ok=True,synthetic=True,scope=SCOPE,role=role)
    inputs['missingArtifacts']=old['history']
    for role,value in inputs.items():
        if role=='originalLedger':continue
        path=destination/'SYNTHETIC-INPUTS'/(role+'.json');report.save(path,value);refs[role]=dict(path=str(path),sha256=report.sha(path))
    groups=[('original-capacity',old['measuredHead'],old['capacity']['rows']),('original-sessions',old['measuredHead'],old['lifecycle']['sessions']),('original-probes',old['measuredHead'],old['lifecycle']['probes']),('original-browser',old['measuredHead'],old['browser']['rows']),('nonempty-history',inputs['retained']['source']['head'],inputs['retained']['rows']),('browser-followup',inputs['browser']['source']['head'],inputs['browser']['rows'])]
    totals,phases,files=report.report_rows(groups,old)
    intervals=[]
    for row in totals:
        if row['processWallSeconds'] is not None:
            raw=report.load(row['receipt']);intervals.append(dict(receipt=row['receipt'],generation=row['generation'],start=raw['utc'],end=raw['endedUTC']))
    intervals.sort(key=lambda r:datetime.fromisoformat(r['start'].replace('Z','+00:00')))
    baseline=dict(synthetic=True,scope=SCOPE,auditInputs=refs,audits={r['path']:r['sha256'] for r in refs.values()},originalLedger=refs['originalLedger'],**{k:v for k,v in inputs.items() if k not in ['originalLedger','gate']},totals=totals,phases=phases,fileStages=files,implementationSummaries=report.implementation_summaries(totals,phases,files),generations=[dict(name=n,sourceHead=h,cells=len(rows),outcomes=dict(Counter(r['outcome'] for r in rows))) for n,h,rows in groups],crossSuiteProcessChronology=dict(intervals=intervals,sequential=True,scope='All executed original and follow-up measurement intervals; skipped cells have no process interval'))
    schemas=[('all-cell-totals.csv','totals',verify.COMMON+verify.TOTAL_FIELDS),('all-api-phases.csv','phases',verify.COMMON+verify.PHASE_FIELDS),('all-file-stages.csv','fileStages',verify.COMMON+verify.FILE_FIELDS),('per-implementation-summary.csv','implementationSummaries',verify.SUMMARY_FIELDS)]
    def emit(name,value,omit_column=None):
        folder=destination/name;folder.mkdir();report.save(folder/'gap-closure-ledger.json',value);report.save(folder/'missing-original-artifacts.json',value['missingArtifacts'])
        for filename,key,columns in schemas:
            fields=[c for c in columns if c!=omit_column] if filename=='all-cell-totals.csv' else columns
            report.csv_file(folder/filename,value[key],fields)
        return folder
    results=[]
    def test(name,change=None,error=None,omit_column=None,final=False):
        value=deepcopy(baseline)
        if change:change(value)
        folder=emit(name,value,omit_column)
        try:
            if final:verify.verify(folder)
            else:
                authenticated=verify.authenticate_inputs(value)
                verify.check_original_audits(authenticated['originalLedger'])
                verify.verify_derivations(folder,value,authenticated)
        except verify.ReportError as exc:results.append(dict(id=name,ok=error is not None and error in str(exc),rejected=True,error=str(exc),expected=error))
        else:results.append(dict(id=name,ok=error is None,rejected=False,expected=error))
    test('positive-authenticated-report-derivation')
    test('synthetic-never-final-qualification',error='final report generation',final=True)
    test('changed-semantic-cell-identity',lambda v:next(r for r in v['totals'] if r['generation']=='nonempty-history').update(sourceHead='wrong',host='wrong',candidate='wrong',features=999,profile='wrong',seed=999,mode='wrong'),'derived cell identity')
    test('changed-original-resource-cpu',lambda v:next(r for r in v['totals'] if r['generation']=='original-capacity' and r['outcome']=='pass').update(rootRssBytes=0,treeRssBytes=0,processCpuSeconds=0,processCpuUserSeconds=0,processCpuSystemSeconds=0,rssGuardScope='wrong'),'derived cell identity')
    test('omitted-followup-phase-rows',lambda v:v.__setitem__('phases',[r for r in v['phases'] if r['generation'].startswith('original-')]),'derived exact API phase')
    test('fabricated-implementation-summary',lambda v:next(r for r in v['implementationSummaries'] if r['sampleCount']).update(sampleCount=999999,medianSeconds=0,sumSeconds=0),'recomputed implementation summaries')
    def embedded(v):
        v['retained']['rows'][0]['wallSeconds']=9
        next(r for r in v['totals'] if r['generation']=='nonempty-history')['processWallSeconds']=9
    test('embedded-audit-diverges',embedded,'embedded audit differs')
    test('omitted-followup-file-rows',lambda v:v.__setitem__('fileStages',[r for r in v['fileStages'] if r['generation'].startswith('original-')]),'derived exact file stage')
    test('zero-sampled-cpu',lambda v:v['totals'][0].__setitem__('sampledCpuLowerBoundSeconds',0),'derived cell identity')
    test('changed-sampling-cadence',lambda v:v['totals'][0].__setitem__('maximumSampleGapSeconds',0),'derived cell identity')
    test('swapped-cpu-scope',lambda v:v['totals'][0].__setitem__('processCpuScope',v['totals'][0]['sampledCpuScope']),'derived cell identity')
    test('missing-csv-column',error='exact CSV columns',omit_column='processCpuScope')
    test('missing-input-role',lambda v:v['auditInputs'].pop('browser'),'exact authenticated input roles')
    test('altered-summary-state-count',lambda v:v['implementationSummaries'][0].__setitem__('states',{'pass':999}),'recomputed implementation summaries')
    test('duplicate-phase-row',lambda v:v['phases'].append(deepcopy(v['phases'][-1])),'derived exact API phase')
    test('numeric-cell-boolean',lambda v:v['totals'][0].__setitem__('cell',True),'derived cell identity')
    test('numeric-summary-count-boolean',lambda v:next(r for r in v['implementationSummaries'] if r['sampleCount']==1).__setitem__('sampleCount',True),'recomputed implementation summaries')
    test('invented-generation-count',lambda v:v['generations'][-1].__setitem__('cells',67),'authenticated generation outcomes')
    test('removed-process-interval',lambda v:v['crossSuiteProcessChronology']['intervals'].pop(),'authenticated cross-suite process chronology')
    test('file-parent-mutated',lambda v:v['fileStages'][-1].__setitem__('parentPhase','WRONG'),'derived exact file stage')
    test('sample-count-mutated',lambda v:v['totals'][0].__setitem__('sampleCount',-1),'derived cell identity')
    test('sample-duration-mutated',lambda v:v['totals'][0].__setitem__('maximumSampleDurationSeconds',-1),'derived cell identity')
    need=verify.need;need(report.sha(old_path)==old_hash,'original report unchanged')
    result=dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,verifierSha256=report.sha(HERE/'verify-followup-report.py'),reportHelperSha256=report.sha(HERE/'report-followups.py'),testSha256=report.sha(Path(__file__)),scope=SCOPE,originalInputSha256=old_hash,additionalRows=96)
    report.save(destination/'result.json',result);return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('destination',type=Path);args=p.parse_args();value=run(args.destination.resolve());print(json.dumps({k:value[k] for k in ['ok','tests','rejected']}))
    if not value['ok']:raise SystemExit(1)
