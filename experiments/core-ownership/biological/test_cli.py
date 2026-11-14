"""Public CLI behavior using small self-authored files; no historical data needed."""

import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_converter import tiny, options

CLI = Path(__file__).with_name("cli.py")


class CliTests(unittest.TestCase):
    def test_request_rejects_duplicate_json_keys(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            request = root / "request.json"
            request.write_text('{"options":{},"options":{},"artifacts":[]}')
            run = subprocess.run([sys.executable, str(CLI), "convert", "--request", str(request), "--output", str(root / "out")], capture_output=True, text=True)
            self.assertNotEqual(run.returncode, 0)
            self.assertEqual(json.loads(run.stderr)["diagnostics"][0]["code"], "invalid-json")
            self.assertFalse((root / "out").exists())

    def test_pinned_acquisition_rejects_unverified_manifest_before_conversion(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "manifest.json").write_text("{}")
            command = [sys.executable, str(CLI), "acquire-t03", "--manifest", str(root / "manifest.json"),
                       "--checkout", str(root), "--approval", str(root / "approval.md"),
                       "--output", str(root / "output")]
            run = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(run.returncode, 0)
            self.assertEqual(json.loads(run.stderr)["diagnostics"][0]["code"], "hash-mismatch")
            self.assertFalse((root / "output").exists())

    def test_cli_compares_actual_captured_columns_and_reports_explicit_corrections(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            artifacts = tiny()
            for a in artifacts:
                (root / a["id"]).write_bytes(a.pop("text").encode())
                a["path"] = a["id"]
            captured = [{
                "type": "plotMacroSynteny", "scoreType": ["numeric"],
                "payload": {"ribbon": {"blockID": [1], "queryChr": ["q"], "queryStart": [0], "queryEnd": [10],
                                        "subjectChr": ["s"], "subjectStart": [10], "subjectEnd": [20],
                                        "orientation": ["+"], "aspan": [2], "bspan": [2], "score": [2]},
                            "queryChrInfo": {"chr": ["q"], "start": [0], "end": [21], "chrLength": [22]},
                            "subjectChrInfo": {"chr": ["s"], "start": [10], "end": [20], "chrLength": [11]}},
                "seedJoined": {"blockID": [1, 1], "queryGene": ["q1", "q2"], "subjectGene": ["s1", "s2"],
                               "queryChr": ["q", "q"], "queryStart": [0, 5], "queryEnd": [5, 10],
                               "subjectChr": ["s", "s"], "subjectStart": [10, 15], "subjectEnd": [15, 20]},
                "anchorFull": {"q_Gene": ["q1"], "s_Gene": ["s1"], "score": [10]},
            }]
            (root / "capture.json").write_text(json.dumps(captured))
            reference = {"rResults": {"path": "capture.json", "sha256": hashlib.sha256((root / "capture.json").read_bytes()).hexdigest()},
                         "minimumContainedFeaturesPerSide": 0}
            request = root / "request.json"
            request.write_text(json.dumps({"artifacts": artifacts, "options": options(), "reference": reference}))
            command = [sys.executable, str(CLI), "convert", "--request", str(request), "--output", str(root / "out")]
            run = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            report = json.loads((root / "out" / "report.json").read_text())["referenceComparison"]
            self.assertEqual(report["seedJoinedRowsChecked"], 2)
            self.assertEqual(report["macro"][0]["orientationMatches"], True)
            self.assertEqual(report["halfOpenWidths"][0]["capturedLegacyWidth"], 22)
            self.assertEqual(report["halfOpenWidths"][0]["canonicalWidth"], 21)
            self.assertEqual(report["rScoreType"], ["numeric"])
            self.assertEqual(report["canonicalNumericScores"], 0)
            captured[0]["seedJoined"]["queryEnd"][0] = 6
            (root / "capture.json").write_text(json.dumps(captured))
            reference["rResults"]["sha256"] = hashlib.sha256((root / "capture.json").read_bytes()).hexdigest()
            request.write_text(json.dumps({"artifacts": artifacts, "options": options(), "reference": reference}))
            command[-1] = str(root / "mismatch")
            bad = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertEqual(json.loads(bad.stderr)["diagnostics"][0]["code"], "reference-mismatch")
            self.assertFalse((root / "mismatch" / "dataset.json").exists())

    def test_cli_verifies_input_and_output_hashes_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            artifacts = tiny()
            for a in artifacts:
                p = root / (a["id"] + ".txt")
                p.write_bytes(a.pop("text").encode())
                a["path"] = p.name
            request = root / "request.json"
            request.write_text(json.dumps({"artifacts": artifacts, "options": options()}))
            output = root / "result"
            command = [sys.executable, str(CLI), "convert", "--request", str(request), "--output", str(output)]
            run = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            manifest = json.loads((output / "manifest.json").read_text())
            self.assertEqual(manifest["evidenceClass"], "source-conversion")
            self.assertEqual(manifest["counts"]["features"], 5)
            for entry in manifest["outputs"]:
                content = (output / entry["path"]).read_bytes()
                self.assertEqual(hashlib.sha256(content).hexdigest(), entry["sha256"])
                self.assertEqual(len(content), entry["bytes"])
            self.assertTrue(manifest["converter"]["files"])
            self.assertEqual(manifest["completion"], "complete")
            for entry in manifest["converter"]["files"]:
                self.assertEqual(hashlib.sha256((output / "converter" / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])
            original = (output / "dataset.json").read_bytes()
            again = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual((output / "dataset.json").read_bytes(), original)
            (root / "qb.txt").write_text("tampered")
            command[-1] = str(root / "tampered")
            bad = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertEqual(json.loads(bad.stderr)["diagnostics"][0]["code"], "hash-mismatch")
            self.assertFalse((root / "tampered" / "dataset.json").exists())


if __name__ == "__main__":
    unittest.main()
