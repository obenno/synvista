"""Independent receipt acceptance for separately frozen follow-ups.

Never executes a candidate/compiler. Original generation-2 helpers are immutable;
shared resource arithmetic is reused, new generation contracts are explicit.
"""
import argparse
from collections import Counter
from copy import deepcopy
import hashlib
import json
import os
import tarfile
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).parent / "audit-v2"))
import audit_common as a
import audit_lifecycle as legacy_lifecycle
import audit_browser as legacy_browser


def inventory(root):
    root = Path(root)
    found = {}
    for directory, dirs, files in os.walk(root, followlinks=False):
        for name in dirs[:]:
            if (Path(directory)/name).is_symlink():
                dirs.remove(name)
                files.append(name)
        for name in files:
            path = Path(directory)/name
            key = str(path.relative_to(root))
            found[key] = dict(symlink=os.readlink(path)) if path.is_symlink() else dict(bytes=path.stat().st_size, sha256=a.sha(path))
    return found


def source_pair(root, browser=False):
    before = a.load(root/("source-before.json" if browser else "source.json"))
    after = a.load(root/"source-after.json")
    a.need(before["head"] == after["head"] and before["head"] != a.HEAD, "distinct follow-up head")
    a.need(before["status"] == after["status"] == "", "clean before/after source")
    a.need(a.utc(before["utc"]) <= a.utc(after["utc"]), "source inventory chronology")
    a.need({k:v for k,v in before.items() if k != "utc"} == {k:v for k,v in after.items() if k != "utc"}, "source/build/runtime/tool before-after equality")
    a.need(before["hashes"] == a.committed_blobs(before["head"]), "exact immutable source inventory")
    for name,digest in before["hashes"].items():
        a.need(a.sha(a.REPO/name) == digest, "source rehash "+name)
    for name,digest in before["build"].items():
        a.need(a.sha(a.EXPERIMENT/"dist"/name) == digest, "build rehash "+name)
    for name,digest in before["runtimeHashes"].items():
        path = a.EXPERIMENT/(".local/extensions/wasm_eh.wasm" if name == "parquet-extension" else name)
        a.need(a.sha(path) == digest, "runtime rehash "+name)
    a.need(before["hashes"]["experiments/core-ownership/adapters/arrow-ipc.mjs"] == a.IPC and before["runtimeHashes"]["parquet-extension"] == a.EXTENSION, "fixed IPC/extension pins")
    build=a.load(root/"build.json")
    a.need(build["exit" if browser else "status"]==0 and build["signal"] is None and not build.get("error"),"build after before-inventory")
    a.need(build["args" if browser else "command"]==["npm","run","build"],"exact frozen build command")
    tools = before["executionTools"]
    a.need(set(tools["trees"]) == {"npm", "privateDependencies", "buildDependencies"}, "complete build/tool trees")
    for entry in tools["trees"].values():
        a.need(inventory(entry["path"]) == entry["files"], "exact tool tree rehash")
    a.need(set(tools["binaries"]) == {"node", "bun", "chrome", "firefox"}, "exact executable inventory")
    for entry in tools["binaries"].values():
        a.need(a.sha(entry["path"]) == entry["sha256"], "executable rehash")
    return dict(head=before["head"],beforeSha256=a.sha(root/("source-before.json" if browser else "source.json")),afterSha256=a.sha(root/"source-after.json"),fullRecordedRehash=True,scope="source/build/private/root/npm tool trees and named executables; OS libraries/host state not exclusive")


