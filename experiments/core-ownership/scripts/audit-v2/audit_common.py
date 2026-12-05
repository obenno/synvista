"""Independent, report-only acceptance of recorded evidence (generation 2).

No measured JS helpers are imported or executed. Successful storage bytes have
been disposed: inventory consistency is checked, not a fictitious post-run hash.
"""
import hashlib
import json
import math
import os
import re
import subprocess
from datetime import datetime
from functools import lru_cache
from pathlib import Path

HEAD = "c2161ec13ea361f7381b14fe1b7aa8c20ad9fde7"
REPO = Path("/data/tmp/opencode/synvista-co-a-gap-closure-clean-01")
EXPERIMENT = REPO / "experiments/core-ownership"
EXTENSION = "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55"
IPC = "b45f0de80b218c1d5e438059eff656d87230db4422b38bc9645ec783d2e6a110"
IDS = ["TS-reference", "TS-row-optimized", "TS-store-optimized", "TS-arrow", "TS-parquet-db"]
POLICY = dict(rssCeilingBytes=6*1024**3, hostReserveBytes=3*1024**3,
              sampleMs=100, timeoutMs=300000, nodeOldSpaceMiB=5120)
CAPACITY_PHASES = "input-generation request-generation input-serialization input-identity prepare independent-fingerprint summarize count-query-batch-120 independent-summary-counts full-selection-0 independent-oracle-0 full-selection-1 independent-oracle-1 layout independent-geometry snapshot-export snapshot-serialization-hash-validation allocation-inventory harness-fanout-build pinned-selection dispose-prepared pinned-materialization independent-retained-before-release dispose-selection independent-retained-after-release verification-identities harness-fanout-quantiles".split()
ORACLE = set("independent-fingerprint independent-summary-counts independent-oracle-0 independent-oracle-1 independent-geometry independent-retained-before-release independent-retained-after-release independent-replay".split())
OVERHEAD = set("input-generation request-generation input-serialization input-identity snapshot-serialization-hash-validation harness-fanout-build verification-identities harness-fanout-quantiles module-import input".split())
TABLES = "schemaVersion datasetId revision coordinateSystem comparison assemblies sequences annotationSets features anchorPairs observations blocks memberships sources sourceGroups sourceMappings scoreDefinitions provenance citations".split()
FILE_SCOPE = "nested nonexclusive detail; never summed with API phases"


class AuditError(ValueError):
    pass


def need(value, message):
    if not value:
        raise AuditError(message)


def load(path):
    return json.loads(Path(path).read_text())


def save_new(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x") as stream:
        json.dump(value, stream, indent=2, allow_nan=False)
        stream.write("\n")


@lru_cache(maxsize=50000)
def _sha(path, size, mtime):
    h = hashlib.sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024*1024), b""):
            h.update(block)
    return h.hexdigest()


def sha(path):
    path = Path(path)
    stat = path.stat()
    return _sha(str(path.resolve()), stat.st_size, stat.st_mtime_ns)


def digest(value, label):
    need(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) and value != "0"*64, label)


def number(value, label, minimum=0):
    need(type(value) in (int, float) and math.isfinite(value) and value >= minimum, label)
    return value


def integer(value, label, minimum=0):
    number(value, label, minimum)
    need(int(value) == value, label)
    return value


def near(a, b, label, tolerance=1e-8):
    number(a, label, -1e100)
    number(b, label, -1e100)
    need(math.isclose(a, b, rel_tol=1e-10, abs_tol=tolerance), f"{label}: {a} != {b}")


def utc(value):
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    need(parsed.tzinfo is not None, "UTC timestamp timezone")
    return parsed


def category(name):
    return "oracle" if name in ORACLE else "overhead" if name in OVERHEAD else "processing"


@lru_cache(maxsize=4)
def committed_blobs(head=HEAD):
    listing = subprocess.check_output(["git", "ls-tree", "-rz", head], cwd=REPO)
    entries = []
    for entry in filter(None, listing.split(b"\0")):
        meta, path = entry.split(b"\t", 1)
        mode, kind, oid = meta.split()
        need(kind == b"blob", "non-blob committed entry")
        entries.append((path.decode(), oid))
    data = subprocess.check_output(["git", "cat-file", "--batch"],
                                   input=b"\n".join(oid for _, oid in entries)+b"\n", cwd=REPO)
    offset, hashes = 0, {}
    for path, oid in entries:
        end = data.index(b"\n", offset)
        actual_oid, kind, length = data[offset:end].split()
        need(actual_oid == oid and kind == b"blob", "Git blob identity")
        start, size = end+1, int(length)
        hashes[path] = hashlib.sha256(data[start:start+size]).hexdigest()
        offset = start+size+1
    return hashes


