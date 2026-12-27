"""Read-only extras from the pinned V15 source: mask, skin weights, helper surfaces."""

import json
from pathlib import Path
import sys

PRIOR = Path(sys.argv[1])
sys.path.insert(0, str(PRIOR))
from geometry import ASSETS, authenticated, obj, triangles
from fit import parse_mapping, require

before = authenticated()
mapping = parse_mapping(ASSETS / "garment/female_sportsuit01.mhclo", 1.0, 1797, observe_existing_mask=True)
mask = set()
for line in mapping["existing_delete_mask_lines_record_only"]:
    tokens = line.split()
    at = 0
    while at < len(tokens):
        first = last = int(tokens[at])
        if at + 1 < len(tokens) and tokens[at + 1] == "-":
            last = int(tokens[at + 2])
            at += 2
        require(first <= last, "mask range")
        mask.update(range(first, last + 1))
        at += 1
weights = [[] for _ in range(13380)]
for name, rows in json.loads((ASSETS / "weights.game_engine.json").read_text())["weights"].items():
    for index, weight in rows:
        if index < 13380 and weight > 0:
            weights[index].append([name, weight])
require(all(weights), "body weight coverage")
helpers = {}
for name in ("helper-tights", "helper-skirt"):
    points, polygons = obj("base.obj", name)
    ids = sorted({i for face in polygons for i in face})
    index = {s: i for i, s in enumerate(ids)}
    helpers[name] = {"points": [points[i] for i in ids], "faces": triangles([tuple(index[i] for i in f) for f in polygons]), "ids": ids}
tights = set(helpers["helper-tights"]["ids"])
rows = mapping["rows"]
summary = {"rows": len(rows), "rowsOnlyOnTights": sum(all(i in tights for i in r["helpers"]) for r in rows),
           "rowsUsingBodySkin": sum(any(i < 13380 for i in r["helpers"]) for r in rows)}
for value in helpers.values():
    del value["ids"]
require(authenticated() == before, "source changed")
print(json.dumps({"mask": sorted(mask), "weights": weights, "helpers": helpers, "mapping": summary}, allow_nan=False, separators=(",", ":")))