def expected_retained(n):
    """Independent scalar replay of seed11 feature lengths, not candidate code."""
    half = n//2
    width = max(1, int(half*.25))*20
    state = 11
    sides = []
    for _ in range(2):
        included = set()
        for i in range(half):
            state = (state*1664525+1013904223) % 2**32
            if state/2**32 < .03:
                length = 1000
            else:
                state = (state*1664525+1013904223) % 2**32
                length = 1+int(state/2**32*35)
            if i*20+length <= width:
                included.add(i)
        sides.append(included)
    count = dict(queryFeatures=len(sides[0]), subjectFeatures=len(sides[1]), pairs=len(sides[0]&sides[1]), observations=2*len(sides[0]&sides[1]))
    region = dict(sequence=dict(assemblyId="synthetic",sequenceId="chr"),start=0,end=width)
    request = dict(query=region,subject=region,queryMode="contained",subjectMode="contained")
    return request,count


def retained_cell(r, spec):
    a.need(r["command"][-1] == "nonempty-v1", "nonempty worker argument")
    # Reuse the already audited baseline schedule/resource contract. Only its
    # exact command normalization is adapted; never alter a recorded outcome.
    normalized = deepcopy(r)
    normalized["command"] = r["command"][:-1]
    details = legacy_lifecycle.cell(normalized,spec)
    details.pop("coverage",None)
    if r["outcome"] != "pass":
        return details
    o = r["output"]
    request,counts = expected_retained(spec["features"])
    request_hash = hashlib.sha256(json.dumps(request,separators=(",", ":")).encode()).hexdigest()
    a.need(o["generation"] == "nonempty-v1" and o["retainedRequestSha256"] == request_hash, "retained request identity")
    for part in [o["run"],o["replay"]]:
        a.need(part["retainedRequest"] == request and part["maximumHistory"] == 3 and part["historyObservations"] == 24 and part["historyReleased"] == 9, "bounded nonempty history schedule")
    replay = o["replay"]
    a.need(replay["requireNonempty"] is True and replay["postReleaseVerified"] == 9, "post-release independent verification")
    revisions = ["r1"]+[f"session-{i}" for i in range(1,9)]
    expected_history = [revisions[j] for i in range(1,10) for j in range(max(0,i-3),i)]
    for key,expected in [("historyWitnesses",expected_history),("releaseWitnesses",revisions)]:
        values = replay[key]
        a.need([v["revision"] for v in values] == expected, "exact history revision witnesses")
        for value in values:
            a.need(value == dict(datasetId=f'balanced-{spec["features"]}-11',revision=value["revision"],request=request,fullEquality=True,deeplyFrozen=True,counts=counts), "original-input nonempty history witness")
            a.need(all(n>0 for n in value["counts"].values()), "positive four-category witnesses")
    details["coverage"] = "request3 original-input full/deep-frozen previous-three history, 24 observations and nine final-release checks; balanced/seed11"
    return details


def retained(root):
    plan,aggregate = a.load(root/"plan.json"),a.load(root/"results.json")
    expected = [dict(runtime=runtime,features=n,candidate=candidate,name="Revisions10-retained") for runtime in ["node","bun"] for n in [10000,100000,200000] for candidate in a.IDS]
    a.need(plan["plan"] == expected and plan["resourcePolicy"] == a.POLICY and plan["profile"] == "balanced" and plan["seed"] == 11, "retained exact 30-cell plan")
    a.need(plan["generation"] == "nonempty-v1" and plan["retainedRequestIndex"] == 3 and plan["attemptsPerCell"] == 1 and plan["retries"] == 0, "retained generation/attempt contract")
    a.need(aggregate["complete"] is True and len(aggregate["results"]) == 30, "retained complete matrix")
    source = source_pair(root)
    rows,previous = [],None
    for i,(spec,item) in enumerate(zip(expected,aggregate["results"],strict=True)):
        name = f'{i+1:03}-{spec["runtime"]}-{spec["features"]}-{spec["candidate"]}-{spec["name"]}/receipt.json'
        a.need(item["spec"] == spec and item["path"] == name, "retained aggregate spec/path")
        path = root/name
        r = a.load(path)
        a.need(all(item[k] == r[k] for k in ["outcome","status","error"]), "retained aggregate outcome")
        a.need(r["environment"] == dict(TMPDIR=str(path.parent),CO_STORAGE_TEMP_ROOT=str(path.parent)), "retained environment")
        start,end = a.utc(r["utc"]),a.utc(r["endedUTC"])
        a.need(start<=end and (previous is None or previous<=start), "retained sequential chronology")
        previous = end
        a.need({p.name for p in path.parent.iterdir()}-{"receipt.json"} == set(r["residualEntries"]), "retained residual inventory")
        rows.append(dict(**spec,receipt=str(path),receiptSha256=a.sha(path),outcome=r["outcome"],wallSeconds=r["processWallSeconds"],**retained_cell(r,spec)))
    return dict(ok=True,source=source,cells=30,outcomes=dict(Counter(r["outcome"] for r in rows)),rows=rows,scope="separate balanced/seed11 nonempty history; broader profiles/seeds partial")


