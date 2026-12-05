"""Fixture-specific S2 text conversion. Standard library; no file or network I/O.

Public seam: convert_fixture(artifacts, options) -> result. This emits S1 rows;
it is not a replacement structural authority or a general MCscan importer.
"""

from collections import Counter, defaultdict
from copy import deepcopy
import hashlib
import json
import math
import re
import statistics

VERSION = "co-a-biological-1"
MAX_SAFE = 2**53 - 1


def encoded(value):
    """Deterministic ASCII JSON bytes, NOT the S1 content fingerprint encoder."""
    return json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")


def sha256(data):
    return hashlib.sha256(data).hexdigest()


class ConversionError(ValueError):
    def __init__(self, code, path, message):
        self.diagnostic = {"code": code, "severity": "error", "path": path, "message": message}
        super().__init__(message)


def fail(code, path, message):
    raise ConversionError(code, path, message)


class _Identities:
    def __init__(self):
        self.seen = {}

    def make(self, kind, *parts):
        key = encoded([VERSION, kind, *parts])
        result = kind + ":" + sha256(key)
        if result in self.seen and self.seen[result] != key:
            fail("id-collision", [kind], "Distinct identity tuples produced the same SHA-256 ID")
        self.seen[result] = key
        return result


def _text_lines(artifact):
    # Only LF/CRLF separate physical records; Unicode line separators are data.
    for number, line in enumerate(artifact["text"].split("\n"), 1):
        if line.endswith("\r"):
            line = line[:-1]
        if line:
            yield number, line


def _nonempty(value, path):
    if not isinstance(value, str) or not value:
        fail("invalid-options", path, "Expected nonempty string")
    return value


def _json_options(value, path, ancestors=None):
    ancestors = set() if ancestors is None else ancestors
    if value is None or type(value) in (bool, str):
        return
    if type(value) is int and abs(value) <= MAX_SAFE:
        return
    if type(value) is float and math.isfinite(value):
        return
    if type(value) not in (list, dict) or id(value) in ancestors:
        fail("invalid-options", path, "Options require acyclic JSON values (integer metadata must be JS safe)")
    ancestors.add(id(value))
    for key, child in (enumerate(value) if type(value) is list else value.items()):
        if type(value) is dict and type(key) is not str:
            fail("invalid-options", path, "JSON object keys must be strings")
        _json_options(child, [*path, key], ancestors)
    ancestors.remove(id(value))


def _bed(artifact, role):
    features, records, sequences, seen = [], [], [], set()
    for row, line in _text_lines(artifact):
        fields = line.split("\t")
        path = [artifact["id"], row]
        if len(fields) != 6 or any(not f for f in fields):
            fail("invalid-bed", path, "Fixture BED requires exactly six nonempty tab-separated columns")
        seq, start, end, fid, score, strand = fields
        if not re.fullmatch(r"[0-9]+", start) or not re.fullmatch(r"[0-9]+", end):
            fail("invalid-interval", path, "BED bounds must be nonnegative safe integers")
        start, end = int(start), int(end)
        if not 0 <= start < end <= MAX_SAFE:
            fail("invalid-interval", path, "BED must have a positive safe-integer half-open span")
        if fid in seen:
            fail("duplicate-id", path, "Duplicate feature ID within the annotation set: " + fid)
        if strand not in ("+", "-", ".", "?"):
            fail("invalid-strand", path, "Supported literal strands: +, -, ., ?")
        seen.add(fid)
        if seq not in sequences:
            sequences.append(seq)
        features.append({"annotationSetId": role["annotationSetId"], "id": fid,
                         "sequence": {"assemblyId": role["assemblyId"], "sequenceId": seq},
                         "start": start, "end": end, "kind": role["featureKind"],
                         "strand": {"+": "forward", "-": "reverse", ".": "unknown", "?": "unknown"}[strand]})
        records.append({"sourceId": artifact["id"], "sourceRecord": str(row),
                        "feature": {"annotationSetId": role["annotationSetId"], "featureId": fid},
                        "rawScore": score, "rawStrand": strand})
    order = role["sequenceIds"]
    if order is not None:
        if not isinstance(order, list) or len(order) != len(set(order)) or set(order) != set(sequences):
            fail("invalid-options", [artifact["id"], "sequenceIds"], "Explicit sequence order must list each observed sequence once")
        sequences = list(order)
    return features, records, sequences


