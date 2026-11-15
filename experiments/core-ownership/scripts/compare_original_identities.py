"""Gated completed-browser comparison to sealed PREPARED original expectations.

Never creates a measured success. Failed/skipped/absent capacity cells have no
comparison result; source outcomes and exact receipt hashes remain authoritative.
"""
import argparse
from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
OLD='c2161ec13ea361f7381b14fe1b7aa8c20ad9fde7'
NEW='c14ca98ef051b4a1e3b235b36253f5f9bf33b2b2'
FIELDS='inputIdentity snapshotIdentity fingerprint identities summary selectivity geometry verification released retainedVerification fanout'.split()
EXPECTATION_SHA='d38e23615ef9ea07bff2cb8933305097ac953dcdd177f3d14fa7210897a37ea7'
SCALAR_SHA='16a13452d3d7cb5a916812ab421f6da37baed6a171984743001bbba9518d42b1'


class IdentityError(ValueError):pass


def need(condition,message):
    if not condition:raise IdentityError(message)


def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
    return h.hexdigest()


def load(path):return json.loads(Path(path).read_text())


def save(path,value):
    with Path(path).open('x') as stream:json.dump(value,stream,indent=2,allow_nan=False)


def same(left,right):
    if type(left) is not type(right):return False
    if isinstance(left,dict):return left.keys()==right.keys() and all(same(v,right[k]) for k,v in left.items())
    if isinstance(left,list):return len(left)==len(right) and all(same(a,b) for a,b in zip(left,right))
    return left==right


def compare_value(value,expected):
    for name in FIELDS:
        need(name in value and same(value[name],expected[name]),'original expectation mismatch: '+name)
    return dict(equal=True,fields=FIELDS)


def run(audit_path,expectations_path,scalar_path,gate_path,output):
    gate=load(gate_path)
    need(gate.get('ok') is True,'completed dependent-audit gate required')
    audit=load(audit_path);expectations=load(expectations_path);scalar=load(scalar_path)
    need(sha(expectations_path)==EXPECTATION_SHA==scalar['sourceExpectationSha256'],'sealed prepared expectation identity')
    need(sha(scalar_path)==SCALAR_SHA,'sealed independent scalar verification identity')
    need(expectations['ok'] and scalar['ok'] and expectations['originalHead']==OLD and expectations['followupHead']==NEW,'prepared original source generations')
    need(audit['ok'] and audit['cells']==66 and audit['source']['head']==NEW and audit['auditGeneration']=='external-followup-v3','complete hardened actual browser audit')
    need(not audit.get('synthetic'),'actual audit, not synthetic')
    need(scalar['totalCountQueries']==720 and scalar['fullSummaries']==scalar['fanoutChecks']==6,'independent scalar coverage')
    spec=importlib.util.spec_from_file_location('identity_audit',HERE/'audit-followup.py');f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
    need(audit['auditorHashes']['audit-followup.py']==sha(HERE/'audit-followup.py'),'comparison uses current hardened audit')
    blobs_old=f.a.committed_blobs(OLD);blobs_new=f.a.committed_blobs(NEW)
    for match in expectations['unchangedGeneratorAndOracleSources']:
        need(match['equalAcrossGenerations'] is True and blobs_old[match['path']]==blobs_new[match['path']]==match['sha256'],'unchanged original/followup semantic source')
    need(len(expectations['unchangedGeneratorAndOracleSources'])==6,'six semantic source matches')
    cases={(c['features'],c['profile'],c['seed']):c for c in expectations['cases']}
    need(len(cases)==6,'six prepared cases')
    need(expectations['originalSeed11Outcomes']=={'pass':51,'fail':9},'prepared historical outcomes')
    input_hashes={str(p):sha(p) for p in [audit_path,expectations_path,scalar_path,gate_path]}
    need(len(expectations['originalReceiptsChecked'])==60 and len({r['path'] for r in expectations['originalReceiptsChecked']})==60,'60 distinct prepared original receipts')
    for original in expectations['originalReceiptsChecked']:
        need(sha(original['path'])==original['sha256'],'prepared original receipt unchanged')
        input_hashes[original['path']]=original['sha256']
    comparisons=[];controls=[]
    for row in audit['rows']:
        path=Path(row['receipt']);need(sha(path)==row['receiptSha256'],'actual comparison receipt identity')
        input_hashes[str(path)]=row['receiptSha256'];raw=load(path)
        actual='skip' if raw.get('skipped') else 'pass' if raw['result'].get('ok') else 'fail'
        need(row['outcome']==actual,'actual measured outcome preserved')
        if row['mode']!='capacity':continue
        case=cases[(row['features'],row['profile'],row['seed'])]
        entry=dict(receipt=str(path),receiptSha256=row['receiptSha256'],host=row['host'],format=row['format'],features=row['features'],profile=row['profile'],seed=row['seed'],measuredOutcome=actual,compared=False,equal=None)
        if actual=='pass':
            value=raw['result']['receipts'][0];result=compare_value(value,case['expected'])
            entry.update(compared=True,**result,originalWitnesses=len(case['originalSuccessfulWitnesses']))
            # Mutations change identity payload, not a stale receipt hash. Each
            # representative has a genuinely successful completed baseline.
            if not any(c['host']==row['host'] and c['format']==row['format'] for c in controls):
                for name in FIELDS:
                    changed=deepcopy(value)
                    if name in ['inputIdentity','snapshotIdentity']:changed[name]['sha256']='0'*64
                    elif name=='fingerprint':changed[name]='0'*64
                    elif name=='identities':changed[name]['geometrySha256']='0'*64
                    elif isinstance(changed[name],dict):changed[name]['EXPLICIT_MUTATION']=True
                    else:changed[name]=[]
                    try:compare_value(changed,case['expected'])
                    except IdentityError as exc:controls.append(dict(host=row['host'],format=row['format'],field=name,rejected=True,ok=str(exc)=='original expectation mismatch: '+name,error=str(exc),baselineReceipt=str(path)))
                    else:controls.append(dict(host=row['host'],format=row['format'],field=name,rejected=False,ok=False,baselineReceipt=str(path)))
        else:entry['reason']='Failed/skipped actual attempt; prepared historical success is not substituted'
        comparisons.append(entry)
    need(len(comparisons)==24,'24 actual capacity attempts accounted')
    need(any(c['compared'] for c in comparisons),'genuine successful comparison baseline required')
    need(all(c['ok'] for c in controls),'actual identity mutation controls')
    for path,digest in input_hashes.items():need(sha(path)==digest,'comparison inputs unchanged')
    result=dict(ok=True,utc=datetime.now(timezone.utc).isoformat(),comparisons=comparisons,outcomes=dict(Counter(r['measuredOutcome'] for r in comparisons)),successfulComparisons=sum(r['compared'] for r in comparisons),controls=controls,tests=len(controls),rejected=sum(c['rejected'] for c in controls),inputHashes=input_hashes,auditorSha256=sha(HERE/'audit-followup.py'),helperSha256=sha(Path(__file__)),scope='Completed successful browser identities compared to sealed prepared original witnesses plus independently checked scalar semantics; failed/skipped outcomes preserved; no new measurement or historical-success substitution')
    save(output,result);return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('audit',type=Path);p.add_argument('expectations',type=Path);p.add_argument('scalar',type=Path);p.add_argument('output',type=Path);p.add_argument('--gate',required=True,type=Path);args=p.parse_args()
    result=run(args.audit,args.expectations,args.scalar,args.gate,args.output)
    print(json.dumps({k:result[k] for k in ['ok','successfulComparisons','outcomes','tests','rejected']}))