def regular_inventory(root):
    root = Path(root)
    names = set()
    for folder, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [name for name in dirs if not (Path(folder)/name).is_symlink()]
        for name in files:
            path = Path(folder)/name
            if path.is_file() and not path.is_symlink():
                names.add(str(path.relative_to(root)))
    return names


def source_receipt(source, verify_files=True):
    need(source["head"] == HEAD and source["status"] == "", "clean measured source generation")
    need(source["exclusiveHost"] is False, "shared host source scope")
    need(source["hashes"] == committed_blobs(), "source manifest versus immutable Git blobs")
    need(source["hashes"]["experiments/core-ownership/adapters/arrow-ipc.mjs"] == IPC, "IPC pin")
    need(source["runtimeHashes"]["parquet-extension"] == EXTENSION, "extension pin")
    need(set(source["runtimes"]) == {"node", "bun"}, "runtime identities")
    need(source["build"] and source["runtimeHashes"], "nonempty build/dependency identities")
    if verify_files:
        need(set(source["build"]) == regular_inventory(EXPERIMENT/"dist"), "exact build inventory")
        need(set(source["runtimeHashes"]) == {"node_modules/"+name for name in regular_inventory(EXPERIMENT/"node_modules")}|{"parquet-extension"}, "exact dependency inventory")
        for name, value in source["build"].items():
            need(sha(EXPERIMENT/"dist"/name) == value, f"build identity {name}")
        for name, value in source["runtimeHashes"].items():
            path = EXPERIMENT/(".local/extensions/wasm_eh.wasm" if name == "parquet-extension" else name)
            need(sha(path) == value, f"dependency identity {name}")
        for name, value in source["runtimes"].items():
            need(sha(value["execPath"]) == value["sha256"], f"executable identity {name}")
            need(value["versions"].get("bun" if name == "bun" else "node"), f"runtime version {name}")
            actual = json.loads(subprocess.check_output([value["execPath"], "-e", "console.log(JSON.stringify(process.versions))"], text=True, timeout=30))
            need(actual == value["versions"], f"runtime version metadata {name}")
    return dict(head=source["head"], tracked=len(source["hashes"]), build=len(source["build"]),
                dependencies=len(source["runtimeHashes"]), runtimes=source["runtimes"],
                boundary="recorded pre-run seals, immutable blobs and available current executed artifacts; no invented after-run seal")


