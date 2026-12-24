"""Local release checks using small synthetic inputs, with no registry access."""

import hashlib
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

from scripts.rehearse import compare, verify


class RehearsalTest(unittest.TestCase):
    def test_moved_simulated_ref(self):
        commit = "a" * 40
        config = [{"package": "synvista", "url": "https://github.com/obenno/synvista",
                   "subdir": "r", "branch": "v0.1.0"}]
        data = json.dumps(config).encode()
        manifest = {
            "version": "0.1.0", "schemaVersion": "0.1.0", "commit": commit,
            "universe": "https://obenno.r-universe.dev",
            "npm": {"registry": "https://registry.npmjs.org/", "access": "public", "tag": "latest"},
            "registry": {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()},
            "simulatedRefs": {"v0.1.0": "b" * 40},
        }
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            (base / "packages.json").write_bytes(data)
            (base / "manifest.json").write_text(json.dumps(manifest))
            with self.assertRaisesRegex(SystemExit, "Wrong simulated tag target"):
                verify(base, commit, "0.1.0")

    def test_packaged_time_and_one_other_byte(self):
        def archive(base, time, version="0.1.0"):
            base.mkdir(exist_ok=True)
            path = base / "synvista_0.1.0.tar.gz"
            data = (f"Package: synvista\nVersion: {version}\n"
                    f"Packaged: 2026-12-24 {time} UTC; synvista\n").encode()
            with tarfile.open(path, "w:gz") as tar:
                item = tarfile.TarInfo("synvista/DESCRIPTION")
                item.size = len(data)
                tar.addfile(item, io.BytesIO(data))
            return {"synvista": {"filename": path.name,
                                 "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}}

        with tempfile.TemporaryDirectory() as directory:
            a, b = Path(directory) / "a", Path(directory) / "b"
            original = archive(a, "01:02:03")
            compare(a, b, original, archive(b, "01:02:04"))
            with self.assertRaisesRegex(SystemExit, "R tar differs beyond Packaged time"):
                compare(a, b, original, archive(b, "01:02:04", "0.1.1"))
