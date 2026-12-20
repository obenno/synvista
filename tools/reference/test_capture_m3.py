"""Public locked M3 capture-command behavior; no transformation reimplementations."""

import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import capture_m3
import record_m3

ROOT = pathlib.Path(__file__).resolve().parents[2]
COMMAND = ROOT / "tools/reference/capture_m3.py"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def make_valid_m3_pair():
    """Minimal syntactically valid R/browser pair spanning all four M3 views."""
    circular_macro = {
        "plotMode": "circular",
        "queryChrInfo": {"chr": ["Q1"], "start": [0], "end": [100], "chrLength": [101]},
        "subjectChrInfo": {"chr": ["S1"], "start": [0], "end": [200], "chrLength": [201]},
        "ribbon": {"blockID": [1], "orientation": ["+"]},
    }
    parallel_macro = {
        **circular_macro,
        "plotMode": "parallel",
    }
    micro_off = {
        "microQueryRegion": {"gene": ["q1"], "start": [0], "end": [10], "strand": ["+"]},
        "microSubjectRegion": {"gene": ["s1"], "start": [0], "end": [20], "strand": ["+"]},
        "microAnchors": {"q_Gene": ["q1", "q1"], "s_Gene": ["s1", "s2"]},
    }
    micro_on = {
        "microQueryRegion": {"gene": ["q1"], "start": [0], "end": [10], "strand": ["+"]},
        "microSubjectRegion": {"gene": ["s1"], "start": [0], "end": [20], "strand": ["+"]},
        "microAnchors": {"q_Gene": ["q1"], "s_Gene": ["s1"]},
    }
    block1_input = {
        "macroQueryChr": "Q1",
        "macroQueryStart": 0,
        "macroQueryEnd": 100,
        "macroSubjectChr": "S1",
        "macroSubjectStart": 0,
        "macroSubjectEnd": 200,
    }
    dot_payload = {
        "querySpecies": "M3Query",
        "subjectSpecies": "M3Subject",
        "queryChrInfo": circular_macro["queryChrInfo"],
        "subjectChrInfo": circular_macro["subjectChrInfo"],
        "anchorSeed": {
            "queryGene": ["q1", "q2"],
            "subjectGene": ["s1", "s2"],
            "mcscan_score": [100, 50],
            "chr_query": ["Q1", "Q1"],
            "start_query": [0, 50],
            "end_query": [10, 60],
            "strand_query": ["+", "-"],
            "chr_subject": ["S1", "S1"],
            "start_subject": [0, 100],
            "end_subject": [20, 120],
            "strand_subject": ["+", "-"],
        },
    }
    initial_anchors = {
        "queryGene": ["q1", "q2"],
        "chr_query": ["Q1", "Q1"],
        "start_query": [0, 50],
        "end_query": [10, 60],
        "strand_query": ["+", "-"],
        "subjectGene": ["s1", "s2"],
        "chr_subject": ["S1", "S1"],
        "start_subject": [0, 100],
        "end_subject": [20, 120],
        "strand_subject": ["+", "-"],
        "mcscan_score": [100, 50],
    }
    zoomed_anchors = {
        "queryGene": ["q1"],
        "chr_query": ["Q1"],
        "start_query": [0],
        "end_query": [10],
        "strand_query": ["+"],
        "subjectGene": ["s1"],
        "chr_subject": ["S1"],
        "start_subject": [0],
        "end_subject": [20],
        "strand_subject": ["+"],
        "mcscan_score": [100],
    }
    r_results = [
        {"type": "plotMacroSynteny", "payload": circular_macro, "messageTapUnchanged": True},
        {"type": "plotDotView", "payload": dot_payload, "messageTapUnchanged": True},
        {"type": "selected_anchors", "payload": initial_anchors, "messageTapUnchanged": True},
        {
            "type": "plotSelectedMicroSynteny",
            "payload": micro_off,
            "selectedInput": block1_input,
            "oneBestSubject": False,
            "messageTapUnchanged": True,
        },
        {
            "type": "plotSelectedMicroSynteny",
            "payload": micro_on,
            "selectedInput": block1_input,
            "oneBestSubject": True,
            "messageTapUnchanged": True,
        },
        {
            "type": "center_microSynteny",
            "payload": "q1",
            "rowsSelected": 1,
            "messageTapUnchanged": True,
        },
        {"type": "plotMacroSynteny", "payload": parallel_macro, "messageTapUnchanged": True},
        {
            "type": "plotSelectedMicroSynteny",
            "payload": micro_on,
            "selectedInput": block1_input,
            "oneBestSubject": True,
            "messageTapUnchanged": True,
        },
        {"type": "selected_anchors", "payload": zoomed_anchors, "messageTapUnchanged": True},
    ]
    browser = {
        "circular": {
            "macro": circular_macro,
            "clicks": [
                {
                    "label": "block1-off",
                    "blockID": 1,
                    "oneBestSubject": False,
                    "input": block1_input,
                    "result": micro_off,
                },
                {
                    "label": "block1-on",
                    "blockID": 1,
                    "oneBestSubject": True,
                    "input": block1_input,
                    "result": micro_on,
                },
            ],
        },
        "parallel": {
            "macro": parallel_macro,
            "clicks": [
                {
                    "label": "parallel-block1",
                    "blockID": 1,
                    "oneBestSubject": True,
                    "input": block1_input,
                    "result": micro_on,
                },
            ],
        },
        "parityChecks": [
            {
                "blockID": 1,
                "circularInput": block1_input,
                "parallelInput": block1_input,
            },
        ],
        "center": {
            "rowsSelected": 1,
            "message": "q1",
        },
        "dotplot": {
            "payload": dot_payload,
            "initialSelectedAnchors": initial_anchors,
            "zoomedSelectedAnchors": zoomed_anchors,
        },
    }
    return r_results, browser


