"""Behavior checks for the reference environment's public command boundary."""

import hashlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[2]
COMMAND = ROOT / "tools/reference/reference.py"


class ReferenceSmokeTests(unittest.TestCase):
    def test_missing_checkout_fails_without_recording_success(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            output = directory / "output"
            result = subprocess.run(
                [
                    sys.executable,
                    str(COMMAND),
                    "smoke",
                    "--checkout",
                    str(directory / "missing"),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("reference checkout is missing", result.stderr)
            self.assertFalse((output / "smoke.json").exists())

    def test_changed_served_asset_is_rejected_before_execution(self):
        source = ROOT / ".reference/ShinySyn"
        if not source.exists():
            self.skipTest("reference-prepare supplies the pinned checkout")
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            checkout = directory / "ShinySyn"
            shutil.copytree(source, checkout)
            with (checkout / "www/js/synteny.min.js").open("a") as asset:
                asset.write("\n// changed by the smoke command test\n")
            result = subprocess.run(
                [
                    sys.executable,
                    str(COMMAND),
                    "smoke",
                    "--checkout",
                    str(checkout),
                    "--output",
                    str(directory / "output"),
                ],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("source hash mismatch: www/js/synteny.min.js", result.stderr)
            self.assertFalse((directory / "output/smoke.json").exists())

    def test_locked_environment_executes_a_real_idle_shiny_session(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("run with pixi run --locked reference-test for the execution check")
        with tempfile.TemporaryDirectory() as temporary:
            output = pathlib.Path(temporary) / "smoke"
            result = subprocess.run(
                [sys.executable, str(COMMAND), "smoke", "--output", str(output)],
                capture_output=True,
                text=True,
                timeout=120,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            evidence = json.loads((output / "smoke.json").read_text())
            self.assertEqual(evidence["status"], "passed")
            self.assertFalse(evidence["biologicalCapture"])
            self.assertEqual(evidence["session"]["observedFontSize"], 15)
            self.assertTrue(evidence["session"]["idleAfterUpdate"])
            self.assertEqual(evidence["compatibilityPatches"], [])
            self.assertTrue((output / "sessionInfo.txt").is_file())
            received = [
                json.loads(entry["raw"])
                for entry in json.loads((output / "transport.json").read_text())
                if entry["direction"] == "received"
            ]
            self.assertIn({"custom": {"updateChrFontSize": 15}}, received)
            self.assertEqual(
                evidence["servedAssets"]["www/js/synteny.min.js"]["sha256"],
                "0845f810e5edb4dd50ed2128a51c3a247059f70d972e1733aef1f1934412af80",
            )
            self.assertEqual(
                evidence["artifacts"]["shiny.log"],
                hashlib.sha256((output / "shiny.log").read_bytes()).hexdigest(),
            )

    def test_smoke_does_not_load_inherited_r_profiles_or_libraries(self):
        if not os.environ.get("PIXI_PROJECT_ROOT"):
            self.skipTest("requires the locked execution environment")
        with tempfile.TemporaryDirectory() as temporary:
            directory = pathlib.Path(temporary)
            profile = directory / "host-profile.R"
            profile.write_text('stop("host R profile was loaded")\n')
            environment = {
                **os.environ,
                "R_PROFILE_USER": str(profile),
                "R_ENVIRON_USER": str(profile),
                "R_LIBS": str(directory),
                "R_LIBS_USER": str(directory),
                "R_LIBS_SITE": str(directory),
            }
            result = subprocess.run(
                [sys.executable, str(COMMAND), "smoke", "--output", str(directory / "output")],
                capture_output=True,
                text=True,
                env=environment,
                timeout=120,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            r = json.loads((directory / "output/r-environment.json").read_text())
            self.assertEqual(
                r["libraryPaths"],
                [str(pathlib.Path(os.environ["CONDA_PREFIX"]) / "lib/R/library")],
            )


if __name__ == "__main__":
    unittest.main()
