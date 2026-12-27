"""Read-only: helper-skirt under the pinned V15 preset, by the existing sparse targets."""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(sys.argv[1])))
from geometry import ASSETS, PRESET, authenticated, obj, target
from fit import require

before = authenticated()
points, polygons = obj("base.obj", "helper-skirt")
ids = sorted({i for face in polygons for i in face})
_, every = obj("base.obj")
others = {i for face in every for i in face if not 18002 <= face[0] <= 18721}
require(ids == list(range(18002, 18722)) and not others & set(ids), "skirt point range")
require(json.loads((ASSETS / "vertex_groups.json").read_text())["helper-skirt"] == [[18002, 18721]], "named group")
fuller = [list(points[i]) for i in ids]
rows = {}
for name, value in PRESET.items():
    deltas = target(name, len(points))
    rows[name] = sum(i in deltas for i in ids)
    for slot, i in enumerate(ids):
        for k in range(3):
            fuller[slot][k] += value * deltas.get(i, (0, 0, 0))[k]
require(authenticated() == before, "source changed")
print(json.dumps({"default": [points[i] for i in ids], "fuller": fuller, "targetRows": rows,
                  "quads": [[v - 18002 for v in face] for face in polygons]}, allow_nan=False, separators=(",", ":")))