class M3ValidationTests(unittest.TestCase):
    def test_m3_consistency_accepts_valid_four_view_capture(self):
        r_results, browser = make_valid_m3_pair()
        capture_m3.check_m3_app_browser_consistency(r_results, browser)

    def test_m3_consistency_rejects_bool_int_coercion_across_all_views(self):
        r_results, browser = make_valid_m3_pair()

        # Circular macro bool vs int
        bad_circular = json.loads(json.dumps(browser))
        bad_circular["circular"]["macro"]["ribbon"]["blockID"] = [True]
        with self.assertRaisesRegex(ValueError, "circular/parallel macro"):
            capture_m3.check_m3_app_browser_consistency(r_results, bad_circular)

        # Microsynteny oneBestSubject bool vs int
        bad_one_best = json.loads(json.dumps(browser))
        bad_one_best["circular"]["clicks"][0]["oneBestSubject"] = 0
        with self.assertRaisesRegex(ValueError, "microsynteny"):
            capture_m3.check_m3_app_browser_consistency(r_results, bad_one_best)

        # Feature centering rowsSelected bool vs int
        bad_center = json.loads(json.dumps(browser))
        bad_center["center"]["rowsSelected"] = True
        with self.assertRaisesRegex(ValueError, "center_microSynteny"):
            capture_m3.check_m3_app_browser_consistency(r_results, bad_center)

        # Dotplot payload mismatch
        bad_dot = json.loads(json.dumps(browser))
        bad_dot["dotplot"]["payload"]["anchorSeed"]["start_query"] = [False, 50]
        with self.assertRaisesRegex(ValueError, "plotDotView"):
            capture_m3.check_m3_app_browser_consistency(r_results, bad_dot)

        # Dotplot post-zoom selected_anchors mismatch
        bad_zoom = json.loads(json.dumps(browser))
        bad_zoom["dotplot"]["zoomedSelectedAnchors"]["start_query"] = [False]
        with self.assertRaisesRegex(ValueError, "selected_anchors"):
            capture_m3.check_m3_app_browser_consistency(r_results, bad_zoom)

    def test_m3_consistency_rejects_circular_parallel_selection_parity_mismatch(self):
        r_results, browser = make_valid_m3_pair()
        browser["parityChecks"][0]["parallelInput"] = {
            **browser["parityChecks"][0]["parallelInput"],
            "macroQueryEnd": 99,
        }
        with self.assertRaisesRegex(ValueError, "circular/parallel block-click parity"):
            capture_m3.check_m3_app_browser_consistency(r_results, browser)

    def test_m3_untapped_control_rejects_bool_int_coercion(self):
        with self.assertRaisesRegex(ValueError, "uninstrumented M3 app results differ"):
            capture_m3.check_m3_app_control(
                {"circular": {"clicks": [{"oneBestSubject": False}]}},
                {"circular": {"clicks": [{"oneBestSubject": 0}]}},
            )

    def test_m3_compare_rejects_changed_r_results_or_reordered_rows(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            for name, genes in [("first", ["q1", "q2"]), ("second", ["q2", "q1"])]:
                run = directory / name
                (run / "app").mkdir(parents=True)
                (run / "semantic.json").write_text('{"m3":{"circular":{}}}')
                (run / "app/r-results.json").write_text(
                    json.dumps([{"type": "plotDotView", "payload": {"genes": genes}}])
                )
            with self.assertRaisesRegex(ValueError, "stable R results differ"):
                capture_m3.compare(directory / "first", directory / "second")


class M3StageTests(unittest.TestCase):
    """Test-only M3 staging safety checks; no R or network required."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = pathlib.Path(temporary.name)
        self.project = root / "project"
        self.run_dir = root / "run"
        self.checkout = root / "checkout"
        self.hooks = self.project / "tools/reference"
        self.inputs = self.hooks / "inputs-m3"
        self.recordings = self.project / "fixtures/reference/m3"
        self.lock = self.project / "pixi.lock"

        self.hooks.mkdir(parents=True)
        for name in capture_m3.HARNESS_FILES_M3:
            shutil.copyfile(ROOT / "tools/reference" / name, self.hooks / name)
        shutil.copytree(ROOT / "tools/reference/inputs-m3", self.inputs)
        self.lock.write_bytes(b"unit test m3 lock\n")
        shutil.copytree(ROOT / "fixtures/reference/compact/source", self.checkout)
        dot_ui = self.checkout / "ui/dot_view.ui.R"
        dot_ui.parent.mkdir(parents=True, exist_ok=True)
        dot_ui.write_text("# dot ui test stub\n")
        source_hashes = {
            str(p.relative_to(self.checkout)): digest(p)
            for p in self.checkout.rglob("*")
            if p.is_file()
        }

        self.recordings.mkdir(parents=True)
        self.expected_text = (
            json.dumps(
                {
                    "assertions": [
                        {"id": "m3-circular-mode", "path": ["m3", "circular", "macro", "plotMode"], "equals": "circular"},
                    ]
                }
            )
            + "\n"
        )
        (self.recordings / "expected.json").write_text(self.expected_text)
        self.ledger = {
            "ledgerVersion": 1,
            "milestone": "M3",
            "fixtureId": "reference-m3-extended-2026-12-20",
            "sourceRevision": "unit-test",
            "description": "Test ledger",
            "entries": {
                key: {
                    "id": key,
                    "area": "test",
                    "evidenceClass": "executed-reference",
                    "evidence": {
                        "recording": "m3",
                        "artifactIds": ["raw-results"],
                        "assertions": ["m3-circular-mode"],
                    },
                    "legacy": {"observed": True},
                    "synvista": {"corrected": True},
                    "rationale": "Test rationale",
                }
                for key in record_m3.REQUIRED_LEDGER_DIVERGENCES
            },
        }
        self.ledger_text = json.dumps(self.ledger, indent=2) + "\n"
        (self.recordings / "correction-ledger.json").write_text(self.ledger_text)

        for name in ("app", "app-untapped"):
            (self.run_dir / name).mkdir(parents=True)
        (self.run_dir / "app/sessionInfo.txt").write_text("test-only")
        (self.run_dir / "app/r-packages.tsv").write_text("Package\tVersion\nshiny\t1.14.0\n")
        (self.run_dir / "app/r-environment.json").write_text('{"rVersion":"test-only"}')
        for rel in (
            "commands.json",
            "app/transport.json",
            "app/r-results.json",
            "app/actions.json",
            "app/shiny.log",
            "app-untapped/results.json",
        ):
            (self.run_dir / rel).write_text("[]\n")
        (self.run_dir / "app/results.json").write_text(
            json.dumps(
                {
                    "browser": {"name": "Chromium", "version": "test"},
                    "order": {"query": ["Q1", "Q2"], "subject": ["S1", "S2"]},
                }
            )
        )
        (self.run_dir / "semantic.json").write_text(
            json.dumps({"m3": {"circular": {"macro": {"plotMode": "circular"}}}}) + "\n"
        )
        (self.run_dir / "instrumentation.json").write_text(
            json.dumps(
                {
                    "files": {name: digest(self.hooks / name) for name in capture_m3.HARNESS_FILES_M3},
                }
            )
        )
        self.report = {
            "status": "passed",
            "suite": "m3",
            "capturedAt": "2026-12-20T00:00:00Z",
            "platform": "test",
            "pixiVersion": "test",
            "sourceRevision": "unit-test",
            "sourceHashes": source_hashes,
            "inputHashes": {p.name: digest(p) for p in self.inputs.iterdir() if p.is_file()},
            "pixiLockSha256": digest(self.lock),
            "artifacts": {
                str(p.relative_to(self.run_dir)): digest(p)
                for p in self.run_dir.rglob("*")
                if p.is_file()
            },
        }
        self.save_report()
        pin = {"repository": "unit-test", "revision": "unit-test", "files": source_hashes.copy()}
        overrides = patch.multiple(record_m3, ROOT=self.project, PIN=pin, verify_checkout=lambda _: None)
        overrides.start()
        self.addCleanup(overrides.stop)

    def save_report(self):
        (self.run_dir / "capture.json").write_text(json.dumps(self.report))

    def test_stage_rejects_missing_required_divergence_in_correction_ledger(self):
        broken = json.loads(self.ledger_text)
        del broken["entries"]["pure-vector-svg-export"]
        (self.recordings / "correction-ledger.json").write_text(json.dumps(broken))
        with self.assertRaisesRegex(ValueError, "pure-vector-svg-export"):
            record_m3.stage(self.run_dir, self.checkout, True)
        self.assertFalse((self.recordings / "manifest.json").exists())

    def test_stage_rejects_ledger_citation_of_unknown_assertion(self):
        broken = json.loads(self.ledger_text)
        broken["entries"]["pure-vector-svg-export"]["evidence"]["assertions"] = ["nonexistent"]
        (self.recordings / "correction-ledger.json").write_text(json.dumps(broken))
        with self.assertRaisesRegex(ValueError, "unknown assertion"):
            record_m3.stage(self.run_dir, self.checkout, True)
        self.assertFalse((self.recordings / "manifest.json").exists())

    def test_stage_rejects_changed_harness_or_input(self):
        with (self.hooks / "browser_m3.mjs").open("a") as handle:
            handle.write("\n// modified after capture\n")
        with self.assertRaisesRegex(ValueError, "capture harness differs: browser_m3.mjs"):
            record_m3.stage(self.run_dir, self.checkout, True)
        self.assertFalse((self.recordings / "manifest.json").exists())

    def test_stage_binds_all_artifacts_including_correction_ledger_and_preserves_reviewed_files(self):
        record_m3.stage(self.run_dir, self.checkout, True)
        manifest = json.loads((self.recordings / "manifest.json").read_text())
        entries = {a["id"]: a for a in manifest["artifacts"]}
        self.assertIn("m3-correction-ledger", entries)
        self.assertEqual(entries["m3-correction-ledger"]["kind"], "correction-ledger")
        self.assertEqual(
            entries["m3-correction-ledger"]["sha256"],
            digest(self.recordings / "correction-ledger.json"),
        )
        self.assertEqual(entries["expected"]["sha256"], digest(self.recordings / "expected.json"))
        self.assertEqual((self.recordings / "expected.json").read_text(), self.expected_text)
        self.assertEqual((self.recordings / "correction-ledger.json").read_text(), self.ledger_text)
        self.assertEqual(entries["pixi-lock"]["sha256"], self.report["pixiLockSha256"])


class M3LockedExecutionTests(unittest.TestCase):
    def test_m3_app_executes_all_four_views_and_passes_reviewed_expectations(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("requires pixi run --locked reference-test")
        with tempfile.TemporaryDirectory() as temporary:
            output = pathlib.Path(temporary) / "m3-capture"
            result = subprocess.run(
                [sys.executable, str(COMMAND), "capture", "--output", str(output)],
                capture_output=True,
                text=True,
                timeout=240,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            evidence = json.loads((output / "capture.json").read_text())
            self.assertEqual(evidence["status"], "passed")
            self.assertEqual(evidence["suite"], "m3")
            self.assertEqual(
                evidence["sourceRevision"],
                "0d48d7b9778084a5c3ec5488926e4b49c33c7e8b",
            )
            self.assertTrue(evidence["inputsUnchanged"])
            self.assertTrue(evidence["untappedStatesEqual"])
            browser = json.loads((output / "app/results.json").read_text())
            self.assertEqual(browser["circular"]["macro"]["plotMode"], "circular")
            self.assertEqual(browser["parallel"]["macro"]["plotMode"], "parallel")
            self.assertEqual([t["binCount"] for t in browser["density"]["tiers"]], [0, 0, 100, 50])
            self.assertEqual(browser["center"]["message"], "q1_010")
            self.assertEqual(len(browser["dotplot"]["initialSelectedAnchors"]["queryGene"]), 74)
            self.assertEqual(len(browser["dotplot"]["zoomedSelectedAnchors"]["queryGene"]), 21)


if __name__ == "__main__":
    unittest.main()
