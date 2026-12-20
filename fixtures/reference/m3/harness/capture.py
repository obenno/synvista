"""Capture pinned R/served-browser execution; never implement biological transforms."""

import argparse
import hashlib
import datetime
import json
import os
import pathlib
import platform
import shutil
import socket
import subprocess
import sys

from reference import ROOT, PIN, await_http, environment, record_json, sha256, stop_process, verify_checkout
from reconcile import reconcile


def child_environment(prefix, output):
    env = {key: value for key, value in os.environ.items()
           if not key.startswith("R_") and key not in ("RHOME", "LD_PRELOAD", "LD_LIBRARY_PATH")}
    (output / "tmp").mkdir()
    env.update(PATH=f"{prefix / 'bin'}:/usr/bin:/bin", TZ="UTC", LANG="C.UTF-8", LC_ALL="C.UTF-8",
               R_LIBS_USER=str(output / "disabled-user-library"),
               R_LIBS_SITE=str(output / "disabled-site-library"),
               XDG_CACHE_HOME=str(output / "cache"), TMPDIR=str(output / "tmp"))
    return env


def semantic_results(output):
    """Project biological command results, not noisy session bookkeeping.

    No biological column, row, null, numeric type or ordering is rewritten.
    Raw messages/logs retain every session/path/transport field separately.
    """
    compact = json.loads((output / "compact/results.json").read_text())
    semantic = {"compact": [{
        key: case[key] for key in ("id", "mode", "outcome", "scoreType", "loadedState", "macro", "steps", "errors", "warnings")
    } for case in compact]}
    if (output / "app/results.json").exists():
        app = json.loads((output / "app/results.json").read_text())
        semantic["app"] = {key: app[key] for key in ("mode", "order", "options", "macro", "dom", "clicks", "reorderedMacro", "errors")}
        semantic["reconciliation"] = json.loads((output / "reconciliation.json").read_text())
        semantic["servedReplay"] = json.loads((output / "served-replay/results.json").read_text())
    return semantic


def compare(first, second):
    left = json.loads((first / "semantic.json").read_text())
    right = json.loads((second / "semantic.json").read_text())
    if canonical_json(left) != canonical_json(right):
        raise ValueError("semantic results differ (row order and values preserved; no biological normalization)")
    # Full R state contains lifted rows not necessarily selected by any native
    # click. Do not let the browser projection hide changes to that biology.
    relative = "app/r-results.json"
    left_r, right_r = first / relative, second / relative
    if "app" in left or "app" in right or left_r.exists() or right_r.exists():
        if not left_r.is_file() or not right_r.is_file():
            raise ValueError(f"stable R results unavailable: {relative}")
        if canonical_json(json.loads(left_r.read_text())) != canonical_json(json.loads(right_r.read_text())):
            raise ValueError(f"stable R results differ: {relative} (all biological rows/types/order retained)")
    print(f"Stable semantic results: {sha256(first / 'semantic.json')}")


def canonical_json(value):
    # Serialization only: JSON object insertion order and EVERY array retained.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def check_handler_control(results, baseline):
    def states(cases):
        return [{"id": case["id"], "outcome": case["outcome"], "loadedState": case["loadedState"],
                 "scoreType": case["scoreType"], "errors": case["errors"],
                 "selected": [step["selectedState"] for step in case["steps"]]} for case in cases]

    if canonical_json(states(results)) != canonical_json(states(baseline)):
        raise ValueError("instrumented and uninstrumented handler states differ")


def check_app_control(browser, untapped):
    if canonical_json(browser) != canonical_json(untapped):
        raise ValueError("instrumented and uninstrumented app results differ")