def resources(r, browser=False):
    obs = r["resourceObservation"]
    samples = obs["samples"]
    if r.get("outcome") == "pass" or (browser and r.get("result", {}).get("ok")):
        need(samples and any(s.get("processes") for s in samples), "successful process requires nonempty resource samples")
    need(obs["exactPeakQualified"] is False and obs["retainedMemoryQualified"] is False, "resource qualification scope")
    admission = obs["admission"]
    need(admission["requiredBytes"] == 9*1024**3, "admission policy")
    number(admission["availableBytes"], "admission available")
    utc(admission["utc"])
    if r.get("utc") and r.get("endedUTC"):
        if browser:
            need(utc(admission["utc"]) <= utc(r["utc"]) <= utc(r["endedUTC"]), "browser pre-spawn admission chronology")
        else:
            need(utc(r["utc"]) <= utc(admission["utc"]) <= utc(r["endedUTC"]), "admission inside cell chronology")
    skip = r.get("outcome") == "skip"
    need(len(samples) == obs["sampleCount"], "sample count")
    need(obs["sampleErrors"] == sum(bool(s.get("error")) for s in samples), "sample errors")
    if skip:
        need(admission["availableBytes"] < admission["requiredBytes"], "skip admission evidence")
        need(not samples and r["processWallSeconds"] is None and r["phaseTiming"] is None, "skip no process")
        need(r["status"] is None and r["signal"] is None and r["error"] == {"message":"host-memory-preflight"}, "skip reason")
        need(not r["stdout"] and not r["stderr"] and r["observedPeakBytes"] == 0, "skip output")
    else:
        need(admission["availableBytes"] >= admission["requiredBytes"], "executed admission evidence")
        number(r["processWallSeconds"], "process wall")
        if (r.get("result", {}).get("ok") if browser else r.get("outcome") == "pass"):
            need(samples and any(s["processes"] for s in samples), "successful process requires nonempty resource samples")
            need(obs["sampleErrors"] == 0, "successful resource sampler errors")
    wall = r["processWallSeconds"]
    counters, last_seen, peak, root, root_peak, last_alive = {}, {}, 0, None, 0, None
    previous = -1
    for s in samples:
        need(previous <= s["startedSeconds"] <= s["completedSeconds"] <= wall+.02, "sample clock")
        previous = s["startedSeconds"]
        need(len({p["pid"] for p in s["processes"]}) == len(s["processes"]), "duplicate process sample")
        if "error" not in s:
            number(s["availableBytes"], "sample available memory")
            utc(s["utc"])
        if root is None and s["processes"]:
            root = s["processes"][0]["pid"]
        for p in s["processes"]:
            integer(p["pid"], "process id", 1)
            need(isinstance(p["startTicks"], str) and p["startTicks"].isdigit(), "process lifetime identity")
            for key in ["rssBytes", "highWaterBytes", "swapBytes", "minorFaults", "majorFaults", "threads", "tickHz"]:
                integer(p[key], key)
            need(p["tickHz"] > 0, "CPU tick rate")
            key = (p["pid"], p["startTicks"])
            for metric in ["userSeconds", "systemSeconds"]:
                number(p[metric], metric)
                if key in last_seen:
                    need(p[metric]+1e-8 >= last_seen[key][metric], "process CPU monotonicity")
            last_seen[key] = p
            counters[key] = p
            if p["pid"] == root:
                root_peak = max(root_peak, p["rssBytes"])
                if p["rssBytes"] > 0:
                    last_alive = s["startedSeconds"]
        peak = max(peak, sum(p["rssBytes"] for p in s["processes"]))
    need(peak == obs["sampledTreePeakBytes"], "sampled tree peak")
    if not browser:
        need(root_peak == r["observedPeakBytes"], "sampled root peak")
    need(list(counters.values()) == obs["lastProcessCounters"], "last process counters")
    for key in ["userSeconds", "systemSeconds"]:
        near(obs["failureCpuLowerBound"][key], sum(p[key] for p in counters.values()), "sampled CPU "+key)
    for key, expected in [
        ("maxGapSeconds", max((b["startedSeconds"]-a["startedSeconds"] for a,b in zip(samples,samples[1:])), default=None)),
        ("maxSampleDurationSeconds", max((s["completedSeconds"]-s["startedSeconds"] for s in samples), default=None)),
        ("initialGapSeconds", samples[0]["startedSeconds"] if samples else None),
        ("tailGapSeconds", wall-samples[-1]["startedSeconds"] if samples else None),
    ]:
        if expected is None:
            need(obs[key] is None, key)
        else:
            near(obs[key], expected, key)
    if not browser and r.get("phaseTiming"):
        need(r["phaseTiming"]["lastObservedAliveProcessSeconds"] == last_alive, "last live root sample")
    return dict(sampledCpuSeconds={**obs["failureCpuLowerBound"], "totalSeconds":sum(obs["failureCpuLowerBound"].values())},
                cpuScope="sampled process-tree cumulative lower bound; includes threads, misses tail/exited-between-sample processes",
                rssGuardScope="summed process-tree RSS, including shared-page double counting" if browser else "root-process RSS, threads included; descendants observed but not added to this guard",
                rssGuardCeilingBytes=POLICY["rssCeilingBytes"],
                rootPeakBytes=root_peak, treePeakBytes=peak, sampleCount=len(samples),
                maxGapSeconds=obs["maxGapSeconds"], initialGapSeconds=obs["initialGapSeconds"],
                tailGapSeconds=obs["tailGapSeconds"], maxSampleDurationSeconds=obs["maxSampleDurationSeconds"],
                exactPeakQualified=False, retainedMemoryQualified=False)


