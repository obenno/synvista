"""Generation-2 installed browser receipt/runner auditor; missing telemetry explicit."""
import argparse
import hashlib
import tarfile
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse, unquote
import audit_common as a

PROVENANCE_LIMITS = [
    "identities.json covers node_modules/consumers/test/bundle plus runner/tarball/extension, not every consumed file",
    "index.html is written after identities.json; original page-document digest absent",
    "positive.ts, negative.ts, positive.json and negative.json lack original recorded hashes",
    "invoked private TypeScript compiler, npm and Vite/build-tool executable/module hashes absent",
    "source-generated page/config intent is not a recorded executed-byte identity",
    "original installed inventory has no before/after pair; no missing historical seal retrofitted",
]


def matrix(fixtures_only=False):
    values = [dict(host=h,format=f,mode="fixture") for h in ["chrome","firefox"] for f in ["arrow","parquet"]]
    if not fixtures_only:
        values += [dict(host=h,format=f,mode="capacity",features=n,profile=p,seed=11)
                   for n in [10000,100000,200000] for p in ["balanced","evidence-heavy"]
                   for h in ["chrome","firefox"] for f in ["arrow","parquet"]]
    return values


def cell(r, spec, folder, index, verify_executable=True):
    folder = Path(folder)
    a.need(r["spec"] == spec, "browser spec")
    if r.get("skipped"):
        admission = r["admission"]
        a.need(r["ok"] is False and r["reason"] == "host-memory-preflight", "browser skip reason")
        a.need(admission["requiredBytes"] == 9*1024**3 and 0 <= admission["availableBytes"] < admission["requiredBytes"], "browser skip admission evidence")
        a.utc(admission["utc"])
        a.need(not r.get("result") and not r.get("command") and not r.get("processWallSeconds"), "browser skip no execution")
        return dict(outcome="skip",wallSeconds=None,resources=None,failure="observed-admission-skip",timing=None)
    a.need(r["resourcePolicy"] == a.POLICY, "browser resource policy")
    resources = a.resources(r,True)
    command = r["command"]
    if spec["host"] == "chrome":
        a.need(command[:-1] == ["/opt/google/chrome/chrome","--headless","--no-sandbox",f"--user-data-dir={folder/'profile'}"], "Chrome exact command")
        a.need(a.re.fullmatch(r"Google Chrome \d+\.\d+\.\d+\.\d+",r["version"]), "Chrome version")
    else:
        a.need(command[0] == "/snap/firefox/current/usr/lib/firefox/firefox" and command[1:-1] == ["--headless","--no-remote","--profile",str(folder/"profile")], "Firefox exact command")
        a.need(a.re.fullmatch(r"Mozilla Firefox \d+\.\d+(?:\.\d+)?",r["version"]), "Firefox version")
    url = urlparse(command[-1])
    a.need(url.scheme == "http" and url.hostname == "127.0.0.1" and url.path == "/index.html", "local browser runner URL")
    a.need(a.json.loads(unquote(url.fragment)) == dict(token=str(index),spec=spec), "browser URL spec binding")
    if verify_executable:
        a.need(a.sha(command[0]) == r["executableSha256"], "browser executable digest")
        with open(command[0],"rb") as stream:
            a.need(stream.read(4) == b"\x7fELF", "browser native executable")
    result = r["result"]
    if not result.get("ok"):
        return dict(outcome="fail",wallSeconds=r["processWallSeconds"],resources=resources,failure=a.failure_reason(r,True),error=result.get("error"),timing=None)
    a.need(result["ok"] is True and result["spec"] == spec and result["cleanup"] is True, "browser successful result")
    a.need(isinstance(result["receipts"],list) and len(result["receipts"]) == 1, "browser nonempty operation receipts")
    a.need(0 < result["elapsedMs"]/1000 <= r["processWallSeconds"] <= 301, "browser completed elapsed time")
    a.need(resources["treePeakBytes"] <= a.POLICY["rssCeilingBytes"], "browser process-tree RSS budget")
    a.need(all(s.get("availableBytes", a.POLICY["hostReserveBytes"]) >= a.POLICY["hostReserveBytes"] for s in r["resourceObservation"]["samples"]), "browser reserve budget")
    a.need(("Chrome/" if spec["host"] == "chrome" else "Firefox/") in result["userAgent"], "worker user agent")
    receipt = result["receipts"][0]
    fixture = spec["mode"] == "fixture"
    inv = a.storage(receipt["inventory"]["storage"],spec,spec["format"],browser=True,fixture=fixture)
    if fixture:
        a.need(receipt["literals"] is True and receipt["retained"] == 4, "browser literal/nonempty retained evidence")
        replay = receipt["replay"]
        a.need(replay["name"] == "Revisions10-retained" and replay["actions"] == 200 and replay["actionsByConsumer"] == [100,100] and replay["revisions"] == 10, "browser full replay schedule")
        a.need(replay["completedOutputs"] == replay["outputsVerified"] == 203 and replay["retainedVerified"] == 24 and replay["independentOracle"] is True, "browser full literal replay")
        a.need(replay["livePreparedAtEnd"] == replay["liveSelectionsAtEnd"] == 0, "browser replay cleanup")
    else:
        a.need(receipt["verification"] == dict(summary=True,countRequests=120), "browser summary/count oracle")
        g = receipt["geometry"]
        ribbons = min(1000,a.counts(spec)["blocks"])
        a.need(g["fullDTO"] is True and g["scaleChecked"] is True and g["tracks"] == 2 and g["ribbons"] == ribbons and g["commands"] == 5*ribbons, "browser complete geometry")
        a.need(g["exactLeaves"] == 14+12*ribbons and g["pixelLeaves"] == 9+20*ribbons, "browser geometry leaves")
        released = receipt["released"]
        a.need(released["fullEquality"] is True and released["deeplyFrozen"] is True and released["datasetId"] == f'{spec["profile"]}-{spec["features"]}-11' and released["revision"] == "r1", "browser retained original result")
        a.need(all(released["counts"][k] > 0 for k in ["queryFeatures","subjectFeatures","pairs","observations"]), "browser nonempty retained witness")
        a.digest(receipt["fingerprint"], "browser recorded candidate fingerprint (not independent acceptance)")
    return dict(outcome="pass",wallSeconds=r["processWallSeconds"],workerElapsedSeconds=result["elapsedMs"]/1000,
                resources=resources,failure=None,storage=inv,timing=None,
                timingStatus="partial: no per-API/per-file stage telemetry",identityStatus="partial: full snapshot equality; independent fingerprint and serialized identity acceptance absent")


