"""Public report CLI tests; literal arithmetic, no measured runtime imports."""

import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import synthetic


CLI = Path(__file__).with_name("analyze.py")
TEST_ROOT = Path(os.environ.get("SO09_REPORT_TEST_ROOT", "/data/tmp/opencode/synvista-so/evidence/so-09/report-tests"))
TEST_ROOT.mkdir(parents=True, exist_ok=True)


class ReportCLI(unittest.TestCase):
    def call(self, command, value, *, expect=0):
        directory = Path(tempfile.mkdtemp(prefix="case-", dir=TEST_ROOT))
        source, output = directory / "input.json", directory / "output.json"
        source.write_text(json.dumps(value) + "\n")
        result = subprocess.run(
            [sys.executable, str(CLI), command, "--input", str(source), "--out", str(output)],
            capture_output=True,
            text=True,
        )
        (directory / "stdout.txt").write_text(result.stdout)
        (directory / "stderr.txt").write_text(result.stderr)
        self.assertEqual(result.returncode, expect, result.stderr)
        if expect:
            self.assertFalse(output.exists(), "invalid input must not create output")
            return result
        return json.loads(output.read_text())

    def test_eight_individuals_and_two_fixed_batches_are_distinct(self):
        result = self.call("stats", {
            "individual": [100, 1, 7, 3, 2, 6, 5, 4],
            "batches": [{"elapsedMs": 32, "operations": 8}, {"elapsedMs": 16, "operations": 8}],
        })
        self.assertEqual(result["individual"], {"n": 8, "min": 1, "median": 4.5, "p95": 100, "max": 100})
        self.assertEqual(result["batchAmortized"], {"n": 2, "min": 2, "median": 3, "p95": 4, "max": 4})
        self.assertEqual(result["batchTotal"], {"n": 2, "min": 16, "median": 24, "p95": 32, "max": 32})
        self.assertEqual(result["batchOperations"], 16)
        self.assertIn("not individual latency", result["batchMeaning"])

    def comparison(self, candidate=8, extra_prep=2000, **overrides):
        trials = [dict(replica=i, controlSamples=[10] * 8, candidateSamples=[candidate] * 8,
                       controlPrepMs=100, candidatePrepMs=100 + extra_prep,
                       controlStartupMs=1, candidateStartupMs=2) for i in range(3)]
        return {"trials": trials, **overrides}

    def test_exact_thresholds_and_derived_session_costs(self):
        result = self.call("compare", self.comparison())
        self.assertEqual(result["status"], "expansion-signal-only")
        self.assertEqual(result["controlTrialMedianRangeMs"], [10, 10])
        self.assertEqual(result["candidateTrialMedianRangeMs"], [8, 8])
        trial = result["trials"][0]
        self.assertEqual(trial["savingMs"], 2)
        self.assertEqual(trial["relativeSaving"], .2)
        self.assertEqual(trial["additionalPrepBreakEvenQueries"], 1000)
        self.assertTrue(trial["arithmeticScreen"])
        self.assertEqual(trial["session1000Ms"], {"control": 10101, "candidate": 10102})
        self.assertIn("derived", result["sessionMeaning"])

    def test_marginal_threshold_failures_are_not_rounded_into_passes(self):
        below = self.call("compare", self.comparison(candidate=8.0000000001, extra_prep=0))
        self.assertEqual(below["status"], "below-expansion-heuristic")
        above = self.call("compare", self.comparison(extra_prep=2000.0000001))
        self.assertEqual(above["status"], "below-expansion-heuristic")
        self.assertGreater(above["trials"][0]["additionalPrepBreakEvenQueries"], 1000)

    def test_trial_variation_and_zero_timers_remain_unresolved(self):
        data = self.comparison(candidate=8, extra_prep=0)
        data["trials"][1]["candidateSamples"] = [11] * 8
        result = self.call("compare", data)
        self.assertEqual(result["status"], "unresolved-variation")
        self.assertIsNone(result["resolvedBreakEvenRangeQueries"])
        self.assertTrue(all(t["additionalPrepBreakEvenQueries"] is None for t in result["trials"]))
        data = self.comparison(candidate=0, extra_prep=0)
        result = self.call("compare", data)
        self.assertEqual(result["status"], "unresolved-timer")
        self.assertIsNone(result["trials"][0]["additionalPrepBreakEvenQueries"])

    def test_regression_and_no_additional_preparation(self):
        regression = self.call("compare", self.comparison(candidate=12, extra_prep=0))
        self.assertEqual(regression["status"], "regression-observed")
        self.assertIsNone(regression["trials"][0]["additionalPrepBreakEvenQueries"])
        faster = self.call("compare", self.comparison(extra_prep=-50))
        self.assertEqual(faster["trials"][0]["additionalPrepBreakEvenQueries"], 0)
        self.assertEqual(faster["trials"][0]["preparationMeaning"], "no additional prep to amortize")

    def test_matrix_recomputes_every_trial_without_pooling(self):
        directory = Path(tempfile.mkdtemp(prefix="matrix-", dir=TEST_ROOT))
        manifest = synthetic.make(directory)
        result = self.call("matrix", manifest)
        self.assertEqual(result["coverage"]["runtimes"], 3)
        self.assertEqual(result["coverage"]["primaryTaskTrialCells"], 36)
        self.assertEqual(result["coverage"]["primaryIndividualSamples"], 288)
        self.assertEqual(result["coverage"]["primaryBatchOperations"], 336)
        self.assertEqual(result["primary"][0]["individual"], {"n": 8, "min": 1, "median": 4.5, "p95": 8, "max": 8})
        self.assertEqual(result["primary"][0]["batchAmortized"]["median"], 3)
        self.assertEqual(result["coverage"]["independentRuntimeIdentities"], 3)

    def matrix_fixture(self):
        directory = Path(tempfile.mkdtemp(prefix="guard-", dir=TEST_ROOT))
        return synthetic.make(directory)

    def rewrite_raw(self, manifest, transform):
        directory = Path(manifest["finalDirectory"]) / "trial-0"
        raw = json.loads((directory / "result.json").read_bytes())
        transform(raw)
        synthetic.write(directory / "result.json", raw)
        synthetic.refresh(directory)

    def test_malformed_samples_and_coarse_timers_fail_closed_or_stay_unresolved(self):
        for value in [-1, float("nan"), float("inf"), True, "1"]:
            with self.subTest(value=value):
                self.call("stats", {"individual": [value], "batches": []}, expect=1)
        for operations in [0, -1, 1.5, True]:
            with self.subTest(operations=operations):
                self.call("stats", {"individual": [1], "batches": [{"elapsedMs": 1, "operations": operations}]}, expect=1)
        data = self.comparison(extra_prep=0)
        data["trials"][0]["controlSamples"] = [0, 10, 10, 10, 10, 10, 10, 10]
        self.assertEqual(self.call("compare", data)["status"], "unresolved-timer")
        data = self.comparison(extra_prep=0)
        data["trials"][0]["controlSamples"] = [1, 10, 10, 10, 10, 10, 10, 20]
        # Exact trial medians alone do not resolve a noisy single-call distribution.
        self.assertEqual(self.call("compare", data)["status"], "unresolved-sample-variation")

    def test_matrix_refuses_raw_corruption_and_false_statistics(self):
        mutations = {
            "negative duration": lambda r: r["runtime"]["result"]["cells"][0]["individual"][0].update(queryPlusConsumerMs=-1),
            "wrong request": lambda r: r["runtime"]["result"]["cells"][0]["individual"][0].update(request=3),
            "wrong checksum": lambda r: r["runtime"]["result"]["cells"][0]["individual"][0].update(checksum=999),
            "wrong sample count": lambda r: r["runtime"]["result"]["cells"][0]["individual"].pop(),
            "wrong median": lambda r: r["runtime"]["result"]["cells"][0]["individualStats"].update(median=5),
            "wrong batch operations": lambda r: r["runtime"]["result"]["cells"][0]["batches"][0].update(operations=7),
            "wrong phase checksum": lambda r: r["runtime"]["result"]["cells"][0]["diagnostics"][0].update(checksum=0),
            "wrong existing checksum": lambda r: r["runtime"]["result"]["cells"][0]["repeatedExistingSelection"][0].update(checksum=0),
            "missing task": lambda r: r["runtime"]["result"]["cells"].pop(),
            "wrong workload": lambda r: r["runtime"]["result"]["workloadIdentity"].update(fixtureSha256="wrong"),
            "reused runtime": lambda r: r["runtime"]["identity"].update(pid=101),
        }
        for name, change in mutations.items():
            with self.subTest(name=name):
                manifest = self.matrix_fixture()
                self.rewrite_raw(manifest, change)
                self.call("matrix", manifest, expect=1)

    def test_matrix_refuses_missing_unknown_duplicate_and_active_attempts(self):
        for kind in ["missing", "unknown", "duplicate", "active", "hash", "pilot"]:
            with self.subTest(kind=kind):
                manifest = self.matrix_fixture()
                final = Path(manifest["finalDirectory"])
                if kind == "missing":
                    (final / "trial-2").rename(final.parent / "retained-removed-trial")
                elif kind == "unknown":
                    (final / "unknown").mkdir()
                elif kind == "duplicate":
                    shutil.copytree(final / "trial-0", final / "trial-0.attempt-2")
                elif kind == "active":
                    (final / "runner.lock").write_text("active")
                elif kind == "hash":
                    (final / "trial-0/stdout.txt").write_text("changed")
                elif kind == "pilot":
                    p = final / "identity.json"
                    raw = json.loads(p.read_bytes())
                    raw["pilotLimit"] = 1
                    synthetic.write(p, raw)
                self.call("matrix", manifest, expect=1)

    def test_valid_orphan_completion_is_reused_without_writing_inputs(self):
        manifest = self.matrix_fixture()
        final = Path(manifest["finalDirectory"])
        (final / "trial-0").rename(final / "trial-0.attempt-3")
        before = {str(p): p.read_bytes() for p in final.rglob("*") if p.is_file()}
        result = self.call("matrix", manifest)
        self.assertEqual(result["coverage"]["runtimes"], 3)
        self.assertEqual(before, {str(p): p.read_bytes() for p in final.rglob("*") if p.is_file()})

    def test_memory_payload_and_gather_statistics_are_separate(self):
        manifest = synthetic.add_memory_and_gather(self.matrix_fixture())
        result = self.call("matrix", manifest)
        self.assertEqual(result["coverage"]["memoryPoints"], 8)
        self.assertEqual(result["coverage"]["secondaryGatherIndividualSamples"], 32)
        point = result["memory"][0]["points"][4]
        self.assertEqual(point["consumerColumnBytes"], 176)
        self.assertTrue(point["canonicalSnapshotPinned"])
        self.assertEqual(point["ordinalPayloadBytes"], 96)
        self.assertEqual(result["secondaryGather"][0]["cells"][0]["batchAmortizedStats"]["median"], 3)
        directory = Path(manifest["finalDirectory"])/"memory-0"
        raw = json.loads((directory/"result.json").read_bytes())
        raw["runtime"]["result"]["points"][4]["consumerColumnBytes"] = 0
        synthetic.write(directory/"result.json",raw)
        synthetic.refresh(directory)
        self.call("matrix",manifest,expect=1)

    def test_tables_keep_literal_trial_values_and_every_workload_recommendation(self):
        manifest = self.matrix_fixture()
        # A report with only one candidate is deliberately synthetic; it must still
        # enumerate every task/workload and cannot invent a faster replacement.
        directory = Path(tempfile.mkdtemp(prefix="tables-", dir=TEST_ROOT))
        summary = self.call("matrix", manifest)
        summary_path = directory/"summary.json"
        summary_path.write_text(json.dumps(summary))
        result = self.call("tables", {"summary": str(summary_path), "outputDirectory": str(directory/"tables")})
        self.assertEqual(result["trialRows"], 36)
        self.assertEqual(result["recommendationRows"], 12)
        text = (directory/"tables/trials.csv").read_text()
        self.assertIn("individual_p95_ms",text)
        self.assertIn("batch_amortized_p95_ms",text)
        self.assertIn("4.5",text)
        recommendations = json.loads((directory/"tables/recommendations.json").read_bytes())
        self.assertEqual(len(recommendations),12)
        self.assertTrue(all(r["action"].startswith("Retain") for r in recommendations))
        self.assertTrue(all(not r["expansionCandidates"] for r in recommendations))

    def test_empty_odd_and_twenty_sample_nearest_rank_literals(self):
        odd = self.call("stats",{"individual":[9,1,3],"batches":[]})
        self.assertEqual(odd["individual"],{"n":3,"min":1,"median":3,"p95":9,"max":9})
        self.assertEqual(odd["batchAmortized"],{"n":0,"min":None,"median":None,"p95":None,"max":None})
        twenty = self.call("stats",{"individual":list(range(1,21)),"batches":[]})
        self.assertEqual(twenty["individual"]["median"],10.5)
        self.assertEqual(twenty["individual"]["p95"],19)

    def test_compare_refuses_duplicate_missing_and_malformed_trial_inputs(self):
        mutations = [lambda d:d["trials"].pop(), lambda d:d["trials"][0].update(replica=1),
                     lambda d:d["trials"][0]["controlSamples"].pop(), lambda d:d["trials"][0].update(candidatePrepMs=-1)]
        for mutate in mutations:
            data = self.comparison()
            mutate(data)
            self.call("compare",data,expect=1)

    def test_exclusive_output_is_not_overwritten(self):
        directory=Path(tempfile.mkdtemp(prefix="exclusive-",dir=TEST_ROOT))
        source,output=directory/"input.json",directory/"output.json"
        source.write_text(json.dumps({"individual":[1],"batches":[]}))
        output.write_bytes(b"retained output\n")
        result=subprocess.run([sys.executable,str(CLI),"stats","--input",str(source),"--out",str(output)],capture_output=True,text=True)
        self.assertEqual(result.returncode,1)
        self.assertEqual(output.read_bytes(),b"retained output\n")

    def test_memory_and_secondary_corruption_are_rejected(self):
        cases = [
            ("memory-0",lambda r:r["points"][4].update(canonicalSnapshotPinned=False)),
            ("memory-0",lambda r:r["points"][3].update(ordinalPayloadBytes=0)),
            ("memory-0",lambda r:r["points"][2].update(outputCapacityBytes=0)),
            ("memory-0",lambda r:r["points"][2].update(scratchCapacityBytes=0)),
            ("memory-0",lambda r:r["points"][3].update(mapEntries=0)),
            ("memory-0",lambda r:r["points"].pop()),
            ("gather-0",lambda r:r["cells"][0]["individual"][0].update(sum=11)),
            ("gather-0",lambda r:r["cells"][0]["batches"][0].update(operations=7)),
            ("gather-0",lambda r:r["cells"][0]["stats"].update(median=5)),
            ("gather-0",lambda r:r.update(diagnosticColumnBytes=0)),
        ]
        for name,change in cases:
            with self.subTest(name=name,change=change):
                manifest=synthetic.add_memory_and_gather(self.matrix_fixture())
                directory=Path(manifest["finalDirectory"])/name
                raw=json.loads((directory/"result.json").read_bytes())
                change(raw["runtime"]["result"])
                synthetic.write(directory/"result.json",raw)
                synthetic.refresh(directory)
                self.call("matrix",manifest,expect=1)

    def test_duplicate_json_members_are_not_silently_accepted(self):
        directory=Path(tempfile.mkdtemp(prefix="duplicate-json-",dir=TEST_ROOT))
        source,output=directory/"input.json",directory/"output.json"
        source.write_text('{"individual":[999],"individual":[1],"batches":[]}')
        result=subprocess.run([sys.executable,str(CLI),"stats","--input",str(source),"--out",str(output)],capture_output=True,text=True)
        self.assertEqual(result.returncode,1)
        self.assertFalse(output.exists())

    def test_recommendations_disclose_each_applicable_candidate_and_matched_columns(self):
        manifest=self.matrix_fixture()
        # Control median 4.5; compact-row 3; columns 2. Literal results deliberately
        # overlap the control individual range, so arithmetic is not significance.
        synthetic.add_candidate(manifest,"compact-row",elapsed=3)
        synthetic.add_candidate(manifest,"compact-columns",elapsed=2,columns=176)
        synthetic.add_candidate(manifest,"compact-columns",backend="rust-wasm",elapsed=1,columns=176)
        summary=self.call("matrix",manifest)
        directory=Path(tempfile.mkdtemp(prefix="matched-tables-",dir=TEST_ROOT))
        source=directory/"summary.json";source.write_text(json.dumps(summary))
        self.call("tables",dict(summary=str(source),outputDirectory=str(directory/"tables")))
        recommendations=json.loads((directory/"tables/recommendations.json").read_bytes())
        ts=[r for r in recommendations if r["backend"]=="typescript"]
        self.assertTrue(all(set(r["inconclusiveCandidates"])=={"compact-row","compact-columns"} for r in ts))
        matched=json.loads((directory/"tables/row-columns.json").read_bytes())
        self.assertEqual(len(matched),9)
        self.assertEqual(matched[0]["addedColumnBytes"],176)
        self.assertEqual(matched[0]["tasks"]["coordinates"]["row"]["median"],3)
        self.assertEqual(matched[0]["tasks"]["coordinates"]["columns"]["median"],2)
        backend=json.loads((directory/"tables/backend-comparisons.json").read_bytes())
        self.assertEqual(len(backend),12)
        self.assertTrue(all(r["candidate"]=="compact-columns" for r in backend))
        self.assertEqual(backend[0]["trials"][0]["savingMs"],1)

    def test_tables_expose_cold_start_preparation_and_output_allocation_separately(self):
        summary = self.call("matrix", self.matrix_fixture())
        directory = Path(tempfile.mkdtemp(prefix="setup-tables-", dir=TEST_ROOT))
        source = directory / "summary.json"
        source.write_text(json.dumps(summary))
        self.call("tables", {"summary": str(source), "outputDirectory": str(directory / "tables")})
        setup = json.loads((directory / "tables/setup.json").read_bytes())
        self.assertEqual(len(setup), 3)
        self.assertEqual(setup[0]["startup"], {"importMs": 1, "moduleMs": 0})
        self.assertEqual(setup[0]["preparationWallMs"], 100)
        self.assertEqual(setup[0]["preparation"]["validationMs"], 90)
        self.assertEqual(setup[0]["fixtureGenerationMs"], 1)
        self.assertEqual(setup[0]["allocations"], [])
        self.assertEqual(setup[0]["preparedDisposalMs"], 0)
        self.assertEqual(setup[0]["referenceMsByKind"], {"sparse": 1, "medium": 1, "broad": 1})

    def test_memory_rejects_false_liveness_readback_and_negative_kernel_capacity(self):
        for changed, message in [(dict(livenessReadback=999), "livenessReadback"),
                                 (dict(kernelBytes=-1), "finite and nonnegative")]:
            with self.subTest(changed=changed):
                manifest = synthetic.add_memory_and_gather(self.matrix_fixture())
                directory = Path(manifest["finalDirectory"]) / "memory-0"
                raw = json.loads((directory / "result.json").read_bytes())
                raw["runtime"]["result"]["points"][2].update(changed)
                synthetic.write(directory / "result.json", raw)
                synthetic.refresh(directory)
                result = self.call("matrix", manifest, expect=1)
                self.assertIn(message, result.stderr)

    def test_boolean_replica_cannot_impersonate_an_integer_trial(self):
        data = self.comparison()
        data["trials"][0]["replica"] = False
        result = self.call("compare", data, expect=1)
        self.assertIn("integer", result.stderr)

    def test_readable_workload_table_keeps_every_task_and_uncertainty_category(self):
        manifest = self.matrix_fixture()
        synthetic.add_candidate(manifest, "compact-row", elapsed=3)
        summary = self.call("matrix", manifest)
        directory = Path(tempfile.mkdtemp(prefix="readable-", dir=TEST_ROOT))
        source = directory / "summary.json"
        source.write_text(json.dumps(summary))
        self.call("tables", {"summary": str(source), "outputDirectory": str(directory / "tables")})
        text = (directory / "tables/workloads.md").read_text()
        self.assertIn("Synthetic", text)
        self.assertIn("not independent", text)
        self.assertIn("unrounded", text)
        self.assertEqual(text.count("| node | typescript | 10000 |"), 12)
        self.assertIn("| broad | full-rows |", text)
        self.assertIn("compact-row", text)
        self.assertIn("Inconclusive", text)

    def test_readable_matched_numeric_table_covers_setup_four_tasks_and_storage(self):
        manifest = self.matrix_fixture()
        synthetic.add_candidate(manifest, "compact-row", elapsed=3)
        synthetic.add_candidate(manifest, "compact-columns", elapsed=2, columns=176)
        summary = self.call("matrix", manifest)
        directory = Path(tempfile.mkdtemp(prefix="readable-columns-", dir=TEST_ROOT))
        source = directory / "summary.json"
        source.write_text(json.dumps(summary))
        self.call("tables", {"summary": str(source), "outputDirectory": str(directory / "tables")})
        text = (directory / "tables/row-columns.md").read_text()
        self.assertEqual(text.count("| node | typescript | 10000 |"), 9)
        self.assertIn("Preparation", text)
        self.assertIn("Coordinates", text)
        self.assertIn("Inspect", text)
        self.assertIn("Count", text)
        self.assertIn("Full rows", text)
        self.assertIn("176", text)
        self.assertIn("canonical rows retained", text)
        self.assertIn("memory.csv", text)

    def test_unresolved_sample_ranges_do_not_expose_a_heuristic_pass(self):
        data = self.comparison(extra_prep=0)
        data["trials"][0]["controlSamples"] = [1, 10, 10, 10, 10, 10, 10, 20]
        result = self.call("compare", data)
        self.assertEqual(result["status"], "unresolved-sample-variation")
        self.assertEqual(result["trials"][0]["relativeSaving"], .2)
        self.assertFalse(result["trials"][0]["arithmeticScreen"])
        self.assertIsNone(result["resolvedBreakEvenRangeQueries"])
        self.assertIsNone(result["trials"][0]["additionalPrepBreakEvenQueries"])

    def test_readable_memory_table_keeps_nulls_and_distinct_payload_and_observations(self):
        summary = self.call("matrix", synthetic.add_memory_and_gather(self.matrix_fixture()))
        summary["memory"][0]["points"][0]["memory"]["rss"] = None
        directory = Path(tempfile.mkdtemp(prefix="readable-memory-", dir=TEST_ROOT))
        source = directory / "summary.json"
        source.write_text(json.dumps(summary))
        self.call("tables", {"summary": str(source), "outputDirectory": str(directory / "tables")})
        text = (directory / "tables/memory.md").read_text()
        self.assertEqual(text.count("| node | typescript | compact-columns |"), 8)
        self.assertIn("null", text)
        self.assertIn("176", text)
        self.assertIn("Heap", text)
        self.assertIn("Kernel", text)
        self.assertIn("not live JS heap", text)
        self.assertIn("10k only", text)

    def test_matrix_refuses_symlinked_completed_json(self):
        manifest = self.matrix_fixture()
        final = Path(manifest["finalDirectory"])
        completed = final / "trial-0" / "completed.json"
        target = final.parent / "external-completed.json"
        shutil.move(str(completed), str(target))
        completed.symlink_to(target)
        result = self.call("matrix", manifest, expect=1)
        self.assertIn("symlink completion record", result.stderr)


if __name__ == "__main__":
    unittest.main()