def phases(r, expected, file_candidate=False):
    t = r["phaseTiming"]
    if r["outcome"] == "skip":
        need(t is None, "skip timing")
        return None
    need(not t["errors"], "raw progress collector errors")
    completed, file_events, pairs = [], [], []
    active, nested, end, prev, received, last_cpu = None, None, None, -1, -1, None
    for index, record in enumerate(t["records"]):
        e = record["event"]
        clock, reception = e["atSeconds"], record["receivedProcessSeconds"]
        need(prev <= clock <= r["processWallSeconds"]+.02 and end is None, "worker monotonic clock")
        need(received <= reception <= r["processWallSeconds"]+.02, "progress reception clock")
        prev, received = clock, reception
        if index == 0:
            need(e == dict(type="worker-start", atSeconds=0), "first worker event")
            continue
        kind = e["type"]
        if kind == "phase-start":
            need(active is None and nested is None and len(completed) < len(expected), "phase start ordering")
            need(e["name"] == expected[len(completed)] and e["category"] == category(e["name"]), "phase contract")
            need(e["startSeconds"] == clock, "phase start clock")
            active = dict(name=e["name"], category=e["category"], startSeconds=clock,
                          receivedProcessSeconds=reception, errorAtSeconds=None)
        elif kind.startswith("file-"):
            need(file_candidate and active and e["parentPhase"] == active["name"], "file parent phase")
            need(e["scope"] == FILE_SCOPE, "file nonexclusive scope")
            need(e["name"] in ["file-encode-compress-write", "file-reopen-read-decode", "file-cleanup"], "file stage name")
            need(e["parentPhase"] == ("dispose-selection" if e["name"] == "file-cleanup" else "prepare"), "file stage semantic nesting")
            file_events.append({**e, "receivedProcessSeconds":reception})
            if kind == "file-start":
                need(nested is None and "wallSeconds" not in e, "file start pairing")
                nested = e
            else:
                need(kind in ["file-complete", "file-error"] and nested and nested["name"] == e["name"], "file end pairing")
                elapsed = clock-nested["atSeconds"]
                # Adapter clock starts before callback; fd3 clock is inside callback.
                # 10ms + 0.1% admits boundary overhead, not arbitrary stage totals.
                tolerance = .010 + elapsed*.001
                near(e["wallSeconds"], elapsed, "nested file stage elapsed", tolerance)
                number(e["wallSeconds"], "file wall")
                pairs.append(dict(name=e["name"], parentPhase=e["parentPhase"],
                                  startSeconds=nested["atSeconds"], endSeconds=clock,
                                  rawWallSeconds=elapsed, reportedWallSeconds=e["wallSeconds"],
                                  clockToleranceSeconds=tolerance, state=kind))
                nested = None
        elif kind == "phase-complete":
            need(active and active["name"] == e["name"] and active["errorAtSeconds"] is None and nested is None, "phase completion ordering")
            p = {key:active[key] for key in ["name", "category", "startSeconds"]}
            completed.append(dict(**p, endSeconds=clock, wallSeconds=clock-active["startSeconds"]))
            for key in ["user", "system"]:
                number(e["cpu"][key], "phase CPU")
                if last_cpu:
                    need(e["cpu"][key] >= last_cpu[key], "phase CPU monotonicity")
            last_cpu = e["cpu"]
            for key in ["rss", "heapTotal", "heapUsed", "external", "arrayBuffers"]:
                number(e["memory"][key], "phase memory")
            active = None
        elif kind == "phase-error":
            need(active and active["name"] == e["name"] and active["errorAtSeconds"] is None and nested is None, "phase rejection ordering")
            active["errorAtSeconds"] = clock
        elif kind == "worker-complete":
            need(active is None and nested is None and len(completed) == len(expected), "worker completion contract")
            end = clock
        else:
            raise AuditError("unknown progress event "+str(kind))
    need(completed == t["completedPhases"], "raw versus reported phases")
    need(file_events == t["fileDetails"], "raw versus reported file details")
    sums = {key:sum(p["wallSeconds"] for p in completed if p["category"] == key) for key in ["processing", "oracle", "overhead"]}
    for key in sums:
        near(t["completedCategoryWallSeconds"][key], sums[key], "category total "+key)
    for p in completed:
        children = [f for f in pairs if f["parentPhase"] == p["name"]]
        need(all(p["startSeconds"] <= f["startSeconds"] <= f["endSeconds"] <= p["endSeconds"] for f in children), "file within completed API")
        need(sum(f["rawWallSeconds"] for f in children) <= p["wallSeconds"]+1e-8, "nested file duration bound")
    successful = r["outcome"] == "pass"
    if successful:
        need(end is not None and t["complete"] and t["interruptedPhase"] is None, "complete successful timing")
        o = r["output"]["timing"]
        need(o["phases"] == completed and o["fileDetails"] == [v["event"] for v in t["records"] if v["event"]["type"].startswith("file-")], "stdout timing binding")
        for key in sums:
            near(o["categoryWallSeconds"][key], sums[key], "output category "+key)
        for data in [t, o]:
            near(data["workerBodyWallSeconds"], end, "worker body total")
            near(data["totalProcessingSeconds"], sums["processing"], "API processing total")
            near(data["unattributedWorkerSeconds"], end-sum(sums.values()), "unattributed worker total")
        if file_candidate:
            need([p["name"] for p in pairs] == ["file-encode-compress-write", "file-reopen-read-decode", "file-cleanup"], "complete file stage inventory")
            need(all(p["state"] == "file-complete" for p in pairs), "successful file stages")
    elif r["status"] == 0 and not r["error"] and r.get("residualEntries"):
        need(end is not None and t["complete"], "cleanup-only failure timing")
    else:
        need(not t["complete"] and all(t[key] is None for key in ["totalProcessingSeconds", "workerBodyWallSeconds", "unattributedWorkerSeconds"]), "failed full totals null")
        interrupted = t["interruptedPhase"]
        if active:
            need(interrupted and all(interrupted[k] == v for k,v in active.items()), "interrupted phase binding")
            rejected = active["errorAtSeconds"] is not None
            need(interrupted["state"] == ("rejected" if rejected else "interrupted"), "interrupted state")
            lower = active["errorAtSeconds"]-active["startSeconds"] if rejected else max(0,(t["lastObservedAliveProcessSeconds"] if t["lastObservedAliveProcessSeconds"] is not None else active["receivedProcessSeconds"])-active["receivedProcessSeconds"])
            near(interrupted["elapsedSecondsLowerBound"], lower, "interrupted elapsed lower bound")
        else:
            need(interrupted is None, "no active phase")
    return dict(completedPhases=completed, completedCategoryWallSeconds=sums,
                totalProcessingSeconds=sums["processing"] if successful else None,
                workerBodyWallSeconds=end if successful else None,
                fileStages=pairs, unfinishedFileStage=nested, interruptedPhase=t["interruptedPhase"],
                lastPhaseCpuMicroseconds=last_cpu,
                scope="disjoint API/oracle/overhead phases; nested file stages never added to API totals")


