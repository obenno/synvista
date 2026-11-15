"""Prepared-expectation comparison contracts, explicitly not browser evidence."""
import argparse
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
BASE=Path('/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01')
spec=importlib.util.spec_from_file_location('prepared_identity_contract',HERE/'compare_original_identities.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)


def run(destination):
    destination.mkdir()
    path=BASE/'parent-sealed-identity-01/original-identity-expectations.json'
    prepared=c.load(path);c.need(c.sha(path)==c.EXPECTATION_SHA,'sealed prepared input unchanged')
    c.need(c.sha(BASE/'parent-sealed-identity-01/independent-scalar-semantics.json')==c.SCALAR_SHA,'sealed independent scalar input unchanged')
    results=[]
    for case in prepared['cases']:
        expected=case['expected'];label=f'{case["features"]}-{case["profile"]}'
        c.compare_value(deepcopy(expected),expected)
        results.append(dict(id=label+'-prepared-template',ok=True,rejected=False,synthetic=True))
        for field in c.FIELDS:
            changed=deepcopy(expected)
            if field in ['inputIdentity','snapshotIdentity']:changed[field]['sha256']='0'*64
            elif field=='fingerprint':changed[field]='0'*64
            elif field=='identities':changed[field]['requestSha256']='0'*64
            elif isinstance(changed[field],dict):changed[field]['EXPLICIT_MUTATION']=True
            else:changed[field]=[]
            try:c.compare_value(changed,expected)
            except c.IdentityError as exc:results.append(dict(id=label+'-'+field,ok=str(exc)=='original expectation mismatch: '+field,rejected=True,error=str(exc),synthetic=True))
            else:results.append(dict(id=label+'-'+field,ok=False,rejected=False,synthetic=True))
    # Each actual runner must reject a false completion gate before touching even
    # a nonexistent active-root path. These are readiness tests, not execution.
    gate=destination/'EXPLICIT-SYNTHETIC-CLOSED-GATE.json';c.save(gate,dict(ok=False,synthetic=True))
    absent=destination/'ABSENT-NO-FOLLOWUP-READ'
    def mod(name):
        s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
    p=mod('test_actual_provenance');r=mod('test_actual_report');b=mod('test_actual_browser_cells')
    for name,operation in [
        ('provenance-gate',lambda:p.run(absent,absent,absent,gate)),
        ('report-gate',lambda:r.run(absent,absent,gate)),
        ('browser-gate',lambda:b.run(absent,absent,gate)),
        ('identity-gate',lambda:c.run(absent,absent,absent,gate,absent)),
    ]:
        try:operation()
        except ValueError as exc:results.append(dict(id=name,ok='gate required' in str(exc),rejected=True,error=str(exc),synthetic=True))
        else:results.append(dict(id=name,ok=False,rejected=False,synthetic=True))
    result=dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,inputSha256=c.sha(path),helperSha256=c.sha(HERE/'compare_original_identities.py'),testSha256=c.sha(Path(__file__)),scope='EXPLICIT SYNTHETIC copies of prepared original expectations and closed-gate tests only; no actual follow-up inputs read or qualified')
    c.save(destination/'result.json',result);return result


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('destination',type=Path);args=parser.parse_args()
    result=run(args.destination.resolve());print(json.dumps({k:result[k] for k in ['ok','tests','rejected']}))
    if not result['ok']:raise SystemExit(1)
