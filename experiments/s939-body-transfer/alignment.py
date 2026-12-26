"""Same-topology, order-independent surface alignment. No synthetic truth input."""

from collections import Counter, defaultdict, deque
from dataclasses import dataclass
import math


def require(ok, message):
    if not ok:
        raise ValueError(message)


def add(a, b):
    return tuple(x + y for x, y in zip(a, b))


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def mul(a, s):
    return tuple(x * s for x in a)


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def length(a):
    return math.sqrt(dot(a, a))


def center(points):
    return tuple(sum(axis) / len(points) for axis in zip(*points))


def box(points):
    axes = list(zip(*points))
    lo, hi = tuple(map(min, axes)), tuple(map(max, axes))
    return mul(add(lo, hi), 0.5), mul(sub(hi, lo), 0.5)


def yaw(p, angle):
    c, s = math.cos(angle), math.sin(angle)
    x, y, z = p
    return (c * x + s * z, y, -s * x + c * z)


@dataclass(frozen=True)
class Mesh:
    points: tuple
    faces: tuple


@dataclass(frozen=True)
class Similarity:
    scale: float
    angle: float
    translation: tuple

    def __call__(self, point):
        return add(mul(yaw(point, self.angle), self.scale), self.translation)


def estimate_similarity(source, target):
    """Least-squares positive uniform scale, Y-up yaw and translation."""
    require(len(source) == len(target) and len(source) >= 3, "insufficient anchors")
    sc, tc = center(source), center(target)
    pairs = [(sub(p, sc), sub(q, tc)) for p, q in zip(source, target)]
    a = sum(p[0] * q[0] + p[2] * q[2] for p, q in pairs)
    b = sum(p[2] * q[0] - p[0] * q[2] for p, q in pairs)
    c = sum(p[1] * q[1] for p, q in pairs)
    variance = sum(dot(p, p) for p, _ in pairs)
    require(math.hypot(a, b) > 1e-9 and variance > 1e-9,
            "anchor geometry cannot identify yaw/scale")
    angle = math.atan2(b, a)
    scale = (math.hypot(a, b) + c) / variance
    require(math.isfinite(scale) and scale > 0, "invalid estimated scale")
    return Similarity(scale, angle, sub(tc, mul(yaw(sc, angle), scale)))


def oriented_face(face):
    return min(face[i:] + face[:i] for i in range(len(face)))


class Topology:
    def __init__(self, mesh):
        n = len(mesh.points)
        require(n > 0 and all(len(p) == 3 and all(map(math.isfinite, p))
                              for p in mesh.points), "invalid points")
        self.neighbors = [set() for _ in range(n)]
        self.incident = [[] for _ in range(n)]
        self.directed = defaultdict(list)
        for face in mesh.faces:
            require(len(face) >= 3 and len(set(face)) == len(face)
                    and all(0 <= v < n for v in face), "invalid polygon")
            for i, v in enumerate(face):
                w = face[(i + 1) % len(face)]
                self.neighbors[v].add(w)
                self.neighbors[w].add(v)
                self.incident[v].append(face)
                self.directed[v, w].append(face[i:] + face[:i])
        require(all(self.incident), "unused surface points unsupported")
        require(len(set(map(oriented_face, mesh.faces))) == len(mesh.faces),
                "duplicate polygons unsupported")


def colors(left, right):
    """Joint refinement of unlabeled edge neighborhoods and polygon valences."""
    graphs = (left, right)
    keys = [[(len(neighbors), tuple(sorted(map(len, faces))))
             for neighbors, faces in zip(g.neighbors, g.incident)] for g in graphs]
    rounds = 0
    previous_count = -1
    for _ in range(25):
        # Sort features, never indices, so label IDs are independent of row order.
        classes = {key: i for i, key in enumerate(sorted(set(keys[0]) | set(keys[1])))}
        labels = [[classes[key] for key in rows] for rows in keys]
        require(Counter(labels[0]) == Counter(labels[1]), "topology labels disagree")
        rounds += 1
        if len(classes) == previous_count:
            break
        previous_count = len(classes)
        keys = [[(own[i], tuple(sorted(own[j] for j in neighbors)))
                 for i, neighbors in enumerate(g.neighbors)] for own, g in zip(labels, graphs)]
    return labels[0], labels[1], rounds


