"""Build and verify local release artifacts. No registry or ref writes."""

import argparse
import gzip
import hashlib
import json
import os
import platform
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/obenno/synvista"
UNIVERSE = "https://obenno.r-universe.dev"
NPM = {"registry": "https://registry.npmjs.org/", "access": "public", "tag": "latest"}
WIDGET = "inst/htmlwidgets/lib/synvista/synvista-shiny.js"
WORKSPACES = ("core", "browser", "mcscan", "shiny", "cli", "mcp")


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def output(*cmd):
    return subprocess.check_output(cmd, cwd=ROOT, text=True).strip()


def read(path):
    return json.loads(path.read_bytes())


def write(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def digest(data):
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def inspect(path, prefix):
    files = {}
    with tarfile.open(path, "r:gz") as tar:
        for item in tar:
            name = item.name.removeprefix(prefix + "/")
            require((item.isdir() or item.isfile()) and item.name.split("/")[0] == prefix
                    and re.fullmatch(r"[\w@-][\w@.-]*(/[\w@-][\w@.-]*)*", item.name)
                    and name not in files, f"Unexpected archive entry: {item.name}")
            if item.isdir():
                continue
            data = tar.extractfile(item).read()
            require(all(str(p).encode() not in data for p in (ROOT, path.parent, Path.home())),
                    f"Local path in {name}")
            if prefix == "package":
                require(re.fullmatch(
                    r"LICENSE|README\.md|package\.json|src/(?!schema/).+\.ts|"
                    r"dist/.+\.(?:js|d\.ts)(?:\.map)?|schemas/[\w-]+\.schema\.json|"
                    r"examples/[\w-]+\.(?:json|bed|anchors)", name
                ), f"Unexpected npm file: {name}")
                if name.endswith(".map"):
                    source_map = json.loads(data)
                    require(not source_map.get("sourceRoot") and all(
                        s.startswith("../") and "\\" not in s and ":" not in s
                        for s in source_map["sources"]
                    ), f"Non-relative source map: {name}")
            else:
                require(not item.uid and not item.gid and not item.uname and not item.gname,
                        f"Local tar ownership: {name}")
            files[name] = {"path": name, "mode": oct(item.mode), **digest(data)}
    return files


def inventory(folder, version):
    records = {}
    for short in (*WORKSPACES, "synvista"):
        is_r = short == "synvista"
        name = short if is_r else f"@axonflux/synvista-{short}"
        filename = f"synvista_{version}.tar.gz" if is_r else f"axonflux-synvista-{short}-{version}.tgz"
        path = folder / filename
        files = inspect(path, "synvista" if is_r else "package")
        if is_r:
            expected = {
                p for p in output("git", "ls-files", "--", "r/").splitlines()
                if not p.startswith(("r/vignettes/articles/", "r/pkgdown/"))
            }
            expected -= {"r/.Rbuildignore", "r/LICENSE.md", "r/pixi.toml", "r/_pkgdown.yml"}
            require(expected == {"r/" + f for f in files}, "Unexpected R inventory")
            for file, info in files.items():
                if file != "DESCRIPTION":
                    require(info["sha256"] == digest((ROOT / "r" / file).read_bytes())["sha256"],
                            f"Changed R file: {file}")
            with tarfile.open(path) as tar:
                lines = tar.extractfile("synvista/DESCRIPTION").read().decode().splitlines()
                require("Package: synvista" in lines and f"Version: {version}" in lines,
                        "Wrong R archive version")
        else:
            with tarfile.open(path) as tar:
                pkg = json.load(tar.extractfile("package/package.json"))
            require(pkg == read(ROOT / "packages" / short / "package.json")
                    and pkg["name"] == name and pkg["version"] == version
                    and pkg["publishConfig"] == NPM and not pkg.get("private")
                    and {"README.md", "LICENSE"} <= files.keys(),
                    f"Unexpected package metadata: {name}")
        records[name] = {"filename": filename, "version": version, **digest(path.read_bytes()),
                         "files": list(files.values())}
    return records


def mapping(version):
    # R-universe documents branch/tag names. Simulate an immutable tag without creating it.
    return [{"package": "synvista", "url": REPO, "subdir": "r", "branch": "v" + version}]


def build(folder, commit, version):
    folder.mkdir()
    epoch = output("git", "show", "-s", "--format=%ct", commit)
    options = f"--owner=0 --group=0 --numeric-owner --mtime=@{epoch} --sort=name"
    commands = [
        ["npm", "ci", "--no-audit", "--no-fund"],
        ["npm", "run", "build"],
        ["npm", "run", "shiny:sync:check"],
        ["npm", "pack", "--workspaces", "--ignore-scripts", "--pack-destination", ".."],
        ["R", "CMD", "build", "--no-manual", "--no-build-vignettes", "--user=synvista", "r"],
    ]
    # A clean git status alone would allow ignored dist/ or .pixi/ files to leak.
    with tempfile.TemporaryDirectory(dir=folder, prefix="src-") as work:
        archive = folder / "source.tar"
        subprocess.run(["git", "archive", "--output", archive, commit], cwd=ROOT, check=True)
        with tarfile.open(archive) as tar:
            tar.extractall(work, filter="data")
        archive.unlink()
        for cmd in commands:
            env = dict(os.environ)
            if cmd[0] == "R":
                env.update(R_BUILD_TAR="tar", TAR_OPTIONS=options)
            subprocess.run(cmd, cwd=work, check=True, env=env)
        r_file = f"synvista_{version}.tar.gz"
        (Path(work) / r_file).rename(folder / r_file)
    write(folder / "packages.json", mapping(version))
    manifest = {
        "status": "local rehearsal only; scope and approval pending",
        "commit": commit, "version": version, "schemaVersion": "0.1.0",
        "npm": NPM,
        "universe": UNIVERSE, "simulatedRefs": {"v" + version: commit},
        "environment": {"platform": platform.platform(), "python": platform.python_version(),
                        "node": output("node", "-v"), "npm": output("npm", "-v"),
                        "R": output("R", "--version").splitlines()[0],
                        "tar": output("tar", "--version").splitlines()[0],
                        "R_BUILD_TAR": "tar", "TAR_OPTIONS": options},
        "commands": commands,
        "registry": digest((folder / "packages.json").read_bytes()),
        "bundle": {"path": "r/" + WIDGET, **digest((ROOT / "r" / WIDGET).read_bytes())},
        "packages": inventory(folder, version),
    }
    write(folder / "manifest.json", manifest)
    (folder / "SHA256SUMS").write_text("".join(
        f"{digest(p.read_bytes())['sha256']}  {p.name}\n" for p in sorted(folder.iterdir())
    ))


def verify(folder, commit, version):
    manifest = read(folder / "manifest.json")
    config = folder / "packages.json"
    require(manifest["npm"] == NPM and manifest["schemaVersion"] == "0.1.0",
            "Wrong npm destination or schema")
    require(manifest["commit"] == commit and manifest["version"] == version
            and manifest["universe"] == UNIVERSE and read(config) == mapping(version)
            and manifest["registry"] == digest(config.read_bytes()), "Wrong source or registry")
    entry, = read(config)
    require(manifest["simulatedRefs"] == {entry["branch"]: commit}, "Wrong simulated tag target")
    pin = manifest["simulatedRefs"][entry["branch"]]
    source = f"{pin}:{entry['subdir']}/"
    require(f"Version: {version}" in output("git", "show", source + "DESCRIPTION").splitlines(),
            "Wrong registry package version")
    bundle = digest(subprocess.check_output(["git", "show", source + WIDGET], cwd=ROOT))
    require(manifest["bundle"] == {"path": "r/" + WIDGET, **bundle}, "Wrong registry bundle")
    packages = inventory(folder, version)
    require(packages == manifest["packages"], "Archive or inventory drift")
    for pkg, path in [("synvista", WIDGET), ("@axonflux/synvista-shiny", "dist/bundle/synvista-shiny.js")]:
        file, = [i for i in packages[pkg]["files"] if i["path"] == path]
        require(file["sha256"] == bundle["sha256"], f"Wrong bundle in {pkg}")
    print(f"Local registry: {entry} -> {pin}; version {version}; bundle {bundle}")
    print(f"Verified seven archives. Manifest: {digest((folder / 'manifest.json').read_bytes())}")
    return packages


def compare(folder, other, packages, rebuilt):
    require(not folder.samefile(other), "Use two separate builds")
    for name in packages:
        original = packages[name]
        if original == rebuilt[name]:
            print(f"{name}: identical")
            continue
        require(name == "synvista", f"Different npm archive: {name}")
        # Keep both original archives intact. Compare the full uncompressed tar streams.
        def normalized(base):
            data = gzip.decompress((base / original["filename"]).read_bytes())
            result, count = re.subn(rb"\nPackaged: [0-9-]{10} [0-9:]{8} UTC; synvista\n", b"\n", data)
            require(count == 1, "Unexpected R Packaged field")
            return result
        require(normalized(folder) == normalized(other), "R tar differs beyond Packaged time")
        print("synvista: tar streams identical except DESCRIPTION Packaged time")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "verify", "compare"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("other", type=Path, nargs="?")
    args = parser.parse_args()
    require((args.action == "compare") == bool(args.other), "compare requires two directories")
    folder = args.directory.resolve()
    require(not folder.is_relative_to(ROOT), "Use a directory outside the checkout")
    require(not output("git", "status", "--porcelain"), "Clean checkout required")
    commit = output("git", "rev-parse", "HEAD")
    root = read(ROOT / "package.json")
    version = root["version"]
    require(root["private"] and re.fullmatch(r"\d+\.\d+\.\d+", version), "Unexpected root metadata")
    if args.action == "build":
        build(folder, commit, version)
        require(output("git", "rev-parse", "HEAD") == commit and not output("git", "status", "--porcelain"),
                "Source changed during build")
    packages = verify(folder, commit, version)
    if args.other:
        compare(folder, args.other, packages, verify(args.other, commit, version))


if __name__ == "__main__":
    main()
