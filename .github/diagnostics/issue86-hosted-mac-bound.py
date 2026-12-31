"""Bound only this diagnostic's child groups and emit sanitized numeric records.

Python stdlib is supplied by the macos-15 runner. No GNU timeout, OS changes,
installation, system cleanup, or inspection of other process command lines.
"""
import json
import math
import os
from pathlib import Path
import platform
import re
import shutil
import signal
import subprocess
import sys
import time

GIB = 1024 ** 3
RESERVE = 2 * GIB
GRACE = 8
EXIT_SETTLE = 3
# Phase seconds include termination grace. Job/step ceilings are separate.
PHASES = {"probe": (120, 3 * GIB), "tools": (420, 6 * GIB),
          "build": (2280, 8 * GIB), "replay": (360, 3 * GIB)}

STAGES = ["GPU_API", "REQUEST_ADAPTER", "ADAPTER_INFO", "REQUEST_DEVICE", "BUFFER_SETUP", "BUFFER_SUBMIT", "BUFFER_MAP", "BUFFER_READ", "CANVAS_SETUP", "CONTEXT_CONFIGURE", "SHADER_SETUP", "SHADER_INFO", "PIPELINE_SETUP", "BIND_SETUP", "COPY_SETUP"] + ["FRAME_WAIT", "RENDER_SUBMIT", "COPY_READ", "FENCE"] * 3 + ["COUNTS", "DEVICE_DESTROY"]
EVENTS = {"browser_identity", "capability_stage", "adapter", "capability_counts",
          "capability_failure", "probe_stop", "browser_errors", "work_identity",
          "calibration", "trace_result", "trace_counts", "result"}
KEYS = set("""event version sha256 arm64 metadataVersionMatch stage ms ok errorClass reason
adapterClass systemGpuClass fallbackKnown fallback physicalGpuProof bufferValue shaderErrors
 deviceLost values blue opaque white neutral device_lost gpu_validation network other warnings
 externalBlocked proxyDenied proxyResets proxyFaults phase revision torso identityVerified
 baselineSave drag undo label verdict rows eventTimes cadenceMs maxUnchangedModelMs
 onsetFromDownMs sampledRecoveryMs absentSamples gap offset down up returned hostedMacOnly
 geometryMaterialProof""".split())
ENUMS = EVENTS | set("""GPU_API REQUEST_ADAPTER ADAPTER_INFO REQUEST_DEVICE BUFFER_SETUP BUFFER_SUBMIT
BUFFER_MAP BUFFER_READ CANVAS_SETUP CONTEXT_CONFIGURE SHADER_SETUP SHADER_INFO PIPELINE_SETUP
BIND_SETUP COPY_SETUP FRAME_WAIT RENDER_SUBMIT COPY_READ FENCE COUNTS DEVICE_DESTROY PROBE_INTERNAL
NONE CHECK TYPE_ERROR OPERATION_ERROR NOT_SUPPORTED INVALID_STATE SECURITY_ERROR ABORT_ERROR
RANGE_ERROR UNKNOWN OK GPU_API_MISSING ADAPTER_NULL SOFTWARE_ADAPTER BUFFER_SENTINEL_MISMATCH
CANVAS_CONTEXT_NULL SHADER_ERRORS COPY_CONTEXT_NULL READBACK_COUNTS_MISMATCH DEVICE_LOST STAGE_EXCEPTION
UNPROVED SWIFTSHADER_REPORTED SOFTWARE_REPORTED FALLBACK_REPORTED VIRTUAL_REPORTED METAL_REPORTED
APPLE_REPORTED UNCLASSIFIED PROBE_RESULT_UNPROVED CAPABILITY_FAILED CDP_ERROR CDP_CLOSED CDP_TIMEOUT
CHROME_ABSENT CHROME_ARCH_UNPROVED CHROME_VERSION_UNPROVED CHROME_IDENTITY_CHANGED CHROME_EXIT CHROME_CDP_UNAVAILABLE
CHROME_CDP_IDENTITY CDP_CONNECT_TIMEOUT CDP_CONNECT_ERROR PAGE_EVALUATION_ERROR NAVIGATION_ERROR
NAVIGATION_CONTEXT BROWSER_NAVIGATION SYSTEM_INFO PAGE_EVALUATE PROBE_RESULT NETWORK_BOUNDARY BROWSER_ERRORS
INTERNAL_ERROR CLI_INSPECT CLI_VALIDATE CLI_VALIDATION_IDENTITY STUDIO_BOOT_OR_HTTP READBACK_UNAVAILABLE
STABLE_ROIS_UNPROVED SAVE_FILE_COUNT SAVE_FILE_SHAPE NORMAL_SAVE_UNPROVED WORK_SHA WORK_BASELINE
CONTROL_GEOMETRY_UNAVAILABLE CALIBRATION_BASE_SAVE CALIBRATION_WRONG_GESTURE CALIBRATION_RANGE
CALIBRATION_UNDO CALIBRATION_LAYOUT_CHANGED CALIBRATION_TARGET_UNPROVED CALIBRATION_UNDO_UNPROVED
REOPEN_BODY_UNPROVED REOPEN_LAYOUT_MISMATCH BASE_SAVE_IDENTITY ACTUAL_EDIT_UNPROVED ACTUAL_UNDO_UNPROVED
ORIGINAL_CHANGED BROWSER_ERROR_OBSERVED TRACE_INCONCLUSIVE RUNNER_OR_MODE TIMEOUT TRACE_IDENTITY
CONTROL_OR_READBACK FRAME_GAP RECOVERY_UNPROVED MODEL_SIGNAL_AMBIGUOUS STALE_OR_UNCHANGED_READBACK
INCONCLUSIVE REPRODUCED_HOSTED_MAC_SAMPLED NO_DROPOUT_IN_SAMPLED_WINDOW before edited undo edit""".split())


