"""Scoring-only endpoint self-intersection witness for the isolated hosted lane.

Use the original source polygon fans, including on independently reindexed
observed geometry, as in the prior surface scorer. A proper intersection is
a positive-length overlap of two noncoplanar triangle interiors: both planes
must strictly cut the opposite triangle. Exclude any shared vertex index,
coplanar/near-parallel planes, point contact, and boundary-only contact.
Distances are in metres; plane and segment tolerances are 1e-9 m.
No meshes, pairs, aggregate nonzero counts or data files are emitted.
"""

from alignment import dot, length, mul, require, sub
from surface import TriangleSurface, cross
from stock import authenticate, load_stock
from transfer import edited, posed, transfer

EPS = 1e-9
PARALLEL = 1e-12


def plane_cut(triangle, origin, normal, axis):
    distances = [dot(sub(p, origin), normal) for p in triangle]
    if min(distances) >= -EPS or max(distances) <= EPS:
        return None
    projections = []
    for i, p in enumerate(triangle):
        j = (i + 1) % 3
        a, b = distances[i], distances[j]
        if abs(a) <= EPS:
            projections.append(dot(p, axis))
        if (a < -EPS and b > EPS) or (a > EPS and b < -EPS):
            q = triangle[j]
            t = a / (a - b)
            projections.append(dot(p, axis) + t * dot(sub(q, p), axis))
    require(len(projections) >= 2, "invalid plane cut")
    return min(projections), max(projections)


def proper(a, b, na, nb):
    direction = cross(na, nb)
    size = length(direction)
    if size <= PARALLEL:
        return False
    axis = mul(direction, 1. / size)
    first = plane_cut(a, b[0], nb, axis)
    if first is None:
        return False
    second = plane_cut(b, a[0], na, axis)
    return second is not None and min(first[1], second[1]) - max(first[0], second[0]) > EPS


def overlap(lo, hi, other_lo, other_hi):
    return all(a <= d + EPS and c <= b + EPS
               for a, b, c, d in zip(lo, hi, other_lo, other_hi))


def pairs(points, triangles):
    """Return unique unordered triangle-index pairs internal to one surface."""
    surface = TriangleSurface(points, triangles)
    vertex_sets = [frozenset(t) for t in triangles]
    require(len(set(vertex_sets)) == len(triangles), "duplicate triangles")
    normals = []
    for a, b, c in surface.triangles:
        normal = cross(sub(b, a), sub(c, a))
        size = length(normal)
        require(size > 1e-14, "degenerate triangle; intersection result unavailable")
        normals.append(mul(normal, 1. / size))
    result = set()
    for i, (lo, hi) in enumerate(surface.bounds):
        pending = [surface.root]
        while pending:
            left_lo, left_hi, indices, left, right = pending.pop()
            if not overlap(lo, hi, left_lo, left_hi):
                continue
            if indices is None:
                pending.extend((left, right))
                continue
            for j in indices:
                if j <= i or not vertex_sets[i].isdisjoint(vertex_sets[j]):
                    continue
                if not overlap(lo, hi, *surface.bounds[j]):
                    continue
                if proper(surface.triangles[i], surface.triangles[j], normals[i], normals[j]):
                    require((i, j) not in result, "duplicate intersection enumeration")
                    result.add((i, j))
    return result


def controls():
    a = ((-1., -1., 0.), (1., -1., 0.), (0., 1., 0.))
    crossing = ((0., -0.5, -1.), (0., -0.5, 1.), (0., 0.5, 0.))
    separated = tuple((x, y, z + 2.) for x, y, z in crossing)
    coplanar = ((-0.2, -0.2, 0.), (0.2, -0.2, 0.), (0., 0.2, 0.))
    touching = ((0., 0., 0.), (0., -0.5, 1.), (0., 0.5, 1.))
    triangles = ((0, 1, 2), (3, 4, 5))
    require(pairs(a + crossing, triangles) == {(0, 1)}, "crossing control failed")
    for other in (separated, coplanar, touching):
        require(not pairs(a + other, triangles), "non-proper control failed")
    # A geometrically crossing pair with a shared vertex is excluded.
    require(not pairs(a + crossing[:2], ((0, 1, 2), (2, 3, 4))),
            "shared-vertex exclusion failed")
    # Distinct crossing triangles each intersect a; the two vertical planes
    # are parallel so exactly these two unordered pairs must be returned.
    shifted = tuple((x + 0.2, y, z) for x, y, z in crossing)
    require(pairs(a + crossing + shifted, (*triangles, (6, 7, 8))) == {(0, 1), (0, 2)},
            "multiple-pair deduplication control failed")
    print("CONTROLS: proper crossing, separated, coplanar, touch, shared vertex, multi-pair dedup PASS", flush=True)


def publish_class(label, result):
    count = len(result)
    if count == 0:
        assert count == 0
        print(label + ": ZERO", flush=True)
    else:
        assert count > 0
        print(label + ": NONZERO", flush=True)


def measure(synthesize):
    controls()
    stock = load_stock()
    triangles = tuple((face[0], face[i], face[i + 1])
                      for face in stock.mesh.faces for i in range(1, len(face) - 1))
    publish_class("neutral source", pairs(stock.mesh.points, triangles))
    reference = {}
    for reindexed in (False, True):
        observed, truth_permutation = synthesize(stock, reindexed)
        candidate = transfer(stock, observed)
        # Truth is used exclusively AFTER transfer, to give each measured
        # triangle its stable source-face fan index across both input orders.
        require(candidate.mapping == truth_permutation, "correspondence check failed")
        mapped = tuple(tuple(truth_permutation[i] for i in t) for t in triangles)
        stages = {
            "neutral target": observed.points,
            "candidate neutral": edited(candidate, 0.),
            "candidate slider end": edited(candidate, 1.),
            "candidate pose end": posed(candidate, 1.),
        }
        lane = "reindexed" if reindexed else "ordered"
        for label, points in stages.items():
            result = pairs(points, mapped)
            if reindexed:
                require(result == reference[label], "reindexed pair identity mismatch")
            else:
                reference[label] = result
            publish_class(lane + " " + label, result)
        require(reference["neutral target"] == reference["candidate neutral"],
                "neutral surface intersection mismatch")
    require(authenticate() == stock.hashes, "source identity changed")
    print("REINDEXED: identical unique source-fan pair identities; authenticated stock PASS", flush=True)
