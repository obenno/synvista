"""Explicit tiny integrity fixtures for report CLI tests, never performance data."""

import copy
import hashlib
import json
from pathlib import Path


def write(path, value):
    path = Path(path)
    path.write_text(json.dumps(value, indent=2) + "\n")
    return hashlib.sha256(path.read_bytes()).hexdigest()


def make(root):
    final = root / "final"
    final.mkdir()
    sampling = dict(requests=4, warmup=2, individual=8, batches=2,
                    batchSizes=dict(sparse=8, medium=4, broad=2), diagnostic=2, repeated=4)
    candidate = dict(id="row-control", representation="row", reuse=False,
                     options=dict(snapshotArrayBuilder="control", resultArrayBuilder="control", numericSource="rows"),
                     tasks=["count", "inspect", "coordinates", "full-rows"], notApplicable=[])
    workload = dict(size=10000, fixtureSha256="fixture", requestsSha256="requests", kinds=[])
    for kind in ["sparse", "medium", "broad"]:
        workload["kinds"].append(dict(kind=kind, expected=[dict(count=dict(queryFeatures=1, subjectFeatures=1, anchorPairs=1, checksum=101),
                     checksums=dict(count=101, inspect=102, coordinates=103, **{"full-rows": 104}), coordinateOutputBytes=96) for _ in range(4)]))
    schedule = []
    for replica in range(3):
        schedule.append(dict(id=f"trial-{replica}", spec=dict(label="synthetic CLI fixture", mode="trial", engine="node", backend="typescript", size=10000,
                        replica=replica, position=0, candidate=candidate, sampling=sampling, coordinateBatchCapacity=64)))
    protocol = dict(id="so08-qualified-v1", revision=3, status="frozen", engines=["node"], backends=["typescript"], sizes=[10000], replicas=3,
                    candidates=[candidate], sampling=sampling, workloads=[workload], schedule=schedule,
                    artifactDirectory="synthetic-not-installed", tarballSha256="synthetic-artifact",
                    executables=dict(node=dict(path="/synthetic/node", sha256="synthetic-executable")), versions=dict(node="v24.19.0"))
    protocol_path = root / "protocol.json"
    digest = write(protocol_path, protocol)
    Path(str(protocol_path) + ".sha256").write_text(digest + "\n")
    write(final / "identity.json", dict(protocolHash=digest, protocolId=protocol["id"], artifactHash=protocol["tarballSha256"],
                    label="SO09 final matrix", pilotLimit=None))
    for replica, item in enumerate(schedule):
        directory = final / item["id"]
        directory.mkdir()
        spec_digest = write(directory / "spec.json", item["spec"])
        cells = []
        for kind in ["sparse", "medium", "broad"]:
            for task_index, task in enumerate(candidate["tasks"]):
                checksum = 101 + task_index
                cells.append(dict(kind=kind, task=task,
                    individual=[dict(request=i % 4, queryPlusConsumerMs=i+1, disposalMs=0, checksum=checksum, outputBytes=96 if task == "coordinates" else 0) for i in range(8)],
                    batches=[dict(operations=sampling["batchSizes"][kind], elapsedMs=x*sampling["batchSizes"][kind], perOperationMs=x,
                                  disposalMs=0, checksums=[checksum]*sampling["batchSizes"][kind]) for x in [2, 4]],
                    diagnostics=[dict(request=i, queryWallMs=2, consumerMs=1, checksum=checksum) for i in range(2)],
                    repeatedExistingSelection=[dict(consumerMs=1, checksum=checksum) for _ in range(4)],
                    individualStats=dict(n=8, min=1, median=4.5, p95=8, max=8),
                    batchAmortizedStats=dict(n=2, min=2, median=3, p95=4, max=4)))
        references = [dict(kind=k["kind"], elapsedMs=1, outputs=[dict(count=e["count"], checksums=e["checksums"], coordinateBytes=e["coordinateOutputBytes"]) for e in k["expected"]]) for k in workload["kinds"]]
        result = dict(size=10000, candidate=candidate, preparationWallMs=100, preparation=dict(validationMs=90, consumerColumnBytes=0, consumerColumnReusedBytes=0),
                      preparedDisposalMs=0, fixtureGenerationMs=1, references=references, cells=cells, allocations=[], sink=0,
                      workloadIdentity=dict(fixtureSha256="fixture", requestsSha256="requests"))
        write(directory / "result.json", dict(spec=item["spec"], specSha256=spec_digest, before=dict(at="2026-11-12T00:00:00Z"), after={},
               runtime=dict(identity=dict(engine="node", version="v24.19.0", executableSha256="synthetic-executable", pid=100+replica,
                                         importMs=1, moduleMs=0), result=result)))
        write(directory / "command.json", dict(status=0, signal=None, protocolHash=digest, item=item,
                 startedAt=f"2026-11-12T00:00:0{replica*2}Z", endedAt=f"2026-11-12T00:00:0{replica*2+1}Z", elapsedMs=1000))
        (directory / "stdout.txt").write_text("synthetic fixture, not runtime evidence\n")
        (directory / "stderr.txt").write_text("")
        refresh(directory, item, digest)
    write(final / "accepted-1.json", dict(protocolHash=digest, completed=[i["id"] for i in schedule], count=3, label="SO09 final matrix", finalMatrixComplete=True))
    return dict(protocol=str(protocol_path), finalDirectory=str(final), syntheticFixture=True)


