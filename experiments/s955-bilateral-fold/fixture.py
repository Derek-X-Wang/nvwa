"""Synthetic generator and scoring metadata. Candidate never imports this module."""
import hashlib
import json
import math
import random
from collections import defaultdict

from alignment import Mesh, add, center, dot, length, mul, require, sub
from stock import ASSETS, body_mesh, cube_points
from regional import Frame, Region, local, from_local

SEED = 9552026


def frames():
    _, cage, _ = body_mesh()
    rig = json.loads((ASSETS / 'rig.game_engine.json').read_bytes())
    groups = json.loads((ASSETS / 'vertex_groups.json').read_bytes())
    result = []
    for side, name in [('left', 'upperarm_l'), ('right', 'upperarm_r')]:
        head = center(cube_points(rig[name]['head'], groups, cage))
        tail = center(cube_points(rig[name]['tail'], groups, cage))
        axis = sub(tail, head)
        span = length(axis)
        axis = mul(axis, 1 / span)
        front = sub((0., 0., 1.), mul(axis, axis[2]))
        front = mul(front, 1 / length(front))
        frame = Frame(head, axis, front, span)
        result.append(Region(side, frame, (0.20, 0.85), (0.24, 0.91)))
    return tuple(result)


def declare_masks(mesh, regions):
    masks = {}
    for region in regions:
        coords = [local(p, region.frame) for p in mesh.points]
        for name, intervals in [('region', [(0.20, 0.85)]), ('core', [(0.42, 0.68)]),
                                ('anchor', [(0.20, 0.28), (0.77, 0.85)])]:
            mask = tuple(i for i, (t, u, v) in enumerate(coords)
                         if math.hypot(u, v) < 0.075 and any(a <= t <= b for a, b in intervals))
            require(mask, f'empty mask: {region.name} {name}')
            masks[f'{region.name}_{name}'] = mask
    return masks


def mask_receipt(masks):
    return {name: {'count': len(ids), 'sha256': hashlib.sha256(json.dumps(ids).encode()).hexdigest()}
            for name, ids in masks.items()}


def tent(t, center_t, half_width):
    return max(0., 1. - abs(t - center_t) / half_width)


def deform(point, regions):
    for region in regions:
        t, u, v = local(point, region.frame)
        r = math.hypot(u, v)
        if not 0.10 < t < 1.05 or not 0.008 < r < 0.080:
            continue
        # Broad transition to preserve untouched outer boundaries. The public
        # anchor planes lie inside this support; the sharp fold is interior.
        # Piecewise linear anchor motion, with a smooth-ish extra compression.
        a, b = region.source_planes
        c, d = region.target_planes
        knots = ((0.10, 0.10), (a, c), (b, d), (1.05, 1.05))
        mapped = next(y0 + (t - x0) * (y1 - y0) / (x1 - x0)
                      for (x0, y0), (x1, y1) in zip(knots, knots[1:]) if x0 <= t <= x1)
        radial_gate = min(1., max(0., (0.080 - r) / 0.015))
        radial_gate *= min(1., max(0., (r - 0.008) / 0.012))
        # Narrow, deep circumferential crease with adjacent raised shoulders.
        # This analytic function is withheld from the transfer method.
        displacement = (-0.018 * tent(t, 0.535, 0.080)
                        + 0.009 * tent(t, 0.435, 0.095)
                        + 0.010 * tent(t, 0.655, 0.095)) * radial_gate
        r2 = r + displacement
        require(r2 > 0.001, 'synthetic radial collapse')
        return from_local((t + (mapped - t) * radial_gate, u * r2 / r, v * r2 / r), region.frame)
    return point


def sample(mesh, regions):
    rng = random.Random(SEED)
    new_to_old = list(range(len(mesh.points)))
    rng.shuffle(new_to_old)
    old_to_new = [None] * len(new_to_old)
    for new, old in enumerate(new_to_old):
        old_to_new[old] = new
    triangles = []
    for face in mesh.faces:
        if len(face) == 4:
            a, b, c, d = face
            triangles.extend(((b, c, d), (b, d, a)))
        else:
            triangles.extend((face[0], face[j], face[j+1]) for j in range(1, len(face)-1))
    rng.shuffle(triangles)
    mapped = []
    for triangle in triangles:
        i = rng.randrange(3)
        mapped.append(tuple(old_to_new[j] for j in triangle[i:] + triangle[:i]))
    return Mesh(tuple(deform(mesh.points[i], regions) for i in new_to_old), tuple(mapped)), tuple(old_to_new)


def truth_state(stock, regions, permutation, value):
    points = [None] * len(permutation)
    for i, j in enumerate(permutation):
        points[j] = deform(add(stock.mesh.points[i], mul(stock.morph[i], value)), regions)
    return tuple(points)


def mask_in_target(masks, permutation, triangles):
    incidence = defaultdict(list)
    for i, tri in enumerate(triangles):
        for a, b in zip(tri, tri[1:] + tri[:1]):
            incidence[tuple(sorted((a, b)))].append(i)
    result = {}
    for name, ids in masks.items():
        selected = tuple(permutation[i] for i in ids)
        members = set(selected)
        edges = tuple(tuple(faces) for (a, b), faces in incidence.items()
                      if a in members and b in members and len(faces) == 2)
        require(edges, f'empty edge mask {name}')
        result[name] = (selected, edges)
    return result
