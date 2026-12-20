"""Capture extended M3 pinned R/served-browser execution across all four views.

Never reimplements ShinySyn biological transformations; executes the pinned
ShinySyn checkout (0d48d7b9778084a5c3ec5488926e4b49c33c7e8b) with passive
tapping and an uninstrumented control run.
"""

import argparse
import datetime
import json
import os
import pathlib
import platform
import shutil
import socket
import subprocess
import sys

from capture import canonical_json, check_expectations, child_environment
from reference import ROOT, PIN, await_http, environment, record_json, sha256, stop_process, verify_checkout


HARNESS_FILES_M3 = [
    "capture.py",
    "capture_m3.py",
    "browser_m3.mjs",
    "capture_app_m3.R",
    "reference.py",
    "smoke.R",
    "source-pin.json",
]


def semantic_results(output):
    """Project M3 biological command & served-browser results without transport noise."""
    app = json.loads((output / "app/results.json").read_text())
    return {
        "m3": {
            key: app[key]
            for key in (
                "mode",
                "order",
                "options",
                "circular",
                "parallel",
                "parityChecks",
                "density",
                "center",
                "dotplot",
                "errors",
            )
        }
    }


def compare(first, second):
    left = json.loads((first / "semantic.json").read_text())
    right = json.loads((second / "semantic.json").read_text())
    if canonical_json(left) != canonical_json(right):
        raise ValueError("M3 semantic results differ (row order and values preserved; no biological normalization)")
    relative = "app/r-results.json"
    left_r, right_r = first / relative, second / relative
    if not left_r.is_file() or not right_r.is_file():
        raise ValueError(f"stable R results unavailable: {relative}")
    if canonical_json(json.loads(left_r.read_text())) != canonical_json(json.loads(right_r.read_text())):
        raise ValueError(f"stable R results differ: {relative} (all biological rows/types/order retained)")
    print(f"Stable M3 semantic results: {sha256(first / 'semantic.json')}")


def check_m3_app_control(browser, untapped):
    if canonical_json(browser) != canonical_json(untapped):
        raise ValueError("instrumented and uninstrumented M3 app results differ")


def check_m3_app_browser_consistency(r_results, browser):
    """Type-strict R-vs-browser consistency across circular, density/micro, center, and dotplot."""
    r_macros = [record["payload"] for record in r_results if record["type"] == "plotMacroSynteny"]
    expected_macros = [browser["circular"]["macro"], browser["parallel"]["macro"]]
    if canonical_json(r_macros) != canonical_json(expected_macros):
        raise ValueError("raw app R/browser circular/parallel macro results differ")

    r_micros = [record for record in r_results if record["type"] == "plotSelectedMicroSynteny"]
    r_micro_payloads = {canonical_json(record["payload"]) for record in r_micros}
    for mode_key in ("circular", "parallel"):
        for step in browser[mode_key]["clicks"]:
            step_result = canonical_json(step["result"])
            if step_result not in r_micro_payloads:
                raise ValueError(f"browser microsynteny result was not observed from R ({mode_key}:{step.get('label')})")
            step_input = canonical_json(step["input"])
            step_one_best = canonical_json(step["oneBestSubject"])
            if not any(
                canonical_json(record["payload"]) == step_result
                and canonical_json(record["selectedInput"]) == step_input
                and canonical_json(record["oneBestSubject"]) == step_one_best
                for record in r_micros
            ):
                raise ValueError(
                    f"actual R microsynteny input/options do not match clicked browser result ({mode_key}:{step.get('label')})"
                )

    parity_checks = browser.get("parityChecks") or []
    if not parity_checks:
        raise ValueError("missing circular/parallel block-click parity checks")
    for parity in parity_checks:
        if canonical_json(parity["circularInput"]) != canonical_json(parity["parallelInput"]):
            raise ValueError(
                f"circular/parallel block-click parity failed for block {parity.get('blockID')}"
            )

    r_centers = [record for record in r_results if record["type"] == "center_microSynteny"]
    center = browser["center"]
    if not any(
        canonical_json(record["payload"]) == canonical_json(center["message"])
        and canonical_json(record["rowsSelected"]) == canonical_json(center["rowsSelected"])
        for record in r_centers
    ):
        raise ValueError("R center_microSynteny payload/row selection does not match browser observation")

    r_dots = [record["payload"] for record in r_results if record["type"] == "plotDotView"]
    dotplot = browser["dotplot"]
    if not r_dots or canonical_json(r_dots[0]) != canonical_json(dotplot["payload"]):
        raise ValueError("raw app R/browser plotDotView payload differs")

    r_selected_anchors = [record["payload"] for record in r_results if record["type"] == "selected_anchors"]
    initial_bytes = canonical_json(dotplot["initialSelectedAnchors"])
    zoomed_bytes = canonical_json(dotplot["zoomedSelectedAnchors"])
    r_anchor_bytes = [canonical_json(payload) for payload in r_selected_anchors]
    if initial_bytes not in r_anchor_bytes:
        raise ValueError("initial dotplot selected_anchors was not observed identically in R")
    if zoomed_bytes not in r_anchor_bytes:
        raise ValueError("post-zoom dotplot selected_anchors was not observed identically in R")