def _warning(report, code, path, message):
    report["diagnostics"].append({"code": code, "severity": "warning", "path": path, "message": message})


def _sequence_pair(pair, feature_maps):
    return tuple((feature_maps[side][pair[side]["featureId"]]["sequence"]["assemblyId"],
                  feature_maps[side][pair[side]["featureId"]]["sequence"]["sequenceId"])
                 for side in ("query", "subject"))


def _relation(feature, region):
    if region["start"] <= feature["start"] and feature["end"] <= region["end"]:
        return "contained"
    if max(region["start"], feature["start"]) < min(region["end"], feature["end"]):
        return "overlapping"
    return "outside"


def _inventory(data, report, source_by_id, feature_maps):
    blocks = {b["id"]: b for b in data["blocks"]}
    pairs = {p["id"]: p for p in data["anchorPairs"]}
    observations = {o["id"]: o for o in data["observations"]}
    outside_rows, outside_groups = set(), set()
    for member in data["memberships"]:
        block, pair = blocks[member["blockId"]], pairs[member["pairId"]]
        relations = {side: _relation(feature_maps[side][pair[side]["featureId"]], block[side]) for side in ("query", "subject")}
        report["endpointRelations"].append({"blockId": block["id"], "pairId": pair["id"], **relations})
        if any(v != "contained" for v in relations.values()):
            for oid in member["observationIds"]:
                o = observations[oid]
                if source_by_id[o["sourceId"]]["kind"] == "lifted":
                    outside_rows.add(oid)
                    outside_groups.add((o["sourceId"], o["sourceGroup"]["groupId"]))
    scores = {"seed": defaultdict(set), "lifted": defaultdict(set)}
    source_counts = defaultdict(int)
    for o in data["observations"]:
        kind = source_by_id[o["sourceId"]]["kind"]
        scores[kind][o["pairId"]].add(o["scores"][0]["raw"])
        source_counts[kind] += 1
    shared = scores["seed"].keys() & scores["lifted"].keys()
    report["counts"] = {
        **{name: len(rows) for name, rows in data.items() if isinstance(rows, list)},
        "seedRows": source_counts["seed"], "liftedRows": source_counts["lifted"],
        "distinctPairs": len(pairs), "sharedPairs": len(shared),
        "differingRawScorePairs": sum(scores["seed"][p] != scores["lifted"][p] for p in shared),
        "seedOnlyPairs": len(scores["seed"].keys() - scores["lifted"].keys()),
        "recruitedLTokens": sum("L" in o["tags"] for o in data["observations"] if source_by_id[o["sourceId"]]["kind"] == "lifted"),
        "outsideLiftedRows": len(outside_rows), "outsideGroups": len(outside_groups),
        "unassignedObservations": len(report["unassignedObservationIds"]),
    }
    def quantiles(values):
        values = sorted(values)
        if not values:
            return {"min": None, "median": None, "p95NearestRank": None, "max": None}
        return {"min": values[0], "median": statistics.median(values),
                "p95NearestRank": values[math.ceil(len(values) * .95) - 1], "max": values[-1]}
    fanout = Counter(o["pairId"] for o in data["observations"])
    block_members = Counter(m["blockId"] for m in data["memberships"])
    report["distributions"] = {
        "orientation": dict(Counter(b["orientation"] for b in data["blocks"])),
        "membershipCoverage": dict(Counter(b["membershipCoverage"] for b in data["blocks"])),
        "featuresPerRole": {side: len(fs) for side, fs in feature_maps.items()},
        "sequencesPerRole": {side: len(role["sequenceIds"]) for side, role in data["comparison"].items()},
        "observationsPerPair": quantiles(fanout[p] for p in pairs),
        "membershipsPerBlock": quantiles(block_members[b] for b in blocks),
        "observationsPerMembership": quantiles(len(m["observationIds"]) for m in data["memberships"]),
        "rawScoreTokenBytes": quantiles(len(s["raw"].encode("utf-8")) for o in data["observations"] for s in o["scores"]),
    }