def groups(labels):
    result = defaultdict(list)
    for i, label in enumerate(labels):
        result[label].append(i)
    return result


def rough_similarity(source, target):
    sc, sr = box(source)
    tc, tr = box(target)
    require(sr[1] > 0 and tr[1] > 0, "invalid Y-up extents")
    scale = tr[1] / sr[1]
    return Similarity(scale, 0.0, sub(tc, mul(sc, scale)))


def match(source, target):
    """Return source-to-observed permutation; identical oriented topology only.

    No row-order hints. Unique topology classes seed a directed-face walk.
    Remaining symmetry is resolved only with confident geometry anchors in the
    declared common Y-up, same-handed, approximately same-facing frame.
    """
    n = len(source.points)
    require(n == len(target.points) and len(source.faces) == len(target.faces),
            "changed topology unsupported (point/polygon counts)")
    left, right = Topology(source), Topology(target)
    lc, rc, rounds = colors(left, right)
    lg, rg = groups(lc), groups(rc)
    forward, reverse = {}, {}
    queue = deque()

    def assign(i, j):
        require(lc[i] == rc[j], "inconsistent topology anchor")
        if i in forward:
            require(forward[i] == j, "conflicting face correspondence")
            return
        require(j not in reverse, "non-injective correspondence")
        forward[i], reverse[j] = j, i
        queue.append(i)

    def compatible(src, dst):
        return len(src) == len(dst) and all(
            lc[i] == rc[j] and forward.get(i, j) == j and reverse.get(j, i) == i
            for i, j in zip(src, dst))

    def propagate():
        while queue:
            i = queue.popleft()
            for face in left.incident[i]:
                for k, a in enumerate(face):
                    b = face[(k + 1) % len(face)]
                    if a not in forward or b not in forward:
                        continue
                    src = face[k:] + face[:k]
                    options = [row for row in right.directed[forward[a], forward[b]]
                               if compatible(src, row)]
                    require(options, "directed surface edge has no matching polygon")
                    if len(options) == 1:
                        for x, y in zip(src, options[0]):
                            assign(x, y)

    singles = [key for key, values in lg.items() if len(values) == 1]
    for key in singles:
        assign(lg[key][0], rg[key][0])
    propagate()
    topology_count = len(forward)
    geometry_anchors = 0
    minimum_margin = None
    while len(forward) < n:
        estimate = rough_similarity(source.points, target.points)
        if len(forward) >= 3:
            try:
                anchors = sorted(forward)
                estimate = estimate_similarity([source.points[i] for i in anchors],
                                               [target.points[forward[i]] for i in anchors])
            except ValueError:
                pass  # Declared facing/height convention is the coarse anchor.
        candidates = []
        for key, members in lg.items():
            src = [i for i in members if i not in forward]
            dst = [j for j in rg[key] if j not in reverse]
            require(len(src) == len(dst), "unbalanced unmatched class")
            if not src:
                continue
            if len(src) == 1:
                assign(src[0], dst[0])
                continue
            # Very large unresolved equivalence classes need explicit landmarks.
            # Try smaller classes first: their directed-face walk may resolve
            # these vertices without building a quadratic distance table.
            if len(src) > 512:
                continue
            predicted = {i: estimate(source.points[i]) for i in src}
            distances = {(i, j): length(sub(predicted[i], target.points[j]))
                         for i in src for j in dst}
            # Mutual nearest; require the second-choice gap in both directions.
            for i in src:
                rank = sorted((distances[i, j], j) for j in dst)
                d, j = rank[0]
                reverse_rank = sorted((distances[k, j], k) for k in src)
                margin = min(rank[1][0] - d, reverse_rank[1][0] - d)
                if reverse_rank[0][1] == i and margin > max(0.001, 0.5 * d):
                    candidates.append((margin, i, j))
        if queue:
            propagate()
            continue
        require(candidates, "unresolved symmetric correspondence; additional landmarks needed")
        candidates.sort(key=lambda row: (row[0], source.points[row[1]], target.points[row[2]]),
                        reverse=True)
        margin, i, j = candidates[0]
        # A tie in anchor confidence alone is harmless if both are individually
        # unique matches, but a geometric tie within a class was rejected above.
        minimum_margin = margin if minimum_margin is None else min(minimum_margin, margin)
        assign(i, j)
        geometry_anchors += 1
        propagate()

    permutation = tuple(forward[i] for i in range(n))
    mapped_faces = Counter(oriented_face(tuple(permutation[i] for i in face))
                           for face in source.faces)
    require(mapped_faces == Counter(map(oriented_face, target.faces)),
            "changed topology or incorrect correspondence (oriented polygons)")
    return permutation, {"refinement_rounds": rounds, "unique_topology_anchors": len(singles),
                         "matched_before_geometry_anchors": topology_count,
                         "geometry_anchors": geometry_anchors,
                         "minimum_geometry_anchor_margin_m": minimum_margin,
                         "matched": n, "verified_oriented_polygons": len(source.faces)}


