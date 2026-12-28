"""Independent disk readback of the admitted static body GLB subset."""
import hashlib
import json
from pathlib import Path
import struct
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "tools/blender"))
from validate_fixture import accessor, read_glb


def f32(value):
    return struct.unpack("<f", struct.pack("<f", value))[0]


def packed(rows):
    return b"".join(struct.pack("<" + "f" * len(row), *row) for row in rows)


def main():
    path, expected_path, source_path = map(Path, sys.argv[1:])
    expected = json.loads(expected_path.read_text())
    doc, binary = read_glb(path)
    assert doc["scene"] == 0 and doc["scenes"] == [{"nodes": [0]}]
    assert len(doc["nodes"]) == len(doc["meshes"]) == 1
    assert doc["nodes"][0]["mesh"] == 0
    assert packed([doc["nodes"][0]["matrix"]]) == packed([expected["stage_transform"]])
    assert doc["buffers"] == [{"byteLength": len(binary)}]
    assert len(doc["accessors"]) == len(doc["bufferViews"]) == 3
    for view in doc["bufferViews"]:
        assert view["buffer"] == 0 and view["byteOffset"] % 4 == 0
        assert view["byteOffset"] + view["byteLength"] <= len(binary)
    assert not set(doc) & {"materials", "textures", "images", "skins", "animations", "cameras"}
    mesh = doc["meshes"][0]
    assert len(mesh["primitives"]) == 1
    primitive = mesh["primitives"][0]
    assert set(primitive) == {"attributes", "indices", "mode"} and primitive["mode"] == 4
    assert set(primitive["attributes"]) == {"POSITION", "TEXCOORD_0"}
    attrs = primitive["attributes"]
    positions = accessor(doc, binary, attrs["POSITION"])
    uv = accessor(doc, binary, attrs["TEXCOORD_0"])
    indices = [row[0] for row in accessor(doc, binary, primitive["indices"])]
    source_ids = mesh["extras"]["source_ids"]
    slots = mesh["extras"]["render_slots"]
    assert packed(positions) == packed(expected["positions"])
    assert packed(uv) == packed(expected["texcoords"])
    assert indices == expected["indices"]
    assert source_ids == expected["source_ids"] and slots == expected["render_slots"]
    assert len(set(slots)) == len(positions) == len(uv) == len(source_ids)
    assert set(indices) == set(range(len(positions)))
    assert len(indices) == 80268 and set(source_ids) == set(range(13380))
    bounds = doc["accessors"][attrs["POSITION"]]
    assert tuple(map(f32, bounds["min"])) == tuple(map(min, zip(*positions)))
    assert tuple(map(f32, bounds["max"])) == tuple(map(max, zip(*positions)))
    # Parse the admitted original OBJ independently of the runtime loader.
    # Compare every corner in original quad fan order, including UV seams.
    source_uv, corners = [], []
    for line in source_path.read_text().splitlines():
        tokens = line.split()
        if not tokens:
            continue
        if tokens[0] == "vt":
            u, v = map(f32, map(float, tokens[1:3]))
            source_uv.append((u, f32(1.0 - v)))
        elif tokens[0] == "f":
            face = [tuple(int(x) - 1 for x in corner.split("/")[:2]) for corner in tokens[1:]]
            if all(vertex < 13380 for vertex, _ in face):
                assert len(face) == 4
                corners.extend(face[i] for i in (0, 1, 2, 0, 2, 3))
    assert len(corners) == len(indices)
    for index, (vertex, texcoord) in zip(indices, corners):
        assert source_ids[index] == vertex
        assert packed([uv[index]]) == packed([source_uv[texcoord]])
    print(f"{len(positions)} render slots, {len(corners)//3} triangles, exact evaluated positions and original source/UV corners, sha256={hashlib.sha256(path.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
