"""Public locked capture-command behavior; no transformation reimplementations."""

import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import capture


ROOT = pathlib.Path(__file__).resolve().parents[2]
COMMAND = ROOT / "tools/reference/capture.py"


class ReferenceCaptureTests(unittest.TestCase):
    def test_missing_required_suite_fails_before_running_handlers_or_claiming_success(self):
        for suite, missing in [("compact", "compact"), ("all", "compact"), ("all", "full")]:
            with self.subTest(suite=suite, missing=missing), tempfile.TemporaryDirectory() as temporary:
                root = pathlib.Path(temporary)
                (root / "tools/reference/inputs").mkdir(parents=True)
                present = "full" if missing == "compact" else "compact"
                expected = root / "fixtures/reference" / present / "expected.json"
                expected.parent.mkdir(parents=True)
                expected.write_text('{}')
                output = root / "run"
                with patch.object(capture, "ROOT", root), patch.object(capture, "verify_checkout"), \
                     patch.object(capture, "environment", return_value=(root, {})):
                    with self.assertRaisesRegex(ValueError, f"missing required expectations: .*/{missing}/expected.json"):
                        capture.capture(root / "checkout", output, suite)
                self.assertEqual(json.loads((output / "failure.json").read_text())["status"], "failed")
                self.assertFalse((output / "capture.json").exists())
                self.assertFalse((output / "commands.json").exists())

    def test_compact_untapped_control_rejects_a_boolean_in_place_of_a_number(self):
        def cases(value):
            return [{"id": "case", "outcome": "ok", "loadedState": {}, "scoreType": [],
                     "errors": [], "steps": [{"selectedState": {"score": [value]}}]}]

        with self.assertRaisesRegex(ValueError, "uninstrumented handler states differ"):
            capture.check_handler_control(cases(1), cases(True))

    def test_app_untapped_control_rejects_a_number_in_place_of_a_boolean(self):
        with self.assertRaisesRegex(ValueError, "uninstrumented app results differ"):
            capture.check_app_control({"clicks": [{"oneBestSubject": False}]},
                                      {"clicks": [{"oneBestSubject": 0}]})

    def test_app_browser_consistency_rejects_boolean_and_number_coercion(self):
        r_results = [
            {"type": "plotMacroSynteny", "payload": {"ribbon": {"blockID": [1]}}},
            {"type": "plotMacroSynteny", "payload": {"ribbon": {"blockID": [2]}}},
            {"type": "plotSelectedMicroSynteny", "payload": {"score": [0]},
             "selectedInput": {"start": 1}, "oneBestSubject": False},
        ]
        matching_browser = {
            "macro": {"ribbon": {"blockID": [1]}},
            "reorderedMacro": {"ribbon": {"blockID": [2]}},
            "clicks": [{"result": {"score": [0]}, "input": {"start": 1}, "oneBestSubject": False}],
        }
        capture.check_app_browser_consistency(r_results, matching_browser)

        with self.assertRaisesRegex(ValueError, "raw app R/browser macro results differ"):
            capture.check_app_browser_consistency(r_results, {
                **matching_browser, "macro": {"ribbon": {"blockID": [True]}},
            })
        with self.assertRaisesRegex(ValueError, "browser micro result was not observed from R"):
            capture.check_app_browser_consistency(r_results, {
                **matching_browser,
                "clicks": [{"result": {"score": [False]}, "input": {"start": 1}, "oneBestSubject": False}],
            })
        with self.assertRaisesRegex(ValueError, "actual R input/options do not match clicked browser result"):
            capture.check_app_browser_consistency(r_results, {
                **matching_browser,
                "clicks": [{"result": {"score": [0]}, "input": {"start": 1}, "oneBestSubject": 0}],
            })

    def test_fresh_checker_rejects_boolean_length_expectation(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            (directory / "semantic.json").write_text('{"compact":[1],"empty":[]}')
            for case_id, path, length in [("true-as-one", ["compact"], True), ("false-as-zero", ["empty"], False)]:
                with self.subTest(case_id=case_id):
                    expected = directory / f"{case_id}.json"
                    expected.write_text(json.dumps({"assertions": [{"id": case_id, "path": path, "length": length}]}))
                    result = subprocess.run(
                        [sys.executable, str(COMMAND), "check", str(directory), "--expected", str(expected)],
                        capture_output=True, text=True,
                    )
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(f"expectation length failed: {case_id}", result.stderr)

    def test_fresh_checker_rejects_an_assertion_with_no_comparison(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            (directory / "semantic.json").write_text('{"compact":[]}')
            expected = directory / "expected.json"
            expected.write_text(json.dumps({"assertions": [{"id": "no-comparison", "path": ["compact"]}]}))
            result = subprocess.run(
                [sys.executable, str(COMMAND), "check", str(directory), "--expected", str(expected)],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("assertion requires a comparison: no-comparison", result.stderr)

    def test_repeat_comparison_cannot_verify_missing_full_r_records(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            for name in ["first", "second"]:
                run = directory / name
                run.mkdir()
                (run / "semantic.json").write_text('{"app":{"macro":{}}}')
            result = subprocess.run(
                [sys.executable, str(COMMAND), "compare", str(directory / "first"), str(directory / "second")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("stable R results unavailable: app/r-results.json", result.stderr)

    def test_repeat_comparison_rejects_changed_full_r_state_even_when_browser_projection_agrees(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            for name, genes in [("first", ["q1", "q2"]), ("second", ["q2", "q1"])]:
                run = directory / name
                (run / "app").mkdir(parents=True)
                (run / "semantic.json").write_text('{"app":{"macro":{}}}')
                (run / "app/r-results.json").write_text(json.dumps([
                    {"type": "plotMacroSynteny", "anchorFull": {"q_Gene": genes}},
                ]))
            result = subprocess.run(
                [sys.executable, str(COMMAND), "compare", str(directory / "first"), str(directory / "second")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("stable R results differ: app/r-results.json", result.stderr)

    def test_repeat_comparison_retains_json_number_versus_boolean_type(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            for name, score in [("number", 1), ("boolean", True)]:
                run = directory / name
                run.mkdir()
                (run / "semantic.json").write_text(json.dumps({"score": score}))
            result = subprocess.run(
                [sys.executable, str(COMMAND), "compare", str(directory / "number"), str(directory / "boolean")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("semantic results differ", result.stderr)

    def test_capture_refuses_existing_output_without_overwriting_evidence(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("requires pixi run --locked reference-test")
        with tempfile.TemporaryDirectory() as temporary:
            output = pathlib.Path(temporary)
            marker = output / "capture.json"
            marker.write_text('"existing evidence"\n')
            result = subprocess.run(
                [sys.executable, str(COMMAND), "capture", "--output", str(output)],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("capture output must be new", result.stderr)
            self.assertEqual(marker.read_text(), '"existing evidence"\n')

    def test_reviewed_expectation_check_detects_a_changed_null_partner(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            (directory / "semantic.json").write_text(json.dumps({"anchors": {"s_Gene": [None]}}))
            expected = directory / "expected.json"
            expected.write_text(json.dumps({"assertions": [{"id": "unmatched", "path": ["anchors", "s_Gene"], "equals": ["invented"]}]}))
            result = subprocess.run(
                [sys.executable, str(COMMAND), "check", str(directory), "--expected", str(expected)],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("expectation failed: unmatched", result.stderr)

    def test_repeat_comparison_rejects_changed_biological_row_order(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            for name, genes in [("first", ["q1", "q2"]), ("second", ["q2", "q1"])]:
                run = directory / name
                run.mkdir()
                (run / "semantic.json").write_text(json.dumps({"microQueryRegion": {"gene": genes}}))
            result = subprocess.run(
                [sys.executable, str(COMMAND), "compare", str(directory / "first"), str(directory / "second")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("semantic results differ", result.stderr)

    def test_missing_checkout_cannot_claim_a_capture(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            result = subprocess.run(
                [sys.executable, str(COMMAND), "capture", "--checkout",
                 str(directory / "missing"), "--output", str(directory / "output")],
                capture_output=True, text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("reference checkout is missing", result.stderr)
            self.assertFalse((directory / "output/capture.json").exists())

    def test_compact_capture_executes_pinned_handlers_and_retains_null_partners(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("requires pixi run --locked reference-test")
        with tempfile.TemporaryDirectory() as temporary:
            output = pathlib.Path(temporary) / "capture"
            result = subprocess.run(
                [sys.executable, str(COMMAND), "capture", "--suite", "compact",
                 "--output", str(output)], capture_output=True, text=True, timeout=180,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            evidence = json.loads((output / "capture.json").read_text())
            self.assertEqual(evidence["evidenceClass"], "executed-reference")
            self.assertEqual(evidence["sourceRevision"],
                             "0d48d7b9778084a5c3ec5488926e4b49c33c7e8b")
            cases = json.loads((output / "compact/results.json").read_text())
            captured = next(case for case in cases if case["id"] == "scores-overlap")
            self.assertEqual(captured["mode"], "controlled-harness")
            # Reviewed execution: vroom's guesser accepts these trailing L tokens
            # as numeric; the source tokens stay separately preserved in inputs.
            self.assertEqual(captured["scoreType"], ["numeric"])
            off = next(step for step in captured["steps"] if step["id"] == "all-off")
            anchors = off["result"]["microAnchors"]
            pairs = list(zip(anchors["q_Gene"], anchors["s_Gene"]))
            self.assertIn(("qUnmatched", None), pairs)
            self.assertIn((None, "sUnmatched"), pairs)
            self.assertEqual(pairs.count(("q1", "s1")), 2)
            self.assertTrue(evidence["inputsUnchanged"])

    def test_full_app_executes_served_asset_clicks_and_receives_r_micro_results(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("requires pixi run --locked reference-test")
        with tempfile.TemporaryDirectory() as temporary:
            output = pathlib.Path(temporary) / "capture"
            result = subprocess.run(
                [sys.executable, str(COMMAND), "capture", "--output", str(output)],
                capture_output=True, text=True, timeout=240,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            browser = json.loads((output / "app/results.json").read_text())
            self.assertEqual(browser["mode"], "app-session")
            self.assertEqual(browser["servedAssets"]["www/js/synteny.min.js"]["sha256"],
                             "0845f810e5edb4dd50ed2128a51c3a247059f70d972e1733aef1f1934412af80")
            self.assertGreater(len(browser["macro"]["ribbon"]["blockID"]), 0)
            self.assertEqual({step["orientation"] for step in browser["clicks"]}, {"+", "-"})
            self.assertIn(22, [step["blockID"] for step in browser["clicks"]])
            for step in browser["clicks"]:
                self.assertIn("microAnchors", step["result"])
                self.assertLess(step["input"]["macroQueryStart"], step["input"]["macroQueryEnd"])
                self.assertLess(step["input"]["macroSubjectStart"], step["input"]["macroSubjectEnd"])
                self.assertNotIn("orientation", step["input"])
            self.assertTrue((output / "app/macro.png").is_file())


if __name__ == "__main__":
    unittest.main()