def refresh(directory, item=None, digest=None):
    path = directory / "completed.json"
    if path.exists():
        old = json.loads(path.read_bytes())
        item, digest = old["item"], old["protocolHash"]
    write(path, dict(protocolHash=digest, item=item, files=[dict(path=name, sha256=hashlib.sha256((directory/name).read_bytes()).hexdigest())
                  for name in ["spec.json", "result.json", "command.json", "stdout.txt", "stderr.txt"]]))


def add_memory_and_gather(manifest):
    """Extend a synthetic matrix with literal 10-feature/2-pair accounting."""
    protocol_path, final = Path(manifest["protocol"]), Path(manifest["finalDirectory"])
    protocol = json.loads(protocol_path.read_bytes())
    candidate = copy.deepcopy(protocol["candidates"][0])
    candidate.update(id="compact-columns", representation="compact", reuse=True)
    candidate["options"]["numericSource"] = "columns"
    protocol["candidates"].append(candidate)
    base = dict(label="synthetic", engine="node", backend="typescript", size=10000, candidate=candidate, coordinateBatchCapacity=64)
    memory = dict(id="memory-0", spec=dict(**base, mode="memory", order="prepared-first", several=4))
    gather = dict(id="gather-0", spec=dict(**base, mode="gather", replica=0, sampling=protocol["sampling"]))
    protocol["schedule"].extend([memory, gather])
    digest = write(protocol_path, protocol)
    Path(str(protocol_path)+".sha256").write_text(digest+"\n")
    identity = json.loads((final/"identity.json").read_bytes())
    identity["protocolHash"] = digest
    write(final/"identity.json", identity)
    for item in protocol["schedule"][:3]:
        directory = final/item["id"]
        command = json.loads((directory/"command.json").read_bytes())
        command["protocolHash"] = digest
        write(directory/"command.json", command)
        completion = json.loads((directory/"completed.json").read_bytes())
        completion["protocolHash"] = digest
        write(directory/"completed.json", completion)
        refresh(directory)
    stages = ["zero-results", "one-before-consumer", "one-after-consumer-one-output", "several-after-consumer-one-output",
              "prepared-disposed-results-live", "selections-disposed-row-results-still-live", "all-handles-released-output-live", "all-references-released"]
    points = []
    for index, (stage, live) in enumerate(zip(stages, [0, 1, 1, 4, 4, 0, 0, 0])):
        prepared = index < 4
        output_live = index in range(2, 7)
        pinned = prepared or live > 0
        points.append(dict(stage=stage, inputLive=False, oracleLive=False, preparedLive=prepared, resultReferences=[0,1,1,4,4,4,0,0][index],
                           liveSelectionsOrResults=live, outputLive=output_live, receiptLive=output_live, countSummaryLive=index in range(1,7),
                           canonicalSnapshotPinned=pinned, canonicalRowsRetained=12 if pinned else None, retainedCanonicalSelectedReferences=0,
                           consumerColumnBytes=176 if pinned else 0, consumerColumnReusedBytes=0, kernelBytes=100 if prepared else None,
                           ordinalPayloadBytes=live*24, mapEntries=live*2 if output_live else 0, mapKeyKind="numeric ordinal",
                           outputCapacityBytes=96 if output_live else 0, scratchCapacityBytes=2560 if output_live else 0,
                            memory=dict(heapUsed=1000, rss=2000, external=500, arrayBuffers=100),
                            livenessReadback=[0,1,5,8,8,8,4,0][index]))
    memory_result = dict(candidate=candidate, order="prepared-first", size=10000, several=4, checksum=103,
                         preparation=dict(consumerColumnBytes=176, consumerColumnReusedBytes=0), featureCount=10, pairCount=2,
                         points=points, rawWrittenBytes=40, geometryWrittenBytes=96, policy="synthetic")
    gather_cells = []
    for source in ["rows", "columns"]:
        for access in ["sequential", "indexed"]:
            gather_cells.append(dict(source=source, access=access, individual=[dict(elapsedMs=i+1, sum=10) for i in range(8)],
                                batches=[dict(operations=8, elapsedMs=16, perOperationMs=2, sum=80), dict(operations=8, elapsedMs=32, perOperationMs=4, sum=80)],
                                stats=dict(n=8, min=1, median=4.5, p95=8, max=8)))
    gather_result = dict(candidate=candidate, size=10000, cells=gather_cells, expectedSum=10, features=2, pairs=1, diagnosticColumnBuildMs=1,
                         diagnosticColumnBytes=80, diagnosticAddressBytes=12, outputBytes=40, policy="synthetic secondary local copies")
    for offset, (item, result) in enumerate([(memory,memory_result),(gather,gather_result)]):
        directory = final/item["id"]
        directory.mkdir()
        sd = write(directory/"spec.json", item["spec"])
        write(directory/"result.json", dict(spec=item["spec"], specSha256=sd, before={}, after={},
              runtime=dict(identity=dict(engine="node", version="v24.19.0", executableSha256="synthetic-executable", pid=200+offset), result=result)))
        write(directory/"command.json", dict(status=0, signal=None, protocolHash=digest, item=item,
                     startedAt=f"2026-11-12T00:00:{10+offset*2}Z", endedAt=f"2026-11-12T00:00:{11+offset*2}Z", elapsedMs=1000))
        (directory/"stdout.txt").write_text("synthetic\n")
        (directory/"stderr.txt").write_text("")
        refresh(directory,item,digest)
    write(final/"accepted-1.json", dict(protocolHash=digest, completed=[i["id"] for i in protocol["schedule"]], count=5, label="SO09 final matrix", finalMatrixComplete=True))
    return manifest


