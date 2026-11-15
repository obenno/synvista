"""Synthetic raw-byte binding controls; not qualification evidence."""
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
module=importlib.util.spec_from_file_location('followup',HERE/'audit-followup.py')
f=importlib.util.module_from_spec(module);module.loader.exec_module(f)


def run():
    results=[]
    def check(name,operation,error=None):
        try:operation()
        except f.a.AuditError as exc:
            results.append(dict(id=name,ok=error is not None and error in str(exc),rejected=True,error=str(exc)))
        else:results.append(dict(id=name,ok=error is None,rejected=False))
    empty=dict(result=dict(ok=False),telemetry=dict(events=0,bytes=0,sha256=hashlib.sha256(b'').hexdigest(),maxEvents=200000,maxBytes=64*1024**2))
    binding=dict(token='0',path='synthetic/progress.jsonl',**empty['telemetry'])
    check('absent-zero-message-failure',lambda:f.a.need(f.browser_telemetry(empty,'synthetic',0,b'',binding,False)==[],'empty progress'))
    check('existing-zero-byte-failure',lambda:f.a.need(f.browser_telemetry(empty,'synthetic',0,b'',binding,True)==[],'empty progress'))
    success=deepcopy(empty);success['result']['ok']=True
    check('success-cannot-omit-progress-file',lambda:f.browser_telemetry(success,'synthetic',0,b'',binding,False),'absent telemetry')
    raw=b'{"progress":"page-loaded","token":"0","receivedProcessSeconds":0.1}\n'
    record=dict(result=dict(ok=False),telemetry=dict(empty['telemetry'],events=1,bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest()))
    bound=dict(token='0',path='synthetic/progress.jsonl',**record['telemetry'])
    check('exact-byte-progress-binding',lambda:f.a.need(len(f.browser_telemetry(record,'synthetic',0,raw,bound,True))==1,'one message'))
    check('missing-file-cannot-claim-messages',lambda:f.browser_telemetry(record,'synthetic',0,raw,bound,False),'absent telemetry')
    check('blank-jsonl-record',lambda:f.browser_telemetry(record,'synthetic',0,raw+b'\n',bound,True),'raw telemetry JSONL')
    check('stale-byte-digest',lambda:f.browser_telemetry(record,'synthetic',0,raw.replace(b'0.1',b'0.2'),bound,True),'raw telemetry digest')
    for label,key,value in [('hash','sha256','a'*64),('bytes','bytes',0),('events','events',2),('event-bool','events',True),('event-limit','maxEvents',200001),('byte-limit','maxBytes',64*1024**2+1)]:
        altered=deepcopy(record);altered['telemetry'][key]=value
        aggregate=dict(token='0',path='synthetic/progress.jsonl',**altered['telemetry'])
        error='telemetry events' if label=='event-bool' else 'bounded telemetry' if label.endswith('limit') else 'raw telemetry digest'
        check(label,lambda r=altered,g=aggregate:f.browser_telemetry(r,'synthetic',0,raw,g,True),error)
    check('stale-aggregate-binding',lambda:f.browser_telemetry(record,'synthetic',0,raw,binding,True),'aggregate streamed telemetry binding')
    return dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,auditorSha256=f.a.sha(Path(f.__file__)),testSha256=f.a.sha(Path(__file__)),scope='EXPLICIT SYNTHETIC byte-binding tests only; no measured receipt claimed')


if __name__=='__main__':
    value=run();f.a.save_new(Path(sys.argv[1]),value)
    print(json.dumps({k:value[k] for k in ['ok','tests','rejected']}))
    if not value['ok']:raise SystemExit(1)
