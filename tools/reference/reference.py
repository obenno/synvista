"""Pinned reference checkout and execution-only smoke command (T02, not T03)."""

import argparse
from contextlib import closing
import datetime
import hashlib
import json
import os
import pathlib
import platform
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request


ROOT = pathlib.Path(__file__).resolve().parents[2]
PIN = json.loads((ROOT / "tools/reference/source-pin.json").read_text())


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_checkout(checkout):
    if not (checkout / ".git").exists():
        raise ValueError("reference checkout is missing; run reference-prepare")
    revision = subprocess.check_output(
        ["git", "-C", str(checkout), "rev-parse", "HEAD"], text=True
    ).strip()
    if revision != PIN["revision"]:
        raise ValueError(f"reference revision mismatch: {revision}")
    for name, expected in PIN["files"].items():
        path = checkout / name
        if not path.is_file() or sha256(path) != expected:
            raise ValueError(f"source hash mismatch: {name}")
    dirty = subprocess.check_output(
        ["git", "-C", str(checkout), "status", "--porcelain", "--untracked-files=all"],
        text=True,
    )
    if dirty:
        raise ValueError(f"reference checkout is not clean:\n{dirty}")


def prepare(checkout):
    if not checkout.exists():
        checkout.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["git", "clone", "--no-checkout", PIN["repository"], str(checkout)], check=True
        )
        subprocess.run(
            ["git", "-C", str(checkout), "checkout", "--detach", PIN["revision"]],
            check=True,
        )
    verify_checkout(checkout)
    print(f"Verified reference {PIN['revision']} at {checkout}")


def environment():
    """Fail closed rather than falling back to a machine-wide R or utility."""
    if os.environ.get("PIXI_PROJECT_ROOT") != str(ROOT) or not os.environ.get("CONDA_PREFIX"):
        raise ValueError("run smoke through pixi run --locked reference-smoke")
    prefix = pathlib.Path(os.environ["CONDA_PREFIX"]).resolve()
    if not pathlib.Path(sys.executable).resolve().is_relative_to(prefix):
        raise ValueError("Python is outside the locked Pixi environment")
    executables = {}
    for name in ("Rscript", "git", "awk", "sha256sum"):
        executable = shutil.which(name)
        if not executable or not pathlib.Path(executable).resolve().is_relative_to(prefix):
            raise ValueError(f"required executable is outside the locked Pixi environment: {name}")
        executables[name] = executable
    return prefix, executables


