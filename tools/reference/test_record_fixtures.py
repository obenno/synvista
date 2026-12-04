"""Public staging CLI must preserve captured provenance before any fixture writes."""

import hashlib
import importlib
import json
import pathlib
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = pathlib.Path(__file__).resolve().parents[2]
recorder = importlib.import_module("record-fixtures")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class StageTests(unittest.TestCase):
    """Test-only candidate and checkout; no full sample data, R or network needed."""

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = pathlib.Path(temporary.name)
        self.project = root / "project"
        self.run_dir = root / "run"
        self.store = root / "owner's private store"
        self.checkout = root / "checkout"
        self.hooks = self.project / "tools/reference"
        self.recordings = self.project / "fixtures/reference"
        self.lock = self.project / "pixi.lock"
        self.inputs = self.hooks / "inputs"
        self.lifted = "Athaliana167.Alyrata384.lifted.anchors"
        compact = ROOT / "fixtures/reference/compact"
        shutil.copytree(compact / "harness", self.hooks)
        shutil.copytree(compact / "inputs", self.inputs)
        self.lock.write_bytes(b"unit test lock\n")
        shutil.copytree(compact / "source", self.checkout)
        sample = self.checkout / "test_data" / self.lifted
        sample.parent.mkdir()
        # Different separators than the real capture: 175 and 7886 are in group 3.
        sample.write_text("".join("###\n" if i in (1, 150, 151, 7900, 38000) else "q\ts\t1\n"
                                  for i in range(1, 38027)))
        source_hashes = {str(p.relative_to(self.checkout)): digest(p)
                         for p in self.checkout.rglob("*") if p.is_file()}
        self.expected_text = {
            "compact": json.dumps({"assertions": [{"id": "compact-case", "path": ["compact", 0, "id"], "equals": "case"}]}) + "\n",
            "full": json.dumps({"assertions": [{"id": "full-ribbons", "path": ["app", "macro", "ribbons"], "length": 1}]}) + "\n",
        }
        for target in ("compact", "full"):
            expected = self.recordings / target / "expected.json"
            expected.parent.mkdir(parents=True)
            expected.write_text(self.expected_text[target])
        for name in ("compact", "app", "baseline", "app-untapped", "served-replay"):
            (self.run_dir / name).mkdir(parents=True)
        for name in ("compact", "app"):
            (self.run_dir / name / "sessionInfo.txt").write_text("test-only")
            (self.run_dir / name / "r-packages.tsv").write_text("Package\tVersion\n")
            (self.run_dir / name / "r-environment.json").write_text('{"rVersion":"test-only"}')
        for path in ("commands.json", "compact/messages.json", "compact/results.json", "compact/actions.json",
                     "compact/r.log", "baseline/results.json", "app/transport.json", "app/r-results.json",
                     "app/actions.json", "app/shiny.log", "app-untapped/results.json", "reconciliation.json",
                     "served-replay/results.json", "served-replay/actions.json",
                     "app/recorded.png", "served-replay/recorded.png"):
            (self.run_dir / path).write_text("[]\n")
        (self.run_dir / "semantic.json").write_text(json.dumps({
            "compact": [{"id": "case"}], "app": {"macro": {"ribbons": [1]}}}) + "\n")
        (self.run_dir / "app/results.json").write_text(json.dumps({
            "browser": {"name": "test-only", "version": "test"}, "order": {"query": [], "subject": []}}))
        shutil.copyfile(compact / "instrumentation.json", self.run_dir / "instrumentation.json")
        self.report = {
            "status": "passed", "suite": "all", "capturedAt": "unit-test", "platform": "test", "pixiVersion": "test",
            "sourceRevision": "unit-test", "sourceHashes": source_hashes,
            "inputHashes": {p.name: digest(p) for p in self.inputs.iterdir()}, "pixiLockSha256": digest(self.lock),
            "artifacts": {str(p.relative_to(self.run_dir)): digest(p) for p in self.run_dir.rglob("*") if p.is_file()},
        }
        self.save_report()
        pin = {"repository": "unit-test", "revision": "unit-test", "files": source_hashes.copy()}
        # The checkout verifier has its own Git boundary. Stage everything else,
        # including the full-input digest check and real filesystem publication.
        overrides = patch.multiple(recorder, ROOT=self.project, PIN=pin, verify_checkout=lambda _: None)
        overrides.start()
        self.addCleanup(overrides.stop)

    def save_report(self):
        (self.run_dir / "capture.json").write_text(json.dumps(self.report))

    def stage(self):
        recorder.stage(self.run_dir, self.store, self.checkout, True)

    def reject(self, message, expected_override=None):
        with self.assertRaisesRegex(ValueError, message):
            self.stage()
        self.assertFalse(self.store.exists())
        for name in ("compact", "full"):
            directory = self.recordings / name
            self.assertEqual(list(directory.iterdir()), [directory / "expected.json"])
            expected_body = (expected_override or {}).get(name, self.expected_text[name])
            self.assertEqual((directory / "expected.json").read_text(), expected_body)

    def test_lock_changed_after_capture(self):
        self.lock.write_bytes(b"other lock")
        self.reject("pixi.lock")

    def test_input_changed_after_capture(self):
        (self.inputs / "query.bed").write_bytes(b"other input")
        self.reject("query.bed")

    def test_capture_requires_complete_inventories_and_lock_identity(self):
        for field in ("inputHashes", "pixiLockSha256", "sourceHashes"):
            with self.subTest(field=field):
                saved = self.report.pop(field)
                self.save_report()
                try:
                    self.reject(field)
                finally:
                    self.report[field] = saved
        del self.report["inputHashes"]["cases.json"]
        self.save_report()
        self.reject("inputHashes")

    def test_input_dropped_since_capture(self):
        (self.inputs / "cases.json").unlink()
        self.reject("inputHashes")

    def test_uninventoried_required_full_result_rejects_both_variants(self):
        del self.report["artifacts"]["app/r-results.json"]
        self.save_report()
        self.reject("r-results.json")

    def test_wrong_full_input_identity_rejects_both_variants(self):
        self.report["sourceHashes"]["test_data/" + self.lifted] = "0" * 64
        self.save_report()
        self.reject("sourceHashes")

    def test_expected_changed_after_capture_rejects_both_variants(self):
        full_expected = self.recordings / "full/expected.json"
        for label, payload, error in (
            ("failing-value", json.dumps({"assertions": [{"id": "bad", "path": ["app", "macro", "ribbons"], "length": 2}]}), "expectation length failed: bad"),
            ("boolean-length", json.dumps({"assertions": [{"id": "bool", "path": ["app", "macro", "ribbons"], "length": True}]}), "expectation length failed: bool"),
            ("missing-path", json.dumps({"assertions": [{"id": "path", "path": ["app", "missing"], "equals": 1}]}), "expectation path failed: path"),
            ("empty-assertions", json.dumps({"assertions": []}), "reviewed expectations must contain assertions"),
            ("non-object-json", '"reviewed"\n', "reviewed expectations must contain assertions"),
        ):
            with self.subTest(label=label):
                full_expected.write_text(payload)
                self.reject(error, expected_override={"full": payload})

    def test_success_binds_stored_bytes_to_capture_identities(self):
        self.stage()
        for name in ("compact", "full"):
            directory = self.recordings / name
            manifest = json.loads((directory / "manifest.json").read_text())
            entries = {a["id"]: a for a in manifest["artifacts"]}
            expected = {"pixi-lock": self.report["pixiLockSha256"]}
            if name == "compact":
                expected.update({"input-" + k: v for k, v in self.report["inputHashes"].items()})
            else:
                expected["input-" + self.lifted] = self.report["sourceHashes"]["test_data/" + self.lifted]
            for artifact_id, sha in expected.items():
                artifact = entries[artifact_id]
                self.assertEqual(artifact["sha256"], sha)
                path = (self.store / sha / pathlib.Path(artifact["path"]).name if artifact["retrieval"]
                        else directory / artifact["path"])
                self.assertEqual(digest(path), sha)

    def test_only_inventoried_screenshots_and_shell_replayable_store(self):
        for directory in ("app", "served-replay"):
            (self.run_dir / directory / "late.png").write_bytes(b"not captured")
        self.stage()
        directory = self.recordings / "full"
        manifest = json.loads((directory / "manifest.json").read_text())
        self.assertEqual([a["id"] for a in manifest["artifacts"] if a["kind"] == "screenshot"],
                         ["screenshot-recorded", "compact-screenshot-recorded"])
        for a in manifest["artifacts"]:
            if a["retrieval"]:
                self.assertEqual(shlex.split(a["retrieval"]["command"]), ["pixi", "run", "--locked", "python",
                    "tools/reference/artifacts.py", "retrieve", "--manifest", "fixtures/reference/full/manifest.json",
                    "--artifact", a["id"], "--store", str(self.store)])
        self.assertFalse((directory / "screenshots/late.png").exists())

    def test_witness_groups_follow_physical_rows_even_when_separators_move(self):
        self.stage()
        witnesses = json.loads((self.recordings / "full/manifest.json").read_text())["context"]["witnesses"]
        self.assertEqual([(w["rows"], w["groups"]) for w in witnesses],
                         [([120], ["1"]), ([175, 7886], ["3"]), ([7905], ["4"]), ([38026], ["5"])])

    def test_replace_rejects_aliases_before_publishing_either_variant(self):
        expected = self.recordings / "compact/expected.json"
        full = self.recordings / "full"
        for alias, original, hardlink in (
            (full / "manifest.json", expected, False), (full / "commands.json", expected, True),
            (full / "environment", expected.parent, False), (self.store, expected.parent, False),
        ):
            with self.subTest(alias=alias):
                if hardlink:
                    alias.hardlink_to(original)
                else:
                    alias.symlink_to(original)
                try:
                    with self.assertRaisesRegex(ValueError, "link"):
                        self.stage()
                    self.assertEqual(expected.read_text(), self.expected_text["compact"])
                    self.assertEqual(list(expected.parent.iterdir()), [expected])
                finally:
                    alias.unlink()

    def test_cli_rejects_harness_changed_since_capture_without_writing_fixtures(self):
        checkout = ROOT / ".reference/ShinySyn"
        if not checkout.exists():
            self.skipTest("reference-prepare supplies the pinned checkout")
        command = self.hooks / "record-fixtures.py"
        shutil.copyfile(ROOT / "tools/reference" / command.name, command)
        with (self.hooks / "browser.mjs").open("a") as hook:
            hook.write("\n// changed after the recorded capture\n")
        result = subprocess.run([sys.executable, "-B", str(command), "--run", str(self.run_dir),
                                 "--store", str(self.store), "--checkout", str(checkout)],
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("capture harness differs: browser.mjs", result.stderr)
        self.assertFalse(self.store.exists())
        for name in ("compact", "full"):
            expected = self.recordings / name / "expected.json"
            self.assertEqual(list(expected.parent.iterdir()), [expected])
            self.assertEqual(expected.read_text(), self.expected_text[name])


class RecordedProvenanceTests(unittest.TestCase):
    def test_sealed_full_witness_erratum_is_bound_to_the_recording_and_source(self):
        recordings = ROOT / "fixtures/reference"
        erratum = json.loads((recordings / "full-witness-erratum.json").read_text())
        manifest = recordings / erratum["manifest"]
        self.assertEqual(digest(manifest), erratum["manifestSha256"])
        recorded = json.loads(manifest.read_text())
        self.assertEqual(erratum["corrects"], "/context/witnesses/0")
        witness = recorded["context"]["witnesses"][0]
        self.assertEqual(erratum["artifactId"], witness["artifactId"])
        source = next(a for a in recorded["artifacts"] if a["id"] == witness["artifactId"])
        self.assertEqual(erratum["artifactSha256"], source["sha256"])
        row_groups = {int(row): group for row, group in erratum["sourceGroupsByPhysicalRow"].items()}
        self.assertEqual(list(row_groups), witness["rows"])
        self.assertEqual(row_groups, {120: "1", 175: "2", 7886: "23", 7905: "23", 38026: "140"})
        # External bytes are optional in routine tests. When available, verify
        # the input identity before an independent review of separator ordinals.
        path = manifest.parent / source["path"]
        if path.exists():
            self.assertEqual(digest(path), source["sha256"])
            lines = path.read_bytes().splitlines()
            for row, group in row_groups.items():
                self.assertEqual(len(lines[row - 1].split(b"\t")), 3)
                self.assertEqual(str(lines[:row].count(b"###")), group)

if __name__ == "__main__":
    unittest.main()
