"""Self-authored literal cases at the public pure converter and CLI seams."""

import hashlib
from copy import deepcopy
import unittest

from converter import convert_fixture


def artifact(source_id, kind, text, role=None):
    return {
        "id": source_id,
        "kind": kind,
        "role": role,
        "label": source_id,
        "text": text,
        "sha256": hashlib.sha256(text.encode()).hexdigest(),
        "uri": None,
        "producer": {"name": None, "version": None},
    }


def options():
    return {
        "datasetId": "self-authored",
        "roles": {
            "query": {"assemblyId": "A", "annotationSetId": "qa", "featureKind": "unknown", "sequenceIds": None},
            "subject": {"assemblyId": "B", "annotationSetId": "sa", "featureKind": "unknown", "sequenceIds": None},
        },
        "minimumContainedFeaturesPerSide": 0,
        "evidenceAccount": {
            "available": [{"sourceId": "seed", "blockIds": "all"}, {"sourceId": "lift", "blockIds": "all"}],
            "missing": [],
        },
    }


def tiny(seed="###\nq1\ts1\t009\nq2\ts2\t9L\n", lift="###\nq1\ts1\t10\n"):
    return [
        artifact("qb", "bed", "q\t0\t5\tq1\t0\t+\nq\t5\t10\tq2\t0\t-\nq\t20\t21\tunmatched\t0\t.\n", "query"),
        artifact("sb", "bed", "s\t10\t15\ts1\t0\t-\ns\t15\t20\ts2\t0\t+\n", "subject"),
        artifact("seed", "seed", seed),
        artifact("lift", "lifted", lift),
    ]


