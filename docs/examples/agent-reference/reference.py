#!/usr/bin/env python3
"""Replay a public CC0 shoulder-shape request using the offline CLI on Unix."""

import argparse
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
    parser.add_argument("--shoulder-width", type=float, default=0.75)
    args = parser.parse_args()
    cli = args.cli.resolve(strict=True)
    assets = Path(__file__).resolve().parents[3] / "assets"
    output = args.output.absolute()
    output.mkdir(mode=0o700)
    asset = assets / "fixtures/nvwa-humanoid.glb"
    asset_hash = digest(asset)
    profile = assets / "character.profile.json"
    profile_hash = digest(profile)
    require(asset_hash == "f13e0189ae9a1bed17d7cf3e367e495d81ffd31b9a050b76dc1cf2e5bdff6eb6",
            "Expected the shipped CC0 fixture")
    os.nice(19)
    env = dict(os.environ, RAYON_NUM_THREADS="2", OMP_NUM_THREADS="2",
               VECLIB_MAXIMUM_THREADS="2", RUST_TEST_THREADS="1")
    env.pop("DISPLAY", None)
    env.pop("WAYLAND_DISPLAY", None)
    deadline = time.monotonic() + 240
    write_json(output / "run.json", {"cli_sha256": digest(cli), "asset_sha256": asset_hash,
                                     "profile_sha256": profile_hash, "request": args.shoulder_width})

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
    rest = "rest.nvwa.json"
    edited = "edited.nvwa.json"
    saved = "saved.nvwa.json"
    help_output = call("help", "--help", help_text=True)
    require("export-fixture-glb" in help_output, "Fixture GLB feature is unavailable")
    call("new", "new", profile, initial)
    original_hash = digest(output / initial)
    discovery = call("discover-initial", "describe-capabilities", initial)
    require(discovery["id"] == "nvwa-original-humanoid-v1", "Unexpected fixture profile")
    controls = {p["id"]: p for p in discovery["parameters"]}
    shoulder = controls["shoulder_width"]
    require(shoulder["min"] <= args.shoulder_width <= shoulder["max"], "Shoulder weight outside discovered range")
    require("waist_width" not in controls, "Update the example's unsupported control")
    require(discovery["static_fixture_glb"]["current_work_supported"] is False,
            "Initial Work should require an explicit rest edit")

    def export(label, work, destination, refusal=None):
        return call(label, "export-fixture-glb", work, "--assets", assets,
                    "--output", destination, refusal=refusal)

    export("refuse-timeline", initial, "refused", refusal="unsupported_fixture_work")
    require(not (output / "refused").exists(), "Refused export created output")

    revision = discovery["document_revision"]
    character = discovery["character_id"]
    contract = discovery["cli_contract"]
    commands = {item["command"]["type"] for item in contract["command_examples"]}
    require({"set_timeline", "set_parameters"} <= commands, "Missing authoring commands")

    def edit(label, source, destination, rev, command, refusal=None):
        path = output / f"{label}.command.json"
        write_json(path, {"command_id": label, "expected_revision": rev, "command": command})
        call(label, "apply", source, path, destination, refusal=refusal)

    edit("clear-timeline", initial, rest, revision, {"type": "set_timeline", "clips": []})
    baseline = export("baseline", rest, "baseline")["receipt"]
    require(baseline["glb_sha256"] == digest(output / "baseline/character.glb"), "Baseline receipt mismatch")
    edit("shape", rest, edited, revision + 1, {"type": "set_parameters", "character_id": character,
                                               "values": {"shoulder_width": args.shoulder_width}})
    call("save", "save", edited, saved)
    saved_hash = digest(output / saved)
    require(saved_hash == digest(output / edited), "Save changed the edited bytes")
    document = call("reopen", "inspect", saved)
    parameters = document["character"]["parameters"]
    require(document["revision"] == revision + 2 and document["timeline"] == [], "Unexpected saved revision or timeline")
    require(abs(parameters["shoulder_width"] - args.shoulder_width) < 1e-6, "Requested weight not saved")
    require(all(parameters[k] == p["default"] for k, p in controls.items() if k != "shoulder_width"),
            "Other controls changed")
    validation = call("validate", "validate", saved, assets)
    require(validation["valid"] and validation["asset_checked"], "Asset validation incomplete")
    reopened = call("discover-saved", "describe-capabilities", saved)
    require(reopened["static_fixture_glb"]["current_work_supported"] is True, "Saved rest export unsupported")
    require(reopened["cpu_render"]["current_work_supported"] is False, "Unexpected PNG capability")
    call("refuse-png", "render", saved, "--assets", assets, "--output", "refused-png",
         "--mode", "body-reference", refusal="unsupported_render")
    require(not (output / "refused-png").exists(), "Unsupported render created output")
    receipt = export("reference", saved, "reference")["receipt"]
    glb = output / "reference/character.glb"
    glb_hash = digest(glb)
    require(receipt["work_sha256"] == saved_hash and receipt["glb_sha256"] == glb_hash,
            "Receipt does not identify actual files")
    require(receipt["asset_sha256"]["fixtures/nvwa-humanoid.glb"] == asset_hash and
            receipt["document_revision"] == document["revision"] and receipt["parameters"] == parameters,
            "Receipt does not identify actual asset and shape")
    raw = glb.read_bytes()
    magic, version, length, json_length = struct.unpack_from("<4sIII", raw)
    require((magic, version, length) == (b"glTF", 2, len(raw)), "Invalid GLB header")
    model = json.loads(raw[20:20 + json_length])
    require(model["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"] == [0.5, 0.5, 0.5, 1.0]
            and receipt["material"] == "neutral_gray", "Reference is not neutral gray")
    require((baseline["glb_sha256"] == glb_hash) == (parameters["shoulder_width"] == shoulder["default"]),
            "Unexpected geometry change relative to default")

    # Deliberately request an undiscovered control, with an existing output to protect.
    edit("refuse-control", saved, edited, document["revision"],
         {"type": "set_parameters", "character_id": character, "values": {"waist_width": 0.5}},
         refusal="invalid_reference")
    export("refuse-overwrite", saved, "reference", refusal="output_exists")
    require(digest(output / initial) == original_hash and digest(output / saved) == saved_hash and
            digest(output / edited) == saved_hash and digest(glb) == glb_hash and
            digest(asset) == asset_hash and digest(profile) == profile_hash, "A protected file changed")
    write_json(output / "summary.json", {"receipt": receipt, "baseline_glb_sha256": baseline["glb_sha256"],
                                        "cpu_seconds": cpu_seconds(), "refusals": 4})
    print(output / "summary.json")


if __name__ == "__main__":
    main()