def emit(event, **fields):
    print(json.dumps({"event": event, **fields}, allow_nan=False, separators=(",", ":")), flush=True)


def safe_value(value, key=None):
    if isinstance(value, bool) or isinstance(value, int) or value is None:
        return True
    if isinstance(value, float):
        return math.isfinite(value)
    if isinstance(value, str):
        if key == "sha256":
            return re.fullmatch(r"[0-9a-f]{64}", value) is not None
        if key == "version":
            return re.fullmatch(r"\d+\.\d+\.\d+\.\d+", value) is not None
        return value in ENUMS
    if isinstance(value, list):
        return len(value) <= 1200 and all(safe_value(item) for item in value)
    if isinstance(value, dict):
        return all(k in KEYS and safe_value(v, k) for k, v in value.items())
    return False


def safe_record(record):
    return isinstance(record, dict) and record.get("event") in EVENTS and safe_value(record)


def read_records(log_path):
    records, suppressed = [], 0
    with log_path.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            if not line.strip():
                continue
            try:
                if len(line) > 200_000:
                    suppressed += 1
                    continue
                record = json.loads(line)
                if safe_record(record):
                    records.append(record)
                    print(json.dumps(record, allow_nan=False, separators=(",", ":")), flush=True)
                else:
                    suppressed += 1
            except (ValueError, TypeError, RecursionError):
                suppressed += 1
    return records, suppressed


