"""Report regression using completed ORIGINAL evidence only until follow-up gate.

Checks omissions in the earlier draft: all 27 phase slots, three file-stage slots,
and interrupted start/parent/liveness fields must survive the joined report.
Synthetic later-prefix case is a report control, never a measured receipt.
"""
import importlib.util
import json
from pathlib import Path
import hashlib
import argparse

parser=argparse.ArgumentParser();parser.add_argument('output',type=Path);parser.add_argument('--evidence',type=Path,default=Path('/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01'));args=parser.parse_args()
BASE=args.evidence
module=importlib.util.spec_from_file_location('report_followups',Path(__file__).with_name('report-followups.py'))
f=importlib.util.module_from_spec(module);module.loader.exec_module(f)
old_path=BASE/'report-v2-01/gap-closure-ledger.json'
old=f.load(old_path)
phases=[];files=[]
for row in old['capacity']['rows']:
    identity={k:row[k] for k in ['receipt','receiptSha256','outcome']}
    phases.extend(f.phase_rows('original-capacity',row,identity,old))
    files.extend(f.file_rows('original-capacity',row,identity,old))
assert len(phases)==8100 and len(files)==900
for before,after in zip(old['phases'],phases,strict=True):
    assert (before['phase'],before['state'],before['wallSeconds'],before['interruptedSecondsLowerBound'],before['receipt'])==(after['name'],after['state'],after['wallSeconds'],after['elapsedSecondsLowerBound'],after['receipt'])
for before,after in zip(old['fileStages'],files,strict=True):
    fields=['parentPhase','state','startSeconds','endSeconds','reportedWallSeconds','rawWallSeconds','startReceivedProcessSeconds','lastAliveAfterStartObservationSeconds','observationScope','clockToleranceSeconds','receipt']
    assert all(before[k]==after[k] for k in fields)
    assert before['interruptedSecondsLowerBound']==after['fileDurationLowerBound']
interrupted=[r for r in files if r['state']=='interrupted']
assert len(interrupted)==1
assert interrupted[0]['startSeconds'] is not None and interrupted[0]['parentPhase'] is not None and interrupted[0]['wallSeconds'] is None and interrupted[0]['fileDurationLowerBound']==0
assert interrupted[0]['lastAliveAfterStartObservationSeconds'] is not None and 'not a file-duration' in interrupted[0]['observationScope']
row=dict(mode='capacity',outcome='fail',timing=dict(phases=[dict(name='input-generation',category='overhead',startSeconds=0,endSeconds=.1,wallSeconds=.1,state='complete')],interruptedPhase=dict(name='request-generation',category='overhead',startSeconds=.11,state='interrupted',elapsedSecondsLowerBound=0)))
later=list(f.phase_rows('browser-followup',row,dict(generation='EXPLICIT SYNTHETIC REPORT CONTROL',outcome='fail'),old))
assert len(later)==27 and later[1]['state']=='interrupted' and later[1]['wallSeconds'] is None and later[1]['startSeconds']==.11
assert all(p['state']=='not-reached' and p['wallSeconds'] is None for p in later[2:])
result=dict(ok=True,tests=5,originalPhaseRows=len(phases),originalFileRows=len(files),interruptedOriginalFiles=len(interrupted),syntheticPrefixSlots=len(later),inputSha256=f.sha(old_path),reportHelperSha256=f.sha(Path(f.__file__)),testSha256=f.sha(Path(__file__)),scope='Actual original reporting preservation plus explicitly synthetic later-prefix report control; no active follow-up receipts read')
f.save(args.output,result)
print(json.dumps(result))
