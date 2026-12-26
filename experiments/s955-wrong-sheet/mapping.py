"""Independent geometric nearest-triangle matcher. No fixture or truth imports."""
from alignment import add, dot, length, mul, require, sub
from surface import cross


def unit(vector):
    magnitude = length(vector)
    require(magnitude > 1e-14, 'degenerate input normal')
    return mul(vector, 1. / magnitude)


def geometric_queries(points, faces):
    """Oriented source vertex normals; topology is used solely for normals."""
    weights = [(0., 0., 0.) for _ in points]
    for a, b, c in faces:
        normal = cross(sub(points[b], points[a]), sub(points[c], points[a]))
        for i in (a, b, c):
            weights[i] = add(weights[i], normal)
    return tuple((p, unit(n)) for p, n in zip(points, weights))


def segment_closest(p, a, b):
    direction = sub(b, a)
    denominator = dot(direction, direction)
    t = max(0., min(1., dot(sub(p, a), direction) / denominator)) if denominator else 0.
    return add(a, mul(direction, t))


def distance_sq(a, b):
    direction = sub(a, b)
    return dot(direction, direction)


def triangle_closest(p, triangle):
    a, b, c = triangle
    ab, ac, ap = sub(b, a), sub(c, a), sub(p, a)
    aa, bb, cc = dot(ab, ab), dot(ab, ac), dot(ac, ac)
    pa, pc = dot(ap, ab), dot(ap, ac)
    determinant = aa * cc - bb * bb
    if determinant > 1e-30:
        u = (pa * cc - pc * bb) / determinant
        v = (pc * aa - pa * bb) / determinant
        if u >= 0. and v >= 0. and u + v <= 1.:
            return add(a, add(mul(ab, u), mul(ac, v)))
    options = (segment_closest(p, a, b), segment_closest(p, b, c), segment_closest(p, c, a))
    return min(options, key=lambda q: (distance_sq(p, q), q))


def match_points(queries, triangles, normal_cue):
    """Return chosen target positions and triangle offsets, without metadata.

    All target triangles are considered. The same exact geometric distance
    and coordinate-based tie-break is used with or without the normal filter.
    The triangle offset is an output witness, never a correspondence input.
    """
    geometry = tuple((triangle, unit(cross(sub(triangle[1], triangle[0]), sub(triangle[2], triangle[0]))))
                     for triangle in triangles)
    result = []
    for p, n in queries:
        best = None
        for i, (triangle, normal) in enumerate(geometry):
            if normal_cue and dot(n, normal) < 0.5:
                continue
            q = triangle_closest(p, triangle)
            # Canonical geometry tie-break; never select by source/target row ID.
            key = (distance_sq(p, q), q, tuple(sorted(triangle)))
            if best is None or key < best[0]:
                best = (key, q, i)
        require(best is not None, 'no geometrically admissible triangle')
        result.append((best[1], best[2]))
    return tuple(result)