def proof(records, phase):
    def events(event):
        return [r for r in records if r.get("event") == event]
    identity = events("browser_identity")
    counts = events("capability_counts")
    errors = events("browser_errors")
    adapter = events("adapter")
    if not (len(identity) == len(counts) == len(errors) == len(adapter) == 1 and identity[0].get("arm64") == 1
            and isinstance(identity[0].get("sha256"), str) and re.fullmatch(r"[0-9a-f]{64}", identity[0]["sha256"])
            and isinstance(identity[0].get("version"), str) and re.fullmatch(r"\d+\.\d+\.\d+\.\d+", identity[0]["version"])
            and counts[0].get("ok") == 1 and counts[0].get("bufferValue") == 12345
            and counts[0].get("shaderErrors") == counts[0].get("deviceLost") == 0
            and adapter[0].get("fallback") == 0 and adapter[0].get("physicalGpuProof") == 0
            and adapter[0].get("adapterClass") in {"VIRTUAL_REPORTED", "METAL_REPORTED", "APPLE_REPORTED", "UNCLASSIFIED"}
            and all(errors[0].get(k) == 0 for k in ("device_lost", "gpu_validation", "network", "other", "externalBlocked", "proxyFaults"))
            and not (events("probe_stop") or events("capability_failure"))):
        return False
    stages = events("capability_stage")
    if ([r.get("stage") for r in stages] != STAGES or any(r.get("ok") != 1 or r.get("errorClass") != "NONE" or r.get("reason") != "OK" for r in stages)):
        return False
    values = counts[0].get("values")
    if not isinstance(values, list) or len(values) != 3:
        return False
    for i, row in enumerate(values):
        if not isinstance(row, list) or len(row) != 3 or not all(isinstance(r, dict) for r in row):
            return False
        scene, model, ui = row
        if not (scene.get("neutral") == scene.get("opaque") == model.get("opaque") == ui.get("opaque") == ui.get("white") == 576
                and (model.get("blue") == 576 if i != 1 else model.get("blue") == 0 and model.get("neutral") == 576)):
            return False
    if phase == "probe":
        return not events("result")
    saved = events("work_identity")
    if len(saved) != 3 or [(r.get("phase"), r.get("revision"), r.get("torso"), r.get("identityVerified")) for r in saved] != [
        ("before", 2, 0, 1), ("edited", 3, 0.4, 1), ("undo", 4, 0, 1)
    ]:
        return False
    traces, outcomes = events("trace_result"), events("result")
    valid = {"REPRODUCED_HOSTED_MAC_SAMPLED", "NO_DROPOUT_IN_SAMPLED_WINDOW"}
    if len(traces) != 2 or [t.get("label") for t in traces] != ["edit", "undo"] or any(t.get("verdict") not in valid for t in traces):
        return False
    for trace in traces:
        expected_rows = trace.get("rows")
        if not isinstance(expected_rows, int) or not 10 <= expected_rows <= 1200:
            return False
        offset = 0
        for chunk in (r for r in events("trace_counts") if r.get("label") == trace["label"]):
            rows = chunk.get("rows")
            if chunk.get("offset") != offset or not isinstance(rows, list) or not 1 <= len(rows) <= 40:
                return False
            if any(not isinstance(row, list) or len(row) != 27 or any(type(v) not in (int, float) or not math.isfinite(v) for v in row) for row in rows):
                return False
            offset += len(rows)
        if offset != expected_rows:
            return False
    expected = "REPRODUCED_HOSTED_MAC_SAMPLED" if any(t["verdict"] == "REPRODUCED_HOSTED_MAC_SAMPLED" for t in traces) else "NO_DROPOUT_IN_SAMPLED_WINDOW"
    return (len(events("calibration")) == 1 and len(outcomes) == 1 and outcomes[0].get("verdict") == expected
            and outcomes[0].get("adapterClass") == adapter[0]["adapterClass"] and outcomes[0].get("hostedMacOnly") == 1
            and outcomes[0].get("physicalGpuProof") == 0 and outcomes[0].get("geometryMaterialProof") == 0)


def owned_group(pid, killpg):
    """Only the PGID created by start_new_session; never reuse it after ESRCH."""
    gone = False

    def signal_group(sig):
        nonlocal gone
        if gone:
            return False
        try:
            killpg(pid, sig)
        except ProcessLookupError:
            gone = True
            return False
        except PermissionError:
            # Darwin can return EPERM for a group containing only zombies.
            # Its disappearance is not established; keep reaping and polling.
            pass
        return True

    return signal_group, lambda: signal_group(0)


