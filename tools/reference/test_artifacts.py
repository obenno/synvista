"""Content-addressed retrieval command; no network, no expectation refresh."""

import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from artifacts import retrieve

ROOT = pathlib.Path(__file__).resolve().parents[2]
COMMAND = ROOT / "tools/reference/artifacts.py"


class ArtifactCommandTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = pathlib.Path(temporary.name)
        self.content = b"reviewed bytes"
        digest = hashlib.sha256(self.content).hexdigest()
        self.store = root / "store"
        self.stored = self.store / digest / "result.json"
        self.stored.parent.mkdir(parents=True)
        self.stored.write_bytes(self.content)
        relative = f".external/{digest}/result.json"
        self.target = root / relative
        self.manifest = root / "manifest.json"
        self.manifest.write_text(json.dumps({"artifacts": [{"id": "raw", "sha256": digest,
            "path": relative, "retrieval": {"required": False}}]}))

    def run_command(self):
        return subprocess.run([sys.executable, str(COMMAND), "retrieve", "--manifest",
            str(self.manifest), "--artifact", "raw", "--store", str(self.store)],
            capture_output=True, text=True)

    def test_corrupt_content_store_cannot_supply_an_external_capture(self):
        self.stored.write_text("corrupt bytes")
        result = self.run_command()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("stored artifact hash mismatch", result.stderr)
        self.assertFalse(self.target.exists())

    def test_interrupted_copy_cleans_up_and_allows_retry(self):
        def interrupt(original, destination):
            destination.write(original.read(1))
            raise KeyboardInterrupt

        with patch("artifacts.shutil.copyfileobj", interrupt), self.assertRaises(KeyboardInterrupt):
            retrieve(self.manifest, "raw", self.store)
        self.assertEqual(list(self.target.parent.iterdir()), [])
        result = self.run_command()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.target.read_bytes(), self.content)

    def test_unverified_copy_is_not_published(self):
        def truncate(original, destination):
            destination.write(original.read(1))

        with patch("artifacts.shutil.copyfileobj", truncate), self.assertRaisesRegex(ValueError, "hash mismatch"):
            retrieve(self.manifest, "raw", self.store)
        self.assertEqual(list(self.target.parent.iterdir()), [])

    def test_concurrent_retrieval_sees_no_partial_target(self):
        def interleave(original, destination):
            destination.write(original.read(1))
            other = self.run_command()
            self.assertEqual(other.returncode, 0, other.stderr)
            self.assertEqual(self.target.read_bytes(), self.content)
            destination.write(original.read())

        with patch("artifacts.shutil.copyfileobj", interleave):
            retrieve(self.manifest, "raw", self.store)
        self.assertEqual(self.target.read_bytes(), self.content)
        self.assertEqual(list(self.target.parent.iterdir()), [self.target])

    def test_changed_target_is_preserved_even_if_created_during_copy(self):
        def interleave(original, destination):
            self.target.write_bytes(b"changed")
            destination.write(original.read())

        with patch("artifacts.shutil.copyfileobj", interleave), self.assertRaisesRegex(ValueError, "refusing to overwrite"):
            retrieve(self.manifest, "raw", self.store)
        result = self.run_command()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("refusing to overwrite", result.stderr)
        self.assertEqual(self.target.read_bytes(), b"changed")
        self.assertEqual(list(self.target.parent.iterdir()), [self.target])


if __name__ == "__main__":
    unittest.main()
