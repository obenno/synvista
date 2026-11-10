"""Read-only source-token audit against captured R tables (not an R reconstruction)."""

import json


def columns(table):
    return [dict(zip(table, values)) for values in zip(*table.values())]


def source_rows(path):
    group = 0
    result = []
    for row, line in enumerate(path.read_text().splitlines(), 1):
        if line.startswith("#"):
            group += 1
        elif line.strip():
            query, subject, score = line.split()
            result.append({"query": query, "subject": subject, "rawScore": score,
                           "row": row, "group": group})
    return result


def reconcile(checkout, output):
    seed = source_rows(checkout / "test_data/Athaliana167.Alyrata384.anchors")
    lifted = source_rows(checkout / "test_data/Athaliana167.Alyrata384.lifted.anchors")
    pair = lambda row: (row["query"], row["subject"])
    seeds = {pair(row): row for row in seed}
    lifts = {pair(row): row for row in lifted}
    app = json.loads((output / "app/results.json").read_text())
    captured = json.loads((output / "app/r-results.json").read_text())[0]
    query = {row["gene"]: row for row in columns(captured["queryBed"])}
    subject = {row["gene"]: row for row in columns(captured["subjectBed"])}
    joined = columns(captured["seedJoined"])
    groups = {}
    for row in joined:
        groups.setdefault(row["blockID"], []).append(row)
    # This is an audit of the R-produced joined table, NOT a replacement source
    # of macro spans, orientation, filter results or micro outputs.
    joined_bounds = {group: {
        "queryStart": min(row["queryStart"] for row in rows),
        "queryEnd": max(row["queryEnd"] for row in rows),
        "subjectStart": min(row["subjectStart"] for row in rows),
        "subjectEnd": max(row["subjectEnd"] for row in rows),
    } for group, rows in groups.items()}
    seed_groups = {}
    for row in seed:
        seed_groups.setdefault(pair(row), set()).add(row["group"])
    lift_groups = {}
    for row in lifted:
        lift_groups.setdefault(row["group"], []).append(row)
    verified = {}
    mapping_witnesses = []
    for group, rows in lift_groups.items():
        shared = [row for row in rows if pair(row) in seed_groups]
        candidates = set().union(*(seed_groups[pair(row)] for row in shared))
        if len(candidates) == 1 and all(len(seed_groups[pair(row)]) == 1 for row in shared):
            verified[group] = next(iter(candidates))
            mapping_witnesses.append({"liftedGroup": group, "seedGroup": verified[group],
                                      "sharedPairCount": len(shared)})
    outside = []
    for row in lifted:
        if row["group"] not in verified:
            continue
        bounds = joined_bounds[verified[row["group"]]]
        q, s = query[row["query"]], subject[row["subject"]]
        q_out = q["start"] < bounds["queryStart"] or q["end"] > bounds["queryEnd"]
        s_out = s["start"] < bounds["subjectStart"] or s["end"] > bounds["subjectEnd"]
        if q_out or s_out:
            outside.append({**row, "seedGroup": verified[row["group"]], "boundsFromCapturedSeedJoin": bounds,
                            "queryFeature": q, "subjectFeature": s,
                            "queryNotContained": q_out, "subjectNotContained": s_out})
    regional = []
    for click in app["clicks"]:
        anchors = click["result"]["microAnchors"]
        pairs = [(q, s) for q, s in zip(anchors["q_Gene"], anchors["s_Gene"]) if q is not None and s is not None]
        cross23 = [lifts[key] for key in pairs if key in lifts and lifts[key]["group"] == 23]
        regional.append({"label": click["label"], "blockID": click["blockID"],
                         "oneBestSubject": click["oneBestSubject"], "joinedRows": len(anchors["q_Gene"]),
                         "pairedRows": len(pairs), "liftedGroup23Rows": cross23,
                         "knownCrossGroupPairPresent": ("PAC:19652873", "AL2G13290.t1.v2.1") in pairs,
                         "outsideRecruitedPairPresent": ("PAC:19656964", "AL1G11570.t1.v2.1") in pairs})
    differences = [{"seed": seeds[key], "lifted": lifts[key]} for key in seeds.keys() & lifts.keys()
                   if seeds[key]["rawScore"] != lifts[key]["rawScore"]]
    # Report ordering follows source rows, never used as biological normalization.
    differences.sort(key=lambda item: item["seed"]["row"])
    return {
        "evidenceBoundary": "Source-token reconciliation with actual captured R joined/state/message tables; not conversion or inferred R output",
        "counts": {"seedRows": len(seed), "liftedRows": len(lifted),
                   "distinctPairs": len(seeds.keys() | lifts.keys()),
                   "sharedPairs": len(seeds.keys() & lifts.keys()), "differingRawScorePairs": len(differences),
                   "seedOnlyPairs": len(seeds.keys() - lifts.keys()),
                   "recruitedLTokens": sum(row["rawScore"].endswith("L") for row in lifted),
                   "capturedRSeedJoinedRows": len(joined), "capturedRSeedGroups": len(groups),
                   "verifiedLiftedGroups": len(verified), "outsideLiftedRows": len(outside),
                   "outsideGroups": len({row["group"] for row in outside}),
                   "actualMacroRibbons": len(app["macro"]["ribbon"]["blockID"])},
        "actualScoreType": captured["scoreType"],
        "sourceGroupVerification": mapping_witnesses,
        "differingScores": differences,
        "seedOnly": [row for row in seed if pair(row) not in lifts],
        "outsideMembers": outside,
        "regional": regional,
        "metadata": {"jcviVersion": None, "assemblyAccessions": None, "datasetRedistributionLicense": None},
    }
