"""Source-declared fold regions and scoring-only surface/normal measurements."""

from collections import defaultdict
from dataclasses import dataclass
import hashlib
import json
import math
import statistics

from alignment import add, sub, mul, dot, length, center, require


FOLD_RADIUS_M = 0.105
FOLD_AXIAL_HALF_M = 0.075
FOLD_SIDE_MIN_M = 0.003
GROUPS = ("fold_inside", "fold_outside")


@dataclass(frozen=True)
class FoldMask:
    points: dict
    edge_faces: dict
    receipt: dict


def declare_fold_mask(stock):
    """Call before synthesizing target geometry, matching or scoring any edit.

    Source elbow proximity and positive Z bend direction are explicit proxies
    for the fold regions. They do not depend on measured folds or candidate error.
    """
    elbow = center(stock.elbow_helpers)
    forearm = sub(center(stock.wrist_helpers), elbow)
    axis = mul(forearm, 1. / length(forearm))
    bend = (-axis[1], axis[0], 0.)
    require(length(bend) > 1e-6, "source forearm cannot define the Z-bend side")
    bend = mul(bend, 1. / length(bend))
    groups = {name: [] for name in GROUPS}
    for i, p in enumerate(stock.mesh.points):
        rel = sub(p, elbow)
        if length(rel) > FOLD_RADIUS_M or abs(dot(rel, axis)) > FOLD_AXIAL_HALF_M:
            continue
        side = dot(rel, bend)
        if side > FOLD_SIDE_MIN_M:
            groups["fold_inside"].append(i)
        elif side < -FOLD_SIDE_MIN_M:
            groups["fold_outside"].append(i)
    incident = defaultdict(list)
    for i, face in enumerate(stock.mesh.faces):
        for a, b in zip(face, face[1:] + face[:1]):
            incident[tuple(sorted((a, b)))].append(i)
    selected = {}
    receipt = {"defined_before_target_generation": True,
               "radius_m": FOLD_RADIUS_M, "axial_half_extent_m": FOLD_AXIAL_HALF_M,
               "side_min_m": FOLD_SIDE_MIN_M, "source_forearm_axis": axis,
               "source_positive_z_bend_side": bend, "groups": {}}
    for name, indices in groups.items():
        members = set(indices)
        edges = [(edge, tuple(faces)) for edge, faces in sorted(incident.items())
                 if edge[0] in members and edge[1] in members]
        selected[name] = tuple(faces for _, faces in edges if len(faces) == 2)
        canonical = [[stock.source_ids[i] for i in indices],
                     [[stock.source_ids[a], stock.source_ids[b]] for (a, b), f in edges if len(f) == 2]]
        receipt["groups"][name] = {
            "source_point_count": len(indices), "interior_adjacent_edge_count": len(selected[name]),
            "non_two_face_edges_excluded": sum(len(f) != 2 for _, f in edges),
            "mixed_weight_points": sum(0.01 < stock.elbow_weights[i] < 0.99 for i in indices),
            "mask_sha256": hashlib.sha256(json.dumps(canonical, separators=(",", ":")).encode()).hexdigest(),
            "missing_surface_group": not indices, "missing_normal_group": not selected[name],
        }
    return FoldMask({name: tuple(indices) for name, indices in groups.items()}, selected, receipt)


def segment_distance_sq(p, a, b):
    ab = sub(b, a)
    denom = dot(ab, ab)
    t = min(1., max(0., dot(sub(p, a), ab) / denom)) if denom > 0. else 0.
    residual = sub(p, add(a, mul(ab, t)))
    return dot(residual, residual)


def triangle_distance_sq(p, triangle):
    a, b, c = triangle
    ab, ac, ap = sub(b, a), sub(c, a), sub(p, a)
    aa, bb, cc = dot(ab, ab), dot(ab, ac), dot(ac, ac)
    pa, pc = dot(ap, ab), dot(ap, ac)
    determinant = aa * cc - bb * bb
    if determinant > 1e-30:
        u = (pa * cc - pc * bb) / determinant
        v = (pc * aa - pa * bb) / determinant
        if u >= 0. and v >= 0. and u + v <= 1.:
            residual = sub(ap, add(mul(ab, u), mul(ac, v)))
            return dot(residual, residual)
    return min(segment_distance_sq(p, a, b), segment_distance_sq(p, b, c),
               segment_distance_sq(p, c, a))


def aabb_distance_sq(p, lo, hi):
    return sum((a - x if x < a else x - b if x > b else 0.) ** 2 for x, a, b in zip(p, lo, hi))


