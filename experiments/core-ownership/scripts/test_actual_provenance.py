"""Gated source/installed mutation controls from completed actual provenance.

Fresh output only. Synchronized receipt objects use real immutable source, build,
tools and installed files. No candidate/compiler/browser process or retry.
"""
import argparse
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('actual_provenance',HERE/'audit-followup.py')
f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f);a=f.a


def sha(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
    return h.hexdigest()


def run(retained,browser,destination,gate):
    a.need(a.load(gate).get('ok') is True,'completed frozen dependent-audit gate required')
    destination.mkdir();inputs={str(gate):sha(gate)};results=[]
    def read(path):
        value=a.load(path);inputs[str(path)]=sha(path);return value
    def check(name,operation,error=None):
        try:value=operation()
        except a.AuditError as exc:results.append(dict(id=name,ok=error is not None and error in str(exc),rejected=True,error=str(exc),expected=error))
        except Exception as exc:results.append(dict(id=name,ok=False,rejected=True,error=type(exc).__name__+': '+str(exc),expected=error))
        else:results.append(dict(id=name,ok=error is None,rejected=False,expected=error))
    sources={}
    for kind,root in [('retained',retained),('browser',browser)]:
        is_browser=kind=='browser'
        before=read(root/('source-before.json' if is_browser else 'source.json'));after=read(root/'source-after.json');build=read(root/'build.json');aggregate=read(root/'results.json')
        commands=aggregate['results'] if is_browser else None
        def pair(b=before,e=after,d=build):return f.source_pair_values(root,b,e,d,is_browser,commands)
        baseline=pair();sources[kind]=baseline
        check(kind+'-source-actual-positive',pair)
        changes=[
            ('empty-dist',lambda b:b.__setitem__('build',{}),'exact nonempty build inventory'),
            ('omit-dist',lambda b:b['build'].pop(next(iter(b['build']))),'exact nonempty build inventory'),
            ('omit-runtime-dependency',lambda b:b['runtimeHashes'].pop(next(k for k in b['runtimeHashes'] if k.startswith('node_modules/'))),'exact runtime inventory'),
            ('omit-node-metadata',lambda b:b['runtimes'].pop('node'),'exact Node/Bun runtime inventory'),
            ('invalid-node-metadata',lambda b:b['runtimes']['node'].__setitem__('versions',{}),'runtime metadata'),
            ('wrong-runtime-digest',lambda b:b['runtimes']['node'].__setitem__('sha256','0'*64),'runtime executable digest'),
            ('false-exclusive-host',lambda b:b.__setitem__('exclusiveHost',True),'shared-host source scope'),
            ('omit-tool-role',lambda b:b['executionTools']['trees'].pop('npm'),'complete build/tool trees'),
            ('wrong-private-tree-role',lambda b:b['executionTools']['trees'].__setitem__('privateDependencies',deepcopy(b['executionTools']['trees']['buildDependencies'])),'privateDependencies tool path role'),
            ('empty-private-tree',lambda b:b['executionTools']['trees']['privateDependencies'].__setitem__('files',{}),'exact nonempty tool tree'),
            ('wrong-npm-tree',lambda b:b['executionTools']['trees'].__setitem__('npm',deepcopy(b['executionTools']['trees']['buildDependencies'])),'npm package identity'),
            ('swapped-node-binary',lambda b:b['executionTools']['binaries'].__setitem__('node',deepcopy(b['executionTools']['binaries']['bun'])),'node executable role'),
            ('swapped-browser-binary',lambda b:b['executionTools']['binaries'].__setitem__('chrome',deepcopy(b['executionTools']['binaries']['firefox'])),'chrome executable role'),
        ]
        for name,mutate,error in changes:
            b=deepcopy(before);mutate(b);e=dict(deepcopy(b),utc=after['utc'])
            # Both inventories are synchronized; failures must reach real-byte
            # role/inventory checks instead of simple before-after inequality.
            a.save_new(destination/(kind+'-'+name+'.json'),dict(scope='EXPLICIT mutation of completed provenance; not measured',before=b,after=e,build=build))
            check(kind+'-'+name,lambda b=b,e=e:pair(b,e),error)
        for name,mutate,error in [('wrong-build-command',lambda b:b.__setitem__('args' if is_browser else 'command',['node','run','build']),'exact frozen build command')]+([
            ('build-before-source',lambda b:b.__setitem__('begin',(a.utc(before['utc'])-timedelta(seconds=1)).isoformat()),'source/build chronology'),
            ('build-after-source',lambda b:b.__setitem__('end',(a.utc(after['utc'])+timedelta(seconds=1)).isoformat()),'source/build chronology'),
        ] if is_browser else []):
            b=deepcopy(build);mutate(b);a.save_new(destination/(kind+'-'+name+'.json'),dict(scope='EXPLICIT mutation',build=b))
            check(kind+'-'+name,lambda b=b:pair(d=b),error)
        if not is_browser:
            check('retained-missing-build-clock-honest',lambda:a.need(baseline['buildEndUTC'] is None and any('no start/end UTC' in s for s in baseline['provenanceLimitations']),'retained unrecorded build clock limitation'))
            check('retained-invented-build-clock',lambda:pair(d=dict(build,begin=before['utc'],end=after['utc'])),'retained build has no recorded clock fields')
            successful=next((read(root/item['path']) for item in aggregate['results'] if item['outcome']=='pass'),None)
            a.need(successful is not None,'genuine successful retained chronology baseline required')
            check('retained-actual-clock-baseline',lambda:f.source_cell_bounds(baseline,successful))
            r=deepcopy(successful);r['processWallSeconds']+=1
            a.save_new(destination/'retained-wall-mutation.json',dict(scope='EXPLICIT mutation',baselineSpec=r['spec'],processWallSeconds=r['processWallSeconds']))
            check('retained-actual-clock-disagreement',lambda:f.source_cell_bounds(baseline,r),'retained UTC/process wall')
    values={name:read(browser/name) for name in ['installed-before.json','installed-after.json','setup-inputs-before.json','identities.json','setup.json','source-before.json','plan.json']}
    source=sources['browser']
    check('browser-installed-actual-positive',lambda:f.browser_installation(browser,source,values))
    def sync(v,change):
        change(v['installed-before.json']);v['installed-after.json']=deepcopy(v['installed-before.json']);v['setup-inputs-before.json']={k:deepcopy(x) for k,x in v['installed-before.json'].items() if k!='bundle'}
    changes=[
        ('omit-section',lambda v:sync(v,lambda b:b.pop('trees')),'exact installed inventory sections'),
        ('omit-tree-role',lambda v:sync(v,lambda b:b['trees'].pop('consumers')),'exact installed tree roles'),
        ('empty-tree',lambda v:sync(v,lambda b:b['trees'].__setitem__('node_modules',{})),'installed exact nonempty tree rehash'),
        ('omit-tree-file',lambda v:sync(v,lambda b:b['trees']['test'].pop(next(iter(b['trees']['test'])))),'installed exact nonempty tree rehash'),
        ('empty-bundle',lambda v:sync(v,lambda b:b.__setitem__('bundle',{})),'bundle exact rehash'),
        ('omit-page',lambda v:sync(v,lambda b:b['files'].pop('index.html')),'consumed generated page/config/declaration inventory'),
        ('omit-tar-binding',lambda v:v['identities.json'].pop('tarball'),'browser exact recorded key inventory'),
        ('wrong-pack-receipt',lambda v:v['setup.json'][0].__setitem__('stdout','[{"filename":"wrong.tgz"}]'),'browser pack receipt tar binding'),
        ('synchronized-wrong-compiler-role',lambda v:(v['source-before.json']['runtimes']['node'].__setitem__('execPath',source['runtimeExecutables']['bun']),[e['args'].__setitem__(0,source['runtimeExecutables']['bun']) for e in v['setup.json'][2:]]),'compiler runtime bound to source Node role'),
        ('setup-before-build',lambda v:v['setup.json'][0].__setitem__('begin',(a.utc(source['buildEndUTC'])-timedelta(seconds=1)).isoformat()),'build/setup/source chronology'),
        ('plan-before-setup',lambda v:v['plan.json'].__setitem__('utc',(a.utc(v['setup.json'][-1]['end'])-timedelta(seconds=1)).isoformat()),'setup/plan/source chronology'),
        ('plan-after-source',lambda v:v['plan.json'].__setitem__('utc',(a.utc(source['afterUTC'])+timedelta(seconds=1)).isoformat()),'setup/plan/source chronology'),
    ]
    for name,mutate,error in changes:
        v=deepcopy(values);mutate(v);a.save_new(destination/('installed-'+name+'.json'),dict(scope='EXPLICIT synchronized mutation',values=v))
        check('installed-'+name,lambda v=v:f.browser_installation(browser,source,v),error)
    # Complete all byte checks one more time after the in-memory mutations.
    check('retained-source-actual-unchanged',lambda:f.source_pair(retained))
    check('browser-source-actual-unchanged',lambda:f.source_pair(browser,True,a.load(browser/'results.json')['results']))
    check('browser-installed-actual-unchanged',lambda:f.browser_installation(browser,source))
    for path,digest in inputs.items():a.need(sha(path)==digest,'actual provenance receipt unchanged')
    result=dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,inputHashes=inputs,auditorSha256=sha(HERE/'audit-followup.py'),testSha256=sha(Path(__file__)),utc=datetime.now(timezone.utc).isoformat(),scope='Completed actual source/installed baselines plus synchronized provenance mutations; no candidate/compiler/browser execution or measurement reruns')
    a.save_new(destination/'result.json',result);return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('retained',type=Path);p.add_argument('browser',type=Path);p.add_argument('destination',type=Path);p.add_argument('--gate',type=Path,required=True);args=p.parse_args()
    result=run(args.retained,args.browser,args.destination,args.gate)
    print(json.dumps({k:result[k] for k in ['ok','tests','rejected']}))
    if not result['ok']:raise SystemExit(1)
