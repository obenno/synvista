"""Public staging CLI must preserve captured provenance before any fixture writes."""

import hashlib
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]


class RecordedProvenanceTests(unittest.TestCase):
    def test_staging_rejects_harness_changed_since_capture_without_writing_fixtures(self):
        checkout = ROOT / ".reference/ShinySyn"
        if not checkout.exists():
            self.skipTest("reference-prepare supplies the pinned checkout")
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            project = directory / "project"
            harness = project / "tools/reference"
            shutil.copytree(ROOT / "tools/reference", harness)
            shutil.copyfile(ROOT / "pixi.lock", project / "pixi.lock")
            run = directory / "run"
            run.mkdir()
            # A synthetic staging candidate, not an executed-reference claim.
            # All files the public stager needs exist so the old command would
            # succeed and silently pair this capture with the changed hook.
            for name in ["compact", "app", "baseline", "app-untapped", "served-replay"]:
                (run / name).mkdir()
            for name in ["compact", "app"]:
                for filename in ["sessionInfo.txt", "r-packages.tsv"]:
                    shutil.copyfile(ROOT / "fixtures/reference/compact/environment" / filename,
                                    run / name / filename)
                (run / name / "r-environment.json").write_text('{"rVersion":"test-only"}')
            for filename in ["commands.json", "compact/messages.json", "compact/results.json",
                             "compact/actions.json", "compact/r.log", "baseline/results.json",
                             "app/transport.json", "app/r-results.json", "app/actions.json",
                             "app/shiny.log", "reconciliation.json", "semantic.json",
                             "app-untapped/results.json", "served-replay/results.json",
                             "served-replay/actions.json"]:
                (run / filename).write_text("[]\n")
            (run / "app/results.json").write_text(json.dumps({
                "order": {"query": ["Q1"], "subject": ["S1"]},
                "browser": {"name": "test-only", "version": "not-executed"},
            }))
            recorded = json.loads((ROOT / "fixtures/reference/compact/instrumentation.json").read_text())
            # Capture the sandbox's original files, then change only a current hook.
            recorded["files"] = {name: hashlib.sha256((harness / name).read_bytes()).hexdigest()
                                 for name in recorded["files"]}
            instrumentation = run / "instrumentation.json"
            instrumentation.write_text(json.dumps(recorded))
            (run / "capture.json").write_text(json.dumps({
                "status": "passed", "suite": "all", "capturedAt": "2026-11-10T00:00:00+00:00",
                "platform": "test-only", "pixiVersion": "test-only",
                "artifacts": {"instrumentation.json": hashlib.sha256(instrumentation.read_bytes()).hexdigest()},
            }))
            with (harness / "browser.mjs").open("a") as hook:
                hook.write("\n// changed after the recorded capture\n")
            expected = project / "fixtures/reference/compact/expected.json"
            expected.parent.mkdir(parents=True)
            expected.write_text('{"reviewed": "must remain unchanged"}\n')
            full_expected = project / "fixtures/reference/full/expected.json"
            full_expected.parent.mkdir(parents=True)
            full_expected.write_text(expected.read_text())

            result = subprocess.run([
                sys.executable, str(harness / "record-fixtures.py"), "--run", str(run),
                "--store", str(directory / "store"), "--checkout", str(checkout),
            ], capture_output=True, text=True)

            self.assertNotEqual(result.returncode, 0)
            self.assertIn("capture harness differs: browser.mjs", result.stderr)
            self.assertEqual(expected.read_text(), '{"reviewed": "must remain unchanged"}\n')
            self.assertEqual(list(expected.parent.iterdir()), [expected])
            self.assertFalse((directory / "store").exists())


if __name__ == "__main__":
    unittest.main()