def record_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def stop_process(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def await_http(url, process, timeout=60):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise ValueError(
                f"R exited before HTTP startup (exit {process.returncode}); see shiny.log"
            )
        try:
            with opener.open(url, timeout=2) as response:
                return response.read()
        except urllib.error.HTTPError:
            # A started server returning an error is not a startup race.
            raise
        except (urllib.error.URLError, TimeoutError):
            time.sleep(0.1)
    raise ValueError("Shiny did not start within 60 seconds; see shiny.log")


def smoke(checkout, output):
    verify_checkout(checkout)
    prefix, executables = environment()
    if output is None:
        timestamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        output = ROOT / ".reference/smoke" / timestamp
    output = output.resolve()
    if output.is_relative_to(checkout):
        raise ValueError("smoke output must not be inside the reference checkout")
    if output.exists():
        raise ValueError(f"output already exists; use a new directory: {output}")
    output.mkdir(parents=True)
    process = None
    try:
        import websocket

        with socket.socket() as port_reservation:
            port_reservation.bind(("127.0.0.1", 0))
            port = port_reservation.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        command = [
            executables["Rscript"],
            "--vanilla",
            str(ROOT / "tools/reference/smoke.R"),
            str(checkout),
            str(output),
            str(port),
        ]
        child_environment = dict(os.environ)
        # --vanilla ignores R startup files, but inherited R_* variables must also
        # be removed. R code additionally asserts every library/namespace path.
        for key in list(child_environment):
            if key.startswith("R_") or key in ("RHOME", "LD_PRELOAD", "LD_LIBRARY_PATH"):
                del child_environment[key]
        child_environment.update(
            {
                "PATH": f"{prefix / 'bin'}:/usr/bin:/bin",
                "TZ": "UTC",
                "LANG": "C.UTF-8",
                "LC_ALL": "C.UTF-8",
                "R_LIBS_USER": str(output / "disabled-user-library"),
                "R_LIBS_SITE": str(output / "disabled-site-library"),
                "XDG_CACHE_HOME": str(output / "cache"),
                "TMPDIR": str(output / "tmp"),
            }
        )
        (output / "tmp").mkdir()
        record_json(
            output / "command.json",
            {
                "argv": command,
                "cwd": str(checkout),
                "recommendedTask": "pixi run --locked reference-smoke",
            },
        )
        with (output / "shiny.log").open("w") as log:
            process = subprocess.Popen(
                command, cwd=checkout, env=child_environment,
                stdout=log, stderr=subprocess.STDOUT,
            )
            page = await_http(url + "/", process)
            (output / "index.html").write_bytes(page)
            if not re.search(rb'<script[^>]+src=["\']js/synteny\.min\.js["\']', page):
                raise ValueError("pinned app did not reference js/synteny.min.js")
            served = {}
            for name in PIN["files"]:
                if not name.startswith("www/js/"):
                    continue
                content = await_http(url + "/" + name.removeprefix("www/"), process)
                digest = hashlib.sha256(content).hexdigest()
                if digest != PIN["files"][name]:
                    raise ValueError(f"served asset hash mismatch: {name}")
                served[name] = {"sha256": digest, "bytes": len(content)}
            transcript = []
            with closing(
                websocket.create_connection(
                    f"ws://127.0.0.1:{port}/websocket/",
                    timeout=15, origin=url, http_no_proxy=["127.0.0.1"],
                )
            ) as connection:
                # Idle main-view inputs only; no macroSynteny/mcscan_go trigger.
                initial = {
                    "method": "init",
                    "data": {
                        "use_mcscan": False,
                        "hide_setting": False,
                        "query_species": "",
                        "subject_species": "",
                        "macroPlotMode": "Parallel",
                        "macroChrFontSize": 12,
                    },
                }
                transcript.append({"direction": "sent", "raw": json.dumps(initial)})
                connection.send(json.dumps(initial))
                configured = False
                updated = False
                observed = None
                idle_after_update = False
                deadline = time.monotonic() + 30
                while time.monotonic() < deadline:
                    raw = connection.recv()
                    if not raw:
                        raise ValueError("Shiny closed the smoke session; see shiny.log")
                    transcript.append({"direction": "received", "raw": raw})
                    record_json(output / "transport.json", transcript)
                    message = json.loads(raw)
                    if message.get("errors"):
                        raise ValueError(f"Shiny returned session errors: {message['errors']}")
                    if message.get("config", {}).get("sessionId"):
                        configured = True
                    if configured and not updated:
                        update = {"method": "update", "data": {"macroChrFontSize": 15}}
                        transcript.append({"direction": "sent", "raw": json.dumps(update)})
                        connection.send(json.dumps(update))
                        updated = True
                    custom = message.get("custom", {})
                    if custom.get("updateChrFontSize") == 15:
                        observed = custom["updateChrFontSize"]
                    if observed == 15 and message.get("busy") == "idle":
                        idle_after_update = True
                        break
                if not configured or observed != 15 or not idle_after_update:
                    raise ValueError(
                        "pinned server did not complete the font-size input/message round trip"
                    )
        # Finalize the log before hashing it; success artifacts never describe a
        # live process still able to append diagnostics.
        stop_process(process)
        # A fatal observer error may close the session after sending config.
        log_text = (output / "shiny.log").read_text()
        if re.search(r"(^|\n)(Warning: Error in|Error in|Error:)", log_text):
            raise ValueError("R reported an execution error; see shiny.log")
        verify_checkout(checkout)
        packages = []
        for path in sorted((prefix / "conda-meta").glob("*.json")):
            package = json.loads(path.read_text())
            packages.append(
                {
                    key: package.get(key)
                    for key in ("name", "version", "build", "subdir", "url", "sha256")
                }
            )
        record_json(output / "conda-packages.json", packages)
        executables_versions = {}
        for name in ("git", "awk", "sha256sum"):
            result = subprocess.check_output([executables[name], "--version"], text=True)
            executables_versions[name] = {
                "path": executables[name], "version": result.splitlines()[0],
            }
        pixi_executable = os.environ["PIXI_EXE"]
        evidence = {
            "status": "passed",
            "evidenceClass": "environment-smoke",
            "biologicalCapture": False,
            "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "source": {
                "repository": PIN["repository"],
                "revision": PIN["revision"],
                "checkout": str(checkout),
                "files": {
                    name: {
                        "sha256": sha256(checkout / name),
                        "bytes": (checkout / name).stat().st_size,
                    }
                    for name in PIN["files"]
                },
            },
            "knownProducerMetadata": PIN["knownProducerMetadata"],
            "environment": {
                "platform": platform.platform(),
                "machine": platform.machine(),
                "libc": platform.libc_ver(),
                "python": sys.version,
                "prefix": str(prefix),
                "pixi": subprocess.check_output(
                    [pixi_executable, "--version"], text=True
                ).strip(),
                "pixiSha256": sha256(pathlib.Path(pixi_executable)),
                "lockSha256": sha256(ROOT / "pixi.lock"),
                "manifestSha256": sha256(ROOT / "pixi.toml"),
                "systemTools": executables_versions,
            },
            "harness": {
                name: sha256(ROOT / name)
                for name in (
                    "tools/reference/reference.py",
                    "tools/reference/smoke.R",
                    "tools/reference/source-pin.json",
                )
            },
            "compatibilityPatches": [],
            "instrumentationPatches": [],
            "servedAssets": served,
            "session": {
                "transport": "HTTP/WebSocket (not a browser)",
                "configured": configured,
                "observedFontSize": observed,
                "idleAfterUpdate": idle_after_update,
                "serverHandler": "server/main_view.server.R:469-471",
                "biologicalActions": [],
            },
            "warnings": [
                line for line in log_text.splitlines()
                if "Warning" in line or "not found" in line
            ],
            "artifacts": {
                name: sha256(output / name)
                for name in (
                    "sessionInfo.txt", "r-packages.tsv", "r-environment.json",
                    "conda-packages.json", "transport.json", "index.html",
                    "command.json", "shiny.log",
                )
            },
            "limitations": [
                "No JavaScript engine/browser execution",
                "No biological payload capture or pipeline execution",
                "Linux x86-64 only",
            ],
        }
        record_json(output / "smoke.json", evidence)
        print(f"Reference environment smoke passed: {output / 'smoke.json'}")
    except Exception as error:
        record_json(output / "failure.json", {"status": "failed", "error": str(error)})
        raise
    finally:
        stop_process(process)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["prepare", "smoke"])
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument("--output", type=pathlib.Path)
    arguments = parser.parse_args()
    arguments.checkout = arguments.checkout.resolve()
    try:
        if arguments.command == "prepare":
            prepare(arguments.checkout)
        else:
            smoke(arguments.checkout, arguments.output)
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
