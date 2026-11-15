"""Explicit synthetic installed-byte and recorded-clock acceptance controls.

No compiler, browser, candidate, or live follow-up input is invoked/read. Real
isolated files/tarballs exercise inventory and binding checks; only Git authority
and fixed extension identity are replaced by miniature immutable fixtures.
"""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import tarfile

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
SCOPE = 'EXPLICIT SYNTHETIC installed/clock controls; not measurement or qualification'


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x') as out:
        json.dump(value, out, indent=2, allow_nan=False)


def fixture(folder, f):
    a = f.a
    repo = folder/'repo'; experiment = repo/'experiments/core-ownership'
    root = folder/'installed'
    positive = '// Synthetic declaration input; never compiled\n'
    suffix = '// Synthetic expected negative input; never compiled\n'
    page = '<!-- Synthetic page; never loaded -->\n'
    compiler = dict(target='ES2022', lib=['ES2022'], types=[], module='NodeNext', strict=True,
                    exactOptionalPropertyTypes=True, skipLibCheck=False, noEmit=True)
    files = {
        experiment/'scripts/qualify-opfs.mjs': f'const positive = `{positive}`; const suffix = test ? `{suffix}` : ""; const page = `{page}`;',
        experiment/'package.json': '{"name":"@synvista-experiment/core-ownership","version":"0.0.0"}',
        experiment/'dist/index.js': '// Synthetic build; never imported\n',
        experiment/'dist/index.d.ts': '// Synthetic declaration; never compiled\n',
        experiment/'consumers/opfs-worker.mjs': '// Synthetic consumer\n',
        experiment/'test/oracle.mjs': '// Synthetic oracle\n',
        root/'index.html': page,
        root/'positive.ts': positive,
        root/'negative.ts': positive+suffix,
        root/'positive.json': json.dumps(dict(compilerOptions=compiler, files=['positive.ts'])),
        root/'negative.json': json.dumps(dict(compilerOptions=compiler, files=['negative.ts'])),
        root/'package.json': '{"private":true,"type":"module"}',
        root/'package-lock.json': '{"lockfileVersion":3,"synthetic":true}',
        root/'bundle/worker.js': '// Synthetic bundle; never executed\n',
    }
    package_files = {name: files[experiment/name] for name in ['package.json','dist/index.js','dist/index.d.ts']}
    files.update({root/'node_modules/@synvista-experiment/core-ownership'/name: text for name,text in package_files.items()})
    files.update({root/name: files[experiment/name] for name in ['consumers/opfs-worker.mjs','test/oracle.mjs']})
    for path,text in files.items():
        path.parent.mkdir(parents=True,exist_ok=True);path.write_text(text)
    tarball = root/'synthetic-package-0.0.0.tgz'
    def tar_bytes(members):
        with tarfile.open(tarball,'w:gz') as tar:
            for name,text in members:
                data=text.encode();entry=tarfile.TarInfo('package/'+name);entry.size=len(data);entry.mtime=0
                tar.addfile(entry,io.BytesIO(data))
    tar_bytes(list(package_files.items()))
    tracked = {str(path.relative_to(repo)): a.sha(path) for path in files if path.is_relative_to(experiment) and not path.is_relative_to(experiment/'dist')}
    a.REPO=repo;a.EXPERIMENT=experiment;a.EXTENSION='e'*64;a.committed_blobs=lambda head:tracked
    names=['index.html','positive.ts','negative.ts','positive.json','negative.json','package.json','package-lock.json']
    before=dict(trees={part:f.inventory(root/part) for part in ['node_modules','consumers','test']},files={name:a.sha(root/name) for name in names},bundle=f.inventory(root/'bundle'))
    identities={part+'/'+name:item['sha256'] for part in ['node_modules','consumers','test','bundle'] for name,item in f.inventory(root/part).items() if 'sha256' in item}
    identities.update(before['files']);identities.update(runner=a.sha(experiment/'scripts/qualify-opfs.mjs'),extension=a.EXTENSION,tarball=a.sha(tarball))
    source=dict(head='explicit-synthetic-head',beforeUTC='2026-11-15T00:00:00Z',buildEndUTC='2026-11-15T00:00:05Z',afterUTC='2026-11-15T00:01:00Z',runtimeExecutables={'node':'/synthetic/node','bun':'/synthetic/bun'})
    args=[['npm','pack','--json','--pack-destination',str(root)],['npm','install','--offline','--ignore-scripts','--no-audit',str(tarball)]]
    args += [['/synthetic/node',str(experiment/'node_modules/typescript/bin/tsc'),'-p',name+'.json'] for name in ['positive','negative']]
    setup=[]
    for i,(name,command) in enumerate(zip(['pack','install','positive-declarations','negative-declarations'],args,strict=True)):
        setup.append(dict(id=name,args=command,exit=1 if i==3 else 0,signal=None,begin=f'2026-11-15T00:00:{10+i*2:02}Z',end=f'2026-11-15T00:00:{11+i*2:02}Z',stdout=json.dumps([dict(filename=tarball.name)]) if i==0 else 'error TS1\nerror TS2\n' if i==3 else ''))
    values={'installed-before.json':before,'installed-after.json':deepcopy(before),'setup-inputs-before.json':{k:deepcopy(v) for k,v in before.items() if k!='bundle'},'identities.json':identities,'setup.json':setup,'source-before.json':dict(runtimes={'node':dict(execPath='/synthetic/node')}),'plan.json':dict(utc='2026-11-15T00:00:20Z')}
    return root,source,values,tar_bytes,package_files