def check(output, expected):
    semantic = json.loads((output / "semantic.json").read_text())
    expectations = json.loads(expected.read_text())
    count = check_expectations(semantic, expectations)
    print(f"Reviewed M3 expectations passed: {count}")


def capture(checkout, output, expected=None, require_expected=True):
    verify_checkout(checkout)
    prefix, executables = environment()
    if output is None:
        timestamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S.%fZ")
        output = ROOT / ".reference/capture-m3" / timestamp
    output = output.resolve()
    if output.is_relative_to(checkout) or output.exists():
        raise ValueError("capture output must be new and outside the reference checkout")
    output.mkdir(parents=True)
    inputs = ROOT / "tools/reference/inputs-m3"
    if not inputs.is_dir():
        raise ValueError(f"missing M3 input directory: {inputs}")
    input_hashes = {path.name: sha256(path) for path in sorted(inputs.iterdir()) if path.is_file()}
    if not input_hashes:
        raise ValueError(f"M3 input directory is empty: {inputs}")
    expected_path = expected if expected is not None else ROOT / "fixtures/reference/m3/expected.json"
    try:
        if require_expected and not expected_path.is_file():
            raise ValueError(f"missing required M3 expectations: {expected_path}")
        node = shutil.which("node")
        if not node:
            raise ValueError("Node from the pinned npm tooling prerequisite is unavailable")

        app = output / "app"
        app.mkdir()
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        app_command = [
            executables["Rscript"],
            "--vanilla",
            str(ROOT / "tools/reference/capture_app_m3.R"),
            str(checkout),
            str(app),
            str(port),
        ]
        browser_command = [
            node,
            str(ROOT / "tools/reference/browser_m3.mjs"),
            f"http://127.0.0.1:{port}",
            str(checkout),
            str(inputs),
            str(app),
        ]
        record_json(
            output / "commands.json",
            {
                "task": "pixi run --locked python tools/reference/capture_m3.py capture",
                "captureArgv": [sys.executable, *sys.argv],
                "r": app_command,
                "browser": browser_command,
                "pixiNoConfig": os.environ.get("PIXI_NO_CONFIG"),
            },
        )
        record_json(app / "commands.json", {"r": app_command, "browser": browser_command})
        process = None
        try:
            with (app / "shiny.log").open("w") as log:
                process = subprocess.Popen(
                    app_command,
                    cwd=checkout,
                    env=child_environment(prefix, app),
                    stdout=log,
                    stderr=subprocess.STDOUT,
                )
                (app / "index.html").write_bytes(await_http(f"http://127.0.0.1:{port}/", process))
                with (app / "browser.log").open("w") as browser_log:
                    subprocess.run(
                        browser_command,
                        cwd=ROOT,
                        stdout=browser_log,
                        stderr=subprocess.STDOUT,
                        check=True,
                        timeout=180,
                    )
        finally:
            stop_process(process)

        verify_checkout(checkout)
        r_results = json.loads((app / "r-results.json").read_text())
        if not r_results or not all(record["messageTapUnchanged"] for record in r_results):
            raise ValueError("M3 app message tap changed results")
        browser = json.loads((app / "results.json").read_text())
        check_m3_app_browser_consistency(r_results, browser)

        # Independent actual-app control: uninstrumented smoke.R server.
        control = output / "app-untapped"
        control.mkdir()
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            control_port = reservation.getsockname()[1]
        control_r = [
            executables["Rscript"],
            "--vanilla",
            str(ROOT / "tools/reference/smoke.R"),
            str(checkout),
            str(control),
            str(control_port),
        ]
        control_browser = [
            node,
            str(ROOT / "tools/reference/browser_m3.mjs"),
            f"http://127.0.0.1:{control_port}",
            str(checkout),
            str(inputs),
            str(control),
        ]
        record_json(control / "commands.json", {"r": control_r, "browser": control_browser})
        process = None
        try:
            with (control / "shiny.log").open("w") as log:
                process = subprocess.Popen(
                    control_r,
                    cwd=checkout,
                    env=child_environment(prefix, control),
                    stdout=log,
                    stderr=subprocess.STDOUT,
                )
                await_http(f"http://127.0.0.1:{control_port}/", process)
                with (control / "browser.log").open("w") as browser_log:
                    subprocess.run(
                        control_browser,
                        cwd=ROOT,
                        stdout=browser_log,
                        stderr=subprocess.STDOUT,
                        check=True,
                        timeout=180,
                    )
        finally:
            stop_process(process)

        untapped = json.loads((control / "results.json").read_text())
        check_m3_app_control(browser, untapped)
        verify_checkout(checkout)

        record_json(output / "semantic.json", semantic_results(output))
        if require_expected:
            check(output, expected_path)

        record_json(
            output / "instrumentation.json",
            {
                "sourcePatches": [],
                "compatibilityPatches": [],
                "files": {name: sha256(ROOT / "tools/reference" / name) for name in HARNESS_FILES_M3},
                "hooks": [
                    "Real session sendCustomMessage via serverFuncSource hook; original method called with untouched arguments",
                    "Read-only observeEvent(input$selected_anchors) snapshot; no reactive mutations",
                    "Playwright passive WebSocket frames; read-only bound DOM data and native mouse/brush/table interactions",
                ],
                "verification": {
                    "appUntappedResultsEqual": True,
                    "beforeAfterSerializedMessageEqual": True,
                    "checkoutAndInputsUnchanged": True,
                },
            },
        )
        record_json(
            output / "conda-packages.json",
            [
                {
                    key: package.get(key)
                    for key in ("name", "version", "build", "subdir", "url", "sha256")
                }
                for path in sorted((prefix / "conda-meta").glob("*.json"))
                for package in [json.loads(path.read_text())]
            ],
        )
        verify_checkout(checkout)
        if input_hashes != {path.name: sha256(path) for path in sorted(inputs.iterdir()) if path.is_file()}:
            raise ValueError("M3 capture changed biological inputs")
        record_json(
            output / "capture.json",
            {
                "status": "passed",
                "evidenceClass": "executed-reference",
                "suite": "m3",
                "capturedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "sourceRevision": PIN["revision"],
                "inputsUnchanged": True,
                "untappedStatesEqual": True,
                "inputHashes": input_hashes,
                "sourceHashes": PIN["files"],
                "pixiVersion": subprocess.check_output([os.environ["PIXI_EXE"], "--version"], text=True).strip(),
                "pixiLockSha256": sha256(ROOT / "pixi.lock"),
                "platform": platform.platform(),
                "pixiManifestSha256": sha256(ROOT / "pixi.toml"),
                "pixiExecutableSha256": sha256(pathlib.Path(os.environ["PIXI_EXE"])),
                "npmLockSha256": sha256(ROOT / "package-lock.json"),
                "nodeVersion": subprocess.check_output([node, "--version"], text=True).strip(),
                "knownProducerMetadata": PIN["knownProducerMetadata"],
                "normalization": {
                    "description": "Stable semantic results preserve every M3 biological/DOM array, numeric type, null, and row order. Raw transport, session IDs, ephemeral ports and upload RPCs stay in separate files.",
                    "removedBiologicalFields": [],
                },
                "artifacts": {
                    str(path.relative_to(output)): sha256(path)
                    for path in sorted(output.rglob("*"))
                    if path.is_file()
                },
            },
        )
        print(f"M3 reference capture: {output / 'capture.json'}")
    except Exception as error:
        record_json(output / "failure.json", {"status": "failed", "error": str(error)})
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["capture", "compare", "check"])
    parser.add_argument("runs", nargs="*", type=pathlib.Path)
    parser.add_argument("--checkout", type=pathlib.Path, default=ROOT / ".reference/ShinySyn")
    parser.add_argument("--output", type=pathlib.Path)
    parser.add_argument("--expected", type=pathlib.Path)
    parser.add_argument("--skip-expected", action="store_true", help="Initial unreviewed capture before authoring expected.json")
    args = parser.parse_args()
    try:
        if args.command == "compare":
            if len(args.runs) != 2:
                raise ValueError("compare requires two M3 capture directories")
            compare(*args.runs)
        elif args.command == "check":
            if len(args.runs) != 1 or args.expected is None:
                raise ValueError("check requires one M3 capture directory and --expected; never updates expectations")
            check(args.runs[0], args.expected)
        else:
            if args.runs:
                raise ValueError("unexpected capture directory arguments; use --output")
            capture(
                args.checkout.resolve(),
                args.output,
                expected=args.expected,
                require_expected=not args.skip_expected,
            )
    except Exception as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
