"""Geometry-only nearest point and regional-chart correspondence ablations."""
from dataclasses import dataclass
import math

from alignment import add, dot, mul, sub, require
from surface import cross
from transfer import SliderDelta


@dataclass(frozen=True)
class Frame:
    origin: tuple
    axis: tuple
    front: tuple
    span: float

    @property
    def side(self):
        return cross(self.axis, self.front)


@dataclass(frozen=True)
class Region:
    name: str
    frame: Frame
    source_planes: tuple
    target_planes: tuple


def local(point, frame):
    p = sub(point, frame.origin)
    return dot(p, frame.axis) / frame.span, dot(p, frame.front), dot(p, frame.side)


def from_local(coords, frame):
    t, u, v = coords
    return add(frame.origin, add(mul(frame.axis, t * frame.span),
                                 add(mul(frame.front, u), mul(frame.side, v))))


class Nearest:
    """Exact KD-tree nearest vertex; ties use source geometry, not input IDs."""
    def __init__(self, rows):
        require(rows, 'empty nearest index')
        self.root = self.build(rows)

    def build(self, rows):
        if not rows:
            return None
        axis = max(range(3), key=lambda i: max(row[0][i] for row in rows) - min(row[0][i] for row in rows))
        rows = sorted(rows, key=lambda row: (row[0][axis], row[0], row[1]))
        middle = len(rows) // 2
        return rows[middle], axis, self.build(rows[:middle]), self.build(rows[middle+1:])

    def query(self, point):
        best = (math.inf, (), ())

        def visit(node):
            nonlocal best
            if node is None:
                return
            (position, value), axis, left, right = node
            distance = dot(sub(point, position), sub(point, position))
            best = min(best, (distance, position, value))
            offset = point[axis] - position[axis]
            near, far = (left, right) if offset < 0 else (right, left)
            visit(near)
            if offset * offset <= best[0]:
                visit(far)

        visit(self.root)
        return best[2]


CHART_RADIUS = 0.035  # fixed length scale, independent of fold amplitude
METHODS = ('nearest', 'anchor', 'chart', 'chart_anchor', 'chart_anchor_smooth')


def chart(coords, span, shift=0.):
    t, u, v = coords
    return t * span, CHART_RADIUS * (math.atan2(v, u) + shift), 0.


def inside(coords, planes):
    t, u, v = coords
    return planes[0] <= t <= planes[1] and 0.008 < math.hypot(u, v) < 0.075


def align_boundary(coords, region):
    t, u, v = coords
    a, b = region.source_planes
    c, d = region.target_planes
    return a + (t - c) * (b - a) / (d - c), u, v


def blend_weight(coords, planes):
    # Gradually join the global correspondence at the fixed anchor boundaries.
    t, u, v = coords
    a, b = planes
    return min(1., max(0., (t-a)/0.045), max(0., (b-t)/0.045),
               max(0., (0.075-math.hypot(u, v))/0.010))


def smooth_delta(observed, deltas, region_membership):
    neighbors = [set() for _ in observed.points]
    for face in observed.faces:
        for a, b in zip(face, face[1:] + face[:1]):
            neighbors[a].add(b)
            neighbors[b].add(a)
    result = deltas
    for _ in range(2):
        updated = list(result)
        for i, weight in enumerate(region_membership):
            if weight and neighbors[i]:
                # Stable summation independent of target row order.
                other = sorted(result[j] for j in neighbors[i])
                mean = tuple(math.fsum(axis) / len(other) for axis in zip(*other))
                mix = 0.65 * weight
                updated[i] = add(mul(result[i], 1. - mix), mul(mean, mix))
        result = tuple(updated)
    return result


def transfer_all(source_points, source_delta, observed, regions):
    """Inputs contain only source geometry/delta, neutral target and anchor planes.

    No source topology or target point labels, truth surface, or generator
    parameters are needed. Target topology is used solely for smoothing.
    """
    whole = Nearest(list(zip(source_points, source_delta)))
    regional = []
    for region in regions:
        rows = [(p, d, local(p, region.frame)) for p, d in zip(source_points, source_delta)]
        rows = [row for row in rows if inside(row[2], region.source_planes)]
        index3 = Nearest([(p, d) for p, d, _ in rows])
        index_chart = Nearest([(chart(c, region.frame.span, shift), d)
                               for _, d, c in rows for shift in (-2*math.pi, 0., 2*math.pi)])
        regional.append((region, index3, index_chart))
    values = {method: [] for method in METHODS[:-1]}
    membership = []
    for p in observed.points:
        baseline = whole.query(p)
        result = {method: baseline for method in values}
        weight = 0.
        for region, index3, index_chart in regional:
            coords = local(p, region.frame)
            if not inside(coords, region.target_planes):
                continue
            weight = blend_weight(coords, region.target_planes)
            aligned = align_boundary(coords, region)
            alternatives = {
                'anchor': index3.query(from_local(aligned, region.frame)),
                'chart': index_chart.query(chart(coords, region.frame.span)),
                'chart_anchor': index_chart.query(chart(aligned, region.frame.span)),
            }
            for method, delta in alternatives.items():
                result[method] = add(mul(baseline, 1.-weight), mul(delta, weight))
            break
        for method in values:
            values[method].append(result[method])
        membership.append(weight)
    values = {method: tuple(deltas) for method, deltas in values.items()}
    values['chart_anchor_smooth'] = smooth_delta(observed, values['chart_anchor'], membership)
    return {method: SliderDelta(delta) for method, delta in values.items()}


def edited(neutral, slider, value):
    require(0 <= value <= 1, 'slider out of range')
    if value == 0:
        return neutral
    return tuple(add(p, mul(d, value)) for p, d in zip(neutral, slider.delta))
