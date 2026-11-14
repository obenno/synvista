"""Audit installed real-engine OPFS cells without importing JS expectations."""
import json
import hashlib
import sys
from pathlib import Path
import importlib.util

spec=importlib.util.spec_from_file_location("capacity_audit",Path(__file__).with_name("audit-gap-campaign.py"))
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)

def audit(folder):
    root=Path(folder)
    plan=json.loads((root/"plan.json").read_text())
    results=json.loads((root/"results.json").read_text())
    setup=json.loads((root/"setup.json").read_text())
    expected=[dict(host=h,format=f,mode="fixture") for h in ["chrome","firefox"] for f in ["arrow","parquet"]]
    for n in [10000,100000,200000]:
        for p in ["balanced","evidence-heavy"]:
            for h in ["chrome","firefox"]:
                for f in ["arrow","parquet"]:expected.append(dict(host=h,format=f,mode="capacity",features=n,profile=p,seed=11))
    assert plan["matrix"]==expected
    assert len(results["results"])==28
    for s in setup:
        assert s["exit"]==(1 if s["id"]=="negative-declarations" else 0)
        if s["id"]=="negative-declarations":assert s["stdout"].count("error TS")==2
    identities=json.loads((root/"identities.json").read_text())
    for path,digest in identities.items():
        if path in ["runner","extension","tarball"]:continue
        assert hashlib.sha256((root/path).read_bytes()).hexdigest()==digest,path
    assert identities["extension"]=="22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55"
    tarballs=list(root.glob("*.tgz"));assert len(tarballs)==1 and a.sha(tarballs[0])==identities["tarball"]
    rows=[]
    for spec,r in zip(expected,results["results"],strict=True):
        assert spec==r["spec"]
        result=r.get("result",{})
        if not r.get("skipped"):
            obs=r["resourceObservation"];samples=obs["samples"]
            assert len(samples)==obs["sampleCount"] and samples
            assert not obs["exactPeakQualified"] and not obs["retainedMemoryQualified"]
            assert max(sum(p["rssBytes"] for p in s["processes"]) for s in samples)==obs["sampledTreePeakBytes"]
            if len(samples)>1:a.near(obs["maxGapSeconds"],max(b["startedSeconds"]-c["startedSeconds"] for c,b in zip(samples,samples[1:])))
            assert a.sha(Path(r["command"][0]))==r["executableSha256"]
            if spec["host"]=="firefox":assert "Firefox" in r["version"]
            else:assert "Chrome" in r["version"]
        if result.get("ok"):
            assert result["cleanup"] and result["spec"]==spec
            for receipt in result["receipts"]:
                inv=receipt["inventory"];s=inv["storage"]
                assert s["type"]=="browser-opfs" and s["format"]==spec["format"]
                assert s["retainedSerializedBytes"]==0 and not s["canonicalRowMirror"]
                assert s["closeReopen"] and s["freshReader"] and len(s["files"])==19
                assert s["adapterIO"]["readBytes"]>0
                assert s["adapterIO"]["maxReadBytes"]<=65536 and s["adapterIO"]["maxWriteBytes"]<=65536
                if spec["format"]=="arrow":
                    assert s["codec"]["name"]=="LZ4_FRAME" and s["adapterIO"]["writeBytes"]>0
                    assert sum(v["compressedBuffers"] for v in s["verification"])>0
                else:
                    assert s["codec"]=="ZSTD" and s["compressionLevel"]==3
                    assert any(v["totalFileReadsCold"]>0 for v in s["databaseIO"]["reads"])
                    if spec["mode"]=="capacity":assert any(v["totalFileWrites"]>0 for v in s["databaseIO"]["writes"])
                if spec["mode"]=="fixture":
                    assert receipt["literals"] and receipt["replay"]["outputsVerified"]==203 and receipt["replay"]["retainedVerified"]==24
                else:
                    assert receipt["verification"]==dict(summary=True,countRequests=120)
                    assert receipt["geometry"]["fullDTO"] and receipt["released"]["fullEquality"] and receipt["released"]["deeplyFrozen"]
            assert r["resourceObservation"]["sampledTreePeakBytes"]<=6*1024**3
        rows.append(dict(**spec,outcome="pass" if result.get("ok") else "skip" if r.get("skipped") else "fail",error=result.get("error",r.get("reason")),wallSeconds=r.get("processWallSeconds"),sampledTreeRssBytes=r.get("resourceObservation",{}).get("sampledTreePeakBytes"),version=r.get("version")))
    return dict(ok=True,cells=28,outcomes={k:sum(r["outcome"]==k for r in rows) for k in ["pass","fail","skip"]},rows=rows,nativeSafari=results["nativeSafari"],scope="installed engine / full output / compressed OPFS evidence; seed11 only; no exact process-tree peak qualification")

if __name__=="__main__":
    r=audit(sys.argv[1]);Path(sys.argv[2]).write_text(json.dumps(r,indent=2)+"\n");print(json.dumps({k:v for k,v in r.items() if k!="rows"}))
