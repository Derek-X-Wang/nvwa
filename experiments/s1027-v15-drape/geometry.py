"""In-memory public V15 rest cage, fixed-pose morphs and existing sportsuit fit."""

import hashlib
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "assets/characters/mpfb-b1-v15"
sys.path.insert(0, str(ROOT / "experiments/63-b1-accessory-fit"))
from fit import fit_rest, parse_mapping, require

MANIFEST = "ea05307c27d2e94a208f05cdd92b9eefa905360dbab2453b6a043ac78221e401"
PRESET = {
    "measure-waist-circ-incr": 0.3,
    "measure-bust-circ-incr": 0.2,
    "hip-scale-depth-incr": 0.2,
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def authenticated():
    raw = (ASSETS / "manifest.json").read_bytes()
    require(sha(raw) == MANIFEST, "V15 manifest identity")
    manifest = json.loads(raw)
    require(manifest["asset_id"] == "mpfb-hm08-game-engine-female-sportsuit01-v15", "V15 identity")
    hashes = {}
    for row in manifest["files"]:
        name = row["path"]
        path = Path(name)
        require(not path.is_absolute() and ".." not in path.parts, "manifest path")
        file = ASSETS / path
        require(file.is_file() and not file.is_symlink(), "manifest file")
        data = file.read_bytes()
        require(row["license"] == "CC0-1.0" and len(data) == row["bytes"] and sha(data) == row["sha256"], name)
        hashes[name] = row["sha256"]
    return hashes


def obj(name, group=None):
    points, polygons = [], []
    current = None
    for line in (ASSETS / name).read_text().splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == "v":
            point = tuple(map(float, fields[1:]))
            require(len(point) == 3 and all(map(math.isfinite, point)), "OBJ point")
            points.append(point)
        elif fields[0] == "g":
            current = fields[1]
        elif fields[0] == "f" and (group is None or current == group):
            face = tuple(int(v.split("/")[0]) - 1 for v in fields[1:])
            require(len(set(face)) == len(face) >= 3, "OBJ face")
            polygons.append(face)
    require(all(0 <= v < len(points) for face in polygons for v in face), "OBJ index")
    return points, polygons


def triangles(polygons):
    return [(face[0], face[j], face[j + 1]) for face in polygons for j in range(1, len(face) - 1)]


def target(name, count):
    rows = {}
    for line in (ASSETS / "targets" / f"{name}.target").read_text().splitlines():
        fields = line.split()
        if not fields or fields[0].startswith("#"):
            continue
        index = int(fields[0])
        delta = tuple(float(v) * 0.1 for v in fields[1:])
        require(index not in rows and 0 <= index < count and len(delta) == 3 and all(map(math.isfinite, delta)), "sparse target row")
        rows[index] = delta
    require(rows, "empty target")
    return rows


def body_geometry():
    before = authenticated()
    cage, polygons = obj("base.obj", "body")
    ids = sorted({i for face in polygons for i in face})
    require(len(cage) == 19158 and len(ids) == 13380 and len(polygons) == 13378, "V15 body order/count")
    require(sha(json.dumps(ids, separators=(",", ":")).encode()) == "f1f405f8f2141c96d1cfe264bacff2135cfb61cdcd71940ec593adfcf9c60b43", "V15 point order")
    require(sha(json.dumps(polygons, separators=(",", ":")).encode()) == "4ebc50c6e074a3ea4a699fd927468213f2769c2c550f0672999256e082554a31", "V15 polygon order")
    index = {s: i for i, s in enumerate(ids)}
    body = [cage[i] for i in ids]
    fuller = [list(p) for p in cage]
    stations = {}
    for name, value in PRESET.items():
        rows = target(name, len(cage))
        lengths = [(i, math.hypot(*rows[i])) for i in ids if i in rows]
        stations[name] = sum(cage[i][1] * w for i, w in lengths) / sum(w for _, w in lengths)
        for i, d in rows.items():
            for k in range(3):
                fuller[i][k] += value * d[k]
    return {"manifest": MANIFEST, "count": len(before), "preset": PRESET,
            "stations": stations, "body": body, "fuller": [fuller[i] for i in ids],
            "bodyFaces": triangles([tuple(index[i] for i in face) for face in polygons])}, cage, before


def main():
    data, cage, before = body_geometry()
    if sys.argv[1:] == ["--body-only"]:
        require(authenticated() == before, "source changed")
        print(json.dumps(data, allow_nan=False, separators=(",", ":")))
        return
    require(not sys.argv[1:], "unexpected argument")
    garment_obj, garment_polygons = obj("garment/female_sportsuit01.obj")
    require(len(garment_obj) == 1797 and len(garment_polygons) == 1718, "sportsuit topology")
    mapping = parse_mapping(ASSETS / "garment/female_sportsuit01.mhclo", 1.0, 1797, observe_existing_mask=True)
    require(mapping["obj_file"] == "female_sportsuit01.obj", "sportsuit mapping identity")
    garment, scales = fit_rest(mapping, dict(enumerate(cage)))
    require(authenticated() == before, "source changed")
    data.update(garment=garment, garmentFaces=triangles(garment_polygons), garmentScales=scales)
    print(json.dumps(data, allow_nan=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
