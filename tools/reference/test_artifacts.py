"""Content-addressed retrieval command; no network, no expectation refresh."""

import hashlib
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
COMMAND = ROOT / "tools/reference/artifacts.py"


class ArtifactCommandTests(unittest.TestCase):
    def test_corrupt_content_store_cannot_supply_an_external_capture(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = pathlib.Path(temporary)
            digest = hashlib.sha256(b"reviewed bytes").hexdigest()
            stored = root / "store" / digest / "result.json"
            stored.parent.mkdir(parents=True)
            stored.write_text("corrupt bytes")
            manifest = root / "manifest.json"
            manifest.write_text(json.dumps({"artifacts": [{"id": "raw", "sha256": digest,
                "path": f".external/{digest}/result.json", "retrieval": {"required": False}}]}))
            result = subprocess.run([sys.executable, str(COMMAND), "retrieve", "--manifest",
                str(manifest), "--artifact", "raw", "--store", str(root / "store")],
                capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("stored artifact hash mismatch", result.stderr)
            self.assertFalse((root / ".external" / digest / "result.json").exists())


if __name__ == "__main__":
    unittest.main()