def _evidence_account(data, report, options, source_by_id):
    account = options["evidenceAccount"]
    block_by_id = {b["id"]: b for b in data["blocks"]}
    available = {}
    missing_labels = set()

    def scope(entry):
        value = entry["blockIds"]
        if value == "all":
            return set(block_by_id)
        if not isinstance(value, list) or len(value) != len(set(value)) or any(v not in block_by_id for v in value):
            fail("invalid-evidence-account", ["evidenceAccount", "blockIds"], "Scope must be all or unique existing unfiltered block IDs")
        return set(value)

    for entry in account["available"]:
        sid = entry["sourceId"]
        if sid in available or sid not in source_by_id or source_by_id[sid]["kind"] not in ("seed", "lifted"):
            fail("invalid-evidence-account", ["evidenceAccount", sid], "Available evidence sources must be unique anchor artifact IDs")
        available[sid] = scope(entry)
    if set(available) != {sid for sid, a in source_by_id.items() if a["kind"] in ("seed", "lifted")}:
        fail("invalid-evidence-account", ["evidenceAccount"], "Designate every supplied seed/lifted artifact")
    for m in data["sourceMappings"]:
        if not set(m["blockIds"]) <= available[m["sourceGroup"]["sourceId"]]:
            fail("invalid-evidence-account", ["evidenceAccount", m["sourceGroup"]["sourceId"]], "Observed support contradicts the declared applicable scope")
    for entry in account["missing"]:
        label = _nonempty(entry["label"], ["evidenceAccount", "missing", "label"])
        if label in missing_labels:
            fail("invalid-evidence-account", ["evidenceAccount", label], "Duplicate missing evidence label")
        missing_labels.add(label)
        affected = scope(entry)
        for bid in affected:
            block_by_id[bid]["membershipCoverage"] = "partial"
        _warning(report, "missing-evidence", ["evidenceAccount", label], "Missing designated source; applicable blocks marked partial")
    report["evidenceAccount"] = deepcopy(account)


def _filter_blocks(data, report, options):
    minimum = options.get("minimumContainedFeaturesPerSide", 0)
    if type(minimum) is not int or not 0 <= minimum <= MAX_SAFE:
        fail("invalid-options", ["minimumContainedFeaturesPerSide"], "Expected nonnegative safe integer")
    retained = set()
    for b in data["blocks"]:
        counts = {m["name"]: m["value"] for m in b["metrics"]}
        if min(counts["queryContainedFeatures"], counts["subjectContainedFeatures"]) >= minimum:
            retained.add(b["id"])
        else:
            report["filteredBlocks"].append({"blockId": b["id"], "reason": "minimumContainedFeaturesPerSide",
                                             "threshold": minimum, "counts": counts})
    report["unfilteredBlockCount"] = len(data["blocks"])
    report["unfilteredMappings"] = deepcopy(data["sourceMappings"])
    data["blocks"] = [b for b in data["blocks"] if b["id"] in retained]
    data["memberships"] = [m for m in data["memberships"] if m["blockId"] in retained]
    for m in data["sourceMappings"]:
        m["blockIds"] = [bid for bid in m["blockIds"] if bid in retained]
    data["sourceMappings"] = [m for m in data["sourceMappings"] if m["blockIds"]]


