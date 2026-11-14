"""Comparison to recorded R values; never executes or reconstructs an R capture."""

from collections import defaultdict

from converter import fail


def _rows(columns):
    lengths = {len(v) for v in columns.values()}
    if len(lengths) > 1:
        fail("reference-mismatch", ["columns"], "Captured column lengths differ")
    return [dict(zip(columns, values)) for values in zip(*columns.values())]


def _require(condition, path, message):
    if not condition:
        fail("reference-mismatch", path, message)


def compare_reference(result, captures, artifacts, minimum=30, reconciliation=None):
    """Read captured columns, verify source identity, and describe corrections."""
    d, report = result["dataset"], result["report"]
    first = next(c for c in captures if c["type"] == "plotMacroSynteny")
    source_kind = {a["id"]: a["kind"] for a in artifacts}
    groups = {(g["sourceId"], g["id"]): g for g in d["sourceGroups"]}
    pairs = {p["id"]: p for p in d["anchorPairs"]}
    features = {(f["annotationSetId"], f["id"]): f for f in d["features"]}
    blocks = {b["id"]: b for b in d["blocks"]}
    seed_rows = [o for o in d["observations"] if source_kind[o["sourceId"]] == "seed"]
    lifted = [o for o in d["observations"] if source_kind[o["sourceId"]] == "lifted"]
    joined = _rows(first["seedJoined"])
    _require(len(joined) == len(seed_rows), ["seedJoined"], "Captured seed join row count differs from the source observations")
    for i, (captured, observation) in enumerate(zip(joined, seed_rows)):
        pair = pairs[observation["pairId"]]
        group = groups[(observation["sourceId"], observation["sourceGroup"]["groupId"])]
        expected = {"blockID": group["ordinal"]}
        for side in ("query", "subject"):
            ref = pair[side]
            f = features[(ref["annotationSetId"], ref["featureId"])]
            expected.update({side + "Gene": f["id"], side + "Chr": f["sequence"]["sequenceId"],
                             side + "Start": f["start"], side + "End": f["end"]})
        _require(captured == expected, ["seedJoined", i], "Captured seed row differs from the exact source endpoints/group/coordinates")
    anchor_full = _rows(first["anchorFull"])
    _require(len(anchor_full) == len(lifted), ["anchorFull"], "Captured lifted row count differs")
    for i, (captured, observation) in enumerate(zip(anchor_full, lifted)):
        p = pairs[observation["pairId"]]
        _require((captured["q_Gene"], captured["s_Gene"]) == (p["query"]["featureId"], p["subject"]["featureId"]),
                 ["anchorFull", i], "Captured lifted endpoint order differs from source")
    comparison = {"evidenceBoundary": "Read-only recorded R values; source conversion, no R recapture",
                  "seedJoinedRowsChecked": len(joined), "liftedRowsChecked": len(lifted),
                  "rScoreType": first["scoreType"], "capturedNullScores": sum(r["score"] is None for r in anchor_full),
                  "canonicalNumericScores": sum(s["numericValue"] is not None for o in d["observations"] for s in o["scores"]),
                  "macro": [], "halfOpenWidths": [], "regional": [], "witnessChecks": []}
    partitions = defaultdict(list)
    for part in report["partitions"]:
        if part["blockId"] in blocks:
            partitions[part["seedOrdinal"]].append(blocks[part["blockId"]])
    macro_rows = _rows(first["payload"]["ribbon"])
    matched = []
    for row in macro_rows:
        candidates = [b for b in partitions[row["blockID"]]
                      if all(b[side]["sequence"]["sequenceId"] == row[side + "Chr"] for side in ("query", "subject"))]
        _require(len(candidates) == 1, ["macro", row["blockID"]], "Cannot uniquely map captured block through verified seed rows and sequences")
        b = candidates[0]
        matched.append(b["id"])
        for side in ("query", "subject"):
            _require((b[side]["start"], b[side]["end"]) == (row[side + "Start"], row[side + "End"]),
                     ["macro", row["blockID"], side], "Captured bounds differ from explicit seed-derived bounds")
        metrics = {m["name"]: m["value"] for m in b["metrics"]}
        _require((metrics["queryContainedFeatures"], metrics["subjectContainedFeatures"], metrics["legacyGeometricSpanCount"])
                 == (row["aspan"], row["bspan"], row["score"]), ["macro", row["blockID"]], "Captured span counts/metric differ")
        r_orientation = {"+": "forward", "-": "reverse"}.get(row["orientation"], "unknown")
        comparison["macro"].append({"capturedGroup": row["blockID"], "blockId": b["id"], "capturedOrientation": row["orientation"],
                                     "canonicalOrientation": b["orientation"], "orientationMatches": r_orientation == b["orientation"],
                                     "differenceRule": None if r_orientation == b["orientation"] else "S2 distinct-pair ranks ordered start/end/UTF-16 ID; zero covariance is unknown"})
    eligible = [b["id"] for b in d["blocks"] if all(m["value"] >= minimum for m in b["metrics"] if m["name"] in ("queryContainedFeatures", "subjectContainedFeatures"))]
    _require(matched == eligible, ["macro", "eligibility"], "Captured eligible block order differs under the explicit cutoff")
    comparison["capturedMacroRibbons"] = len(matched)
    comparison["explicitReferenceCutoff"] = minimum
    by_role_sequence = {}
    for side in ("query", "subject"):
        role = d["comparison"][side]
        by_role_sequence[side] = defaultdict(list)
        for f in d["features"]:
            if f["annotationSetId"] == role["annotationSetId"]:
                by_role_sequence[side][f["sequence"]["sequenceId"]].append(f)
        for row in _rows(first["payload"][side + "ChrInfo"]):
            fs = by_role_sequence[side][row["chr"]]
            start, end = min(f["start"] for f in fs), max(f["end"] for f in fs)
            _require((start, end) == (row["start"], row["end"]), [side, row["chr"]], "Captured extent differs from source BED")
            comparison["halfOpenWidths"].append({"role": side, "sequenceId": row["chr"], "start": start, "end": end,
                                                 "capturedLegacyWidth": row["chrLength"], "canonicalWidth": end - start,
                                                 "fullLength": None, "extentBasis": "data-extent"})
    memberships_by_block = defaultdict(set)
    for m in d["memberships"]:
        memberships_by_block[m["blockId"]].add(m["pairId"])
    for index, capture in enumerate(captures):
        if capture["type"] != "plotSelectedMicroSynteny":
            continue
        request = capture["selectedInput"]
        selected = {}
        for side in ("query", "subject"):
            prefix = "macro" + side.title()
            selected[side] = {f["id"] for f in by_role_sequence[side][request[prefix + "Chr"]]
                              if request[prefix + "Start"] <= f["start"] and f["end"] <= request[prefix + "End"]}
        region_pairs = [p for p in d["anchorPairs"] if all(p[side]["featureId"] in selected[side] for side in ("query", "subject"))]
        region_ids = {p["id"] for p in region_pairs}
        block_matches = [b for b in d["blocks"] if all((b[side]["sequence"]["sequenceId"], b[side]["start"], b[side]["end"])
                         == (request["macro" + side.title() + "Chr"], request["macro" + side.title() + "Start"], request["macro" + side.title() + "End"]) for side in ("query", "subject"))]
        legacy = _rows(capture["payload"]["microAnchors"])
        paired = [r for r in legacy if r["q_Gene"] is not None and r["s_Gene"] is not None]
        comparison["regional"].append({"captureIndex": index, "oneBestSubject": capture["oneBestSubject"],
            "capturedJoinedRows": len(legacy), "capturedPairedRows": len(paired), "canonicalPairs": len(region_pairs),
            "canonicalObservations": sum(o["pairId"] in region_ids for o in d["observations"]),
            "canonicalFeatures": {side: len(values) for side, values in selected.items()},
            "canonicalUnmatchedFeatures": {side: len(values - {p[side]["featureId"] for p in region_pairs}) for side, values in selected.items()},
            "matchedBlockIds": [b["id"] for b in block_matches],
            "regionalPairsNotDeclaredInMatchedBlocks": len(region_ids - set().union(*(memberships_by_block[b["id"]] for b in block_matches)))})
    if reconciliation is not None:
        for name, old in reconciliation["counts"].items():
            if name in report["counts"]:
                actual = report["counts"][name]
                comparison["witnessChecks"].append({"name": name, "capturedReconciliation": old, "converted": actual, "matches": old == actual})
                _require(old == actual, ["reconciliation", name], "Source conversion disagrees with historical witness; no automatic repair")
        old_mappings = [(m["liftedGroup"], m["seedGroup"], m["sharedPairCount"]) for m in reconciliation["sourceGroupVerification"]]
        new_mappings = [(m["sourceOrdinal"], m["seedOrdinal"], m["sharedPairs"]) for m in report["groupMappings"] if m["status"] == "verified"]
        _require(old_mappings == new_mappings, ["reconciliation", "sourceGroupVerification"], "Verified group correspondences differ")
    comparison["orientationDifferences"] = sum(not m["orientationMatches"] for m in comparison["macro"])
    report["referenceComparison"] = comparison
    report["corrections"] = [
        {"id": "half-open", "legacy": "Captured chromosome widths use inclusive arithmetic", "canonical": "Preserve BED coordinates; width=end-start", "evidence": "referenceComparison.halfOpenWidths"},
        {"id": "cutoff", "legacy": "Captured macro eligibility applies 30 contained features per side", "canonical": "Default zero; explicit reference comparison option", "evidence": "referenceComparison.macro; test_filter_is_explicit_and_preserves_ids_evidence_and_mapping_integrity"},
        {"id": "observations", "legacy": "R anchorFull uses lifted numeric scores, including null parsed L tokens", "canonical": "Every seed/lifted physical row preserved; raw score tokens and L suffix tags; no numeric definition", "evidence": "referenceComparison.rScoreType; counts"},
        {"id": "membership", "legacy": "Micro selection uses regions, not declared membership", "canonical": "Explicit verified membership; regional matches remain separate", "evidence": "referenceComparison.regional"},
        {"id": "all-matches", "legacy": "oneBestSubject can reduce rows; joins may produce null partners", "canonical": "All pairs and unmatched features, no fake partners or one-best reduction", "evidence": "referenceComparison.regional"},
        {"id": "outside", "legacy": "Lifted members can lie outside captured seed-derived spans", "canonical": "Bounds preserved; contained/overlapping/outside reported with boundary touch outside", "evidence": "endpointRelations; test_outside_touching_members_and_repeated_rows_are_preserved"},
        {"id": "orientation", "legacy": "Captured R lm slope comparison", "canonical": "Exact integer rank covariance over distinct seed pairs; degeneracy unknown", "evidence": "referenceComparison.macro; test_seed_partitions_and_shifted_lifted_groups_use_shared_pairs"},
        {"id": "strict-errors", "legacy": "Inner joins can silently omit unresolved anchors", "canonical": "Fail conversion, retain source bytes, emit no success dataset", "evidence": "test_invalid_inputs_fail_without_partial_dataset_or_mutation; synthetic-only failure assertions"},
        {"id": "shared-scale", "legacy": "Reference view geometry is separate recorded evidence", "canonical": "S3 shared scale belongs to CO-A layout, not this source converter", "evidence": "Deferred to main CO-A geometry qualification; no geometry parity claim"},
    ]
