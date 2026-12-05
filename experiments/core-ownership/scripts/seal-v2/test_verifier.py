"""Tiny filesystem controls for final seal acceptance; never qualification data."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import verify_seal as v

BASE = Path("/data/tmp/opencode/synvista-co-a-gap-closure-evidence-01")
SEALER = Path("/data/tmp/opencode/synvista-co-a-gap-closure-clean-01/experiments/core-ownership/scripts/seal-evidence.py")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run():
    controls = []
    with tempfile.TemporaryDirectory(prefix="seal-controls-v2-", dir=BASE / "tmp") as temp:
        root = Path(temp)
        (root / "nested").mkdir()
        (root / "nested/a.txt").write_bytes(b"alpha\n")
        (root / "b.txt").write_bytes(b"beta\n")
        (root / "borrowed-link").symlink_to("absent-outside-target")
        result = subprocess.run([sys.executable, str(SEALER), str(root)], capture_output=True, text=True, check=True)
        declared = json.loads(result.stdout)
        baseline = v.verify(root, declared["manifest"], declared["sha256sums"])
        v.require(baseline["entries"] == 3 and baseline["regularFiles"] == 2 and baseline["symlinks"] == 1,
                  "known small inventory")
        controls.append(dict(id="actual-v1-sealer-output", rejected=False))
        original_manifest, original_sums = (root / "all-evidence.json").read_bytes(), (root / "SHA256SUMS").read_bytes()
        original = json.loads(original_manifest)

        def restore():
            (root / "all-evidence.json").write_bytes(original_manifest)
            (root / "SHA256SUMS").write_bytes(original_sums)

        def replace_manifest(data):
            encoded = json.dumps(data).encode()
            (root / "all-evidence.json").write_bytes(encoded)
            lines = [line for line in original_sums.decode().splitlines() if not line.endswith("  all-evidence.json")]
            (root / "SHA256SUMS").write_text("\n".join([*lines, sha(encoded) + "  all-evidence.json"]) + "\n")

        def rejected(name, action, expected):
            try:
                action()
            except v.SealError as error:
                v.require(expected in str(error), "wrong control rejection: " + name + ": " + str(error))
                controls.append(dict(id=name, rejected=True, reason=str(error)))
            else:
                raise v.SealError("invalid seal accepted: " + name)

        duplicate = deepcopy(original)
        duplicate["files"].append(deepcopy(duplicate["files"][0]))
        replace_manifest(duplicate)
        legacy = subprocess.run([sys.executable, str(SEALER.with_name("verify-evidence.py")), str(root)], capture_output=True, text=True)
        v.require(legacy.returncode == 0, "old duplicate-path acceptance regression not reproduced")
        rejected("duplicate-manifest-path-synchronized-sums", lambda: v.verify(root), "duplicate manifest path")
        restore()
        changed = deepcopy(original)
        changed["files"][1] = deepcopy(changed["files"][0])
        replace_manifest(changed)
        rejected("count-preserving-duplicate-manifest-path", lambda: v.verify(root), "duplicate manifest path")
        restore()
        changed = deepcopy(original)
        changed["files"][0]["path"] = "../outside.txt"
        replace_manifest(changed)
        rejected("escaping-manifest-path", lambda: v.verify(root), "escaping path")
        restore()
        (root / "nested/a.txt").write_bytes(b"ALPHA\n")
        rejected("same-size-file-content-change", lambda: v.verify(root), "file identity mismatch")
        (root / "nested/a.txt").write_bytes(b"alpha\n")
        (root / "extra.txt").write_bytes(b"x")
        rejected("extra-file", lambda: v.verify(root), "extra evidence entry")
        (root / "extra.txt").unlink()
        (root / "b.txt").unlink()
        rejected("missing-file", lambda: v.verify(root), "missing evidence entries")
        (root / "b.txt").symlink_to("nested/a.txt")
        rejected("regular-file-replaced-by-symlink", lambda: v.verify(root), "expected regular file")
        (root / "b.txt").unlink()
        (root / "b.txt").write_bytes(b"beta\n")
        (root / "borrowed-link").unlink()
        (root / "borrowed-link").symlink_to("different-absent-target")
        rejected("symlink-target-change", lambda: v.verify(root), "symlink identity mismatch")
        (root / "borrowed-link").unlink()
        (root / "borrowed-link").symlink_to("absent-outside-target")
        (root / "SHA256SUMS").write_bytes(original_sums + original_sums.splitlines(keepends=True)[0])
        rejected("duplicate-checksum-line", lambda: v.verify(root), "duplicate checksum path")
        restore()
        (root / "all-evidence.json").write_text(original_manifest.decode().replace('"version": 1,', '"version": 1, "version": 1,'))
        rejected("duplicate-json-key", lambda: v.verify(root), "duplicate JSON key")
        restore()
        rejected("handoff-manifest-digest", lambda: v.verify(root, "0" * 64), "handoff manifest digest mismatch")
        rejected("handoff-checksum-digest", lambda: v.verify(root, sums_sha256="0" * 64), "handoff checksum digest mismatch")
        v.require(v.verify(root) == baseline, "controls did not restore original seal")
        controls.append(dict(id="restored-original-seal", rejected=False))
    return dict(ok=True, tests=len(controls), rejected=sum(c["rejected"] for c in controls), controls=controls,
                verifierSha256=sha(Path(v.__file__).read_bytes()), testSha256=sha(Path(__file__).read_bytes()),
                sealerSha256=sha(SEALER.read_bytes()),
                scope="verifier-only tiny filesystem controls; original measurement source and existing receipts unchanged")


if __name__ == "__main__":
    output = run()
    with Path(sys.argv[1]).open("x") as stream:
        json.dump(output, stream, indent=2)
        stream.write("\n")
    print(json.dumps({k: output[k] for k in ["ok", "tests", "rejected", "scope"]}))