class ConversionTests(unittest.TestCase):
    def test_malformed_public_arguments_return_diagnostics(self):
        for inputs, opts in ((None, options()), (tiny(), None), ([None], options()),
                             ([{**tiny()[0], "text": None}, *tiny()[1:]], options())):
            with self.subTest(inputs=inputs, options=opts):
                result = convert_fixture(inputs, opts)
                self.assertFalse(result["ok"])
                self.assertEqual(result["diagnostics"][0]["code"], "invalid-options")
                self.assertNotIn("dataset", result)

    def test_utf16_tie_ranks_and_safe_offsets_do_not_use_input_order_or_score(self):
        inputs = [
            artifact("qb", "bed", "q\t9007199254740990\t9007199254740991\t\ue000\t0\t+\nq\t9007199254740990\t9007199254740991\t😀\t0\t+\n", "query"),
            artifact("sb", "bed", "s\t0\t1\ta\t0\t-\ns\t1\t2\tb\t0\t-\n", "subject"),
            artifact("seed", "seed", "###\n\ue000\ta\t9999\n😀\tb\t-100\n"), artifact("lift", "lifted", ""),
        ]
        result = convert_fixture(inputs, options())
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["dataset"]["blocks"][0]["orientation"], "reverse")
        self.assertEqual(result["dataset"]["blocks"][0]["query"]["end"], 9007199254740991)

    def test_overlap_is_distinct_from_touch(self):
        inputs = tiny(lift="###\nq1\ts1\t10\nunmatched\ts2\t4L\n")
        inputs[0] = artifact("qb", "bed", inputs[0]["text"].replace("20\t21", "9\t12"), "query")
        result = convert_fixture(inputs, options())
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["report"]["endpointRelations"][-1]["query"], "overlapping")
        self.assertEqual(result["dataset"]["blocks"][0]["query"]["end"], 10)

    def test_zero_shared_pairs_do_not_map_matching_separator_numbers(self):
        result = convert_fixture(tiny(lift="###\nunmatched\ts2\t4L\n"), options())
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["dataset"]["blocks"][0]["membershipCoverage"], "partial")
        self.assertEqual(len(result["report"]["unassignedObservationIds"]), 1)
        self.assertEqual(len(result["dataset"]["memberships"]), 2)
        self.assertEqual(len(result["dataset"]["sourceMappings"]), 1)

    def test_zero_covariance_is_unknown_and_artifact_order_preserves_identity(self):
        inputs = tiny(seed="###\nq1\ts1\t999\nq1\ts2\tlow\nq2\ts1\t999\nq2\ts2\tlow\n", lift="###\nq2\ts2\tno-number\n")
        r = convert_fixture(inputs, options())
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["dataset"]["blocks"][0]["orientation"], "unknown")
        self.assertIn("unknown-orientation", {x["code"] for x in r["report"]["diagnostics"]})
        other = convert_fixture([inputs[0], inputs[1], inputs[3], inputs[2]], options())
        self.assertEqual(other["dataset"]["blocks"][0]["id"], r["dataset"]["blocks"][0]["id"])
        for collection in ("anchorPairs", "observations"):
            self.assertEqual({row["id"] for row in other["dataset"][collection]}, {row["id"] for row in r["dataset"][collection]})
        self.assertEqual([o["sourceId"] for o in other["dataset"]["observations"]], ["lift", "seed", "seed", "seed", "seed"])
        self.assertEqual(len(r["dataset"]["anchorPairs"]), 4)
        self.assertTrue(all(s["numericValue"] is None for o in r["dataset"]["observations"] for s in o["scores"]))

    def test_empty_input_is_valid_but_unknown_options_or_unused_beds_fail(self):
        inputs = [artifact("qb", "bed", "", "query"), artifact("sb", "bed", "", "subject"),
                  artifact("seed", "seed", ""), artifact("lift", "lifted", "###\n")]
        r = convert_fixture(inputs, options())
        self.assertTrue(r["ok"], r)
        self.assertEqual([r["dataset"][k] for k in ("features", "anchorPairs", "observations", "blocks")], [[], [], [], []])
        opts = options()
        opts["roles"]["query"]["fullSequenceLengths"] = {"q": 1}
        bad = convert_fixture(tiny(), opts)
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["diagnostics"][0]["code"], "invalid-options")
        bad = convert_fixture([*tiny(), artifact("unused", "bed", "q\t0\t1\tx\t0\t+\n", "other")], options())
        self.assertFalse(bad["ok"])

    def test_unassignable_partition_marks_only_sequence_compatible_blocks_partial(self):
        inputs = tiny(seed="###\nq1\ts1\t1\n###\nq2\ts2\t2\n", lift="###\nq1\ts1\t1\nq2\ts2\t2\n")
        # Group 1 maps from qA/s, but its extra qB/s observation has no partition.
        inputs[0] = artifact("qb", "bed", "qA\t0\t5\tq1\t0\t+\nqB\t5\t10\tq2\t0\t+\nqB\t10\t15\tx\t0\t+\n", "query")
        inputs[-1] = artifact("lift", "lifted", "###\nq1\ts1\t1\nx\ts2\t2\n")
        r = convert_fixture(inputs, options())
        self.assertTrue(r["ok"], r)
        self.assertEqual([b["membershipCoverage"] for b in r["dataset"]["blocks"]], ["complete", "partial"])
        self.assertEqual(len(r["report"]["unassignedObservationIds"]), 1)
        self.assertEqual(len(r["dataset"]["memberships"]), 2)
        # No sequence-compatible seed block: preserve unassigned but leave coverage.
        inputs[0] = artifact("qb", "bed", inputs[0]["text"].replace("qB\t10\t15", "qC\t10\t15"), "query")
        r = convert_fixture(inputs, options())
        self.assertEqual([b["membershipCoverage"] for b in r["dataset"]["blocks"]], ["complete", "complete"])

    def test_self_comparison_scopes_do_not_duplicate_shared_registry_rows(self):
        opts = options()
        opts["roles"]["subject"] = deepcopy(opts["roles"]["query"])
        text = "chr\t0\t2\tx|y\t0\t+\nchr\t2\t4\tx\t0\t+\n"
        inputs = [artifact("qb", "bed", text, "query"), artifact("sb", "bed", text, "subject"),
                  artifact("seed", "seed", "###\nx|y\tx\t1\nx\tx|y\t1\nx\tx\t1\n"), artifact("lift", "lifted", "")]
        r = convert_fixture(inputs, opts)
        self.assertTrue(r["ok"], r)
        d = r["dataset"]
        self.assertEqual([len(d[k]) for k in ("assemblies", "annotationSets", "sequences", "features", "anchorPairs")], [1, 1, 1, 2, 3])
        self.assertEqual(len({p["id"] for p in d["anchorPairs"]}), 3)
        self.assertEqual(len(r["report"]["featureRows"]), 4)
        inputs[1] = artifact("sb", "bed", text.replace("0\t2", "0\t3"), "subject")
        bad = convert_fixture(inputs, opts)
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["diagnostics"][0]["code"], "conflicting-scoped-record")

    def test_self_comparison_counts_and_ranks_canonical_shared_annotation_registry(self):
        opts = options()
        opts["roles"]["subject"] = deepcopy(opts["roles"]["query"])
        opts["minimumContainedFeaturesPerSide"] = 3
        inputs = [
            artifact("qb", "bed", "chr\t0\t2\tf1\t0\t+\nchr\t4\t6\tf3\t0\t+\n", "query"),
            artifact("sb", "bed", "chr\t2\t4\tf2\t0\t+\n", "subject"),
            artifact("seed", "seed", "###\nf1\tf1\t1\nf3\tf3\t1\n"),
            artifact("lift", "lifted", ""),
        ]
        r = convert_fixture(inputs, opts)
        self.assertTrue(r["ok"], r)
        d = r["dataset"]
        self.assertEqual(len(d["features"]), 3)
        self.assertEqual(len(d["blocks"]), 1)
        counts = {m["name"]: m["value"] for m in d["blocks"][0]["metrics"]}
        self.assertEqual(counts["queryContainedFeatures"], 3)
        self.assertEqual(counts["subjectContainedFeatures"], 3)
        self.assertEqual(d["blocks"][0]["orientation"], "forward")

    def test_invalid_inputs_fail_without_partial_dataset_or_mutation(self):
        cases = []
        for text, code in [
            ("q\t5\t5\tq1\t0\t+\n", "invalid-interval"),
            ("q\t-1\t5\tq1\t0\t+\n", "invalid-interval"),
            ("q\t1\t9007199254740992\tq1\t0\t+\n", "invalid-interval"),
            ("q\t0\t5\tq1\t0\t+\nq\t1\t6\tq1\t0\t+\n", "duplicate-id"),
        ]:
            inputs = tiny()
            inputs[0] = artifact("qb", "bed", text, "query")
            cases.append((inputs, options(), code))
        cases.append((tiny(lift="###\nmissing\ts1\t3\n"), options(), "unresolved-reference"))
        cases.append((tiny(lift="q1\ts1\t3\n"), options(), "invalid-anchor"))
        inputs = tiny()
        inputs[0]["text"] += "\n"
        cases.append((inputs, options(), "hash-mismatch"))
        opts = options()
        opts["minimumContainedFeaturesPerSide"] = True
        cases.append((tiny(), opts, "invalid-options"))
        opts = options()
        opts["scoreInterpretation"] = "numeric"
        cases.append((tiny(), opts, "invalid-options"))
        opts = options()
        opts["provenance"] = {"nonJson": ("tuple",)}
        cases.append((tiny(), opts, "invalid-options"))
        for bad_producer in (["name", "version"], "bad-producer"):
            inputs = tiny()
            inputs[0]["producer"] = bad_producer
            cases.append((inputs, options(), "invalid-options"))
        for bad_role in (["assemblyId", "annotationSetId", "featureKind", "sequenceIds"], "bad-role"):
            opts = options()
            opts["roles"]["query"] = bad_role
            cases.append((tiny(), opts, "invalid-options"))
        opts = options()
        opts["evidenceAccount"]["available"] = [{"sourceId": "seed", "blockIds": "all"}]
        cases.append((tiny(), opts, "invalid-evidence-account"))
        inputs = tiny()
        inputs[0] = artifact("qb", "bed", "q\t0\t5\tq1\t0\n", "query")
        cases.append((inputs, options(), "invalid-bed"))
        inputs = tiny()
        inputs[0] = artifact("qb", "bed", "q\t0\t5\tq1\t0\t*\n", "query")
        cases.append((inputs, options(), "invalid-strand"))
        opts = options()
        opts["roles"]["subject"] = deepcopy(opts["roles"]["query"])
        inputs = [
            artifact("qb", "bed", "chrA\t0\t2\tf1\t0\t+\n", "query"),
            artifact("sb", "bed", "chrB\t0\t2\tf2\t0\t+\n", "subject"),
            artifact("seed", "seed", ""),
            artifact("lift", "lifted", ""),
        ]
        cases.append((inputs, opts, "role-mismatch"))
        for inputs, opts, code in cases:
            with self.subTest(code=code, options=opts):
                before = deepcopy((inputs, opts))
                result = convert_fixture(inputs, opts)
                self.assertFalse(result["ok"], result)
                self.assertNotIn("dataset", result)
                self.assertEqual(result["diagnostics"][0]["code"], code)
                self.assertEqual((inputs, opts), before)

    def test_filter_is_explicit_and_preserves_ids_evidence_and_mapping_integrity(self):
        inputs = tiny(seed="###\nq1\ts1\t1\n###\nq1\ts1\t2\nq2\ts2\t2\n", lift="### empty\n")
        full = convert_fixture(inputs, options())["dataset"]
        opts = options()
        opts["minimumContainedFeaturesPerSide"] = 2
        filtered = convert_fixture(inputs, opts)
        self.assertTrue(filtered["ok"], filtered)
        d = filtered["dataset"]
        self.assertEqual([b["id"] for b in d["blocks"]], [full["blocks"][1]["id"]])
        for key in ("features", "anchorPairs", "observations", "sourceGroups"):
            self.assertEqual(d[key], full[key])
        self.assertTrue(all(m["blockId"] == d["blocks"][0]["id"] for m in d["memberships"]))
        self.assertEqual(len(d["sourceMappings"]), 1)
        self.assertEqual(d["sourceMappings"][0]["blockIds"], [d["blocks"][0]["id"]])
        self.assertEqual(filtered["report"]["filteredBlocks"][0]["blockId"], full["blocks"][0]["id"])
        self.assertNotEqual(d["revision"], full["revision"])
        opts["minimumContainedFeaturesPerSide"] = 30
        empty = convert_fixture(inputs, opts)["dataset"]
        self.assertEqual([empty[k] for k in ("blocks", "memberships", "sourceMappings")], [[], [], []])

    def test_ambiguity_and_missing_scoped_evidence_are_partial_without_invented_membership(self):
        inputs = tiny(seed="###\nq1\ts1\t9\n###\nq1\ts1\t9\nq2\ts2\t9\n", lift="###\nq1\ts1\t4\n")
        result = convert_fixture(inputs, options())
        self.assertTrue(result["ok"], result)
        d = result["dataset"]
        self.assertEqual([b["membershipCoverage"] for b in d["blocks"]], ["partial", "partial"])
        self.assertEqual(len(d["memberships"]), 3)
        self.assertEqual(result["report"]["unassignedObservationIds"], [d["observations"][-1]["id"]])
        self.assertTrue(all(m["basis"]["kind"] == "explicit" for m in d["sourceMappings"]))
        inputs[-1] = artifact("lift", "lifted", "### empty\n")
        baseline = convert_fixture(inputs, options())["dataset"]
        self.assertEqual([b["membershipCoverage"] for b in baseline["blocks"]], ["complete", "complete"])
        opts = options()
        opts["evidenceAccount"]["missing"] = [{"label": "not supplied", "blockIds": [baseline["blocks"][1]["id"]]}]
        scoped = convert_fixture(inputs, opts)
        self.assertTrue(scoped["ok"], scoped)
        self.assertEqual([b["membershipCoverage"] for b in scoped["dataset"]["blocks"]], ["complete", "partial"])
        self.assertEqual(scoped["dataset"]["provenance"]["transformations"][0]["options"]["evidenceAccount"], opts["evidenceAccount"])

    def test_outside_touching_members_and_repeated_rows_are_preserved(self):
        inputs = tiny(lift="###\nq1\ts1\t10\nq1\ts1\t10\nunmatched\ts2\t4L\n")
        inputs[0] = artifact("qb", "bed", inputs[0]["text"].replace("20\t21", "10\t12"), "query")
        result = convert_fixture(inputs, options())
        self.assertTrue(result["ok"], result)
        d = result["dataset"]
        self.assertEqual(len(d["anchorPairs"]), 3)
        self.assertEqual(len(d["observations"]), 5)
        self.assertEqual(len({o["id"] for o in d["observations"]}), 5)
        self.assertEqual(len(d["memberships"]), 3)
        self.assertEqual(d["blocks"][0]["query"]["end"], 10)
        self.assertEqual(result["report"]["endpointRelations"][-1]["query"], "outside")
        self.assertEqual(result["report"]["endpointRelations"][-1]["subject"], "contained")
        self.assertEqual(result["report"]["counts"]["outsideLiftedRows"], 1)
        self.assertEqual(sorted(len(m["observationIds"]) for m in d["memberships"]), [1, 1, 3])

    def test_seed_partitions_and_shifted_lifted_groups_use_shared_pairs(self):
        inputs = [
            artifact("qb", "bed", "qA\t0\t5\tq1\t0\t+\nqB\t0\t2\tq3\t0\t+\nqA\t5\t10\tq2\t0\t+\n", "query"),
            artifact("sb", "bed", "s\t0\t5\ts1\t0\t-\ns\t5\t10\ts2\t0\t-\n", "subject"),
            artifact("seed", "seed", "### first\nq1\ts1\t1\n### second\nq1\ts2\t2\nq3\ts1\t2\nq2\ts1\t2\n"),
            artifact("lift", "lifted", "### shifted\nq1\ts2\t300\nq3\ts1\tunknownL\nq2\ts1\t300\n"),
        ]
        result = convert_fixture(inputs, options())
        self.assertTrue(result["ok"], result)
        d = result["dataset"]
        self.assertEqual(len(d["blocks"]), 3)
        self.assertEqual([b["orientation"] for b in d["blocks"]], ["unknown", "reverse", "unknown"])
        self.assertEqual(d["blocks"][1]["query"], {"sequence": {"assemblyId": "A", "sequenceId": "qA"}, "start": 0, "end": 10})
        self.assertEqual([b["membershipCoverage"] for b in d["blocks"]], ["complete"] * 3)
        mapping = next(m for m in d["sourceMappings"] if m["basis"]["kind"] == "shared-pairs")
        self.assertEqual(mapping["blockIds"], [d["blocks"][1]["id"], d["blocks"][2]["id"]])
        evidence = [o for o in d["observations"] if o["id"] in mapping["basis"]["observationIds"]]
        self.assertEqual({o["sourceId"] for o in evidence}, {"seed", "lift"})
        self.assertEqual(len(evidence), 6)
        self.assertEqual(len(d["memberships"]), 4)
        self.assertEqual(sorted(len(m["observationIds"]) for m in d["memberships"]), [1, 2, 2, 2])
        self.assertEqual(result["report"]["groupMappings"][-1]["seedOrdinal"], 2)
        self.assertEqual(result["report"]["groupMappings"][-1]["sourceOrdinal"], 1)
        self.assertIn("split-seed-group", {x["code"] for x in result["report"]["diagnostics"]})

    def test_preserves_rows_scopes_raw_scores_and_half_open_bounds(self):
        result = convert_fixture(tiny(), options())
        self.assertTrue(result["ok"], result)
        data = result["dataset"]
        self.assertEqual(data["schemaVersion"], "0.1.0")
        self.assertEqual(data["coordinateSystem"], "zero-based-half-open")
        self.assertEqual(len(data["features"]), 5)
        self.assertEqual(len(data["anchorPairs"]), 2)
        self.assertEqual([o["sourceRecord"] for o in data["observations"]], ["2", "3", "2"])
        self.assertEqual([o["scores"] for o in data["observations"]], [
            [{"raw": "009", "definitionId": None, "numericValue": None}],
            [{"raw": "9L", "definitionId": None, "numericValue": None}],
            [{"raw": "10", "definitionId": None, "numericValue": None}],
        ])
        self.assertEqual(data["observations"][1]["tags"], ["L"])
        self.assertEqual(data["anchorPairs"][0]["query"], {"annotationSetId": "qa", "featureId": "q1"})
        self.assertEqual(data["features"][0]["start"], 0)
        self.assertEqual(data["features"][0]["end"], 5)
        self.assertEqual(data["features"][2]["strand"], "unknown")
        self.assertTrue(all(s["length"] is None for s in data["sequences"]))
        self.assertTrue(all(a["accession"] is None for a in data["assemblies"]))
        self.assertEqual(data["scoreDefinitions"], [])
        self.assertTrue(data["provenance"]["transformations"][0]["options"])
        self.assertEqual(set(data["blocks"][0]["metrics"][0]["sourceIds"]), {"seed", "qb"})
        self.assertEqual(set(data["blocks"][0]["metrics"][1]["sourceIds"]), {"seed", "sb"})
        self.assertEqual(result["report"]["distributions"]["orientation"], {"forward": 1})
        self.assertEqual(result["report"]["distributions"]["observationsPerPair"], {"min": 1, "median": 1.5, "p95NearestRank": 2, "max": 2})


if __name__ == "__main__":
    unittest.main()