def failure_reason(r, browser=False):
    result = r.get("result", {}) if browser else r
    error = result.get("error")
    error = error.get("message") if isinstance(error, dict) else error
    wall = r["processWallSeconds"]
    samples = r["resourceObservation"]["samples"]
    signal = r.get("termination", {}).get("signal") if browser else r.get("signal")
    if error in ["capacity timeout", "browser capacity timeout"]:
        need(wall >= POLICY["timeoutMs"]/1000-.010, "timeout requires elapsed 300-second budget")
        need(signal == "SIGKILL" or (not browser and r["status"] not in [0, None]), "timeout termination")
        return "observed-timeout"
    if error in ["RSS qualification ceiling", "browser process-tree RSS ceiling"]:
        value = r["resourceObservation"]["sampledTreePeakBytes"] if browser else r["observedPeakBytes"]
        need(value > POLICY["rssCeilingBytes"], "RSS failure requires threshold crossing")
        need(signal == "SIGKILL", "RSS guard termination")
        return "observed-sampled-rss-ceiling"
    if error == "host memory reserve":
        need(any(s.get("availableBytes", math.inf) < POLICY["hostReserveBytes"] for s in samples), "reserve failure requires low-memory sample")
        need(signal == "SIGKILL", "reserve guard termination")
        return "observed-host-reserve"
    if error in ["stdout ceiling", "stderr ceiling"]:
        key = error.split()[0]
        need(len(r[key].encode("utf-16-le", errors="surrogatepass"))//2 > 4*1024**2, "output ceiling evidence")
        return "observed-output-ceiling"
    if error == "browser exit":
        need(result.get("code") == r["termination"]["code"] and result.get("signal") == signal, "browser exit binding")
        return "observed-browser-exit-cause-unqualified"
    if browser and result.get("spec") == r["spec"] and isinstance(error, str) and error:
        need(isinstance(result.get("stack"), str) and error in result["stack"], "browser worker rejection stack")
        need(0 <= result["elapsedMs"]/1000 <= wall, "browser rejection clock")
        return "observed-browser-worker-rejection"
    if not browser:
        t = r.get("phaseTiming") or {}
        if error is None and r["status"] not in [0, None]:
            need(r["stderr"].strip() and (re.search(r"(?:Error|Exception|error:)", r["stderr"]) or (t.get("interruptedPhase") or {}).get("state") == "rejected"), "worker failure stderr/rejection evidence")
            return "observed-worker-error"
        if error is None and signal and r["stderr"].strip():
            return "observed-signal-with-stderr-cause-unqualified"
        if error is None and r["status"] == 0 and r.get("residualEntries"):
            return "observed-residual-cleanup-failure"
    raise AuditError("unsupported failure attribution without independent receipt evidence: "+str(error))


def counts(spec, fixture=False):
    if fixture:
        return dict(assemblies=1,sequences=1,annotationSets=2,features=5,anchorPairs=3,
                    observations=4,blocks=2,memberships=3,sources=2,sourceGroups=1,sourceMappings=1,scoreDefinitions=1)
    n = spec["features"]
    heavy = spec["profile"] == "evidence-heavy"
    need(spec["profile"] in ["balanced", "evidence-heavy"] and spec["seed"] in [11,23,37,51,71], "input spec")
    return dict(assemblies=1,sequences=1,annotationSets=2,features=n,anchorPairs=n*3//2 if heavy else n//2,
                observations=n*6 if heavy else n,blocks=n//50 if heavy else n//100,
                memberships=n*2 if heavy else n*3//5,sources=2,sourceGroups=2,sourceMappings=2,scoreDefinitions=1)


def io_counts(io, kind, bounded=True):
    for k in ["read", "write"]:
        calls = integer(io[k+"Calls"], "I/O calls")
        size = integer(io[k+"Bytes"], "I/O bytes")
        maximum = integer(io["max"+k.title()+"Bytes"], "I/O max")
        need((calls == 0 and size == 0 and maximum == 0) or (calls > 0 and maximum <= size <= calls*maximum), "I/O arithmetic")
        if bounded:
            need(maximum <= 65536, "bounded I/O size")
    need(io[kind+"Bytes"] > 0 and io[kind+"Calls"] > 0, "actual "+kind+" I/O")


def storage(s, spec, format, browser=False, fixture=False, temp=None):
    expected = counts(spec, fixture)
    expected_rows = {**{k:1 for k in TABLES if k not in expected}, **expected,
                     "citations":4 if fixture else expected["memberships"]*2}
    need(s["type"] == ("browser-opfs" if browser else "os-files") and s["format"] == format, "storage type/format")
    need(s["retainedSerializedBytes"] == 0 and s["canonicalRowMirror"] is False, "storage ownership inventory")
    need(s["adapterIOChunkBytes"] == 65536, "bounded adapter I/O contract")
    files, verification = s["files"], s["verification"]
    need([f["name"] for f in files] == TABLES, "complete unique storage file inventory")
    need([f["name"] for f in verification] == TABLES, "complete unique storage verification inventory")
    need(0 < sum(f["byteLength"] for f in files) <= 1024**3, "file byte cap")
    paths, identities = set(), []
    for f, v in zip(files, verification, strict=True):
        name = f["name"]
        need(f["rows"] == expected_rows[name], "table row count "+name)
        need(f["collection"] is (name in expected or name == "citations"), "table collection flag "+name)
        need(f["auxiliary"] is (name == "citations"), "table auxiliary flag "+name)
        integer(f["byteLength"], "file size", 1)
        digest(f["sha256"], "file digest "+name)
        if not browser:
            path = Path(f["path"])
            need(path.is_absolute() and path.name == name+"."+format and str(path) not in paths, "file path identity")
            if temp:
                need(path.is_relative_to(Path(temp)), "file containment")
            paths.add(str(path))
            for key in ["device", "inode", "filesystemType"]:
                integer(f[key], "filesystem "+key)
        if format == "arrow":
            need(v["recordBatches"] == max(1, math.ceil(f["rows"]/2048)) and v["metadataVersion"] == 4, "Arrow batch/version metadata")
            for key in ["compressedBuffers", "storedBuffers", "decodedBytes", "maxBodyBytes"]:
                integer(v[key], "Arrow "+key)
            need(v["compressedBuffers"]+v["storedBuffers"] > 0 and v["decodedBytes"] > 0 and 0 < v["maxBodyBytes"] < f["byteLength"], "Arrow body metadata")
        elif browser:
            need(v["codecs"] == ["ZSTD"] and v["protocol"] == "BROWSER_FSACCESS" and v["registeredHandle"] is True, "browser Parquet codec/I/O metadata")
        else:
            need(v["groups"] and all(g["compression"] == "ZSTD" for g in v["groups"]), "Parquet compression groups")
            need(v["rowGroups"] == max(1, math.ceil(f["rows"]/2048)) and v["formatVersion"] == 1, "Parquet row group/version")
            need("v1.4.3" in v["created_by"], "Parquet producer")
            for g in v["groups"]:
                number(g["compressed"], "Parquet compressed bytes", 1)
                number(g["uncompressed"], "Parquet uncompressed bytes", 1)
            need(sum(g["compressed"] for g in v["groups"]) < f["byteLength"], "Parquet compressed file bound")
            need(f["writerIO"]["path"] == f["path"] and f["writerIO"]["protocol"] == "NODE_FS", "writer I/O binding")
            # DuckDB's upstream NODE_RUNTIME calls are observed, not rechunked by
            # files-node. Its request maximum is distinct from adapter/hash I/O.
            io_counts(f["writerIO"], "write", bounded=False)
            need(f["writerIO"]["writeBytes"] == f["byteLength"], "writer bytes versus file size")
        identities.append({k:f[k] for k in ["name", "rows", "byteLength", "sha256"]})
    if format == "arrow":
        need(s["codec"]["name"] == "LZ4_FRAME" and s["codec"]["level"] is None, "Arrow codec")
        need(sum(v["compressedBuffers"] for v in verification) > 0, "actual Arrow compressed buffers")
    else:
        need(s["codec"] == "ZSTD" and s["compressionLevel"] == 3, "Parquet codec/level")
        if not browser:
            need({v["path"] for v in s["readerIO"]} == paths and len(s["readerIO"]) == len(files), "reader I/O inventory")
            for io in s["readerIO"]:
                need(io["protocol"] == "NODE_FS", "reader protocol")
                io_counts(io, "read", bounded=False)
                need(io["writeBytes"] == 0, "fresh reader has no writes")
    if browser:
        need(s["closeReopen"] is True and s["freshReader"] is True, "browser fresh reader")
        need(isinstance(s["directory"], str) and s["directory"].startswith("synvista-"), "OPFS directory")
        io_counts(s["adapterIO"], "read")
        if format == "arrow" or fixture:
            need(s["adapterIO"]["writeBytes"] > 0, "OPFS adapter writes")
        if format == "parquet":
            db = s["databaseIO"]
            for key in ["reads", "writes"]:
                entries = db[key]
                need([x["name"] for x in entries] == ([] if fixture and key == "writes" else TABLES), "DuckDB OPFS I/O inventory")
                for item in entries:
                    for metric, value in item.items():
                        if metric != "name":
                            number(value, "DuckDB OPFS "+metric)
                if entries:
                    need(any(x["totalFileReadsCold" if key == "reads" else "totalFileWrites"] > 0 for x in entries), "actual DuckDB OPFS "+key)
    else:
        need(s["batchRows"] == 2048, "bounded file batch policy")
    return dict(files=identities, fileCount=len(files), bytes=sum(f["byteLength"] for f in files),
                hashScope="recorded digest format, inventory/receipt/source bindings; successful bytes disposed, not independently rehashed post-run")
