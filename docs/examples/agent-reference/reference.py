#!/usr/bin/env python3
"""Replay a public CC0 waist-shape drawing reference using the offline CLI on Unix."""

import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import resource
import struct
import subprocess
import time


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def cpu_seconds():
    return sum(usage.ru_utime + usage.ru_stime for usage in (
        resource.getrusage(resource.RUSAGE_SELF), resource.getrusage(resource.RUSAGE_CHILDREN)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("output", type=Path, help="new local directory")
    parser.add_argument("--waist-circumference", type=float, default=0.75)
    args = parser.parse_args()
    cli = args.cli.resolve(strict=True)
    assets = Path(__file__).resolve().parents[3] / "assets"
    output = args.output.absolute()
    output.mkdir(mode=0o700)
    manifest = Path("characters/mpfb-b1-v5/manifest.json")
    manifest_hash = digest(assets / manifest)
    require(manifest_hash == "9513686fe1a2d24bf64cd067ce1a83d615e7fff30225804ee215991967ff95a2",
            "Expected the shipped public CC0 V5 fixture")
    asset_hashes = {str(manifest): manifest_hash}
    for item in json.loads((assets / manifest).read_text())["files"]:
        path = manifest.parent / item["path"]
        require(item["license"] == "CC0-1.0" and digest(assets / path) == item["sha256"],
                f"Unexpected public fixture asset: {path}")
        asset_hashes[str(path)] = item["sha256"]
    os.nice(19)
    env = dict(os.environ, RAYON_NUM_THREADS="2", OMP_NUM_THREADS="2",
               VECLIB_MAXIMUM_THREADS="2", RUST_TEST_THREADS="1")
    env.pop("DISPLAY", None)
    env.pop("WAYLAND_DISPLAY", None)
    deadline = time.monotonic() + 240
    cli_hash = digest(cli)
    write_json(output / "run.json", {"cli_sha256": cli_hash, "asset_sha256": asset_hashes,
                                     "waist_circumference": args.waist_circumference})

    def call(label, *arguments, refusal=None, help_text=False):
        argv = [str(cli), *map(str, arguments)]
        # A serial, direct CLI child has no build or server subprocesses.
        remaining = int(55 - cpu_seconds())
        require(remaining > 0, "Local CPU budget exhausted")
        timeout = min(90, deadline - time.monotonic())
        require(timeout > 0, "Local wall budget exhausted")

        def limit_cpu():
            resource.setrlimit(resource.RLIMIT_CPU, (remaining, remaining))

        start = time.time()
        before = cpu_seconds()
        process = subprocess.Popen(argv, cwd=output, env=env, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, preexec_fn=limit_cpu)
        record = {"argv": argv, "pid": process.pid, "start_unix": start}
        try:
            write_json(output / f"{label}.started.json", record)
            stdout, stderr = process.communicate(timeout=timeout)
        except BaseException:
            process.kill()
            stdout, stderr = process.communicate()
            raise
        finally:
            (output / f"{label}.stdout").write_bytes(stdout)
            (output / f"{label}.stderr").write_bytes(stderr)
            record.update(exit_code=process.returncode, wall_seconds=time.time() - start,
                          cpu_seconds=cpu_seconds() - before, reaped=True)
            write_json(output / f"{label}.finished.json", record)
        if refusal:
            require(process.returncode == 1 and not stdout, f"Expected refusal: {label}")
            result = json.loads(stderr)
            require(result["code"] == refusal, f"Unexpected refusal: {result}")
            return result
        require(process.returncode == 0, f"CLI failed: {label}; inspect saved stderr")
        return stdout.decode() if help_text else json.loads(stdout)

    initial = "initial.nvwa.json"
    neutral = "neutral.nvwa.json"
    edited = "edited.nvwa.json"
    saved = "saved.nvwa.json"
    help_output = call("help", "--help", help_text=True)
    require("new-character-waist" in help_output and "body-reference" in help_output,
            "The waist profile and CPU reference renderer are required")
    call("new", "new-character-waist", assets, initial)
    original_hash = digest(output / initial)
    discovery = call("discover", "describe-capabilities", initial)
    require(discovery["id"] == "nvwa-mpfb-b1-waist-v1" and discovery["asset_path"] == str(manifest),
            "Unexpected B1 waist profile")
    controls = {p["id"]: p for p in discovery["parameters"]}
    waist = controls["waist_circumference"]
    require(waist["min"] <= args.waist_circumference <= waist["max"] and
            abs(args.waist_circumference - waist["default"]) >= 0.01,
            "Choose a non-default waist weight in the discovered range")
    contract = discovery["cli_contract"]
    require(contract["waist_circumference"]["supported"] and
            contract["set_appearance"]["current"] == {"type": "none"}, "Unexpected shape/appearance support")
    require(discovery["cpu_render"]["current_work_supported"] and
            "body-reference" in discovery["cpu_render"]["modes"], "Unsupported body reference")
    revision = discovery["document_revision"]
    character = discovery["character_id"]
    commands = {item["command"]["type"] for item in contract["command_examples"]}
    require({"set_stage", "set_parameters"} <= commands, "Missing authoring commands")

    def edit(label, source, destination, rev, command, refusal=None):
        path = output / f"{label}.command.json"
        write_json(path, {"command_id": label, "expected_revision": rev, "command": command})
        call(label, "apply", source, path, destination, refusal=refusal)

    # The fixed front camera follows docs/agents/cpu-render.md and the existing
    # scripts/render-body-reference.py matrix. Use the normal set_stage command
    # for this single view, and carry the exact stage into the shape edit.
    stage = copy.deepcopy(discovery["stage"])
    stage["camera"].update(azimuth_degrees=0.0, elevation_degrees=0.0, distance=4.2,
                           target_height=0.95, fov_degrees=36.0)
    edit("camera", initial, neutral, revision, {"type": "set_stage", "stage": stage})
    baseline = call("inspect-neutral", "inspect", neutral)
    require(baseline["character"]["appearance"] == {"type": "none"} and
            baseline["character"]["diagnostic_pose"] == "neutral" and baseline["timeline"] == [],
            "Expected an appearance-free static neutral pose")
    require(baseline["stage"] == stage and baseline["character"]["parameters"]["waist_circumference"] == waist["default"],
            "Neutral camera or waist is not as requested")
    edit("shape", neutral, edited, baseline["revision"],
         {"type": "set_parameters", "character_id": character,
          "values": {"waist_circumference": args.waist_circumference}})
    call("save", "save", edited, saved)
    saved_hash = digest(output / saved)
    require(saved_hash == digest(output / edited), "Save changed the edited bytes")
    document = call("reopen", "inspect", saved)
    expected = copy.deepcopy(baseline)
    expected["revision"] += 1
    expected["character"]["parameters"]["waist_circumference"] = args.waist_circumference
    require(abs(document["character"]["parameters"]["waist_circumference"] - args.waist_circumference) < 1e-6,
            "Requested waist weight not saved")
    expected["character"]["parameters"]["waist_circumference"] = document["character"]["parameters"]["waist_circumference"]
    require(document == expected, "The edit changed more than the waist and revision")
    validation = call("validate", "validate", saved, assets)
    require(validation["valid"] and validation["asset_checked"], "Asset validation incomplete")
    reopened = call("discover-saved", "describe-capabilities", saved)
    require(reopened["cpu_render"]["current_work_supported"], "Reopened Work is unsupported")

    def render(label, work, state):
        source_hash = digest(output / work)
        response = call(label, "render", work, "--assets", assets, "--output", label,
                        "--width", 512, "--height", 512, "--mode", "body-reference")
        folder = output / label
        receipt = json.loads((folder / "receipt.json").read_text())
        require(response["status"] == "rendered" and response["receipt"] == receipt,
                "Receipt file and CLI response disagree")
        require(receipt["mode"] == "body_reference" and len(receipt["parts"]) == 1 and
                receipt["parts"][0][0] == "body" and {"hair", "eyes"} <= set(receipt["not_rendered"]),
                "Reference contains unexpected parts")
        require(receipt["work_sha256"] == source_hash == digest(folder / "work.nvwa.json") == digest(output / work)
                and receipt["executable_sha256"] == cli_hash and receipt["asset_sha256"] == asset_hashes,
                "Receipt does not identify actual source files")
        require(receipt["document_revision"] == state["revision"] and receipt["camera"] == state["stage"]["camera"] and
                receipt["parameters"] == state["character"]["parameters"] and receipt["diagnostic_pose"] == "neutral",
                "Receipt does not identify the saved shape and view")
        png = folder / "actual.png"
        require(receipt["png_sha256"] == digest(png) and receipt["covered_pixels"] > 0,
                "Missing or inconsistent reference pixels")
        require(png.read_bytes()[:24] == b"\x89PNG\r\n\x1a\n" + struct.pack(">I4sII", 13, b"IHDR", 512, 512),
                "Invalid PNG header or dimensions")
        return receipt

    zero = render("neutral", neutral, baseline)
    receipt = render("reference", saved, document)
    for key in ("camera", "effective_camera", "view_matrix", "projection_matrix", "width", "height", "parts"):
        require(zero[key] == receipt[key], f"Comparison changed {key}")
    require(zero["geometry_sha256"] != receipt["geometry_sha256"] and
            zero["pixels_sha256"] != receipt["pixels_sha256"], "No visible shape change at the fixed view")
    protected = [initial, neutral, edited, saved, "neutral/actual.png", "neutral/receipt.json",
                 "neutral/work.nvwa.json", "reference/actual.png", "reference/receipt.json", "reference/work.nvwa.json"]
    before = {name: digest(output / name) for name in protected}
    require("waist_width" not in controls, "Update the example's unsupported control")
    edit("refuse-control", saved, edited, document["revision"],
         {"type": "set_parameters", "character_id": character, "values": {"waist_width": 0.5}},
         refusal="invalid_reference")
    require(before == {name: digest(output / name) for name in protected} and before[initial] == original_hash,
            "A protected Work or reference changed")
    require(all(digest(assets / path) == value for path, value in asset_hashes.items()), "Asset bytes changed")
    write_json(output / "summary.json", {"neutral_receipt": zero, "reference_receipt": receipt,
                                        "cpu_seconds": cpu_seconds(), "refusals": 1})
    print(output / "summary.json")


if __name__ == "__main__":
    main()