def check_app_browser_consistency(r_results, browser):
    r_macro = [record["payload"] for record in r_results if record["type"] == "plotMacroSynteny"]
    if canonical_json(r_macro) != canonical_json([browser["macro"], browser["reorderedMacro"]]):
        raise ValueError("raw app R/browser macro results differ")
    r_micro = {canonical_json(record["payload"]) for record in r_results if record["type"] == "plotSelectedMicroSynteny"}
    for step in browser["clicks"]:
        step_result = canonical_json(step["result"])
        if step_result not in r_micro:
            raise ValueError("browser micro result was not observed from R")
        step_input = canonical_json(step["input"])
        step_one_best = canonical_json(step["oneBestSubject"])
        if not any(record["type"] == "plotSelectedMicroSynteny"
                   and canonical_json(record["payload"]) == step_result
                   and canonical_json(record["selectedInput"]) == step_input
                   and canonical_json(record["oneBestSubject"]) == step_one_best for record in r_results):
            raise ValueError("actual R input/options do not match clicked browser result")


def check_expectations(semantic, expectations):
    if not isinstance(expectations, dict) or not isinstance(expectations.get("assertions"), list) or not expectations["assertions"]:
        raise ValueError("reviewed expectations must contain assertions")
    for assertion in expectations["assertions"]:
        if not isinstance(assertion, dict) or not isinstance(assertion.get("id"), str) or not assertion["id"].strip():
            raise ValueError("reviewed expectation assertion must have a non-empty id")
        if not any(key in assertion for key in ("equals", "sha256", "length")):
            raise ValueError(f"assertion requires a comparison: {assertion['id']}")
        path = assertion.get("path")
        if not isinstance(path, list):
            raise ValueError(f"expectation path failed: {assertion.get('id')} at {path}")
        value = semantic
        try:
            for key in path:
                if type(key) is bool:
                    raise TypeError("boolean path index")
                value = value[key]
        except (KeyError, IndexError, TypeError) as error:
            raise ValueError(f"expectation path failed: {assertion.get('id')} at {path}") from error
        if "equals" in assertion and canonical_json(value) != canonical_json(assertion["equals"]):
            raise ValueError(f"expectation failed: {assertion['id']} at {path}")
        if "sha256" in assertion and hashlib.sha256(canonical_json(value)).hexdigest() != assertion["sha256"]:
            raise ValueError(f"expectation hash failed: {assertion['id']} at {path}")
        if "length" in assertion and (type(assertion["length"]) is not int or not isinstance(value, (list, dict, str))
                                      or len(value) != assertion["length"]):
            raise ValueError(f"expectation length failed: {assertion['id']} at {path}")
    return len(expectations["assertions"])


def check(output, expected):
    semantic = json.loads((output / "semantic.json").read_text())
    expectations = json.loads(expected.read_text())
    count = check_expectations(semantic, expectations)
    print(f"Reviewed expectations passed: {count}")