def bindings(root, verify_files=True):
    setup, identities = a.load(root/"setup.json"), a.load(root/"identities.json")
    a.need([r["id"] for r in setup] == ["pack","install","positive-declarations","negative-declarations"], "complete browser setup receipts")
    for r in setup:
        a.need(r["exit"] == (1 if r["id"] == "negative-declarations" else 0) and r["signal"] is None and not r.get("error"), "browser setup outcome")
        a.need(a.utc(r["begin"]) <= a.utc(r["end"]), "browser setup chronology")
        if r["id"] == "negative-declarations":
            a.need(r["stdout"].count("error TS") == 2, "expected negative declarations")
    blobs = a.committed_blobs()
    a.need(identities["runner"] == blobs["experiments/core-ownership/scripts/qualify-opfs.mjs"], "browser committed runner binding")
    a.need(identities["extension"] == a.EXTENSION, "browser extension identity")
    tarballs = list(root.glob("*.tgz"))
    a.need(len(tarballs) == 1 and a.sha(tarballs[0]) == identities["tarball"], "browser package tarball")
    a.need(set(["bundle/worker.js", "consumers/opfs-worker.mjs", "test/fixtures.mjs", "test/oracle.mjs", "test/session-oracle.mjs"]).issubset(identities), "browser essential module inventory")
    for name,digest in identities.items():
        a.digest(digest, "browser artifact hash")
        if name in ["runner","extension","tarball"]:
            continue
        path = root/name
        a.need(path.is_relative_to(root) and ".." not in Path(name).parts, "browser identity containment")
        if verify_files:
            a.need(a.sha(path) == digest, "browser executed artifact "+name)
        if name.startswith(("consumers/","test/")):
            a.need(digest == blobs["experiments/core-ownership/"+name], "browser source oracle binding "+name)
    if verify_files:
        actual = {part+"/"+name for part in ["node_modules","consumers","test","bundle"] for name in a.regular_inventory(root/part)}
        a.need(set(identities)-{"runner","extension","tarball"} == actual, "browser exact installed module inventory")
    package_prefix = "node_modules/@synvista-experiment/core-ownership/"
    with tarfile.open(tarballs[0],"r:gz") as tar:
        members = tar.getmembers()
        a.need(members and len({m.name for m in members}) == len(members), "unique package members")
        for member in members:
            a.need(member.isfile() and member.name.startswith("package/") and ".." not in Path(member.name).parts, "regular contained package member")
            name = member.name.removeprefix("package/")
            digest = hashlib.sha256(tar.extractfile(member).read()).hexdigest()
            a.need(identities[package_prefix+name] == digest, "installed versus packed bytes "+name)
            source = "experiments/core-ownership/"+name
            if source in blobs:
                a.need(digest == blobs[source], "packed versus committed source "+name)
            elif name.startswith("dist/"):
                a.need(digest == a.sha(a.EXPERIMENT/name), "packed versus measured build "+name)
    packed = a.json.loads(setup[0]["stdout"])
    a.need(len(packed) == 1 and packed[0]["filename"] == tarballs[0].name, "pack receipt tar binding")
    a.need(setup[0]["args"] == ["npm","pack","--json","--pack-destination",str(root)], "pack command binding")
    a.need(setup[1]["args"] == ["npm","install","--offline","--ignore-scripts","--no-audit",str(tarballs[0])], "install command binding")
    return dict(runner=identities["runner"],tarball=identities["tarball"],extension=identities["extension"],artifacts=len(identities),measuredHead=a.HEAD,
                fullExecutedByteProvenance=False,provenanceStatus="partial",limitations=PROVENANCE_LIMITS,
                boundary="recorded committed runner/copied sources, packed-to-installed bytes and selected tree/bundle identities; page/declaration/config/compiler/build-tool provenance incomplete; bundle build not independently reproduced")


