"""Independent v1 evidence-seal verification, with exact manifest path inventory.

Read-only. No cached digests, symlink following or qualification interpretation.
Directories are traversal structure, not sealed entries. Symlink target strings
are sealed; their external contents are explicitly outside the seal's scope.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat


class SealError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise SealError(message)


def digest(value):
    require(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value), "invalid SHA256")
    return value


def stable_identity(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def hash_regular(path):
    before = path.lstat()
    require(stat.S_ISREG(before.st_mode), "expected regular file: " + str(path))
    h = hashlib.sha256()
    with path.open("rb") as stream:
        require(stable_identity(os.fstat(stream.fileno())) == stable_identity(before), "file changed before read: " + str(path))
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
        require(stable_identity(os.fstat(stream.fileno())) == stable_identity(before), "file changed while reading: " + str(path))
    require(stable_identity(path.lstat()) == stable_identity(before), "file changed after read: " + str(path))
    return before.st_size, h.hexdigest()


def unique_object(pairs):
    obj = {}
    for key, value in pairs:
        require(key not in obj, "duplicate JSON key: " + key)
        obj[key] = value
    return obj


def contained_name(name):
    require(isinstance(name, str) and name, "nonempty path required")
    path = PurePosixPath(name)
    require(not path.is_absolute() and str(path) == name and ".." not in path.parts,
            "noncanonical or escaping path: " + name)
    require(not any(c in name for c in "\n\r\0\\") and name != ".", "unsupported path encoding")
    return name


def verify(root, manifest_sha256=None, sums_sha256=None):
    root = Path(root).resolve(strict=True)
    require(root.is_dir(), "evidence root must be a directory")
    manifest_path, sums_path = root / "all-evidence.json", root / "SHA256SUMS"
    manifest_identity = hash_regular(manifest_path)
    sums_identity = hash_regular(sums_path)
    if manifest_sha256 is not None:
        require(manifest_identity[1] == digest(manifest_sha256), "handoff manifest digest mismatch")
    if sums_sha256 is not None:
        require(sums_identity[1] == digest(sums_sha256), "handoff checksum digest mismatch")
    manifest = json.loads(manifest_path.read_text(), object_pairs_hook=unique_object)
    require(set(manifest) == {"version", "scope", "files"} and type(manifest["version"]) is int
            and manifest["version"] == 1, "unsupported manifest contract")
    require(isinstance(manifest["scope"], str) and manifest["scope"], "manifest scope required")
    require(isinstance(manifest["files"], list), "manifest entry array required")
    expected = {}
    for record in manifest["files"]:
        require(isinstance(record, dict), "manifest entry must be object")
        name = contained_name(record["path"])
        require(name not in {"all-evidence.json", "SHA256SUMS"}, "self-referential manifest entry")
        require(name not in expected, "duplicate manifest path: " + name)
        kind = record["type"]
        fields = {"file": {"path", "type", "bytes", "sha256"},
                  "symlink": {"path", "type", "target"}, "nonregular": {"path", "type"}}
        require(kind in fields and set(record) == fields[kind], "manifest entry contract: " + name)
        if kind == "file":
            require(type(record["bytes"]) is int and record["bytes"] >= 0, "file byte count: " + name)
            digest(record["sha256"])
        elif kind == "symlink":
            require(isinstance(record["target"], str) and record["target"], "symlink target: " + name)
        expected[name] = record
    actual, regular, symlinks, nonregular = set(), 0, 0, 0

    def traversal_error(error):
        raise error

    for folder, dirs, files in os.walk(root, followlinks=False, onerror=traversal_error):
        for name in dirs[:]:
            if (Path(folder) / name).is_symlink():
                files.append(name)
                dirs.remove(name)
        for name in files:
            path = Path(folder) / name
            relative = str(path.relative_to(root))
            if relative in {"all-evidence.json", "SHA256SUMS"}:
                continue
            require(relative in expected, "extra evidence entry: " + relative)
            actual.add(relative)
            record, mode = expected[relative], path.lstat().st_mode
            if record["type"] == "file":
                size, hashed = hash_regular(path)
                require((size, hashed) == (record["bytes"], record["sha256"]), "file identity mismatch: " + relative)
                regular += 1
            elif record["type"] == "symlink":
                require(stat.S_ISLNK(mode) and os.readlink(path) == record["target"], "symlink identity mismatch: " + relative)
                symlinks += 1
            else:
                require(not (stat.S_ISREG(mode) or stat.S_ISDIR(mode) or stat.S_ISLNK(mode)), "nonregular type mismatch: " + relative)
                nonregular += 1
    require(actual == set(expected), "missing evidence entries: " + ", ".join(sorted(set(expected) - actual)))
    sums = {}
    for line in sums_path.read_text().splitlines():
        require(len(line) >= 67 and line[64:66] == "  ", "checksum line contract")
        hashed, name = digest(line[:64]), contained_name(line[66:])
        require(name not in sums, "duplicate checksum path: " + name)
        sums[name] = hashed
    require(sums == {**{name: r["sha256"] for name, r in expected.items() if r["type"] == "file"},
                     "all-evidence.json": manifest_identity[1]}, "manifest/checksum inventory mismatch")
    require(hash_regular(manifest_path) == manifest_identity and hash_regular(sums_path) == sums_identity,
            "seal changed during verification")
    return dict(ok=True, entries=len(actual), regularFiles=regular, symlinks=symlinks, nonregular=nonregular,
                manifestSha256=manifest_identity[1], sha256sumsSha256=sums_identity[1],
                scope="every enumerated entry, exact unique path/checksum inventory; file bytes rehashed; symlink target strings only; empty directories excluded")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root")
    parser.add_argument("--manifest-sha256")
    parser.add_argument("--sums-sha256")
    args = parser.parse_args()
    print(json.dumps(verify(args.root, args.manifest_sha256, args.sums_sha256)))
