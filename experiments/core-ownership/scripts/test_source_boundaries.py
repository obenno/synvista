"""Synthetic provenance contract controls; never measurement evidence.

Only repo/Git authority and fixed data pins are replaced. Hashing, traversal,
path/type checks, commands and chronology use real isolated filesystem bytes.
The miniature producer scripts are never executed.
"""
import argparse
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent


def save(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('x') as out:json.dump(value,out,indent=2,allow_nan=False)


def run(helper,destination):
    destination.mkdir()
    spec=importlib.util.spec_from_file_location('source_boundaries',helper)
    f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
    a=f.a
    fixture=destination/'EXPLICIT-SYNTHETIC'
    repo=fixture/'repo';experiment=repo/'experiments/core-ownership'
    binaries=fixture/'binaries'
    npm=fixture/'npm'
    files={
        repo/'package.json':'{"private":true}\n',
        experiment/'adapters/arrow-ipc.mjs':'// synthetic Arrow pin; not engine\n',
        experiment/'dist/index.js':'// synthetic build js\n',
        experiment/'dist/index.d.ts':'// synthetic build declarations\n',
        experiment/'node_modules/library/index.js':'// synthetic dependency\n',
        experiment/'.local/extensions/wasm_eh.wasm':'Synthetic non-Wasm pin\n',
        repo/'node_modules/build-tool/index.js':'// synthetic root build tool\n',
        npm/'package.json':json.dumps(dict(name='npm',version='11.0.0',bin=dict(npm='bin/npm-cli.js',npx='bin/npx-cli.js'))),
        npm/'bin/npm-cli.js':'#!/usr/bin/env node\n// synthetic npm entrypoint; never executed\n',
        npm/'bin/npx-cli.js':'#!/usr/bin/env node\n// synthetic npx entrypoint; never executed\n',
        fixture/'unrelated/content.txt':'Synthetic unrelated directory\n',
        experiment/'scripts/execution-identities.mjs':f'''// EXPLICIT SYNTHETIC immutable producer contract, never executed.
const npm = await realpath(execFileSync("which", ["npm"], {{ encoding: "utf8" }}).trim());
const paths = {{npm: dirname(dirname(npm)), privateDependencies: join(root, "node_modules"), buildDependencies: join(repo, "node_modules")}};
const roles = {{node: process.execPath, bun: execFileSync("which", ["bun"], {{encoding:"utf8"}}).trim(), chrome: {json.dumps(str(binaries/'chrome'))}, firefox: process.env.CO_FIREFOX ?? {json.dumps(str(binaries/'firefox'))}}};
''',
    }
    for name in ['node','bun','chrome','firefox','unrelated']:
        files[binaries/name]='Synthetic binary '+name+'; never executable\n'
    for path,text in files.items():
        path.parent.mkdir(parents=True,exist_ok=True);path.write_text(text)
    tracked={str(p.relative_to(repo)):a.sha(p) for p in [repo/'package.json',experiment/'adapters/arrow-ipc.mjs',experiment/'scripts/execution-identities.mjs']}
    before=dict(utc='2026-11-15T00:00:00Z',head='explicit-synthetic-head',status='',hashes=tracked,exclusiveHost=False,
        build={p.name:a.sha(p) for p in (experiment/'dist').iterdir()},
        runtimeHashes={'node_modules/library/index.js':a.sha(experiment/'node_modules/library/index.js'),'parquet-extension':a.sha(experiment/'.local/extensions/wasm_eh.wasm')},
        runtimes={name:dict(execPath=str(binaries/name),sha256=a.sha(binaries/name),versions=dict(node='24.0.0',**({'bun':'1.3.0'} if name=='bun' else {}))) for name in ['node','bun']},
        executionTools=dict(trees={name:dict(path=str(path),files=f.inventory(path)) for name,path in dict(npm=npm,privateDependencies=experiment/'node_modules',buildDependencies=repo/'node_modules').items()},binaries={name:dict(path=str(binaries/name),sha256=a.sha(binaries/name)) for name in ['node','bun','chrome','firefox']}))
    a.REPO=repo;a.EXPERIMENT=experiment;a.IPC=tracked['experiments/core-ownership/adapters/arrow-ipc.mjs'];a.EXTENSION=before['runtimeHashes']['parquet-extension'];a.committed_blobs=lambda head:tracked
    build=dict(status=0,signal=None,command=['npm','run','build'])
    cases=[
        ('positive-complete',None,None),
        ('positive-empty-optional-runtime-library',lambda v:v['runtimes']['node']['versions'].update(nghttp3='',ngtcp2=''),None),
        ('empty-engine-version',lambda v:v['runtimes']['node']['versions'].__setitem__('node',''),'runtime metadata'),
        ('nonstring-library-metadata',lambda v:v['runtimes']['node']['versions'].__setitem__('nghttp3',None),'runtime metadata'),
        ('empty-build',lambda v:v.__setitem__('build',{}),'exact nonempty build inventory'),
        ('omit-one-build',lambda v:v['build'].pop('index.d.ts'),'exact nonempty build inventory'),
        ('extra-build',lambda v:v['build'].__setitem__('MISSING.js','a'*64),'exact nonempty build inventory'),
        ('omit-runtime-dependency',lambda v:v['runtimeHashes'].pop('node_modules/library/index.js'),'exact runtime inventory'),
        ('empty-runtime',lambda v:v.__setitem__('runtimeHashes',{}),'exact runtime inventory'),
        ('omit-runtimes',lambda v:v.pop('runtimes'),'exact Node/Bun runtime inventory'),
        ('omit-bun',lambda v:v['runtimes'].pop('bun'),'exact Node/Bun runtime inventory'),
        ('runtime-empty-metadata',lambda v:v['runtimes']['node'].__setitem__('versions',{}),'runtime metadata'),
        ('runtime-wrong-name',lambda v:v['runtimes']['node'].__setitem__('versions',{'bun':'1.3.0'}),'runtime metadata'),
        ('runtime-boolean-version',lambda v:v['runtimes']['node']['versions'].__setitem__('node',True),'runtime metadata'),
        ('runtime-wrong-digest',lambda v:v['runtimes']['node'].__setitem__('sha256','a'*64),'runtime executable digest'),
        ('missing-private-tree',lambda v:v['executionTools']['trees'].__setitem__('privateDependencies',dict(path=str(fixture/'missing'),files={})),'privateDependencies tool path role'),
        ('unrelated-build-tree',lambda v:v['executionTools']['trees'].__setitem__('buildDependencies',dict(path=str(fixture/'unrelated'),files=f.inventory(fixture/'unrelated'))),'buildDependencies tool path role'),
        ('empty-private-files',lambda v:v['executionTools']['trees']['privateDependencies'].__setitem__('files',{}),'exact nonempty tool tree'),
        ('missing-tool-role',lambda v:v['executionTools']['trees'].pop('npm'),'complete build/tool trees'),
        ('unrelated-npm',lambda v:v['executionTools']['trees'].__setitem__('npm',dict(path=str(fixture/'unrelated'),files=f.inventory(fixture/'unrelated'))),'npm package identity'),
        ('node-tool-mismatch',lambda v:v['executionTools']['binaries'].__setitem__('node',dict(path=str(binaries/'unrelated'),sha256=a.sha(binaries/'unrelated'))),'node executable role'),
        ('bun-tool-mismatch',lambda v:v['executionTools']['binaries'].__setitem__('bun',dict(path=str(binaries/'unrelated'),sha256=a.sha(binaries/'unrelated'))),'bun executable role'),
        ('chrome-tool-mismatch',lambda v:v['executionTools']['binaries'].__setitem__('chrome',dict(path=str(binaries/'unrelated'),sha256=a.sha(binaries/'unrelated'))),'chrome executable role'),
        ('firefox-tool-mismatch',lambda v:v['executionTools']['binaries'].__setitem__('firefox',dict(path=str(binaries/'unrelated'),sha256=a.sha(binaries/'unrelated'))),'firefox executable role'),
        ('exclusive-host',lambda v:v.__setitem__('exclusiveHost',True),'shared-host source scope'),
        ('missing-exclusive-host',lambda v:v.pop('exclusiveHost'),'shared-host source scope'),
        ('build-traversal',lambda v:v['build'].__setitem__('../outside','a'*64),'exact nonempty build inventory'),
        ('runtime-traversal',lambda v:v['runtimeHashes'].__setitem__('../outside','a'*64),'exact runtime inventory'),
    ]
    results=[]
    def check(name,operation,error):
        try:value=operation()
        except a.AuditError as exc:results.append(dict(id=name,ok=error is not None and error in str(exc),rejected=True,error=str(exc),expected=error))
        except Exception as exc:results.append(dict(id=name,ok=False,rejected=True,error=type(exc).__name__+': '+str(exc),expected=error))
        else:results.append(dict(id=name,ok=error is None,rejected=False,expected=error))
    for name,mutate,error in cases:
        value=deepcopy(before)
        if mutate:mutate(value)
        folder=fixture/'controls'/name
        save(folder/'source.json',value);save(folder/'source-after.json',dict(value,utc='2026-11-15T00:01:00Z'));save(folder/'build.json',build)
        check(name,lambda p=folder:f.source_pair(p),error)
    def missing_build_clock():
        value=f.source_pair(fixture/'controls/positive-complete')
        a.need(value.get('buildEndUTC') is None and any('no start/end UTC' in text for text in value.get('provenanceLimitations',[])), 'retained missing build clock explicitly limited')
    if helper.parent.name!='frozen-original':
        check('retained-no-build-clock-invented',missing_build_clock,None)
        check('retained-invented-build-clock-rejected',lambda:f.source_pair_values(fixture/'controls/positive-complete',before,dict(before,utc='2026-11-15T00:01:00Z'),dict(build,begin='2026-11-15T00:00:05Z',end='2026-11-15T00:00:10Z')),'retained build has no recorded clock fields')
    for label,path in [('missing',fixture/'absent-directory'),('file',binaries/'node')]:
        check('inventory-root-'+label,lambda p=path:f.inventory(p),'inventory root directory')
    link=fixture/'tree-link';link.symlink_to(experiment/'node_modules',target_is_directory=True)
    check('inventory-root-symlink',lambda:f.inventory(link),'inventory root directory')
    folder=fixture/'controls/browser-positive'
    save(folder/'source-before.json',before);save(folder/'source-after.json',dict(before,utc='2026-11-15T00:01:00Z'))
    browser_build=dict(id='build',exit=0,signal=None,args=['npm','run','build'],begin='2026-11-15T00:00:05Z',end='2026-11-15T00:00:10Z')
    save(folder/'build.json',browser_build)
    check('browser-positive-source-build-clock',lambda:f.source_pair(folder,True),None)
    for name,field,value,error in [
        ('build-before-inventory','begin','2026-11-14T23:59:00Z','source/build chronology'),
        ('build-end-after-source','end','2026-11-15T00:01:01Z','source/build chronology'),
        ('build-clock-backward','end','2026-11-15T00:00:04Z','source/build chronology'),
        ('wrong-build-command','args',['node','run','build'],'exact frozen build command'),
    ]:
        out=fixture/'controls'/name
        save(out/'source-before.json',before);save(out/'source-after.json',dict(before,utc='2026-11-15T00:01:00Z'));save(out/'build.json',dict(browser_build,**{field:value}))
        check(name,lambda p=out:f.source_pair(p,True),error)
    result=dict(ok=all(r['ok'] for r in results),tests=len(results),rejected=sum(r['rejected'] for r in results),invalidAccepted=sum(not r['rejected'] and r['expected'] is not None for r in results),results=results,helperSha256=a.sha(helper),testSha256=a.sha(Path(__file__)),scope='EXPLICIT SYNTHETIC filesystem provenance contracts; never measured source/installed acceptance')
    save(destination/'result.json',result)
    return result


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('destination',type=Path);p.add_argument('--red',action='store_true');args=p.parse_args()
    result=run(HERE/('frozen-original/audit-followup.py' if args.red else 'audit-followup.py'),args.destination.resolve())
    print(json.dumps({k:result[k] for k in ['ok','tests','rejected','invalidAccepted']}))
    if not result['ok'] and not args.red:raise SystemExit(1)