def browser_plan():
    matrix = legacy_browser.matrix()
    cases = ["identity","bounds","ordinal","citation","manifest","prepared-operation","region-acquisition","block-acquisition","selection-operation"]
    matrix += [dict(host=h,format=f,mode="control",control=c) for h in ["chrome","firefox"] for f in ["arrow","parquet"] for c in cases+(["prefix"] if f == "arrow" else [])]
    return matrix


def browser_timing(progress, successful, reported=None):
    events = [p for p in progress if p.get("event")]
    phases,files,active,opened = [],[],None,{}
    previous = -1
    worker_end = None
    for i,record in enumerate(events):
        e = record["event"]
        a.need(e["sequence"] == i and e["atSeconds"] >= previous and worker_end is None, "browser raw sequence/clock")
        previous = e["atSeconds"]
        a.number(record["receivedProcessSeconds"], "browser reception clock")
        kind = e["type"]
        if i == 0:
            a.need(kind == "worker-start", "browser worker-start required")
            continue
        if kind == "phase-start":
            a.need(active is None and e["category"] in ["processing","oracle","overhead"], "browser disjoint API phases")
            a.need(not any(p["name"] == e["name"] for p in phases), "browser phase uniqueness")
            a.need(0 <= e["startSeconds"] <= e["atSeconds"], "browser phase start clock")
            active = dict(e,receivedProcessSeconds=record["receivedProcessSeconds"])
        elif kind in ["phase-complete","phase-error"]:
            a.need(active and e["name"] == active["name"], "browser API pairing")
            # Error stages must explicitly end before a new outer phase can start.
            a.need(not opened, "browser file stage must settle before API completion/rejection")
            phases.append(dict(name=e["name"],category=active["category"],startSeconds=active["startSeconds"],endSeconds=e["atSeconds"],wallSeconds=e["atSeconds"]-active["startSeconds"],state="complete" if kind=="phase-complete" else "rejected"))
            active = None
        elif kind.startswith("file-"):
            a.need(active and e["parentPhase"] == active["name"], "browser nested parent binding")
            key = e["operationId"]
            a.integer(key,"file operation id",1)
            a.need(e["table"] is None or e["table"] in a.TABLES, "file table identity")
            if kind == "file-start":
                a.need(key not in opened and not any(f["operationId"] == key for f in files), "unique file operation")
                opened[key] = dict(e,receivedProcessSeconds=record["receivedProcessSeconds"])
            else:
                a.need(kind in ["file-complete","file-error"] and key in opened, "file stage pairing")
                begin = opened.pop(key)
                a.need(all(e[k] == begin[k] for k in ["name","table","parentPhase"]), "file stage identity")
                raw = e["atSeconds"]-begin["atSeconds"]
                a.need(abs(e["wallSeconds"]-raw) <= .010+raw*.001, "file timing clock-boundary tolerance")
                files.append(dict(operationId=key,name=e["name"],table=e["table"],parentPhase=e["parentPhase"],startSeconds=begin["atSeconds"],endSeconds=e["atSeconds"],wallSeconds=e["wallSeconds"],state="complete" if kind=="file-complete" else "rejected",scope="nested nonexclusive; never added to API totals"))
        elif kind == "worker-complete":
            a.need(active is None and not opened, "browser complete no active work")
            worker_end = e["atSeconds"]
        else:
            raise a.AuditError("unknown browser event")
    for key,begin in opened.items():
        files.append(dict(operationId=key,name=begin["name"],table=begin["table"],parentPhase=begin["parentPhase"],startSeconds=begin["atSeconds"],endSeconds=None,wallSeconds=None,state="interrupted",fileDurationLowerBound=0,scope="unfinished file operation; no completed duration"))
    if successful:
        a.need(worker_end is not None and reported and reported["eventCount"] == len(events), "browser complete timing inventory")
        complete = [p for p in phases if p["state"] == "complete"]
        rejected = [p for p in phases if p["state"] == "rejected"]
        for key,values in [("phases",complete),("rejectedPhases",rejected)]:
            a.need(len(reported[key]) == len(values), "browser reported phase inventory")
            for given,raw in zip(reported[key],values,strict=True):
                a.need(given["name"] == raw["name"] and given["category"] == raw["category"], "browser reported phase identity")
                a.near(given["startSeconds"],raw["startSeconds"],"browser reported start")
                a.need(abs(given["endSeconds"]-raw["endSeconds"]) <= .010, "browser reported end")
                a.near(given["wallSeconds"],given["endSeconds"]-given["startSeconds"],"browser reported duration")
        for category in ["processing","oracle","overhead"]:
            a.near(reported["categoryWallSeconds"][category],sum(p["wallSeconds"] for p in reported["phases"] if p["category"]==category),"browser category total")
        a.near(reported["totalProcessingSeconds"],reported["categoryWallSeconds"]["processing"],"browser processing total")
        a.need(abs(reported["workerBodyWallSeconds"]-worker_end)<=.010,"browser body time")
    if active:
        active=dict(active,state="interrupted",completedDuration=None,elapsedSecondsLowerBound=0,basis="raw start only; process-liveness interval reported separately")
    return dict(complete=successful and worker_end is not None,phases=phases,fileStages=files,interruptedPhase=active,totalProcessingSeconds=reported["totalProcessingSeconds"] if successful else None,workerBodyWallSeconds=reported["workerBodyWallSeconds"] if successful else None)