def _derive_blocks(data, report, group_rows, source_by_id, feature_maps, ids):
    pairs = {p["id"]: p for p in data["anchorPairs"]}
    groups = {(g["sourceId"], g["id"]): g for g in data["sourceGroups"]}
    seeds = [key for key in group_rows if source_by_id[key[0]]["kind"] == "seed"]
    if sum(a["kind"] == "seed" for a in source_by_id.values()) != 1:
        fail("invalid-options", ["artifacts"], "Exactly one seed artifact is required")
    by_sequence = {}
    bed_sources = {a["role"]: sid for sid, a in source_by_id.items() if a["kind"] == "bed"}
    for side in ("query", "subject"):
        by_sequence[side] = defaultdict(list)
        for f in feature_maps[side].values():
            by_sequence[side][(f["sequence"]["assemblyId"], f["sequence"]["sequenceId"])].append(f)
        for features in by_sequence[side].values():
            features.sort(key=lambda f: (f["start"], f["end"], f["id"].encode("utf-16-be", "surrogatepass")))
    seed_partitions, pair_seed_groups, memberships = {}, defaultdict(set), {}

    def support(block, observation):
        key = (block["id"], observation["pairId"])
        if key not in memberships:
            memberships[key] = {"blockId": key[0], "pairId": key[1], "observationIds": []}
        memberships[key]["observationIds"].append(observation["id"])

    for key in seeds:
        group = groups[key]
        partitions = {}
        for obs in group_rows[key]:
            pid = obs["pairId"]
            pair_seed_groups[pid].add(key)
            seq_pair = _sequence_pair(pairs[pid], feature_maps)
            partitions.setdefault(seq_pair, {})[pid] = pairs[pid]
        if len(partitions) > 1:
            _warning(report, "split-seed-group", list(key), "Seed group partitioned by qualified query/subject sequence pair")
        seed_partitions[key] = {}
        for seq_pair, distinct in partitions.items():
            block = {"id": ids.make("block", list(key), seq_pair), "orientation": "unknown", "membershipCoverage": "complete",
                     "sourceIds": [key[0], bed_sources["query"], bed_sources["subject"]], "metrics": []}
            ranks = {}
            for i, side in enumerate(("query", "subject")):
                endpoints = [feature_maps[side][p[side]["featureId"]] for p in distinct.values()]
                start, end = min(f["start"] for f in endpoints), max(f["end"] for f in endpoints)
                block[side] = {"sequence": dict(endpoints[0]["sequence"]), "start": start, "end": end}
                contained = [f for f in by_sequence[side][seq_pair[i]] if start <= f["start"] and f["end"] <= end]
                ranks[side] = {f["id"]: rank for rank, f in enumerate(contained)}
                metric_sources = (
                    [key[0], bed_sources["query"], bed_sources["subject"]]
                    if data["comparison"]["query"]["annotationSetId"]
                    == data["comparison"]["subject"]["annotationSetId"]
                    else [key[0], bed_sources[side]]
                )
                block["metrics"].append({"name": side + "ContainedFeatures", "value": len(contained),
                                         "description": "Count of fully contained BED features in the seed-derived half-open span", "sourceIds": metric_sources})
            x = [ranks["query"][p["query"]["featureId"]] for p in distinct.values()]
            y = [ranks["subject"][p["subject"]["featureId"]] for p in distinct.values()]
            # Exact integer equivalent of n * centered rank covariance: no float cancellation.
            n = len(x)
            covariance = n * sum(a * b for a, b in zip(x, y)) - sum(x) * sum(y)
            variance = n * sum(a * a for a in x) - sum(x) ** 2
            if n >= 2 and variance > 0 and covariance != 0:
                block["orientation"] = "forward" if covariance > 0 else "reverse"
            else:
                _warning(report, "unknown-orientation", [block["id"]], "Fewer than two informative pairs, zero query variance, or zero rank covariance")
            block["metrics"].append({"name": "legacyGeometricSpanCount", "value": math.isqrt(len(ranks["query"]) * len(ranks["subject"])),
                                     "description": "floor(sqrt(queryContainedFeatures * subjectContainedFeatures)); derived span count, not alignment score", "sourceIds": list(block["sourceIds"])})
            data["blocks"].append(block)
            seed_partitions[key][seq_pair] = block
            report["partitions"].append({"seedGroup": {"sourceId": key[0], "groupId": key[1]}, "seedOrdinal": group["ordinal"],
                                         "blockId": block["id"], "sequencePair": seq_pair, "distinctSeedPairs": n})
        if partitions:
            block_ids = [b["id"] for b in seed_partitions[key].values()]
            data["sourceMappings"].append({"id": ids.make("mapping", list(key), "seed"),
                "sourceGroup": {"sourceId": key[0], "groupId": key[1]}, "blockIds": block_ids,
                "basis": {"kind": "explicit", "observationIds": [o["id"] for o in group_rows[key]],
                          "description": VERSION + ": direct seed group partition by qualified sequence pair; min(start)/max(end)"}})
            for obs in group_rows[key]:
                support(seed_partitions[key][_sequence_pair(pairs[obs["pairId"]], feature_maps)], obs)

    for key, rows in group_rows.items():
        if source_by_id[key[0]]["kind"] != "lifted" or not rows:
            continue
        shared = {o["pairId"] for o in rows if o["pairId"] in pair_seed_groups}
        candidates = set().union(*(pair_seed_groups[p] for p in shared)) if shared else set()
        verified = len(candidates) == 1 and all(len(pair_seed_groups[p]) == 1 for p in shared)
        if not verified:
            _warning(report, "ambiguous-lifted-group", list(key), "Zero, conflicting, or nonexclusive shared-pair evidence; no automatic membership")
            report["unassignedObservationIds"].extend(o["id"] for o in rows)
            compatible = {_sequence_pair(pairs[o["pairId"]], feature_maps) for o in rows}
            for partitions in seed_partitions.values():
                for seq_pair, block in partitions.items():
                    if seq_pair in compatible:
                        block["membershipCoverage"] = "partial"
            report["groupMappings"].append({"sourceGroup": list(key), "sourceOrdinal": groups[key]["ordinal"], "status": "unassigned", "seedOrdinal": None})
            continue
        seed = next(iter(candidates))
        targets = []
        for obs in rows:
            block = seed_partitions[seed].get(_sequence_pair(pairs[obs["pairId"]], feature_maps))
            if block is None:
                report["unassignedObservationIds"].append(obs["id"])
                _warning(report, "unassigned-partition", [obs["id"]], "Verified group has no seed partition for this sequence pair")
                seq_pair = _sequence_pair(pairs[obs["pairId"]], feature_maps)
                for partitions in seed_partitions.values():
                    if seq_pair in partitions:
                        partitions[seq_pair]["membershipCoverage"] = "partial"
                continue
            if block["id"] not in targets:
                targets.append(block["id"])
            if key[0] not in block["sourceIds"]:
                block["sourceIds"].append(key[0])
            support(block, obs)
        # Target order is seed partition order, independent of lifted source row order.
        targets = [b["id"] for b in seed_partitions[seed].values() if b["id"] in targets]
        if targets:
            citations = [o["id"] for o in group_rows[seed] if o["pairId"] in shared]
            citations.extend(o["id"] for o in rows if o["pairId"] in shared)
            data["sourceMappings"].append({"id": ids.make("mapping", list(key), "shared-pairs"),
                "sourceGroup": {"sourceId": key[0], "groupId": key[1]}, "blockIds": targets,
                "basis": {"kind": "shared-pairs", "observationIds": citations,
                          "description": VERSION + ": exactly one seed group; every shared pair exclusive to it; assign by matching respective sequences"}})
        report["groupMappings"].append({"sourceGroup": list(key), "sourceOrdinal": groups[key]["ordinal"],
                                       "status": "verified", "seedGroup": list(seed), "seedOrdinal": groups[seed]["ordinal"], "sharedPairs": len(shared)})
    data["memberships"] = list(memberships.values())


