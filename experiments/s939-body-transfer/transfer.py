"""Candidate uses observed geometry, source morph/rig, and fitted correspondence."""

from dataclasses import dataclass
import math

from alignment import Mesh, Deformation, add, sub, mul, center, match, fit, require
from stock import matrix_point

# Public diagnostic pose control. Target frame is Y-up, same handedness, metres.
POSE_DEGREES = 38.0


@dataclass(frozen=True)
class PersonalNeutral:
    """Identity at slider zero, in observed point order and target model space."""
    aligned_stock: tuple
    offsets: tuple
    observed_rest: tuple
    fitted_rest: tuple


@dataclass(frozen=True)
class SliderDelta:
    """Independent additive endpoint displacement, with no neutral offset."""
    delta: tuple


@dataclass(frozen=True)
class Candidate:
    mesh: Mesh
    mapping: tuple
    match_receipt: dict
    deformation: Deformation
    holdout: frozenset
    identity: PersonalNeutral
    slider: SliderDelta
    weights: tuple
    elbow: tuple
    wrist: tuple


def transfer(stock, observed):
    permutation, receipt = match(stock.mesh, observed)
    deformation, holdout = fit(stock.mesh, observed, permutation)
    n = len(observed.points)
    fitted = [None] * n
    aligned = [None] * n
    deltas = [None] * n
    weights = [None] * n
    for i, j in enumerate(permutation):
        p = stock.mesh.points[i]
        aligned[j] = deformation.similarity(p)
        fitted[j] = deformation(p)
        # The neutral fit residual must never be baked into the slider.
        deltas[j] = sub(deformation(add(p, stock.morph[i])), fitted[j])
        weights[j] = stock.elbow_weights[i]
    require(all(v is not None for v in fitted + aligned + deltas + weights), "incomplete transfer")
    identity = PersonalNeutral(tuple(aligned), tuple(sub(q, p) for p, q in zip(aligned, observed.points)),
                               observed.points, tuple(fitted))
    elbow = center([deformation(p) for p in stock.elbow_helpers])
    wrist = center([deformation(p) for p in stock.wrist_helpers])
    return Candidate(observed, permutation, receipt, deformation, frozenset(holdout),
                     identity, SliderDelta(tuple(deltas)), tuple(weights), elbow, wrist)


def elbow_matrix(pivot):
    """Column-major model-space skin matrix T(pivot) Rz T(-pivot)."""
    theta = math.radians(POSE_DEGREES)
    c, s = math.cos(theta), math.sin(theta)
    x, y, _ = pivot
    return (c, s, 0., 0., -s, c, 0., 0., 0., 0., 1., 0.,
            x - c*x + s*y, y - s*x - c*y, 0., 1.)


def edited(candidate, value):
    require(0. <= value <= 1., "experimental positive slider outside [0,1]")
    return tuple(add(p, mul(d, value)) for p, d in zip(candidate.identity.observed_rest, candidate.slider.delta))


def posed(candidate, value):
    matrix = elbow_matrix(candidate.elbow)
    return tuple(add(mul(p, 1. - w), mul(matrix_point(matrix, p), w))
                 for p, w in zip(edited(candidate, value), candidate.weights))