def browser_control(value,spec):
    case = spec["control"]
    a.need(value["control"] == case and value["accepted"] is True, "control receipt binding")
    if case == "identity":
        a.need(value["hash"] == dict(webCrypto=True,vectors=7,partitions=42,scratchBytes=65536,independentOfCandidate=True), "independent hash browser calibration")
        a.digest(value["original"]["fingerprint"],"control independent fingerprint")
        a.digest(value["original"]["serialized"]["sha256"],"control original serialized identity")
    elif case == "manifest":
        a.need([r["name"] for r in value["cases"]] == ["absent","duplicate","feature-overcap","byte-overcap"], "manifest control inventory")
        reasons = ["Incomplete persisted table manifest","duplicate persisted table","0..200000 total canonical features","Invalid OPFS file identity"]
        for row,reason in zip(value["cases"],reasons,strict=True):
            a.need(reason in row["error"] and row["preallocation"] is True and row["callerUnchanged"] is True,"manifest exact rejection/admission witness")
    elif case in ["bounds","ordinal","citation","prefix"]:
        a.need(value["validDeliveryIdentity"] is True and value["borrowedPreserved"] is True and value["privateCopyRemoved"] is True,"valid-hash borrowed control")
        a.need(("Arrow uncompressed length mismatch" if case=="prefix" else "mapping") in value["error"],"control specific rejection")
        a.need(set(value["sourceHashes"]) == set(a.TABLES), "borrowed full source inventory")
        for item in value["sourceHashes"].values():
            a.digest(item["sha256"],"borrowed identity")
            a.integer(item["byteLength"],"borrowed bytes",1)
        if case=="prefix":
            a.need(spec["format"] == "arrow" and value["compressed"]["changedDecodedLength"] == 1 and int(value["compressed"]["decodedLength"])>1 and value["compressed"]["fallbacks"]>0,"prefix compression witnesses")
    else:
        a.need(all(value[k] is True for k in ["acceptedBeforeDisposal","laterUseRejected","idempotent"]),"accepted operation/disposal witnesses")
        a.need(value["semantics"] == ("synchronous core completion" if spec["format"]=="arrow" else "asynchronous private operation lease"),"honest race semantics")
        a.digest(value["fullSha256"],"post-release full identity")


