"""Analytic generator and hidden scoring metadata; never imported by mapping."""
from collections import defaultdict
from dataclasses import dataclass
import hashlib
import json
import random

from alignment import Mesh, require

LENGTH = 0.060
WIDTH = 0.040
AMPLITUDE = 0.0025
SEED = 955027
GAPS = {'close': 0.003, 'wide_control': 0.012}


@dataclass(frozen=True)
class Strip:
    mesh: Mesh
    parameters: tuple
    vertex_sheet: tuple
    triangle_sheet: tuple


def analytic(point):
    x, y, z = point
    shift = AMPLITUDE * max(0., 1. - abs(x - 0.030) / 0.025)
    shift *= max(0., min(1., y / 0.010, (WIDTH - y) / 0.010))
    return x, y, z + shift


def regrid(total, divisions, independent):
    values = [total * i / divisions for i in range(divisions + 1)]
    if independent:
        for i in range(1, divisions):
            values[i] += (0.0008 if i % 2 else -0.0008)
    return values


def strip(gap, target):
    xs = regrid(LENGTH, 11 if target else 12, target)
    ys = regrid(WIDTH, 9 if target else 8, target)
    rows = [(x, 0., 'lower') for x in xs] + [(x, gap, 'upper') for x in reversed(xs)]
    params = tuple((x, y, z) for x, z, _ in rows for y in ys)
    vertex_sheet = tuple(sheet for _, _, sheet in rows for _ in ys)
    points = tuple(analytic(p) for p in params) if target else params
    triangles, tags = [], []
    stride = len(ys)
    for i in range(len(rows)-1):
        tag = rows[i][2] if rows[i][2] == rows[i+1][2] else 'bend'
        for j in range(stride-1):
            a = i*stride+j
            b = (i+1)*stride+j
            c, d = b+1, a+1
            faces = ((a, b, d), (b, c, d)) if target else ((a, b, c), (a, c, d))
            triangles.extend(faces)
            tags.extend((tag, tag))
    if target:
        rng = random.Random(SEED)
        order = list(range(len(points)))
        rng.shuffle(order)
        inverse = {old: new for new, old in enumerate(order)}
        point_order = tuple(points[i] for i in order)
        face_order = list(range(len(triangles)))
        rng.shuffle(face_order)
        mapped = []
        for i in face_order:
            face = tuple(inverse[j] for j in triangles[i])
            offset = rng.randrange(3)
            mapped.append(face[offset:] + face[:offset])
        return Strip(Mesh(point_order, tuple(mapped)), tuple(params[i] for i in order),
                     tuple(vertex_sheet[i] for i in order), tuple(tags[i] for i in face_order))
    return Strip(Mesh(points, tuple(triangles)), params, vertex_sheet, tuple(tags))


def freeze(source):
    masks = {name: [] for name in ('all', 'lower_core', 'upper_core', 'outer', 'bend')}
    for i, ((x, y, _), sheet) in enumerate(zip(source.parameters, source.vertex_sheet)):
        masks['all'].append(i)
        if abs(x-LENGTH) < 1e-10:
            masks['bend'].append(i)
        elif 0.015-1e-10 <= x <= 0.045+1e-10 and 0.010-1e-10 <= y <= 0.030+1e-10:
            masks[sheet+'_core'].append(i)
        else:
            masks['outer'].append(i)
    edges = defaultdict(list)
    for i, tri in enumerate(source.mesh.faces):
        for a, b in zip(tri, tri[1:]+tri[:1]):
            edges[tuple(sorted((a,b)))].append(i)
    frozen = {}
    for name, ids in masks.items():
        members = set(ids)
        pairs = tuple(tuple(faces) for (a,b), faces in sorted(edges.items())
                      if a in members and b in members and len(faces)==2)
        require(ids and pairs, f'empty scoring mask {name}')
        frozen[name] = (tuple(ids), pairs)
    truth = tuple(analytic(p) for p in source.parameters)
    return frozen, truth


def digest(value):
    return hashlib.sha256(json.dumps(value, separators=(',', ':')).encode()).hexdigest()
