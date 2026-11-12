"""Verify the entire sealed inventory before making a new authored-only replay copy."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SEAL_SHA256 = "d38f7d1ae3a120c96aff44f9e245890175dea6a0d147a226d2ed6f1172f2e375"


def verify():
    provenance = json.loads((ROOT / "baseline.json").read_text())
    seal = Path(provenance["seal_path"])
    if hashlib.sha256(seal.read_bytes()).hexdigest() != SEAL_SHA256:
        raise ValueError(f"Baseline seal mismatch: {seal}")
    inventory = json.loads(seal.read_text())
    for entry in inventory["files"]:
        data = Path(entry["path"]).read_bytes()
        if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
            raise ValueError(f"Sealed file mismatch: {entry['path']}")
    indexed = {entry["path"]: entry for entry in inventory["files"]}
    for entry in provenance["copied_files"]:
        if indexed[entry["source_path"]]["sha256"] != entry["sha256"]:
            raise ValueError(f"Acquisition manifest mismatch: {entry['path']}")
        relative = Path(entry["path"])
        if relative.is_absolute() or ".." in relative.parts or any(
            part in {"dist", "target", "node_modules"} for part in relative.parts
        ):
            raise ValueError(f"Not an authored-only acquisition path: {relative}")
        # Later candidates may change algorithms/ownership, not this structural authority.
        if entry["path"] in {"contract/fixture.schema.json", "contract/projection.json", "generate-contract.py", "src/contract.ts"}:
            if hashlib.sha256((ROOT / relative).read_bytes()).hexdigest() != entry["sha256"]:
                raise ValueError(f"Derivative structural authority mismatch: {relative}")
    return provenance, inventory


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="New experiment directory; never overwrite")
    args = parser.parse_args()
    provenance, inventory = verify()
    if args.out:
        destination = args.out.resolve()
        original = Path(provenance["source_workspace"])
        if destination.is_relative_to(original):
            raise ValueError("Refusing to write into the sealed source")
        # The original compiler config is shared by the authored experiment.
        config = original / "tsconfig.base.json"
        indexed = {entry["path"]: entry for entry in inventory["files"]}
        if hashlib.sha256(config.read_bytes()).hexdigest() != indexed[str(config)]["sha256"]:
            raise ValueError("Shared compiler config mismatch")
        output_config = destination.parent.parent / "tsconfig.base.json"
        if output_config.exists() and output_config.read_bytes() != config.read_bytes():
            raise ValueError(f"Refusing to replace compiler config: {output_config}")
        destination.mkdir(parents=True, exist_ok=False)
        for entry in provenance["copied_files"]:
            target = destination / entry["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(Path(entry["source_path"]).read_bytes())
        if not output_config.exists():
            output_config.write_bytes(config.read_bytes())
        (destination / "baseline.json").write_text(json.dumps(provenance, indent=2) + "\n")
    print(json.dumps({
        "seal_sha256": SEAL_SHA256,
        "verified_files": len(inventory["files"]),
        "authored_files": len(provenance["copied_files"]),
        "implementation_commit": None,
        "source_base_head": provenance["source_base_head"],
        "acquired": str(args.out) if args.out else None,
    }))


if __name__ == "__main__":
    main()
