"""Read only the admitted V15 CC0 source. Keep its body point order."""

from dataclasses import dataclass
import hashlib
import importlib.util
import json
import math
from pathlib import Path

from alignment import Mesh, require, mul

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets/characters/mpfb-b1-v15"
MANIFEST_SHA = "ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401"
TARGET = "targets/measure-upperarm-circ-incr.target"
FILES = ("base.obj", "rig.game_engine.json", "weights.game_engine.json",
         "vertex_groups.json", TARGET)
SLIDER = "Upper Arm Girth"
JOINT = "lowerarm_l"

# Reuse experiment 63's original 53-bone finite-positive weight reader.
# Its accessory-specific OBJ conversion and mapping are inappropriate here.
_spec = importlib.util.spec_from_file_location(
    "s939_existing_accessory_fit", ROOT / "experiments/63-b1-accessory-fit/fit.py")
_existing = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_existing)
original_weights = _existing.original_weights
matrix_point = _existing.point


def sha(data):
    return hashlib.sha256(data).hexdigest()


def authenticate():
    raw = (ASSETS / "manifest.json").read_bytes()
    require(sha(raw) == MANIFEST_SHA, "V15 source manifest identity changed")
    manifest = json.loads(raw)
    require(manifest["asset_id"] == "mpfb-hm08-game-engine-female-sportsuit01-v15",
            "wrong V15 source")
    records = {row["path"]: row for row in manifest["files"]}
    hashes = {"manifest.json": MANIFEST_SHA}
    for name in FILES:
        path = ASSETS / name
        require(path.is_file() and not path.is_symlink(), f"invalid stock source {name}")
        data = path.read_bytes()
        row = records[name]
        require(row["license"] == "CC0-1.0" and len(data) == row["bytes"]
                and sha(data) == row["sha256"], f"stock source identity changed: {name}")
        hashes[name] = row["sha256"]
    return hashes


@dataclass(frozen=True)
class Stock:
    mesh: Mesh
    morph: tuple
    elbow_helpers: tuple
    wrist_helpers: tuple
    elbow_weights: tuple
    source_ids: tuple
    hashes: dict
    moving_bones: tuple


def body_mesh():
    cage, source_faces = [], []
    group = ""
    for line in (ASSETS / "base.obj").read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == "v":
            # The shipped base.obj is already model metres, unlike raw MPFB targets.
            cage.append(tuple(map(float, fields[1:])))
        elif fields[0] == "g":
            group = fields[1]
        elif fields[0] == "f" and group == "body":
            source_faces.append(tuple(int(v.split("/")[0]) - 1 for v in fields[1:]))
    require(len(cage) == 19158, "unexpected V15 cage size")
    ids = tuple(sorted({v for face in source_faces for v in face}))
    require(ids and min(ids) >= 0 and max(ids) < len(cage), "invalid body IDs")
    index = {sid: i for i, sid in enumerate(ids)}
    # Keep original source point order and polygon winding. Helper cubes are
    # available for the source rig, but are withheld from the observed mesh.
    mesh = Mesh(tuple(cage[i] for i in ids),
                tuple(tuple(index[i] for i in row) for row in source_faces))
    return mesh, cage, ids


def source_morph(ids, cage_count):
    deltas = {}
    for line in (ASSETS / TARGET).read_text().splitlines():
        fields = line.split()
        if not fields or fields[0].startswith("#"):
            continue
        i = int(fields[0])
        require(len(fields) == 4 and 0 <= i < cage_count and i not in deltas,
                "invalid sparse target row")
        deltas[i] = mul(tuple(map(float, fields[1:])), 0.1)
    require(deltas, "empty source morph")
    return tuple(deltas.get(i, (0., 0., 0.)) for i in ids)


def cube_points(spec, groups, cage):
    # Same CUBE endpoint meaning as Humentity rigs::get_bone_position.
    require(spec["strategy"] == "CUBE", "unexpected stock joint endpoint strategy")
    ranges = groups[spec["cube_name"]]
    require(len(ranges) == 1, "unexpected stock joint cube ranges")
    first, last = ranges[0]
    require(0 <= first <= last < len(cage) and last - first == 7,
            "unexpected stock joint cube size")
    return tuple(cage[i] for i in range(first, last + 1))


def load_stock():
    hashes = authenticate()
    mesh, cage, ids = body_mesh()
    morph = source_morph(ids, len(cage))
    rig = json.loads((ASSETS / "rig.game_engine.json").read_bytes())
    groups = json.loads((ASSETS / "vertex_groups.json").read_bytes())
    elbow = cube_points(rig[JOINT]["head"], groups, cage)
    wrist = cube_points(rig[JOINT]["tail"], groups, cage)
    weights = original_weights(ASSETS / "weights.game_engine.json", list(rig))
    moving = {JOINT}
    # Aggregate the original elbow subtree; every other bone is held fixed.
    # This is exact under the bounded one-joint LBS pose, with all positive
    # influences retained before normalization (no top-four truncation).
    for _ in rig:
        expanded = moving | {name for name, bone in rig.items() if bone["parent"] in moving}
        if expanded == moving:
            break
        moving = expanded
    moving = tuple(sorted(moving))
    elbow_weights = []
    for i in ids:
        total = math.fsum(row.get(i, 0.) for row in weights.values())
        require(total > 0., f"unweighted source body point {i}")
        elbow_weights.append(math.fsum(weights[name].get(i, 0.) for name in moving) / total)
    return Stock(mesh, morph, elbow, wrist, tuple(elbow_weights), ids, hashes,
                 moving)