def run(destination):
    destination.mkdir()
    spec=importlib.util.spec_from_file_location('installed_boundary_audit',HERE/'audit-followup.py')
    f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f);a=f.a
    results=[]
    def check(name,operation,error=None):
        try: value=operation()
        except a.AuditError as exc: results.append(dict(id=name,ok=error is not None and error in str(exc),rejected=True,error=str(exc),expected=error))
        except Exception as exc: results.append(dict(id=name,ok=False,rejected=True,error=type(exc).__name__+': '+str(exc),expected=error))
        else: results.append(dict(id=name,ok=error is None,rejected=False,expected=error))
    def synchronized(v,change):
        change(v['installed-before.json'])
        v['installed-after.json']=deepcopy(v['installed-before.json'])
        v['setup-inputs-before.json']={k:deepcopy(x) for k,x in v['installed-before.json'].items() if k!='bundle'}
    cases=[
        ('positive-complete-installed-contract',None,None),
        ('omit-installed-section',lambda v:synchronized(v,lambda b:b.pop('trees')),'exact installed inventory sections'),
        ('invent-installed-section',lambda v:synchronized(v,lambda b:b.__setitem__('invented',{})),'exact installed inventory sections'),
        ('omit-consumer-tree',lambda v:synchronized(v,lambda b:b['trees'].pop('consumers')),'exact installed tree roles'),
        ('replace-tree-role',lambda v:synchronized(v,lambda b:b['trees'].__setitem__('alien',b['trees'].pop('test'))),'exact installed tree roles'),
        ('empty-dependency-tree',lambda v:synchronized(v,lambda b:b['trees'].__setitem__('node_modules',{})),'installed exact nonempty tree rehash'),
        ('omit-oracle-file',lambda v:synchronized(v,lambda b:b['trees']['test'].pop('oracle.mjs')),'installed exact nonempty tree rehash'),
        ('empty-bundle',lambda v:synchronized(v,lambda b:b.__setitem__('bundle',{})),'bundle exact rehash'),
        ('omit-generated-page',lambda v:synchronized(v,lambda b:b['files'].pop('index.html')),'consumed generated page/config/declaration inventory'),
        ('after-inventory-diverges',lambda v:v['installed-after.json']['files'].__setitem__('index.html','0'*64),'installed setup/before/after binding'),
        ('setup-inventory-diverges',lambda v:v['setup-inputs-before.json']['files'].__setitem__('positive.ts','0'*64),'installed setup/before/after binding'),
        ('omit-tar-identity',lambda v:v['identities.json'].pop('tarball'),'browser exact recorded key inventory'),
        ('pack-filename-mismatch',lambda v:v['setup.json'][0].__setitem__('stdout','[{"filename":"other.tgz"}]'),'browser pack receipt tar binding'),
        ('wrong-install-command',lambda v:v['setup.json'][1]['args'].append('--force'),'browser package commands'),
        ('wrong-compiler-runtime',lambda v:v['setup.json'][2]['args'].__setitem__(0,'/synthetic/bun'),'browser exact compiler command'),
        ('synchronized-wrong-compiler-role',lambda v:(v['source-before.json']['runtimes']['node'].__setitem__('execPath','/synthetic/bun'),[e['args'].__setitem__(0,'/synthetic/bun') for e in v['setup.json'][2:]]),'compiler runtime bound to source Node role'),
        ('setup-before-build',lambda v:v['setup.json'][0].__setitem__('begin','2026-11-15T00:00:04Z'),'build/setup/source chronology'),
        ('setup-overlap',lambda v:v['setup.json'][1].__setitem__('begin','2026-11-15T00:00:10Z'),'build/setup/source chronology'),
        ('setup-end-before-start',lambda v:v['setup.json'][2].__setitem__('end','2026-11-15T00:00:13Z'),'build/setup/source chronology'),
        ('plan-before-setup-end',lambda v:v['plan.json'].__setitem__('utc','2026-11-15T00:00:16Z'),'setup/plan/source chronology'),
        ('plan-after-source-end',lambda v:v['plan.json'].__setitem__('utc','2026-11-15T00:01:01Z'),'setup/plan/source chronology'),
    ]
    for name,change,error in cases:
        root,source,values,_,_=fixture(destination/name,f)
        if change: change(values)
        save(destination/name/'mutated-inputs.json',dict(scope=SCOPE,source=source,values=values))
        check(name,lambda:f.browser_installation(root,source,values),error)
    # Synchronized filesystem attacks reach tar/source/producer boundaries.
    for name,mode,error in [
        ('tar-omits-installed-member','omit','browser exact tar-installed member inventory'),
        ('tar-duplicates-member','duplicate','browser unique nonempty tar members'),
        ('tar-byte-disagrees-with-install','bytes','browser tar-installed binding'),
        ('package-consistent-but-not-built','source','browser tar-source/build binding'),
        ('page-consistent-but-not-producer','page','frozen generated page content'),
        ('two-package-tarballs','two','browser unique regular package tarball'),
        ('consumer-directory-symlink','symlink','inventory root directory'),
    ]:
        root,source,values,write_tar,members=fixture(destination/name,f)
        if mode=='omit':write_tar(list(members.items())[:-1])
        elif mode=='duplicate':write_tar(list(members.items())+list(members.items())[:1])
        elif mode=='bytes':write_tar([(n,t+'changed' if n=='dist/index.js' else t) for n,t in members.items()])
        elif mode=='source':
            members['dist/index.js']='// Synchronized wrong build\n';write_tar(list(members.items()))
            p=root/'node_modules/@synvista-experiment/core-ownership/dist/index.js';p.write_text(members['dist/index.js'])
            values['identities.json']['node_modules/@synvista-experiment/core-ownership/dist/index.js']=a.sha(p)
            synchronized(values,lambda b:b['trees'].__setitem__('node_modules',f.inventory(root/'node_modules')))
        elif mode=='page':
            p=root/'index.html';p.write_text('<!-- changed but inventories synchronized -->')
            values['identities.json']['index.html']=a.sha(p)
            synchronized(values,lambda b:b['files'].__setitem__('index.html',a.sha(p)))
        elif mode=='two':(root/'other.tgz').write_bytes((root/'synthetic-package-0.0.0.tgz').read_bytes())
        elif mode=='symlink':
            (root/'consumers').rename(root/'consumers-target');(root/'consumers').symlink_to(root/'consumers-target',target_is_directory=True)
        values['identities.json']['tarball']=a.sha(root/'synthetic-package-0.0.0.tgz')
        save(destination/name/'mutated-inputs.json',dict(scope=SCOPE,source=source,values=values))
        check(name,lambda:f.browser_installation(root,source,values),error)
    source=dict(beforeUTC='2026-11-15T00:00:00Z',afterUTC='2026-11-15T00:01:00Z',runtimeExecutables={'node':'/synthetic/node','bun':'/synthetic/bun'})
    cell=dict(utc='2026-11-15T00:00:30Z',endedUTC='2026-11-15T00:00:31Z',processWallSeconds=1.0,command=['node','worker'],spec=dict(runtime='node'),outcome='pass')
    for name,change,error in [
        ('retained-recorded-utc-wall-positive',None,None),
        ('retained-within-original-200ms-clock-tolerance',lambda r:r.__setitem__('processWallSeconds',1.199),None),
        ('retained-wall-disagrees',lambda r:r.__setitem__('processWallSeconds',1.201),'retained UTC/process wall'),
        ('retained-boolean-wall',lambda r:r.__setitem__('processWallSeconds',True),'retained process wallSeconds'),
        ('retained-before-source',lambda r:r.__setitem__('utc','2026-11-14T23:59:59Z'),'source/cell/after chronology'),
        ('retained-after-source',lambda r:r.__setitem__('endedUTC','2026-11-15T00:01:01Z'),'source/cell/after chronology'),
        ('retained-backward-clock',lambda r:r.__setitem__('endedUTC','2026-11-15T00:00:29Z'),'source/cell/after chronology'),
        ('retained-wrong-runtime-command',lambda r:r['command'].__setitem__(0,'bun'),'recorded runtime command role'),
        ('retained-skipped-no-invented-wall',lambda r:r.update(outcome='skip',processWallSeconds=None),None),
    ]:
        r=deepcopy(cell)
        if change:change(r)
        check(name,lambda:f.source_cell_bounds(source,r),error)
    browser=dict(cell,resourceObservation=dict(admission=dict(utc='2026-11-15T00:00:29Z')))
    for name,change,error in [
        ('browser-source-plan-admission-positive',None,None),
        ('browser-cell-before-plan',lambda r:r.__setitem__('utc','2026-11-15T00:00:19Z'),'source/cell/after chronology'),
        ('browser-admission-before-plan',lambda r:r['resourceObservation']['admission'].__setitem__('utc','2026-11-15T00:00:19Z'),'setup/admission/cell chronology'),
        ('browser-admission-after-start',lambda r:r['resourceObservation']['admission'].__setitem__('utc','2026-11-15T00:00:31Z'),'setup/admission/cell chronology'),
    ]:
        r=deepcopy(browser)
        if change:change(r)
        check(name,lambda:f.source_cell_bounds(source,r,True,'2026-11-15T00:00:20Z'),error)
    check('browser-skipped-admission-positive',lambda:f.source_cell_bounds(source,dict(skipped=True,admission=dict(utc='2026-11-15T00:00:30Z')),True,'2026-11-15T00:00:20Z'))
    check('browser-skipped-before-plan',lambda:f.source_cell_bounds(source,dict(skipped=True,admission=dict(utc='2026-11-15T00:00:19Z')),True,'2026-11-15T00:00:20Z'),'source/cell admission chronology')
    result=dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),results=results,scope=SCOPE,utc=datetime.now(timezone.utc).isoformat(),auditorSha256=a.sha(HERE/'audit-followup.py'),testSha256=a.sha(Path(__file__)))
    save(destination/'result.json',result);return result


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('destination',type=Path);args=parser.parse_args()
    result=run(args.destination.resolve());print(json.dumps({k:result[k] for k in ['ok','tests','rejected']}))
    if not result['ok']:raise SystemExit(1)