def _convert(artifacts, options):
    if type(options) is not dict or type(artifacts) is not list:
        fail("invalid-options", [], "Expected an artifact list and options object")
    if any(type(a) is not dict or type(a.get("text")) is not str for a in artifacts):
        fail("invalid-options", ["artifacts"], "Each artifact must be an object with literal UTF-8 text")
    _json_options(options, ["options"])
    options = deepcopy(options)
    options.setdefault("minimumContainedFeaturesPerSide", 0)
    options.setdefault("scoreInterpretation", "raw-only")
    if options["scoreInterpretation"] != "raw-only":
        fail("invalid-options", ["scoreInterpretation"], "This fixture converter accepts raw-only scores; no known numeric semantics supplied")
    allowed = {"datasetId", "roles", "minimumContainedFeaturesPerSide", "scoreInterpretation", "evidenceAccount", "provenance"}
    if set(options) - allowed:
        fail("invalid-options", ["options"], "Unknown conversion option")
    if type(options["roles"]) is not dict or set(options["roles"]) != {"query", "subject"}:
        fail("invalid-options", ["roles"], "Exactly query and subject roles are required")
    for side, role in options["roles"].items():
        if type(role) is not dict or set(role) != {"assemblyId", "annotationSetId", "featureKind", "sequenceIds"}:
            fail("invalid-options", ["roles", side], "Exactly assemblyId, annotationSetId, featureKind, sequenceIds are supported; lengths remain unknown")
    _nonempty(options["datasetId"], ["datasetId"])
    ids = _Identities()
    sources = []
    source_by_id = {}
    for a in artifacts:
        _nonempty(a["id"], ["artifacts", "id"])
        if a["id"] in source_by_id:
            fail("duplicate-id", [a["id"]], "Duplicate artifact ID")
        if sha256(a["text"].encode("utf-8")) != a["sha256"]:
            fail("hash-mismatch", [a["id"]], "UTF-8 source bytes do not match supplied SHA-256")
        if a["kind"] not in ("bed", "seed", "lifted"):
            fail("invalid-options", [a["id"], "kind"], "Unsupported fixture artifact kind")
        if a["kind"] == "bed" and a["role"] not in ("query", "subject"):
            fail("invalid-options", [a["id"], "role"], "Every BED must supply query or subject")
        if not isinstance(a["label"], str) or (a["uri"] is not None and not isinstance(a["uri"], str)):
            fail("invalid-options", [a["id"]], "Source label/URI must be string or nullable URI")
        if type(a["producer"]) is not dict or set(a["producer"]) != {"name", "version"} or any(v is not None and not isinstance(v, str) for v in a["producer"].values()):
            fail("invalid-options", [a["id"], "producer"], "Producer name/version must be explicit nullable strings")
        source_by_id[a["id"]] = a
        sources.append({"id": a["id"], "kind": "file", "label": a["label"], "uri": a["uri"],
                        "sha256": a["sha256"], "producer": deepcopy(a["producer"])})
    data = {"schemaVersion": "0.1.0", "datasetId": options["datasetId"], "revision": "",
            "coordinateSystem": "zero-based-half-open", "comparison": {},
            **{k: [] for k in ("assemblies", "sequences", "annotationSets", "features", "anchorPairs", "observations",
                              "blocks", "memberships", "sourceGroups", "sourceMappings", "scoreDefinitions")},
            "sources": sources, "provenance": {"sourceIds": list(source_by_id), "transformations": [{
                "name": "S2 fixture conversion", "version": VERSION, "inputSourceIds": list(source_by_id),
                "options": options, "description": "Explicit BED half-open / seed-partition / uniquely shared-pair conversion; raw scores only."}]}}
    report = {"converterVersion": VERSION, "diagnostics": [], "featureRows": [], "partitions": [],
              "groupMappings": [], "unassignedObservationIds": [], "filteredBlocks": [], "endpointRelations": []}
    feature_maps = {}
    for name in ("query", "subject"):
        role = options["roles"][name]
        for field in ("assemblyId", "annotationSetId", "featureKind"):
            _nonempty(role[field], ["roles", name, field])
        beds = [a for a in artifacts if a["kind"] == "bed" and a["role"] == name]
        if len(beds) != 1:
            fail("invalid-options", [name], "Exactly one BED artifact per role is required")
        features, records, seqs = _bed(beds[0], role)
        data["assemblies"].append({"id": role["assemblyId"], "accession": None})
        data["annotationSets"].append({"id": role["annotationSetId"], "assemblyId": role["assemblyId"], "version": None})
        data["sequences"].extend({"assemblyId": role["assemblyId"], "id": seq, "length": None} for seq in seqs)
        data["features"].extend(features)
        report["featureRows"].extend(records)
        data["comparison"][name] = {"assemblyId": role["assemblyId"], "annotationSetId": role["annotationSetId"], "sequenceIds": seqs}
    # Two role BEDs may explicitly describe one shared namespace. Preserve raw row
    # provenance in report; equal canonical registry rows are stored only once.
    for collection, fields in (("assemblies", ("id",)), ("annotationSets", ("id",)),
                               ("sequences", ("assemblyId", "id")), ("features", ("annotationSetId", "id"))):
        registry = {}
        for row in data[collection]:
            key = tuple(row[f] for f in fields)
            if key in registry and registry[key] != row:
                fail("conflicting-scoped-record", [collection, *key], "Shared role namespace has conflicting records")
            registry[key] = row
        data[collection] = list(registry.values())
    feature_maps = {
        side: {
            f["id"]: f
            for f in data["features"]
            if f["annotationSetId"] == data["comparison"][side]["annotationSetId"]
        }
        for side in ("query", "subject")
    }
    for side in ("query", "subject"):
        role = data["comparison"][side]
        if any(f["sequence"]["sequenceId"] not in role["sequenceIds"] for f in data["features"] if f["annotationSetId"] == role["annotationSetId"]):
            fail("role-mismatch", ["comparison", side], "Role order must include all sequences in its annotation set")
    pairs, group_rows = {}, {}
    for a in artifacts:
        if a["kind"] == "bed":
            continue
        ordinal, group = 0, None
        for row, line in _text_lines(a):
            if line.startswith("##"):
                ordinal += 1
                group = {"sourceId": a["id"], "id": ids.make("group", a["id"], a["sha256"], ordinal), "rawHeader": line, "ordinal": ordinal}
                data["sourceGroups"].append(group)
                group_rows[(a["id"], group["id"])] = []
                continue
            fields = line.split("\t")
            if group is None or len(fields) != 3 or any(not f for f in fields):
                fail("invalid-anchor", [a["id"], row], "Anchors require a preceding ## separator and exactly three nonempty columns")
            q, s, raw = fields
            for name, fid in (("query", q), ("subject", s)):
                if fid not in feature_maps[name]:
                    fail("unresolved-reference", [a["id"], row, name], "Unknown feature: " + fid)
            key = (options["roles"]["query"]["annotationSetId"], q, options["roles"]["subject"]["annotationSetId"], s)
            if key not in pairs:
                pair = {"id": ids.make("pair", list(key)), "query": {"annotationSetId": key[0], "featureId": q},
                        "subject": {"annotationSetId": key[2], "featureId": s}}
                pairs[key] = pair
                data["anchorPairs"].append(pair)
            obs = {"id": ids.make("observation", a["id"], a["sha256"], row), "pairId": pairs[key]["id"], "sourceId": a["id"],
                   "sourceGroup": {"sourceId": a["id"], "groupId": group["id"]}, "sourceRecord": str(row),
                   "tags": ["L"] if raw.endswith("L") else [], "scores": [{"raw": raw, "definitionId": None, "numericValue": None}]}
            data["observations"].append(obs)
            group_rows[(a["id"], group["id"])].append(obs)
    _derive_blocks(data, report, group_rows, source_by_id, feature_maps, ids)
    _evidence_account(data, report, options, source_by_id)
    _filter_blocks(data, report, options)
    _inventory(data, report, source_by_id, feature_maps)
    data["revision"] = "conversion:" + sha256(encoded(data))
    return {"ok": True, "dataset": data, "report": report}


def convert_fixture(artifacts, options):
    """Convert exact UTF-8 fixture text; failures return diagnostics, never a dataset.

    The caller retains original artifacts on error. Both arguments are read-only.
    Metadata and evidence-account choices are explicit in options, never guessed.
    """
    try:
        return _convert(artifacts, options)
    except ConversionError as exc:
        return {"ok": False, "diagnostics": [exc.diagnostic]}
    except (KeyError, TypeError, UnicodeError, ValueError, RecursionError) as exc:
        return {"ok": False, "diagnostics": [{"code": "invalid-options", "severity": "error", "path": [], "message": str(exc)}]}