def basis(p):
    x, y, z = p
    return (1., x, y, z, x*x, x*y, x*z, y*y, y*z, z*z,
            x*x*x, x*x*y, x*x*z, x*y*y, x*y*z, x*z*z,
            y*y*y, y*y*z, y*z*z, z*z*z)


def solve(matrix, values):
    """Small dense linear system, three right-hand sides, partial pivoting."""
    n = len(matrix)
    rows = [list(a) + list(b) for a, b in zip(matrix, values)]
    for col in range(n):
        i = max(range(col, n), key=lambda r: abs(rows[r][col]))
        rows[col], rows[i] = rows[i], rows[col]
        pivot = rows[col][col]
        require(abs(pivot) > 1e-12, "singular deformation fit")
        rows[col] = [v / pivot for v in rows[col]]
        for j in range(n):
            if j != col:
                factor = rows[j][col]
                rows[j] = [v - factor * u for v, u in zip(rows[j], rows[col])]
    return tuple(tuple(row[n:]) for row in rows)


@dataclass(frozen=True)
class Deformation:
    similarity: Similarity
    origin: tuple
    radius: tuple
    coefficients: tuple

    def __call__(self, p):
        b = basis(tuple((x - o) / r for x, o, r in zip(p, self.origin, self.radius)))
        return add(self.similarity(p), tuple(sum(v * c[a] for v, c in zip(b, self.coefficients))
                                             for a in range(3)))


def fit(source, target, permutation):
    """Learn a generic smooth spatial residual; reserve every 7th source point."""
    ordered = [target.points[j] for j in permutation]
    holdout = set(sorted(range(len(source.points)), key=source.points.__getitem__)[::7])
    train = [i for i in range(len(source.points)) if i not in holdout]
    similarity = estimate_similarity([source.points[i] for i in train], [ordered[i] for i in train])
    origin, radius = box(source.points)
    require(min(radius) > 1e-6, "degenerate source extents")
    size = len(basis((0., 0., 0.)))
    gram = [[0.] * size for _ in range(size)]
    values = [[0.] * 3 for _ in range(size)]
    for i in train:
        p = source.points[i]
        b = basis(tuple((x - o) / r for x, o, r in zip(p, origin, radius)))
        residual = sub(ordered[i], similarity(p))
        for j, bj in enumerate(b):
            for k in range(j + 1):
                gram[j][k] += bj * b[k]
            for a in range(3):
                values[j][a] += bj * residual[a]
    for j in range(size):
        for k in range(j):
            gram[k][j] = gram[j][k]
        gram[j][j] += len(train) * 1e-8
    coefficient = solve(gram, values)
    return Deformation(similarity, origin, radius, coefficient), holdout
