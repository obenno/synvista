"""Static generation contract for the frozen installed/server-01 runner.

No JavaScript evaluation. Literal expansion deliberately supports only the pinned
runner grammar. Config checks are current-artifact checks, not historical pins.
"""
import hashlib
import os
from functools import lru_cache
from pathlib import Path
import re
import subprocess
import audit_common as a

PREFIX = "experiments/core-ownership/"
RUNNER = PREFIX + "scripts/qualify-storage-hosts.mjs"
RUNNER_SHA256 = "079f35dea1e8fc223b1bfc683a35d2f083b0f73d32fe217f4509a7fbf629ee85"
DEPENDENCIES = ["apache-arrow", "apache-arrow-ipc", "lz4js", "json-with-bigint", "flatbuffers", "tslib"]
FIXTURES = ["fixtures.mjs", "oracle.mjs", "session-oracle.mjs"]
RECORDED_FILES = ["package-lock.json", "run.mjs", "run.ts", "browser.mjs", "positive.ts", "negative.ts"]
EXTENSION_NAME = "extensions/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm"
# Exact key inventory observed in the completed original receipt, independently
# reconstructed from the pinned runner's declared trees and immutable Git blobs.
# This prevents simultaneous removal of a directory entry and its recorded key.
KEY_COUNT = 2642
KEYS_SHA256 = "6d44efb2b06486fe3176733c5671780cc985ce3ad8fd962ee9945ad2a31c272c"
EXECUTABLES = [
    dict(name="node", path="/home/xzx/.nvm/versions/node/v24.19.0/bin/node", version="v24.19.0", sha256="bc17c508ffeed0ec622934f9b7fa72f8e78da65350e63c3eceb56fa688aa5e12"),
    dict(name="bun", path="/home/xzx/.bun/bin/bun", version="1.4.0", sha256="33d56b070be6a9e3da0ab013038b43d1645d0534ca811ecdba4472599117eb4b"),
    dict(name="google-chrome", path="/opt/google/chrome/google-chrome", version="Google Chrome 156.0.8078.47", sha256="aea09d69ce7f24d5901f6bfb15dd44d0c856e793e0a498f8d8393ec7d2c308ec"),
    dict(name="/opt/google/chrome/chrome", path="/opt/google/chrome/chrome", version="Google Chrome 156.0.8078.47", sha256="95dc9473b4f904cb3ab0800fc7206081fcae12abc094a088bd741a13f1747b72"),
    dict(name="/snap/firefox/current/usr/lib/firefox/firefox", path="/snap/firefox/9113/usr/lib/firefox/firefox", version="Mozilla Firefox 158.0.1", sha256="90f555e49b653a91c06e5f0dbd0ad83d1150fdd32110f90ce603547d6abf8245"),
]


def sha_bytes(raw):
    return hashlib.sha256(raw).hexdigest()


@lru_cache(maxsize=8)
def frozen_text(name):
    raw = subprocess.check_output(["git", "show", a.HEAD + ":" + PREFIX + name], cwd=a.REPO)
    a.need(sha_bytes(raw) == a.committed_blobs()[PREFIX + name], "installed immutable source content " + name)
    return raw.decode()


def one(pattern, text):
    matches = re.findall(pattern, text, re.S)
    a.need(len(matches) == 1, "installed frozen runner literal grammar")
    return matches[0]


def literal(text):
    a.need("${" not in text, "unexpected installed runner interpolation")
    # Only a literal newline escape is present in this pinned runner's templates.
    a.need(re.search(r"\\(?!n)", text) is None, "unsupported installed template escape")
    return text.replace("\\n", "\n")


def config_object(source, marker, name):
    # Capture this known JSON-compatible literal, not arbitrary JS expressions.
    tail = source.split(marker, 1)
    a.need(len(tail) == 2, "installed frozen config location")
    text = one(r"^\s*JSON\.stringify\((\{.*?\})\),\s*\);", tail[1])
    text = text.replace("`${name}.ts`", a.json.dumps(name + ".ts"))
    text = re.sub(r"([,{]\s*)([A-Za-z]\w*)\s*:", r'\1"\2":', text)
    text = re.sub(r",\s*([}\]])", r"\1", text)
    return a.json.loads(text)


@lru_cache(maxsize=1)
def generated():
    code = frozen_text("scripts/qualify-storage-hosts.mjs")
    a.need(sha_bytes(code.encode()) == RUNNER_SHA256, "installed runner source pin")
    imports = literal(one(r"const imports = `([^`]+)`;", code))
    result = {}
    for name in ["run.mjs", "browser.mjs"]:
        template = one(r'join\(destination, "' + re.escape(name) + r'"\),\s*`([^`]+)`', code)
        a.need(re.findall(r"\$\{[^}]*\}", template) == ["${imports}"], "installed consumer interpolation")
        result[name] = literal(template.replace("${imports}", imports))
    old, new = one(r'readFile\(join\(destination, "run.mjs"\), "utf8"\)\)\.replace\(\s*("[^\n]+?"),\s*("[^\n]+?"),\s*\)', code)
    old, new = a.json.loads(old), a.json.loads(new)
    a.need(result["run.mjs"].count(old) == 1, "installed source consumer replacement")
    result["run.ts"] = result["run.mjs"].replace(old, new, 1)
    result["positive.ts"] = literal(one(r"const positive = `([^`]+)`;", code))
    result["negative.ts"] = result["positive.ts"] + literal(one(r'join\(destination, "negative.ts"\),\s*positive \+\s*`([^`]+)`', code))
    compiler = dict(target="ES2022", lib=["ES2022"], types=[], module="NodeNext", strict=True,
                    exactOptionalPropertyTypes=True, skipLibCheck=False, noEmit=True)
    configs = {}
    for name in ["positive", "negative", "source"]:
        marker = 'join(destination, "source.json"),' if name == "source" else 'join(destination, `${name}.json`),'
        value = config_object(code, marker, name)
        expected = (dict(compilerOptions=dict(compiler, noUncheckedIndexedAccess=True),
                         include=["node_modules/@synvista-experiment/core-ownership/src/**/*.ts"], exclude=[])
                    if name == "source" else dict(compilerOptions=compiler, files=[name + ".ts"]))
        a.need(value == expected, "installed frozen compiler semantics " + name)
        configs[name + ".json"] = value
    return dict(files={name:text.encode() for name,text in result.items()}, configs=configs)