def supervise(proc, seconds, disk_free, now, sleep, send_group, group_alive, interrupted):
    """Only the new session's process group is signalable. Time cap includes grace."""
    start = now()
    deadline = start + seconds
    minimum = None
    reason = "OK"
    while proc.poll() is None:
        try:
            free = disk_free()
            minimum = free if minimum is None else min(minimum, free)
        except OSError:
            reason = "DISK_METADATA_ERROR"
            break
        if free < RESERVE:
            reason = "DISK_RESERVE"
            break
        if interrupted():
            reason = "INTERRUPTED"
            break
        if now() >= deadline - GRACE:
            reason = "PHASE_TIMEOUT"
            break
        sleep(min(1, max(0, deadline - GRACE - now())))
    rc = proc.poll()
    if reason == "OK" and interrupted():
        reason = "INTERRUPTED"
    if reason == "OK" and rc != 0:
        reason = "CHILD_FAILURE"
    if reason == "OK":
        # Give naturally exiting Chrome helpers time to disappear, while
        # reserving the existing termination grace within the same phase cap.
        settle_deadline = min(now() + EXIT_SETTLE, deadline - GRACE)
        while now() < settle_deadline and group_alive():
            if interrupted():
                reason = "INTERRUPTED"
                break
            try:
                free = disk_free()
                minimum = free if minimum is None else min(minimum, free)
                if free < RESERVE:
                    reason = "DISK_RESERVE"
                    break
            except OSError:
                reason = "DISK_METADATA_ERROR"
                break
            proc.poll()
            sleep(min(0.1, max(0, settle_deadline - now())))
    if reason == "OK":
        try:
            free = disk_free()
            minimum = free if minimum is None else min(minimum, free)
            if free < RESERVE:
                reason = "DISK_RESERVE"
        except OSError:
            reason = "DISK_METADATA_ERROR"
    if group_alive():
        if reason == "OK":
            reason = "RESIDUAL_PROCESS"
        send_group(signal.SIGTERM)
        term_deadline = min(now() + 5, deadline - 1)
        while now() < term_deadline and group_alive():
            proc.poll()
            sleep(min(0.2, max(0, term_deadline - now())))
        if group_alive():
            send_group(signal.SIGKILL)
            while now() < deadline and group_alive():
                proc.poll()
                sleep(min(0.1, max(0, deadline - now())))
    rc = proc.poll()
    receipt = {"reason": reason, "childExit": rc, "elapsedMs": round((now()-start)*1000), "minFreeBytes": minimum}
    if rc is None or group_alive():
        receipt.update(reason="CLEANUP_INCOMPLETE", triggerReason=reason)
    return receipt


def run(phase, scratch_arg, command):
    if (sys.platform != "darwin" or platform.machine() != "arm64" or os.environ.get("ISSUE86_HOSTED_MAC") != "1"
            or phase not in PHASES or not command):
        emit("phase_result", phase="unknown", reason="RUNNER_OR_MODE")
        return 1
    scratch = Path(scratch_arg).resolve(strict=True)
    seconds, minimum_start = PHASES[phase]
    try:
        free = shutil.disk_usage(scratch).free
    except OSError:
        emit("phase_result", phase=phase, reason="DISK_METADATA_ERROR")
        return 1
    emit("phase_budget", phase=phase, capSeconds=seconds, freeBytes=free, requiredStartBytes=minimum_start, reserveBytes=RESERVE)
    if free < minimum_start:
        emit("phase_result", phase=phase, reason="DISK_START", freeBytes=free)
        return 1
    interrupted = False
    def on_signal(_number, _frame):
        nonlocal interrupted
        interrupted = True
    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    log_path = scratch / (phase + ".log")
    phase_deadline = time.monotonic() + seconds
    try:
        with log_path.open("xb") as sink:
            proc = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=sink, stderr=subprocess.STDOUT, start_new_session=True)
            # start_new_session creates an isolated session and PGID == child PID.
            # Never signal another group or inspect arbitrary process arguments.
            send, alive = owned_group(proc.pid, os.killpg)
            try:
                receipt = supervise(proc, max(0, phase_deadline-time.monotonic()), lambda: shutil.disk_usage(scratch).free, time.monotonic, time.sleep, send, alive, lambda: interrupted)
            except Exception:
                # The only group signaled was created by this Popen call. Never
                # suppress the numeric records even if cleanup itself fails.
                try:
                    if alive():
                        send(signal.SIGKILL)
                    proc.wait(timeout=max(0, min(1, phase_deadline-time.monotonic())))
                except (OSError, subprocess.TimeoutExpired):
                    pass
                receipt = {"reason": "SUPERVISOR_ERROR", "childExit": proc.poll()}
    except (OSError, subprocess.SubprocessError):
        emit("phase_result", phase=phase, reason="PHASE_PROCESS_ERROR")
        return 1
    if phase in {"probe", "replay"}:
        records, suppressed = read_records(log_path)
        receipt["suppressedLines"] = suppressed
        if receipt["reason"] == "OK" and (suppressed or not proof(records, phase)):
            receipt["reason"] = "LOG_OR_PROOF_UNPROVED"
    if receipt["reason"] == "OK" and interrupted:
        receipt["reason"] = "INTERRUPTED"
    emit("phase_result", phase=phase, **receipt)
    return 0 if receipt["reason"] == "OK" else 1