def audit(folder,fixtures_only=False,verify_files=True):
    root = Path(folder)
    plan, aggregate = a.load(root/"plan.json"), a.load(root/"results.json")
    expected = matrix(fixtures_only)
    a.need(plan["matrix"] == expected and plan["policy"] == a.POLICY and plan["allSeeds"] is False, "browser exact scoped plan")
    a.need(len(aggregate["results"]) == len(expected), "browser complete cell inventory")
    source = bindings(root,verify_files)
    rows,previous = [],None
    for i,(spec,r) in enumerate(zip(expected,aggregate["results"],strict=True)):
        name = f'{i+1:02}-{spec["host"]}-{spec["format"]}-{spec.get("features","fixture")}-{spec.get("profile","full")}'
        folder = root/name
        path = folder/"receipt.json"
        a.need(a.load(path) == r, "browser individual/aggregate receipt equality")
        details = cell(r,spec,folder,i,verify_files)
        if not r.get("skipped"):
            start,end = a.utc(r["utc"]),a.utc(r["endedUTC"])
            a.need(start <= end and (previous is None or previous <= start), "browser sequential chronology")
            previous = end
            a.near((end-start).total_seconds(), r["processWallSeconds"], "browser UTC/process wall", .02)
            progress = [a.json.loads(line) for line in (folder/"progress.jsonl").read_text().splitlines() if line.strip()]
            a.need(progress == [p for p in aggregate["progress"] if p["token"] == str(i)], "browser progress binding")
            if details["outcome"] == "pass":
                stages = [p["progress"] for p in progress]
                a.need("page-loaded" in stages and "worker-loaded" in stages, "real page/worker progress")
                a.need(all(start <= a.utc(p["utc"]) <= end for p in progress), "browser progress chronology")
        else:
            admission = a.utc(r["admission"]["utc"])
            a.need(previous is None or previous <= admission, "browser skip chronology")
            previous = admission
        rows.append(dict(**spec,receipt=str(path),receiptSha256=a.sha(path),version=r.get("version"),**details))
    a.need(aggregate["nativeSafari"]["status"] == "blocked", "native Safari status")
    return dict(ok=True,auditGeneration=2,fullArtifactRehash=verify_files,fullExecutedByteProvenance=False,measuredHead=a.HEAD,cells=len(rows),outcomes=dict(Counter(r["outcome"] for r in rows)),rows=rows,source=source,nativeSafari=aggregate["nativeSafari"],
                scope="Chrome/Firefox Arrow/Parquet; seed11 capacity only; fixtures use tiny broad nonempty input",
                rssGuardScope="6GiB summed process-tree RSS; server guard is root-process RSS including threads; original outcomes preserved",
                provenanceLimitations=PROVENANCE_LIMITS,
                partialRequirements=["per-API/per-file timing absent", "independent fingerprint/serialized-identity acceptance absent", "prepared-handle operation/selection acquisition disposal races absent", "valid-hash malformed projection bounds/ordinal/citation, clipped-prefix, absent/duplicate-table and overcap fixtures absent", "all-host/five-seed/control coverage absent", "page/declaration/config/compiler/build-tool historical identities and before/after installed inventory absent"],
                implementedRace="pending materialization accepted before selection disposal (opfs-worker 65-68)",
                auditorHashes={p.name:a.sha(p) for p in [Path(__file__),Path(a.__file__)]})


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folder")
    p.add_argument("output")
    p.add_argument("--fixtures-only",action="store_true")
    args = p.parse_args()
    result = audit(args.folder,args.fixtures_only)
    a.save_new(args.output,result)
    print(a.json.dumps({k:result[k] for k in ["ok","auditGeneration","cells","outcomes"]}))
