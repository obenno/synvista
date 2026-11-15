"""Read-only independent joins/CSV/state checks after the full report is written."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

def load(path):return json.loads(Path(path).read_text())
def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for b in iter(lambda:stream.read(1024*1024),b''):h.update(b)
    return h.hexdigest()


def verify(root):
    ledger=load(root/'gap-closure-ledger.json')
    old=load(ledger['originalLedger']['path'])
    assert sha(ledger['originalLedger']['path'])==ledger['originalLedger']['sha256']
    for path,digest in ledger['audits'].items():assert sha(path)==digest
    groups=[('original-capacity',old['capacity']['rows']),('original-sessions',old['lifecycle']['sessions']),('original-probes',old['lifecycle']['probes']),('original-browser',old['browser']['rows']),('nonempty-history',ledger['retained']['rows']),('browser-followup',ledger['browser']['rows'])]
    sources={r['receipt']:(name,r) for name,rows in groups for r in rows}
    totals=ledger['totals']
    assert len(sources)==len(totals)==614
    assert {r['receipt'] for r in totals}==set(sources)
    for row in totals:
        generation,source=sources[row['receipt']]
        assert row['generation']==generation and row['outcome']==source['outcome'] and row['receiptSha256']==source['receiptSha256']==sha(row['receipt'])
        assert row['processWallSeconds']==source['wallSeconds']
        timing=source.get('timing') or {}
        assert all(row[k]==timing.get(k) for k in ['totalProcessingSeconds','workerBodyWallSeconds'])
        if row['outcome']!='pass':assert all(row[k] is None for k in ['totalProcessingSeconds','workerBodyWallSeconds','oracleTotalSeconds','overheadTotalSeconds','processCpuSeconds'])
        for key,value in row.items():
            if key.endswith('Seconds') and value is not None:assert type(value) in [int,float] and math.isfinite(value) and value>=0,(key,value)
    phases=ledger['phases'];files=ledger['fileStages']
    original_phases=[p for p in phases if p['generation']=='original-capacity']
    original_files=[p for p in files if p['generation']=='original-capacity']
    assert len(original_phases)==8100 and len(original_files)==900
    for expected,actual in zip(old['phases'],original_phases,strict=True):
        assert all(expected[k]==actual[k] for k in ['receipt','state','category','wallSeconds'])
        assert expected['phase']==actual['name'] and expected['interruptedSecondsLowerBound']==actual['elapsedSecondsLowerBound']
    for expected,actual in zip(old['fileStages'],original_files,strict=True):
        assert expected['stage']==actual['name']
        assert all(expected[k]==actual[k] for k in ['receipt','state','parentPhase','startSeconds','endSeconds','rawWallSeconds','reportedWallSeconds','startReceivedProcessSeconds','lastAliveAfterStartObservationSeconds','observationScope'])
        assert expected['interruptedSecondsLowerBound']==actual['fileDurationLowerBound']
    for row in files:
        if row['state']=='interrupted':assert row['startSeconds'] is not None and row['parentPhase'] and row['endSeconds'] is None and row['wallSeconds'] is None and row['fileDurationLowerBound']==0
    for name,rows in [('all-cell-totals.csv',totals),('all-api-phases.csv',phases),('all-file-stages.csv',files),('per-implementation-summary.csv',ledger['implementationSummaries'])]:
        with (root/name).open(newline='') as stream:csv_rows=list(csv.DictReader(stream))
        assert len(csv_rows)==len(rows)
        for expected,actual in zip(rows,csv_rows,strict=True):
            assert all(value==('' if expected.get(key) is None else str(expected[key])) for key,value in actual.items()),(name,actual)
    assert load(root/'missing-original-artifacts.json')==ledger['missingArtifacts']==old['history']
    assert len(ledger['requirements'])==19 and next(r for r in ledger['requirements'] if r['id']=='G02-five-seeds')['status']=='partial'
    assert ledger['controls']['ok'] and ledger['boundaryControls']['ok'] and ledger['originalParentAcceptance']['ok']
    return dict(ok=True,cells=len(totals),phaseRows=len(phases),fileRows=len(files),originalSlotsPreserved=dict(phases=8100,files=900),reportHashes={p.name:sha(p) for p in sorted(root.iterdir()) if p.is_file()},scope='Independent complete join, unchanged outcomes/hash bindings, CSV values, failed totals and interrupted/original slots; qualification limits unchanged')


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('output',type=Path);args=p.parse_args()
    result=verify(args.root)
    with args.output.open('x') as stream:json.dump(result,stream,indent=2,allow_nan=False)
    print(json.dumps({k:v for k,v in result.items() if k!='reportHashes'}))
