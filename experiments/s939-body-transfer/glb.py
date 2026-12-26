"""Write the candidate for the existing named-GLB path; no reader or importer."""

import json
import math
import struct

from alignment import add, sub, mul, length, require
from stock import JOINT, MANIFEST_SHA, SLIDER, TARGET
from transfer import POSE_DEGREES


class Buffer:
    """glTF binary accessor layout from the s928 synthetic fixture pattern."""

    def __init__(self):
        self.data = bytearray()
        self.views = []
        self.accessors = []

    def accessor(self, rows, fmt, component, kind, bounds=False, target=None):
        self.data.extend(b"\0" * (-len(self.data) % 4))
        payload = b"".join(struct.pack("<" + fmt, *row) for row in rows)
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": len(payload)}
        if target is not None:
            view["target"] = target
        result = {"bufferView": len(self.views), "componentType": component,
                  "count": len(rows), "type": kind}
        if bounds:
            # Accessor bounds must describe the stored float32 values.
            stored = list(struct.iter_unpack("<" + fmt, payload))
            result["min"] = list(map(min, zip(*stored)))
            result["max"] = list(map(max, zip(*stored)))
        self.views.append(view)
        self.accessors.append(result)
        self.data.extend(payload)
        return len(self.accessors) - 1


def cross(a, b):
    return (a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0])


def normals(points, triangles):
    result = [(0., 0., 0.)] * len(points)
    for a, b, c in triangles:
        n = cross(sub(points[b], points[a]), sub(points[c], points[a]))
        for i in (a, b, c):
            result[i] = add(result[i], n)
    require(all(length(n) > 1e-14 for n in result), "degenerate export vertex normal")
    return [mul(n, 1. / length(n)) for n in result]


def write_candidate(path, candidate):
    """Serialize the accepted reindexed surface in its observed point order.

    Called only for a separately approved local viewing lane after the numeric gate. All
    original source topology and data remain read-only. Polygon fan triangles
    are used solely for this bounded GLB derivative.
    """
    points = candidate.mesh.points
    require(len(points) <= 65535, "u16 index fixture limit")
    triangles = [(face[0], face[i], face[i + 1]) for face in candidate.mesh.faces
                 for i in range(1, len(face) - 1)]
    rest_normals = normals(points, triangles)
    endpoint = [add(p, d) for p, d in zip(points, candidate.slider.delta)]
    delta_normals = [sub(a, b) for a, b in zip(normals(endpoint, triangles), rest_normals)]
    buffer = Buffer()
    position = buffer.accessor(points, "3f", 5126, "VEC3", True, 34962)
    normal = buffer.accessor(rest_normals, "3f", 5126, "VEC3", target=34962)
    joint = buffer.accessor([(0, 1, 0, 0)] * len(points), "4H", 5123, "VEC4", target=34962)
    weight = buffer.accessor([(1. - w, w, 0., 0.) for w in candidate.weights],
                             "4f", 5126, "VEC4", target=34962)
    index = buffer.accessor([(i,) for triangle in triangles for i in triangle],
                            "H", 5123, "SCALAR", target=34963)
    morph = buffer.accessor(candidate.slider.delta, "3f", 5126, "VEC3", True, 34962)
    morph_normal = buffer.accessor(delta_normals, "3f", 5126, "VEC3", target=34962)
    identity = (1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.)
    inverse_bind = (*identity[:12], *mul(candidate.elbow, -1.), 1.)
    binds = buffer.accessor([identity, inverse_bind], "16f", 5126, "MAT4")
    time = buffer.accessor([(0.,), (1.,)], "f", 5126, "SCALAR", True)
    half = math.radians(POSE_DEGREES) / 2.
    pose = buffer.accessor([(0., 0., math.sin(half), math.cos(half))] * 2,
                           "4f", 5126, "VEC4")
    buffer.data.extend(b"\0" * (-len(buffer.data) % 4))
    document = {
        "asset": {"version": "2.0", "generator": "Nvwa s939 alignment experiment",
                  "copyright": "CC0-1.0 MakeHuman/MPFB graphical stock and synthetic derivative",
                  "extras": {"sourceManifestSha256": MANIFEST_SHA, "sourceMorph": TARGET,
                             "scope": "same topology synthetic experiment; two aggregate skin joints"}},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [
            {"name": "S939 Synthetic Surface", "children": [1, 2]},
            {"name": "S939 Body", "mesh": 0, "skin": 0},
            {"name": "Fixed", "children": [3]},
            {"name": JOINT, "translation": candidate.elbow, "children": [4]},
            {"name": "S939 Wrist Witness", "translation": sub(candidate.wrist, candidate.elbow)},
        ],
        "skins": [{"name": "S939 One-Joint Diagnostic Skin", "skeleton": 2,
                   "joints": [2, 3], "inverseBindMatrices": binds}],
        "meshes": [{"name": "S939 Body", "weights": [0.], "extras": {"targetNames": [SLIDER]},
                    "primitives": [{"attributes": {"POSITION": position, "NORMAL": normal,
                                                    "JOINTS_0": joint, "WEIGHTS_0": weight},
                                    "indices": index, "material": 0,
                                    "targets": [{"POSITION": morph, "NORMAL": morph_normal}]}]}],
        "materials": [{"name": "Neutral", "pbrMetallicRoughness": {
            "baseColorFactor": [0.3, 0.36, 0.42, 1.], "metallicFactor": 0., "roughnessFactor": 0.9}}],
        "animations": [{"name": "S939 Elbow Flex",
                        "samplers": [{"input": time, "output": pose, "interpolation": "LINEAR"}],
                        "channels": [{"sampler": 0, "target": {"node": 3, "path": "rotation"}}]}],
        "accessors": buffer.accessors, "bufferViews": buffer.views,
        "buffers": [{"byteLength": len(buffer.data)}],
    }
    payload = json.dumps(document, separators=(",", ":"), allow_nan=False).encode()
    payload += b" " * (-len(payload) % 4)
    data = (struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(payload) + 8 + len(buffer.data))
            + struct.pack("<I4s", len(payload), b"JSON") + payload
            + struct.pack("<I4s", len(buffer.data), b"BIN\0") + bytes(buffer.data))
    with path.open("xb") as handle:
        handle.write(data)