def browser_command(r,spec,folder,index):
    from urllib.parse import urlparse,unquote
    command=r["command"]
    expected=(["/opt/google/chrome/chrome","--headless","--no-sandbox",f"--user-data-dir={folder/'profile'}"] if spec["host"]=="chrome" else ["/snap/firefox/current/usr/lib/firefox/firefox","--headless","--no-remote","--profile",str(folder/"profile")])
    a.need(command[:-1]==expected,"browser exact executable/flags/profile")
    url=urlparse(command[-1])
    a.need(url.scheme=="http" and url.hostname=="127.0.0.1" and url.path=="/index.html" and json.loads(unquote(url.fragment))==dict(token=str(index),spec=spec),"browser exact URL/spec/token")
    a.need(a.sha(command[0])==r["executableSha256"],"browser executable identity")
    if r["result"].get("ok"):
        a.need(("Chrome/" if spec["host"]=="chrome" else "Firefox/") in r["result"]["userAgent"],"browser user-agent host")


def browser(root):
    plan,aggregate = a.load(root/"plan.json"),a.load(root/"results.json")
    expected = browser_plan()
    a.need(plan["matrix"] == expected and plan["policy"] == a.POLICY and plan["allSeeds"] is False and plan["generation"] == "browser-followup-v1", "browser exact 66-cell plan")
    a.need(plan["attemptsPerCell"] == 1 and plan["retries"] == 0 and len(aggregate["results"]) == len(expected), "browser attempts/completeness")
    source = source_pair(root,True)
    before,after,setup_input = [a.load(root/name) for name in ["installed-before.json","installed-after.json","setup-inputs-before.json"]]
    a.need(before == after and setup_input == {k:v for k,v in before.items() if k != "bundle"}, "installed setup/before/after binding")
    a.need(set(before["files"]) == {"index.html","positive.ts","negative.ts","positive.json","negative.json","package.json","package-lock.json"}, "consumed generated page/config/declaration inventory")
    for part,files in before["trees"].items():
        a.need(inventory(root/part) == files,"installed exact tree rehash")
    a.need(inventory(root/"bundle") == before["bundle"],"bundle exact rehash")
    for name,digest in before["files"].items():
        a.need(a.sha(root/name) == digest,"generated consumed file rehash")
    identities = a.load(root/"identities.json")
    blobs = a.committed_blobs(source["head"])
    a.need(identities["runner"] == blobs["experiments/core-ownership/scripts/qualify-opfs.mjs"] and identities["extension"] == a.EXTENSION,"browser runner/extension source")
    for name,digest in identities.items():
        if name in ["runner","extension"]:continue
        path = next(root.glob("*.tgz")) if name=="tarball" else root/name
        a.need(a.sha(path)==digest,"browser recorded artifact rehash")
        if name.startswith(("consumers/","test/")):
            a.need(digest == blobs["experiments/core-ownership/"+name],"browser oracle source identity")
    recorded={part+"/"+name for part in ["node_modules","consumers","test","bundle"] for name,item in inventory(root/part).items() if "sha256" in item}
    a.need(set(identities)==recorded|set(before["files"])|{"runner","extension","tarball"},"browser exact recorded key inventory")
    tarball=next(root.glob("*.tgz"))
    with tarfile.open(tarball,"r:gz") as tar:
        members=tar.getmembers()
        a.need(len(members)==len({m.name for m in members}),"browser unique tar members")
        for member in members:
            a.need(member.isfile() and member.name.startswith("package/") and ".." not in Path(member.name).parts,"browser regular tar member")
            name=member.name.removeprefix("package/")
            digest=hashlib.sha256(tar.extractfile(member).read()).hexdigest()
            a.need(digest==identities["node_modules/@synvista-experiment/core-ownership/"+name],"browser tar-installed binding")
            a.need(digest==(blobs["experiments/core-ownership/"+name] if not name.startswith("dist/") else a.sha(a.EXPERIMENT/name)),"browser tar-source/build binding")
    setup = a.load(root/"setup.json")
    a.need([r["id"] for r in setup] == ["pack","install","positive-declarations","negative-declarations"],"browser setup commands")
    for entry in setup:
        a.need(entry["exit"] == (1 if entry["id"]=="negative-declarations" else 0) and entry["signal"] is None and not entry.get("error"),"browser setup success")
    a.need(setup[-1]["stdout"].count("error TS")==2,"browser negative diagnostics")
    a.need(setup[0]["args"]==["npm","pack","--json","--pack-destination",str(root)] and setup[1]["args"]==["npm","install","--offline","--ignore-scripts","--no-audit",str(tarball)],"browser package commands")
    runner=(a.EXPERIMENT/"scripts/qualify-opfs.mjs").read_text()
    positive=a.re.search(r"const positive = `([^`]+)`;",runner).group(1)
    suffix=a.re.search(r'\? `([^`]+)`\s*:\s*""',runner).group(1)
    a.need((root/"positive.ts").read_text()==positive and (root/"negative.ts").read_text()==positive+suffix,"frozen generated declaration content")
    page=a.re.search(r"const page =\s*`([^`]+)`;",runner).group(1)
    a.need((root/"index.html").read_text()==page,"frozen generated page content")
    for name,entry in zip(["positive","negative"],setup[2:],strict=True):
        a.need(entry["args"]==[a.load(root/"source-before.json")["runtimes"]["node"]["execPath"],str(a.EXPERIMENT/"node_modules/typescript/bin/tsc"),"-p",name+".json"],"browser exact compiler command")
        a.need(a.load(root/(name+".json"))==dict(compilerOptions=dict(target="ES2022",lib=["ES2022"],types=[],module="NodeNext",strict=True,exactOptionalPropertyTypes=True,skipLibCheck=False,noEmit=True),files=[name+".ts"]),"browser exact compiler config")
    rows,previous,identities_by_case = [],None,{}
    for i,(spec,r) in enumerate(zip(expected,aggregate["results"],strict=True)):
        name=f'{i+1:02}-{spec["host"]}-{spec["format"]}-{spec.get("features",spec["mode"])}-{spec.get("profile",spec.get("control","full"))}'
        folder=root/name
        a.need(a.load(folder/"receipt.json")==r and r["spec"]==spec,"browser individual receipt equality")
        if r.get("skipped"):
            details=legacy_browser.cell(r,spec,folder,i)
            rows.append(dict(**spec,receipt=str(folder/"receipt.json"),receiptSha256=a.sha(folder/"receipt.json"),**details))
            continue
        start,end=a.utc(r["utc"]),a.utc(r["endedUTC"])
        a.need(start<=end and (previous is None or previous<=start),"browser sequential chronology")
        previous=end
        browser_command(r,spec,folder,i)
        progress_path=folder/"progress.jsonl"
        raw=progress_path.read_bytes()
        progress=[json.loads(line) for line in raw.splitlines()]
        t=r["telemetry"]
        a.need(t["sha256"]==a.sha(progress_path) and t["bytes"]==len(raw) and t["events"]==len(progress),"browser raw telemetry digest/inventory")
        aggregate_progress=next(p for p in aggregate["progress"] if p["token"]==str(i))
        a.need(aggregate_progress==dict(token=str(i),path=name+"/progress.jsonl",**t),"browser aggregate streamed telemetry binding")
        a.need(t["events"]<=t["maxEvents"]==200000 and t["bytes"]<=t["maxBytes"]==64*1024**2,"browser bounded telemetry")
        a.need(all(p["token"]==str(i) and start<=a.utc(p["utc"])<=end for p in progress),"browser raw token/time")
        successful=r["result"].get("ok") is True
        timing=browser_timing(progress,successful,r["result"].get("timing"))
        if spec["mode"] != "control" or not successful:
            details=legacy_browser.cell(r,spec,folder,i)
        else:
            # Command/resource/success admission checks are common; control
            # receipts intentionally have no fabricated capacity inventory.
            resources=a.resources(r,True)
            a.need(r["resourcePolicy"]==a.POLICY and resources["treePeakBytes"]<=a.POLICY["rssCeilingBytes"] and r["processWallSeconds"]<=301,"control resource budget")
            a.need(r["result"]["spec"]==spec and r["result"]["cleanup"] is True and len(r["result"]["receipts"])==1,"control completed payload")
            a.need(a.sha(r["command"][0])==r["executableSha256"],"control executable identity")
            browser_control(r["result"]["receipts"][0],spec)
            details=dict(outcome="pass",resources=resources,wallSeconds=r["processWallSeconds"],failure=None)
        if successful and spec["mode"]=="capacity":
            value=r["result"]["receipts"][0]
            a.need([p["name"] for p in timing["phases"]]==a.CAPACITY_PHASES,"full 27 browser phases")
            a.need(all(p["category"]==a.category(p["name"]) for p in timing["phases"]),"browser disjoint category contract")
            a.need(value["acceptance"]==dict(independentFingerprint=True,serializedIdentity=True,fullSnapshot=True,retainedBeforeAndAfter=True,independentOriginalInput=True),"runtime independent identity acceptance")
            a.need(value["inputIdentity"]["sha256"]==value["snapshotIdentity"]["sha256"] and value["inputIdentity"]["bytes"]==value["snapshotIdentity"]["bytes"],"full browser serialization identity")
            a.need(value["inputIdentity"]["counts"]==a.counts(spec),"browser input inventory")
            a.need(value["retainedVerification"]==value["released"],"browser retained before-after equality")
            signature={k:value[k] for k in ["inputIdentity","snapshotIdentity","fingerprint","identities","summary","selectivity","released"]}
            key=(spec["features"],spec["profile"])
            a.need(identities_by_case.setdefault(key,signature)==signature,"cross-format/browser identities")
        details.update(timing=timing,timingStatus="raw per-API/oracle/nested-file telemetry",identityStatus="runtime independent identity acceptance; exact coverage depends on cell")
        rows.append(dict(**spec,receipt=str(folder/"receipt.json"),receiptSha256=a.sha(folder/"receipt.json"),**details))
    return dict(ok=True,source=source,cells=len(rows),outcomes=dict(Counter(r["outcome"] for r in rows)),rows=rows,scope="separate seed11 Chrome/Firefox Arrow/Parquet capacity plus tiny ownership/identity controls; original failures retained; Safari/all-seed/all-control-host capacity partial")


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("kind",choices=["retained","browser"])
    parser.add_argument("root",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    result=globals()[args.kind](args.root)
    result["auditorHashes"]={p.name:a.sha(p) for p in [Path(__file__),Path(a.__file__),Path(legacy_lifecycle.__file__),Path(legacy_browser.__file__)]}
    a.save_new(args.output,result)
    print(json.dumps({k:result[k] for k in ["ok","cells","outcomes"]}))