def capture(checkout, output, suite):
    verify_checkout(checkout)
    prefix, executables = environment()
    if output is None:
        timestamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        output = ROOT / ".reference/capture" / timestamp
    output = output.resolve()
    if output.is_relative_to(checkout) or output.exists():
        raise ValueError("capture output must be new and outside the reference checkout")
    output.mkdir(parents=True)
    inputs = ROOT / "tools/reference/inputs"
    input_hashes = {path.name: sha256(path) for path in sorted(inputs.iterdir()) if path.is_file()}
    try:
        suites = {"compact": ("compact",), "all": ("compact", "full")}[suite]
        expectations = [ROOT / "fixtures/reference" / name / "expected.json" for name in suites]
        for expected in expectations:
            if not expected.is_file():
                raise ValueError(f"missing required expectations: {expected}")
        compact = output / "compact"
        compact.mkdir()
        command = [executables["Rscript"], "--vanilla", str(ROOT / "tools/reference/controlled.R"),
                   str(checkout), str(compact), str(inputs), "tapped"]
        record_json(output / "commands.json", {
            "task": "pixi run --locked --no-config capture-reference",
            "captureArgv": [sys.executable, *sys.argv], "r": command,
            "pixiNoConfig": os.environ.get("PIXI_NO_CONFIG"),
        })
        with (compact / "r.log").open("w") as log:
            subprocess.run(command, cwd=checkout, env=child_environment(prefix, compact),
                           stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120)
        verify_checkout(checkout)
        if input_hashes != {path.name: sha256(path) for path in sorted(inputs.iterdir()) if path.is_file()}:
            raise ValueError("capture changed biological inputs")
        results = json.loads((compact / "results.json").read_text())
        if not results or not all(case["messageTapUnchanged"] and case["outcome"] != "harness-error" for case in results):
            raise ValueError("missing handler results or message instrumentation changed results")
        baseline = output / "baseline"
        baseline.mkdir()
        baseline_command = [*command[:-4], str(checkout), str(baseline), str(inputs), "untapped"]
        record_json(baseline / "commands.json", {"r": baseline_command})
        with (baseline / "r.log").open("w") as log:
            subprocess.run(baseline_command, cwd=checkout, env=child_environment(prefix, baseline),
                           stdout=log, stderr=subprocess.STDOUT, check=True, timeout=120)
        baseline_results = json.loads((baseline / "results.json").read_text())
        check_handler_control(results, baseline_results)
        browser_path = ROOT / "tools/reference/browser.mjs"
        if suite == "all":
            app = output / "app"
            app.mkdir()
            with socket.socket() as reservation:
                reservation.bind(("127.0.0.1", 0))
                port = reservation.getsockname()[1]
            app_command = [executables["Rscript"], "--vanilla", str(ROOT / "tools/reference/capture-app.R"),
                           str(checkout), str(app), str(port)]
            node = shutil.which("node")
            if not node:
                raise ValueError("Node from the pinned npm tooling prerequisite is unavailable")
            browser_command = [node, str(ROOT / "tools/reference/browser.mjs"),
                               f"http://127.0.0.1:{port}", str(checkout), str(app)]
            record_json(app / "commands.json", {"r": app_command, "browser": browser_command})
            process = None
            try:
                with (app / "shiny.log").open("w") as log:
                    process = subprocess.Popen(app_command, cwd=checkout, env=child_environment(prefix, app),
                                               stdout=log, stderr=subprocess.STDOUT)
                    (app / "index.html").write_bytes(await_http(f"http://127.0.0.1:{port}/", process))
                    with (app / "browser.log").open("w") as browser_log:
                        subprocess.run(browser_command, cwd=ROOT, stdout=browser_log,
                                       stderr=subprocess.STDOUT, check=True, timeout=180)
            finally:
                stop_process(process)
            verify_checkout(checkout)
            r_results = json.loads((app / "r-results.json").read_text())
            if not r_results or not all(record["messageTapUnchanged"] for record in r_results):
                raise ValueError("app message tap changed results")
            browser = json.loads((app / "results.json").read_text())
            check_app_browser_consistency(r_results, browser)
            # Independent actual-app control: no method/server hook installed.
            # The same uploads and native clicks must return identical biology.
            control = output / "app-untapped"
            control.mkdir()
            with socket.socket() as reservation:
                reservation.bind(("127.0.0.1", 0))
                control_port = reservation.getsockname()[1]
            control_r = [executables["Rscript"], "--vanilla", str(ROOT / "tools/reference/smoke.R"),
                         str(checkout), str(control), str(control_port)]
            control_browser = [node, str(ROOT / "tools/reference/browser.mjs"),
                               f"http://127.0.0.1:{control_port}", str(checkout), str(control)]
            replay = output / "served-replay"
            replay.mkdir()
            record_json(control / "commands.json", {"r": control_r, "browser": control_browser})
            process = None
            try:
                with (control / "shiny.log").open("w") as log:
                    process = subprocess.Popen(control_r, cwd=checkout, env=child_environment(prefix, control),
                                               stdout=log, stderr=subprocess.STDOUT)
                    await_http(f"http://127.0.0.1:{control_port}/", process)
                    with (control / "browser.log").open("w") as browser_log:
                        subprocess.run(control_browser, cwd=ROOT, stdout=browser_log,
                                       stderr=subprocess.STDOUT, check=True, timeout=180)
                    replay_command = [node, str(browser_path), f"http://127.0.0.1:{control_port}",
                                      str(checkout), str(replay), str(compact / "results.json")]
                    record_json(replay / "commands.json", {"browser": replay_command})
                    with (replay / "browser.log").open("w") as browser_log:
                        subprocess.run(replay_command, cwd=ROOT, stdout=browser_log,
                                       stderr=subprocess.STDOUT, check=True, timeout=120)
            finally:
                stop_process(process)
            untapped = json.loads((control / "results.json").read_text())
            check_app_control(browser, untapped)
            verify_checkout(checkout)
            record_json(output / "reconciliation.json", reconcile(checkout, output))
        record_json(output / "semantic.json", semantic_results(output))
        for expected in expectations:
            check(output, expected)
        instrumentation_files = ["capture.py", "browser.mjs", "controlled.R", "capture-app.R", "source-pin.json", "smoke.R", "reference.py", "reconcile.py"]
        record_json(output / "instrumentation.json", {
            "sourcePatches": [], "compatibilityPatches": [],
            "files": {name: sha256(ROOT / "tools/reference" / name) for name in instrumentation_files},
            "hooks": ["MockShinySession sendCustomMessage (controlled cases only)",
                      "Real session sendCustomMessage via serverFuncSource hook; original method called with untouched arguments",
                      "Playwright passive WebSocket frames; read-only bound DOM data and native mouse clicks"],
            "verification": {"compactUntappedStatesEqual": True, "fullAppUntappedResultsEqual": suite == "all",
                             "beforeAfterSerializedMessageEqual": True, "checkoutAndInputsUnchanged": True},
        })
        record_json(output / "conda-packages.json", [{key: package.get(key) for key in
                    ("name", "version", "build", "subdir", "url", "sha256")}
                    for path in sorted((prefix / "conda-meta").glob("*.json"))
                    for package in [json.loads(path.read_text())]])
        verify_checkout(checkout)
        if input_hashes != {path.name: sha256(path) for path in sorted(inputs.iterdir()) if path.is_file()}:
            raise ValueError("capture changed biological inputs")
        record_json(output / "capture.json", {
            "status": "passed", "evidenceClass": "executed-reference", "suite": suite,
            "capturedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "sourceRevision": PIN["revision"], "inputsUnchanged": True, "untappedStatesEqual": True,
            "inputHashes": input_hashes, "sourceHashes": PIN["files"],
            "pixiVersion": subprocess.check_output([os.environ["PIXI_EXE"], "--version"], text=True).strip(),
            "pixiLockSha256": sha256(ROOT / "pixi.lock"), "platform": platform.platform(),
            "pixiManifestSha256": sha256(ROOT / "pixi.toml"),
            "pixiExecutableSha256": sha256(pathlib.Path(os.environ["PIXI_EXE"])),
            "npmLockSha256": sha256(ROOT / "package-lock.json"),
            "nodeVersion": subprocess.check_output([shutil.which("node"), "--version"], text=True).strip(),
            "knownProducerMetadata": PIN["knownProducerMetadata"],
            "normalization": {"description": "Stable semantic results are named biological payloads/results, including every column/row in original order. Raw transport, timestamps, session IDs, temporary paths, ports and UI upload RPCs retained separately, not compared as semantic results.",
                              "removedBiologicalFields": []},
            "artifacts": {str(path.relative_to(output)): sha256(path)
                          for path in sorted(output.rglob("*")) if path.is_file()},
        })
        print(f"Reference capture: {output / 'capture.json'}")
    except Exception as error:
        record_json(output / "failure.json", {"status": "failed", "error": str(error)})
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["capture", "compare", "check"])
    parser.add_argument("runs", nargs="*", type=pathlib.Path)
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument("--output", type=pathlib.Path)
    parser.add_argument("--suite", choices=["compact", "all"], default="all")
    parser.add_argument("--expected", type=pathlib.Path)
    args = parser.parse_args()
    try:
        if args.command == "compare":
            if len(args.runs) != 2:
                raise ValueError("compare requires two capture directories")
            compare(*args.runs)
        elif args.command == "check":
            if len(args.runs) != 1 or args.expected is None:
                raise ValueError("check requires one capture directory and --expected; never updates expectations")
            check(args.runs[0], args.expected)
        else:
            if args.runs:
                raise ValueError("unexpected capture directory arguments; use --output")
            capture(args.checkout.resolve(), args.output, args.suite)
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
