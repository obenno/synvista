"""Independently rehash every evidence entry and reject missing/extra paths."""
import hashlib
import json
import os
from pathlib import Path
import sys

root=Path(sys.argv[1]).resolve()
manifest=json.loads((root/"all-evidence.json").read_text())
expected={r["path"]:r for r in manifest["files"]}
actual=set()
def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
for folder,dirs,files in os.walk(root,followlinks=False):
    for name in dirs[:]:
        p=Path(folder)/name
        if p.is_symlink():files.append(name);dirs.remove(name)
    for name in files:
        p=Path(folder)/name;rel=str(p.relative_to(root))
        if rel in ["all-evidence.json","SHA256SUMS"]:continue
        assert rel in expected, f"Extra evidence: {rel}"
        actual.add(rel);r=expected[rel]
        if r["type"]=="symlink":assert p.is_symlink() and os.readlink(p)==r["target"]
        elif r["type"]=="file":assert not p.is_symlink() and p.stat().st_size==r["bytes"] and sha(p)==r["sha256"],rel
        else:assert not p.is_file() and not p.is_symlink()
assert actual==set(expected)
sums={}
for line in (root/"SHA256SUMS").read_text().splitlines():
    digest,path=line.split("  ",1);assert path not in sums;sums[path]=digest
assert sums=={**{r["path"]:r["sha256"] for r in expected.values() if r["type"]=="file"},"all-evidence.json":sha(root/"all-evidence.json")}
print(json.dumps(dict(ok=True,entries=len(actual),regularFiles=sum(r["type"]=="file" for r in expected.values()),manifestSha256=sha(root/"all-evidence.json"),sha256sumsSha256=sha(root/"SHA256SUMS"))))
