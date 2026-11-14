"""Seal every regular evidence file; symbolic links recorded without following."""
import hashlib
import json
import os
from pathlib import Path
import sys
root = Path(sys.argv[1]).resolve()
manifest = root / "all-evidence.json"
sums = root / "SHA256SUMS"
if manifest.exists() or sums.exists():
    raise SystemExit("Existing seal: use a new evidence root; never overwrite")
records = []
for folder, dirs, files in os.walk(root, followlinks=False):
    dirs.sort()
    for name in dirs[:]:
        p = Path(folder) / name
        if p.is_symlink():
            records.append(dict(path=str(p.relative_to(root)), type="symlink", target=os.readlink(p)))
            dirs.remove(name)
    for name in sorted(files):
        p = Path(folder) / name
        if p.is_symlink():
            records.append(dict(path=str(p.relative_to(root)), type="symlink", target=os.readlink(p)))
            continue
        if not p.is_file():
            records.append(dict(path=str(p.relative_to(root)), type="nonregular"))
            continue
        h = hashlib.sha256()
        with p.open("rb") as f:
            for b in iter(lambda: f.read(1024 * 1024), b""): h.update(b)
        records.append(dict(path=str(p.relative_to(root)), type="file", bytes=p.stat().st_size, sha256=h.hexdigest()))
manifest.write_text(json.dumps(dict(version=1,scope="All evidence files, including failures and diagnostic leftovers. Seal excludes itself and SHA256SUMS; manifest hash is in SHA256SUMS.",files=records),indent=2)+"\n")
lines = [f"{r['sha256']}  {r['path']}" for r in records if r["type"] == "file"]
lines.append(hashlib.sha256(manifest.read_bytes()).hexdigest()+"  all-evidence.json")
sums.write_text("\n".join(lines)+"\n")
print(json.dumps(dict(files=len(lines),sha256sums=hashlib.sha256(sums.read_bytes()).hexdigest(),manifest=hashlib.sha256(manifest.read_bytes()).hexdigest())))