def read_artifact(path):
    path = Path(path)
    a.need(path.is_file() and not path.is_symlink(), "installed regular artifact " + str(path))
    return path.read_bytes()


def regular_tree(root):
    root = Path(root)
    a.need(root.is_dir() and not root.is_symlink(), "installed tree present " + str(root))
    result = {}
    for directory, dirs, files in os.walk(root, followlinks=False):
        for name in dirs:
            a.need(not (Path(directory) / name).is_symlink(), "installed tree directory alias")
        for name in files:
            path = Path(directory) / name
            a.need(path.is_file() and not path.is_symlink(), "installed tree regular file")
            result[str(path.relative_to(root))] = path
    return result


def recorded_inventory(folder, hashes, blobs):
    package = folder / "node_modules/@synvista-experiment/core-ownership"
    paths = {}
    tracked = {name.removeprefix(PREFIX) for name in blobs if name.startswith(PREFIX)}
    for part in ["src", "adapters", "consumers"]:
        names = {name for name in tracked if name.startswith(part + "/")}
        directory = folder if part == "consumers" else package
        actual = {part + "/" + name for name in regular_tree(directory / part)}
        a.need(actual == names, "installed immutable tree inventory " + part)
        paths.update({name:directory / name for name in names})
    build = {"dist/" + name.removeprefix("src/").removesuffix(".ts") + suffix
             for name in tracked if name.startswith("src/") and name.endswith(".ts") for suffix in [".js", ".d.ts"]}
    a.need({"dist/" + name for name in regular_tree(package / "dist")} == build, "installed expected build inventory")
    paths.update({name:package / name for name in build})
    tests = {"test/" + name for name in FIXTURES}
    a.need({"test/" + name for name in regular_tree(folder / "test")} == tests, "installed copied oracle inventory")
    paths.update({name:folder / name for name in tests})
    for prefix, directory in [("duckdb-dist", folder / "node_modules/@duckdb/duckdb-wasm/dist"),
                              *[("dependencies/" + name, folder / "node_modules" / name) for name in DEPENDENCIES],
                              ("extensions", folder / "extensions")]:
        paths.update({prefix + "/" + name:path for name,path in regular_tree(directory).items()})
    paths.update({name:folder / name for name in RECORDED_FILES})
    keys = set(paths) | {"qualification-runner"}
    a.need(set(hashes) == keys, "installed exact recorded identity inventory")
    key_digest = sha_bytes(a.json.dumps(sorted(keys), separators=(",", ":")).encode())
    a.need(len(keys) == KEY_COUNT and key_digest == KEYS_SHA256, "installed frozen identity path inventory")
    for name,value in hashes.items():
        a.digest(value, "installed recorded digest " + name)
    a.need(hashes[EXTENSION_NAME] == a.EXTENSION, "installed copied extension pin")
    a.need(hashes["adapters/arrow-ipc.mjs"] == a.IPC, "installed IPC validator pin")
    for name in paths:
        if name.startswith(("src/", "adapters/", "consumers/", "test/")):
            a.need(hashes[name] == blobs[PREFIX + name], "installed/source binding " + name)
    return paths


def generated_bindings(folder, hashes):
    expected = generated()
    rows = []
    for name, raw in expected["files"].items():
        actual = read_artifact(folder / name)
        a.need(actual == raw, "installed frozen generated content " + name)
        a.need(hashes[name] == sha_bytes(raw), "installed generated recorded digest " + name)
        rows.append(dict(path=name, sha256=sha_bytes(raw), bytes=len(raw), matchesFrozenRunnerExpansion=True,
                         historicalDigestRecorded=True, matchesRecordedDigest=True,
                         executedInServerSuite=name != "browser.mjs"))
    for name,value in expected["configs"].items():
        raw = read_artifact(folder / name)
        actual = a.json.loads(raw)
        a.need(actual == value, "installed compiler config semantics " + name)
        a.need(raw == a.json.dumps(value, separators=(",", ":")).encode(), "installed frozen config bytes " + name)
        a.need(name not in hashes, "historical compiler config hash must not be retrofitted")
        rows.append(dict(path=name, currentSha256=sha_bytes(raw), bytes=len(raw), matchesFrozenRunnerConfig=True,
                         historicalDigestRecorded=False, scope="current available config matches frozen runner; original executed-byte hash absent"))
    return rows