def add_candidate(manifest, candidate_id, *, backend="typescript", elapsed=8, preparation=100, columns=0):
    """Add three synthetic candidate trials with constant, literal call times."""
    protocol_path,final=Path(manifest["protocol"]),Path(manifest["finalDirectory"])
    protocol=json.loads(protocol_path.read_bytes())
    candidate=copy.deepcopy(protocol["candidates"][0])
    candidate["id"]=candidate_id
    if candidate_id.startswith("compact"):
        candidate.update(representation="compact",reuse=True)
    if columns:
        candidate["options"]["numericSource"]="columns"
    if candidate not in protocol["candidates"]:
        protocol["candidates"].append(candidate)
    if backend not in protocol["backends"]:
        protocol["backends"].append(backend)
    offset=len(protocol["schedule"])
    for replica in range(3):
        name=f"added-{offset+replica}"
        original=final/f"trial-{replica}"
        directory=final/name
        directory.mkdir()
        spec=copy.deepcopy(json.loads((original/"spec.json").read_bytes()))
        spec.update(candidate=candidate,backend=backend)
        item=dict(id=name,spec=spec)
        protocol["schedule"].append(item)
        sd=write(directory/"spec.json",spec)
        raw=json.loads((original/"result.json").read_bytes())
        raw.update(spec=spec,specSha256=sd)
        raw["runtime"]["identity"]["pid"]=1000+offset+replica
        result=raw["runtime"]["result"]
        result.update(candidate=candidate,preparationWallMs=preparation)
        result["preparation"].update(consumerColumnBytes=columns,consumerColumnsMs=1,numericSource="columns" if columns else "rows")
        for cell in result["cells"]:
            for sample in cell["individual"]:
                sample["queryPlusConsumerMs"]=elapsed
            cell["individualStats"]=dict(n=8,min=elapsed,median=elapsed,p95=elapsed,max=elapsed)
        write(directory/"result.json",raw)
        command=json.loads((original/"command.json").read_bytes())
        command.update(item=item,startedAt=f"2026-11-12T00:{offset+replica:02}:00Z",endedAt=f"2026-11-12T00:{offset+replica:02}:01Z")
        write(directory/"command.json",command)
        (directory/"stdout.txt").write_text("synthetic candidate, not measured\n")
        (directory/"stderr.txt").write_text("")
        refresh(directory,item,"pending")
    digest=write(protocol_path,protocol)
    Path(str(protocol_path)+".sha256").write_text(digest+"\n")
    identity=json.loads((final/"identity.json").read_bytes());identity["protocolHash"]=digest
    write(final/"identity.json",identity)
    for item in protocol["schedule"]:
        directory=final/item["id"]
        command=json.loads((directory/"command.json").read_bytes());command["protocolHash"]=digest
        write(directory/"command.json",command)
        completion=json.loads((directory/"completed.json").read_bytes());completion["protocolHash"]=digest
        write(directory/"completed.json",completion)
        refresh(directory)
    write(final/"accepted-1.json",dict(protocolHash=digest,completed=[i["id"] for i in protocol["schedule"]],count=len(protocol["schedule"]),label="SO09 final matrix",finalMatrixComplete=True))
    return manifest
