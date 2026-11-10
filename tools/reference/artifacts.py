"""Explicit local content-addressed retrieval. Never fetch or refresh in tests."""

import argparse
import json
import pathlib
import re
import shutil

from reference import sha256


def retrieve(manifest_path, artifact_id, store):
    manifest = json.loads(manifest_path.read_text())
    artifacts = [item for item in manifest["artifacts"] if item["id"] == artifact_id]
    if len(artifacts) != 1 or not artifacts[0]["retrieval"]:
        raise ValueError("choose one declared external artifact")
    artifact = artifacts[0]
    if not re.fullmatch(r"[a-f0-9]{64}", artifact["sha256"]):
        raise ValueError("invalid content address")
    relative = pathlib.PurePosixPath(artifact["path"])
    expected_prefix = (".external", artifact["sha256"])
    if relative.parts[:2] != expected_prefix or len(relative.parts) != 3 or relative.name in (".", "..") or "\\" in str(relative):
        raise ValueError("invalid content-addressed artifact path")
    name = relative.name
    source = store / artifact["sha256"] / name
    if not source.is_file() or source.is_symlink() or sha256(source) != artifact["sha256"]:
        raise ValueError(f"stored artifact hash mismatch or unavailable: {source}")
    target = manifest_path.parent / relative
    for ancestor in [target, *target.parents]:
        if ancestor.is_symlink():
            raise ValueError("retrieval target has a symlink ancestor")
    if target.exists():
        if not target.is_file() or sha256(target) != artifact["sha256"]:
            raise ValueError(f"refusing to overwrite changed artifact: {target}")
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as destination, source.open("rb") as original:
            shutil.copyfileobj(original, destination)
    if sha256(target) != artifact["sha256"]:
        raise ValueError("retrieved artifact hash mismatch")
    print(f"Retrieved and verified: {target}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["retrieve"])
    parser.add_argument("--manifest", required=True, type=pathlib.Path)
    parser.add_argument("--artifact", required=True)
    parser.add_argument("--store", required=True, type=pathlib.Path)
    args = parser.parse_args()
    try:
        retrieve(args.manifest.absolute(), args.artifact, args.store.absolute())
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
