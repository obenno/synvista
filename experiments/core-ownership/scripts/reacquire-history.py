"""Read-only identity search. Copy only exact historical bytes into new external evidence."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

repo = Path(__file__).resolve().parents[3]
root = repo / "experiments/core-ownership"
dest = Path(sys.argv[1]).resolve()
dest.mkdir()
provenance = json.loads((root / "provenance.json").read_text())
lock = json.loads((root / "biological/t03-lock.json").read_text())
summary = json.loads((root / "biological/summary.json").read_text())
targets = []
for a in provenance["artifacts"]:
    targets.append(dict(a, originalPath=str((root / provenance["roots"][a["root"]] / a["path"]).resolve())))
targets.append(dict(id="local-study-approval", path="maintainer-decisions-2026-11-13.md", originalPath="/data/tmp/opencode/synvista-co/context/maintainer-decisions-2026-11-13.md", sha256=lock["approvalSha256"]))
for a in summary["outputs"]:
    targets.append(dict(a, id="canonical-" + a["path"], originalPath=str(Path(summary["fullEvidenceDirectory"]) / a["path"])))
targets.append(dict(id="canonical-output-manifest", path="manifest.json", originalPath=str(Path(summary["fullEvidenceDirectory"]) / "manifest.json"), sha256=summary["outputManifestSha256"]))
for size in ["full", "compact"]:
    path = repo / f"fixtures/reference/{size}/manifest.json"
    m = json.loads(path.read_text())
    for a in m["artifacts"]:
        targets.append(dict(a, id=f"capture-{size}-{a['id']}", originalPath=str(path.parent / a["path"])))

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda: f.read(1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()

names = {Path(t["path"]).name for t in targets}
needed = {name: {t["sha256"] for t in targets if Path(t["path"]).name == name} for name in names}
found = {}
errors = []
visited = 0
search_roots = [Path("/data/tmp/opencode"), Path("/home/xzx/Development")]
exclude = {"node_modules", ".git", ".cache", ".pixi", "profiles", "chrome-profile", "firefox-profile"}
for search_root in search_roots:
    for folder, dirs, files in os.walk(search_root, followlinks=False, onerror=lambda e: errors.append(str(e))):
        dirs[:] = [n for n in dirs if n not in exclude and not str(Path(folder) / n).startswith(str(dest.parent))]
        for name in files:
            if name not in names or not needed[name]:
                continue
            path = Path(folder) / name
            if path.is_symlink():
                continue
            visited += 1
            try:
                h = digest(path)
                found.setdefault(h, []).append(str(path))
                needed[name].discard(h)
            except OSError as e:
                errors.append(str(e))
checks = []
for t in targets:
    paths = found.get(t["sha256"], [])
    check = dict(id=t["id"], expectedSha256=t["sha256"], originalPath=t["originalPath"], matches=paths, status="verified" if paths else "missing")
    if paths:
        out = dest / "artifacts" / t["id"] / Path(t["path"]).name
        out.parent.mkdir(parents=True)
        shutil.copyfile(paths[0], out)
        assert digest(out) == t["sha256"]
        check.update(acquired=str(out), bytes=out.stat().st_size)
    checks.append(check)
for s in provenance["sources"]:
    p = subprocess.run(["git", "--no-replace-objects", "archive", "--format=tar", s["commit"], "--", *s["paths"]], cwd=repo, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=dict(os.environ, GIT_NO_LAZY_FETCH="1"))
    h = hashlib.sha256(p.stdout).hexdigest()
    check = dict(id=s["id"], commit=s["commit"], expectedTree=s["tree"], expectedSha256=s["archiveSha256"], actualSha256=h, exit=p.returncode, stderr=p.stderr.decode(), status="verified" if p.returncode == 0 and h == s["archiveSha256"] else "missing-or-mismatch")
    if check["status"] == "verified":
        out = dest / (s["id"] + ".tar")
        out.write_bytes(p.stdout)
        check["acquired"] = str(out)
    checks.append(check)
report = dict(scope="exact historical identities only; no live-spec substitution, new approval or reconstructed historical seal", searchRoots=list(map(str, search_roots)), searchedMatchingNames=visited, errors=errors, checks=checks, missing=[c for c in checks if c["status"] != "verified"], historicalUnverified=provenance["historicalUnverified"])
(dest / "receipt.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(dict(verified=sum(c["status"] == "verified" for c in checks), total=len(checks), missing=len(report["missing"]))))