class TriangleSurface:
    """Exact nearest-triangle query with median-split bounding-box pruning."""

    def __init__(self, points, faces):
        self.triangles = [tuple(points[i] for i in (face[0], face[j], face[j + 1]))
                          for face in faces for j in range(1, len(face) - 1)]
        require(self.triangles, "surface has no triangles")
        self.bounds = [(tuple(map(min, zip(*t))), tuple(map(max, zip(*t)))) for t in self.triangles]
        self.centers = [center(t) for t in self.triangles]
        self.root = self.build(list(range(len(self.triangles))))

    def build(self, indices):
        lo = tuple(min(self.bounds[i][0][a] for i in indices) for a in range(3))
        hi = tuple(max(self.bounds[i][1][a] for i in indices) for a in range(3))
        if len(indices) <= 8:
            return (lo, hi, indices, None, None)
        axis = max(range(3), key=lambda a: hi[a] - lo[a])
        indices.sort(key=lambda i: self.centers[i][axis])
        middle = len(indices) // 2
        return (lo, hi, None, self.build(indices[:middle]), self.build(indices[middle:]))

    def distance(self, p):
        best = math.inf
        pending = [self.root]
        while pending:
            lo, hi, indices, left, right = pending.pop()
            if aabb_distance_sq(p, lo, hi) >= best:
                continue
            if indices is not None:
                for i in indices:
                    best = min(best, triangle_distance_sq(p, self.triangles[i]))
            else:
                near, far = sorted((left, right), key=lambda n: aabb_distance_sq(p, n[0], n[1]))
                pending.extend((far, near))
        require(math.isfinite(best), "nearest triangle search failed")
        return math.sqrt(best)


def distribution(values):
    if not values:
        return {"count": 0, "status": "MISSING", "median": None, "p95": None, "max": None}
    require(all(map(math.isfinite, values)), "nonfinite surface statistic")
    ordered = sorted(values)
    return {"count": len(ordered), "status": "MEASURED", "median": statistics.median(ordered),
            "p95": ordered[math.ceil(0.95 * len(ordered)) - 1], "max": ordered[-1]}


def cross(a, b):
    return (a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0])


def face_normal(points, face):
    normal = (0., 0., 0.)
    a = points[face[0]]
    for i in range(1, len(face) - 1):
        normal = add(normal, cross(sub(points[face[i]], a), sub(points[face[i + 1]], a)))
    magnitude = length(normal)
    return mul(normal, 1. / magnitude) if magnitude > 1e-14 else None


def adjacent_angles(points, faces, pairs):
    normals = {i: face_normal(points, faces[i]) for i in {i for pair in pairs for i in pair}}
    result = []
    for a, b in pairs:
        na, nb = normals[a], normals[b]
        result.append(None if na is None or nb is None else
                      math.degrees(math.acos(max(-1., min(1., dot(na, nb))))))
    return result


def quality(faces, mask, actual, expected, neutral):
    """Arrays are placed in canonical source order by the scorer, exclusively.

    Full triangulated surfaces are searched in both directions, with query
    points limited to the predeclared region. A nearby opposite fold can be the
    nearest triangle; retain pointwise error as the separate identity measure.
    """
    a_surface, b_surface = TriangleSurface(actual, faces), TriangleSurface(expected, faces)
    result = {}
    for name in GROUPS:
        ids, pairs = mask.points[name], mask.edge_faces[name]
        a_to_b = [1000. * b_surface.distance(actual[i]) for i in ids]
        b_to_a = [1000. * a_surface.distance(expected[i]) for i in ids]
        base_angles = adjacent_angles(neutral, faces, pairs)
        actual_angles = adjacent_angles(actual, faces, pairs)
        expected_angles = adjacent_angles(expected, faces, pairs)
        triples = [(base, a, b) for base, a, b in zip(base_angles, actual_angles, expected_angles)
                   if base is not None and a is not None and b is not None]
        result[name] = {
            "nearest_triangle_mm": {"candidate_to_truth": distribution(a_to_b),
                                    "truth_to_candidate": distribution(b_to_a),
                                    "pooled": distribution(a_to_b + b_to_a)},
            "adjacent_normal_angle_degrees": {"neutral": distribution([base for base, _, _ in triples]),
                                              "candidate": distribution([a for _, a, _ in triples]),
                                              "truth": distribution([b for _, _, b in triples]),
                                              "candidate_minus_neutral_signed": distribution([a - base for base, a, _ in triples]),
                                              "candidate_minus_neutral_absolute": distribution([abs(a - base) for base, a, _ in triples]),
                                              "truth_minus_neutral_signed": distribution([b - base for base, _, b in triples]),
                                              "truth_minus_neutral_absolute": distribution([abs(b - base) for base, _, b in triples]),
                                              "candidate_minus_truth_absolute": distribution([abs(a - b) for _, a, b in triples]),
                                              "degenerate_edge_pairs_excluded": len(pairs) - len(triples)},
        }
    return result