def mock():
    class Process:
        def __init__(self, stop, helpers_until=None):
            self.time = 0
            self.stop = stop
            self.helpers_until = helpers_until
            self.signals = []
            self.group = True
            self.code = None
        def poll(self):
            if self.code is None and self.stop is not None and self.time >= self.stop:
                self.code = 0
                self.group = self.helpers_until is not None
            if self.helpers_until is not None and self.time >= self.helpers_until:
                self.group = False
            return self.code
        def signal(self, sig):
            self.signals.append(sig)
            if sig == signal.SIGKILL:
                self.code = -9
                self.group = False
        def sleep(self, n):
            self.time += n
    def simulate(process, disk, interrupted=lambda: False):
        return supervise(process, 12, disk, lambda: process.time, process.sleep, process.signal, lambda: process.group, interrupted)
    p = Process(2)
    assert simulate(p, lambda: 9*GIB)["reason"] == "OK" and not p.signals
    p = Process(None)
    assert simulate(p, lambda: 9*GIB)["reason"] == "PHASE_TIMEOUT" and p.signals == [signal.SIGTERM, signal.SIGKILL] and p.time <= 12
    p = Process(None)
    assert simulate(p, lambda: 9*GIB if p.time < 1 else GIB)["reason"] == "DISK_RESERVE" and p.signals == [signal.SIGTERM, signal.SIGKILL]
    p = Process(None)
    assert simulate(p, lambda: 9*GIB, lambda: p.time >= 1)["reason"] == "INTERRUPTED"
    p = Process(None)
    p.code = 2
    p.group = False
    assert simulate(p, lambda: 9*GIB)["reason"] == "CHILD_FAILURE"
    p = Process(None)
    p.code = 0
    assert simulate(p, lambda: 9*GIB)["reason"] == "RESIDUAL_PROCESS" and p.signals == [signal.SIGTERM, signal.SIGKILL]
    p = Process(1, helpers_until=1.1)
    assert simulate(p, lambda: 9*GIB)["reason"] == "OK" and not p.signals and p.time <= 1.3
    p = Process(1, helpers_until=2)
    assert simulate(p, lambda: 9*GIB if p.time < 1.1 else GIB)["reason"] == "DISK_RESERVE"

    def darwin_timeout(zombies_clear):
        process = Process(None)
        calls = []
        zombie_until = None

        def killpg(pid, sig):
            nonlocal zombie_until
            assert pid == 42
            calls.append(sig)
            if zombie_until is not None:
                if process.time < zombie_until:
                    raise PermissionError()
                raise ProcessLookupError()
            if sig == signal.SIGTERM:
                process.code = -15
                zombie_until = process.time + (0.3 if zombies_clear else 100)

        send, alive = owned_group(42, killpg)
        receipt = supervise(process, 12, lambda: 9*GIB, lambda: process.time, process.sleep, send, alive, lambda: False)
        assert process.time <= 12
        if zombies_clear:
            assert receipt["reason"] == "PHASE_TIMEOUT" and receipt["childExit"] == -15
            assert calls.count(signal.SIGTERM) == 1 and signal.SIGKILL not in calls
            checked = len(calls)
            assert not alive() and not send(signal.SIGKILL) and len(calls) == checked
        else:
            assert receipt["reason"] == "CLEANUP_INCOMPLETE" and receipt["triggerReason"] == "PHASE_TIMEOUT"
            assert signal.SIGKILL in calls

    darwin_timeout(True)
    darwin_timeout(False)
    p = Process(None)
    def disk_error():
        raise OSError()
    assert simulate(p, disk_error)["reason"] == "DISK_METADATA_ERROR"
    assert not safe_record({"event": "result", "reason": "PRIVATE_EXCEPTION_TEXT"})
    assert not safe_record({"event": "trace_counts", "rows": [{"secretKey": 1}]})
    assert safe_record({"event": "result", "verdict": "INCONCLUSIVE", "reason": "CAPABILITY_FAILED"})
    assert not proof([{"event": "result", "verdict": "NO_DROPOUT_IN_SAMPLED_WINDOW"}], "replay")
    identity = {"event":"browser_identity","arm64":1,"version":"159.0.8154.59","sha256":"a"*64}
    counts = {"event":"capability_counts","ok":1,"bufferValue":12345,"shaderErrors":0,"deviceLost":0,
              "values":[[{"neutral":576,"opaque":576},{"blue":576,"neutral":0,"opaque":576},{"white":576,"opaque":576}],
                        [{"neutral":576,"opaque":576},{"blue":0,"neutral":576,"opaque":576},{"white":576,"opaque":576}],
                        [{"neutral":576,"opaque":576},{"blue":576,"neutral":0,"opaque":576},{"white":576,"opaque":576}]]}
    adapter = {"event":"adapter","fallback":0,"physicalGpuProof":0,"adapterClass":"VIRTUAL_REPORTED"}
    errors = {"event":"browser_errors","device_lost":0,"gpu_validation":0,"network":0,"other":0,"externalBlocked":0,"proxyFaults":0}
    stages=[{"event":"capability_stage","stage":stage,"ok":1,"errorClass":"NONE","reason":"OK"} for stage in STAGES]
    assert proof([identity,counts,adapter,errors,*stages], "probe")
    assert not proof([identity,counts,adapter,errors,*stages[1:]], "probe")
    assert not proof([{**identity,"sha256":1},counts,adapter,errors,*stages], "probe")
    assert not proof([identity,counts,adapter,{**errors,"externalBlocked":1},*stages], "probe")
    assert not proof([identity,counts,adapter,{**errors,"proxyFaults":1},*stages], "probe")
    assert not proof([identity,counts,{**adapter,"fallback":1},errors,*stages], "probe")
    records=[identity,counts,adapter,errors,*stages,{"event":"calibration"}]
    records += [{"event":"work_identity","phase":phase,"revision":rev,"torso":val,"identityVerified":1} for phase,rev,val in [("before",2,0),("edited",3,0.4),("undo",4,0)]]
    records += [{"event":"trace_result","label":label,"verdict":"NO_DROPOUT_IN_SAMPLED_WINDOW","rows":10} for label in ["edit","undo"]]
    records += [{"event":"trace_counts","label":label,"offset":0,"rows":[[0]*27 for _ in range(10)]} for label in ["edit","undo"]]
    records += [{"event":"result","verdict":"NO_DROPOUT_IN_SAMPLED_WINDOW","adapterClass":"VIRTUAL_REPORTED","hostedMacOnly":1,"physicalGpuProof":0,"geometryMaterialProof":0}]
    assert proof(records,"replay")
    assert not proof([r for r in records if not (r.get("event")=="work_identity" and r.get("phase")=="undo")],"replay")
    assert not proof([r for r in records if not (r.get("event")=="trace_counts" and r.get("label")=="undo")],"replay")
    assert not proof([{**r,"verdict":"INCONCLUSIVE"} if r.get("event")=="trace_result" and r.get("label")=="undo" else r for r in records],"replay")
    emit("mock_bound", ownership=1, failure=1, timeout=1, disk=1, interrupt=1, residual=1, darwinZombieTimeout=1, darwinZombieIncomplete=1, noSignalAfterDisappearance=1, exitSettle=1, exitSettleDiskStop=1, logReject=1, networkReject=1, missingSaveReject=1, missingTraceReject=1, missingStageReject=1, inconclusiveReject=1, actualProcesses=0)


if __name__ == "__main__":
    if sys.argv[1:] == ["mock"]:
        mock()
    elif len(sys.argv) >= 6 and sys.argv[1] == "run" and sys.argv[4] == "--":
        sys.exit(run(sys.argv[2], sys.argv[3], sys.argv[5:]))
    else:
        emit("phase_result", phase="unknown", reason="RUNNER_OR_MODE")
        sys.exit(1)
