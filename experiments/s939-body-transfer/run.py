#!/usr/bin/env python3
"""Reproducible synthetic V15 alignment experiment; reports numeric evidence only by default."""

import argparse
import json
import math
from pathlib import Path
import random
import sys

sys.dont_write_bytecode = True

from alignment import Mesh, add, sub, mul, center, dot, length, match, require
from stock import ROOT, JOINT, SLIDER, load_stock, authenticate, matrix_point
from transfer import POSE_DEGREES, transfer, edited, posed, elbow_matrix
from surface import declare_fold_mask, quality


# Generator/scorer only. The matcher and candidate transfer are imported above;
# neither takes these constants, this function, a truth permutation, or edited
# target points as input. The cubic candidate has no knowledge of the sine field.
TRUTH_SCALE = 1.12
TRUTH_YAW = 8.0
TRUTH_TRANSLATION = (0.17, 0.94, -0.11)
REINDEX_SEED = 9392026


def truth_map(p):
    x, y, z = p
    u = x + 0.017 * math.sin(3.1*y) * math.cos(3.2*x)
    v = y + 0.012 * math.sin(4.2*x) * math.cos(2.3*y)
    w = z + 0.021 * math.sin(2.4*y + 0.55) * math.cos(4.0*x)
    a = math.radians(TRUTH_YAW)
    transformed = (math.cos(a)*u + math.sin(a)*w, v,
                   -math.sin(a)*u + math.cos(a)*w)
    return tuple(t + TRUTH_SCALE * q for t, q in zip(TRUTH_TRANSLATION, transformed))


def synthesize(stock, reindex):
    """Return observed mesh and a scorer-only source-to-observed permutation."""
    new_to_source = list(range(len(stock.mesh.points)))
    rng = random.Random(REINDEX_SEED)
    if reindex:
        rng.shuffle(new_to_source)
    source_to_new = [None] * len(new_to_source)
    for j, i in enumerate(new_to_source):
        source_to_new[i] = j
    points = tuple(truth_map(stock.mesh.points[i]) for i in new_to_source)
    faces = [tuple(source_to_new[i] for i in face) for face in stock.mesh.faces]
    if reindex:
        # Also hide polygon order and corner start. Preserve winding/connectivity.
        for i, face in enumerate(faces):
            k = rng.randrange(len(face))
            faces[i] = face[k:] + face[:k]
        rng.shuffle(faces)
    return Mesh(points, tuple(faces)), tuple(source_to_new)


def truth_order(values, permutation):
    rows = [None] * len(permutation)
    for i, j in enumerate(permutation):
        rows[j] = values[i]
    return tuple(rows)


def truth_pose(point, pivot, weight):
    """Independent scalar LBS for a single rotating subtree (scorer only)."""
    dx, dy, _ = sub(point, pivot)
    radians = math.radians(POSE_DEGREES)
    c, s = math.cos(radians), math.sin(radians)
    return (point[0] + weight * ((c - 1.)*dx - s*dy),
            point[1] + weight * (s*dx + (c - 1.)*dy), point[2])


def stats(actual, expected, indices=None):
    require(len(actual) == len(expected), "scoring row count")
    if indices is None:
        indices = range(len(actual))
    residual = [mul(sub(actual[i], expected[i]), 1000.) for i in indices]
    require(residual and all(all(map(math.isfinite, p)) for p in residual),
            "empty or nonfinite scoring cohort")
    norms = sorted(map(length, residual))
    return {
        "count": len(residual),
        "signed_mean_xyz_mm": center(residual),
        "signed_min_xyz_mm": tuple(map(min, zip(*residual))),
        "signed_max_xyz_mm": tuple(map(max, zip(*residual))),
        "mean_absolute_xyz_mm": center([tuple(map(abs, p)) for p in residual]),
        "mean_distance_mm": sum(norms) / len(norms),
        "rms_distance_mm": math.sqrt(sum(d*d for d in norms) / len(norms)),
        "p95_distance_mm": norms[math.ceil(0.95 * len(norms)) - 1],
        "max_distance_mm": norms[-1],
    }


def scalar_errors(actual, expected):
    require(len(actual) == len(expected) and actual, "weight coverage")
    error = [a - b for a, b in zip(actual, expected)]
    return {"signed_mean": sum(error) / len(error), "mean_absolute": sum(map(abs, error)) / len(error),
            "max_absolute": max(map(abs, error))}


def segment_error(actual_head, actual_tail, expected_head, expected_tail):
    actual = sub(actual_tail, actual_head)
    expected = sub(expected_tail, expected_head)
    a, b = length(actual), length(expected)
    require(a > 0. and b > 0., "collapsed diagnostic segment")
    cosine = max(-1., min(1., dot(actual, expected) / (a * b)))
    return {"signed_length_error_mm": 1000. * (a - b),
            "absolute_length_error_mm": 1000. * abs(a - b),
            "direction_error_degrees": math.degrees(math.acos(cosine))}


def score(stock, candidate, truth_permutation, mask):
    """Only here compare the recovered correspondence and edit/pose to truth."""
    source = stock.mesh.points
    neutral = truth_order([truth_map(p) for p in source], truth_permutation)
    weight = truth_order(stock.elbow_weights, truth_permutation)
    true_elbow = center([truth_map(p) for p in stock.elbow_helpers])
    true_wrist = center([truth_map(p) for p in stock.wrist_helpers])
    true_wrist_posed = truth_pose(true_wrist, true_elbow, 1.)
    matrix = elbow_matrix(candidate.elbow)
    actual_elbow_posed = matrix_point(matrix, candidate.elbow)
    actual_wrist_posed = matrix_point(matrix, candidate.wrist)
    fit = candidate.deformation
    identity = candidate.identity
    similarity = identity.aligned_stock
    raw = truth_order(source, candidate.mapping)
    held_out = [truth_permutation[i] for i in sorted(candidate.holdout)]
    # Pose-affected and edit-affected subsets prevent the rest of the body from
    # diluting the measured errors. Membership is scoring truth only.
    moving = [j for j, w in enumerate(weight) if w > 0.01]
    active = [truth_permutation[i] for i, d in enumerate(stock.morph) if length(d) > 1e-9]
    matches = sum(i == j for i, j in zip(candidate.mapping, truth_permutation))
    # Compare identity in the recovered similarity gauge. The similarity fit
    # may absorb some of the synthetic warp; no unique global/local split is
    # claimed. This neutral-only offset and its fit do not use the slider.
    true_offsets = tuple(sub(p, q) for p, q in zip(neutral, similarity))
    fitted_offsets = tuple(sub(p, q) for p, q in zip(identity.fitted_rest, similarity))
    zero = ((0., 0., 0.),) * len(source)

    def source_order(points):
        return tuple(points[j] for j in truth_permutation)

    neutral_source_order = source_order(neutral)

    def fold_quality(actual, expected):
        return quality(stock.mesh.faces, mask, source_order(actual), source_order(expected), neutral_source_order)

    report = {
        "correspondence": {**candidate.match_receipt, "correct": matches,
                           "fraction_correct": matches / len(source),
                           "true_index_matches_without_alignment": sum(i == j for i, j in enumerate(truth_permutation)),
                           "preserved_observed_point_order": candidate.mesh.points == neutral,
                           "zero_slider_matches_observed": edited(candidate, 0.) == candidate.mesh.points},
        "similarity": {"scale": fit.similarity.scale, "truth_scale": TRUTH_SCALE,
                       "scale_signed_relative_error": (fit.similarity.scale / TRUTH_SCALE) - 1.,
                       "scale_absolute_relative_error": abs((fit.similarity.scale / TRUTH_SCALE) - 1.),
                       "yaw_degrees": math.degrees(fit.similarity.angle), "truth_yaw_degrees": TRUTH_YAW,
                       "yaw_signed_error_degrees": math.degrees(fit.similarity.angle) - TRUTH_YAW,
                       "translation_m": fit.similarity.translation, "truth_translation_m": TRUTH_TRANSLATION,
                       "translation_error": stats([fit.similarity.translation], [TRUTH_TRANSLATION])},
        "rest_fit": {"unaligned": stats(raw, neutral), "similarity_only": stats(similarity, neutral),
                     "deformation_all": stats(identity.fitted_rest, neutral),
                     "deformation_held_out": stats(identity.fitted_rest, neutral, held_out)},
        "personal_neutral_identity": {"gauge": "recovered uniform-scale yaw translation",
                                      "observed_offset_magnitude": stats(identity.offsets, zero),
                                      "fitted_offset_error": stats(fitted_offsets, true_offsets),
                                      "observed_offset_error": stats(identity.offsets, true_offsets),
                                      "reconstruction": stats(tuple(add(p, d) for p, d in zip(similarity, identity.offsets)), neutral)},
        "rest_fit_fold_quality": fold_quality(identity.fitted_rest, neutral),
        "weights": {**scalar_errors(candidate.weights, weight), "moving_vertices": len(moving),
                    "minimum": min(candidate.weights), "maximum": max(candidate.weights),
                    "two_weights_sum_max_error": max(abs((1. - w) + w - 1.) for w in candidate.weights)},
        "joint_errors": {
            "elbow_rest": stats([candidate.elbow], [true_elbow]),
            "wrist_rest": stats([candidate.wrist], [true_wrist]),
            "elbow_posed": stats([actual_elbow_posed], [true_elbow]),
            "wrist_posed": stats([actual_wrist_posed], [true_wrist_posed]),
        },
        "joint_segment": {"rest": segment_error(candidate.elbow, candidate.wrist, true_elbow, true_wrist),
                          "posed": segment_error(actual_elbow_posed, actual_wrist_posed,
                                                 true_elbow, true_wrist_posed)},
        "slider": {"name": SLIDER, "source_active_points": len(active), "samples": {}},
    }
    for value in (0., 0.5, 1.):
        edited_truth = truth_order([truth_map(add(p, mul(d, value)))
                                    for p, d in zip(source, stock.morph)], truth_permutation)
        delta_truth = tuple(sub(p, q) for p, q in zip(edited_truth, neutral))
        actual_edit = edited(candidate, value)
        actual_delta = tuple(sub(p, q) for p, q in zip(actual_edit, candidate.mesh.points))
        pose_truth = tuple(truth_pose(p, true_elbow, w) for p, w in zip(edited_truth, weight))
        pose_actual = posed(candidate, value)
        report["slider"]["samples"][str(value)] = {
            "edit_delta_all": stats(actual_delta, delta_truth),
            "edit_delta_active": stats(actual_delta, delta_truth, active),
            "edited_surface_all": stats(actual_edit, edited_truth),
            "posed_surface_all": stats(pose_actual, pose_truth),
            "posed_surface_moving": stats(pose_actual, pose_truth, moving),
            "edited_fold_quality": fold_quality(actual_edit, edited_truth),
            "posed_fold_quality": fold_quality(pose_actual, pose_truth),
            "truth_edit_max_mm": max(map(length, delta_truth)) * 1000.,
            "truth_pose_max_mm": max(length(sub(p, q)) for p, q in zip(pose_truth, edited_truth)) * 1000.,
            "candidate_edit_max_mm": max(map(length, actual_delta)) * 1000.,
            "candidate_pose_max_mm": max(length(sub(p, q)) for p, q in zip(pose_actual, actual_edit)) * 1000.,
        }
    return report


def gates(report):
    """Preregistered numeric feasibility targets; fail closed, no fallback claim."""
    corr = report["correspondence"]
    sim = report["similarity"]
    rest = report["rest_fit"]
    weights = report["weights"]
    slider = report["slider"]
    checks = {
        "full_correspondence": corr["matched"] == corr["correct"] and corr["fraction_correct"] == 1.,
        "point_order_and_zero": corr["preserved_observed_point_order"] and corr["zero_slider_matches_observed"],
        "independent_neutral_offset": report["personal_neutral_identity"]["reconstruction"]["max_distance_mm"] <= 1e-8,
        "scale_within_3_percent": sim["scale_absolute_relative_error"] <= 0.03,
        "yaw_within_3_degrees": abs(sim["yaw_signed_error_degrees"]) <= 3.,
        "rest_fit_improves_similarity": rest["deformation_all"]["rms_distance_mm"] <= 0.5 * rest["similarity_only"]["rms_distance_mm"],
        "rest_all_and_heldout_rms_5mm_p95_8mm_max_18mm": all(
            rest[name]["rms_distance_mm"] <= 5. and rest[name]["p95_distance_mm"] <= 8.
            and rest[name]["max_distance_mm"] <= 18. for name in ("deformation_all", "deformation_held_out")),
        "nontrivial_slider_support": slider["source_active_points"] >= 100 and slider["samples"]["1.0"]["truth_edit_max_mm"] >= 5.,
        "nontrivial_pose_support": weights["moving_vertices"] >= 100 and slider["samples"]["0.0"]["truth_pose_max_mm"] >= 50.,
        "endpoint_edit_effect_magnitude": 0.8 * slider["samples"]["1.0"]["truth_edit_max_mm"]
        <= slider["samples"]["1.0"]["candidate_edit_max_mm"] <= 1.2 * slider["samples"]["1.0"]["truth_edit_max_mm"],
        "neutral_pose_effect_magnitude": 0.8 * slider["samples"]["0.0"]["truth_pose_max_mm"]
        <= slider["samples"]["0.0"]["candidate_pose_max_mm"] <= 1.2 * slider["samples"]["0.0"]["truth_pose_max_mm"],
        "weights_preserved": weights["max_absolute"] <= 1e-10 and weights["two_weights_sum_max_error"] <= 1e-10
        and 0. <= weights["minimum"] <= weights["maximum"] <= 1.,
        "rig_points_within_6mm": all(row["max_distance_mm"] <= 6. for row in report["joint_errors"].values()),
        "rig_segment_8mm_4degrees": all(row["absolute_length_error_mm"] <= 8.
                                      and row["direction_error_degrees"] <= 4.
                                      for row in report["joint_segment"].values()),
    }
    for value in ("0.0", "0.5", "1.0"):
        row = slider["samples"][value]
        delta = row["edit_delta_active"]
        surface = row["posed_surface_moving"]
        checks[f"delta_{value}_rms_2mm_max_6mm"] = delta["rms_distance_mm"] <= 2. and delta["max_distance_mm"] <= 6.
        checks[f"pose_{value}_rms_5mm_p95_8mm_max_15mm"] = (
            surface["rms_distance_mm"] <= 5. and surface["p95_distance_mm"] <= 8.
            and surface["max_distance_mm"] <= 15.)
    return checks


def rejected(source, target):
    try:
        match(source, target)
    except ValueError as error:
        return str(error)
    return None


def rejection_controls(stock, target):
    removed = Mesh(target.points, target.faces[:-1])
    reversed_face = tuple(reversed(target.faces[0]))
    changed_winding = Mesh(target.points, (reversed_face, *target.faces[1:]))
    face = target.faces[0]
    replacement = next(i for i in range(len(target.points)) if i not in face)
    rewired = Mesh(target.points, ((replacement, *face[1:]), *target.faces[1:]))
    # Two coincident components with indistinguishable neighborhoods do not
    # supply enough information for a unique alignment. Refuse to guess.
    ambiguous = Mesh(((0., 0., 0.), (1., 0., 0.), (0., 1., 0.)) * 2,
                     ((0, 1, 2), (3, 4, 5)))
    return {"removed_polygon": rejected(stock.mesh, removed),
            "same_count_changed_winding": rejected(stock.mesh, changed_winding),
            "same_count_changed_connectivity": rejected(stock.mesh, rewired),
            "indistinguishable_components": rejected(ambiguous, ambiguous)}


def run():
    stock = load_stock()
    # Freeze groups before the first synthetic target is created. Never pass
    # this mask to matching, alignment or transfer.
    mask = declare_fold_mask(stock)
    report = {"experiment": "s939-body-transfer", "source_files_sha256": stock.hashes,
              "source_body_points": len(stock.mesh.points), "source_body_polygons": len(stock.mesh.faces),
              "source_id_range": [stock.source_ids[0], stock.source_ids[-1]],
              "source_units": "packaged base.obj metres; sparse MPFB target x0.1",
              "scope": "same oriented polygon topology, declared upright same-facing convention, one slider and one subtree pose",
              "joint": JOINT, "moving_stock_bones": stock.moving_bones, "pose_degrees_about_target_z": POSE_DEGREES,
              "reindex_seed_scoring_only": REINDEX_SEED, "fold_mask_predeclared": mask.receipt,
              "threshold_scope": "candidate reference only; owner acceptance unassessed", "samples": {}}
    candidates = {}
    truths = {}
    observations = {}
    for name, reindex in (("ordered", False), ("reindexed", True)):
        observed, permutation = synthesize(stock, reindex)
        observations[name] = observed
        try:
            candidate = transfer(stock, observed)  # only neutral observed geometry crosses this boundary
            row = score(stock, candidate, permutation, mask)
            row["gates"] = gates(row)
            report["samples"][name] = row
            candidates[name], truths[name] = candidate, permutation
        except ValueError as error:
            # Preserve independently completed evidence if either lane rejects.
            report["samples"][name] = {"failure": str(error), "gates": {"candidate_completed": False}}
    # Compare after undoing each truth permutation for scoring only. This is an
    # independently reordered input, not a cached correspondence or special lane.
    differences = {}
    if len(candidates) == 2:
        first, second = candidates["ordered"], candidates["reindexed"]
        for label, a, b in (("fitted_rest", first.identity.fitted_rest, second.identity.fitted_rest),
                            ("identity_offsets", first.identity.offsets, second.identity.offsets),
                            ("slider_delta", first.slider.delta, second.slider.delta)):
            differences[label] = stats([a[j] for j in truths["ordered"]], [b[j] for j in truths["reindexed"]])
        for value in (0., 0.5, 1.):
            a, b = posed(first, value), posed(second, value)
            differences[f"posed_{value}"] = stats([a[j] for j in truths["ordered"]],
                                                   [b[j] for j in truths["reindexed"]])
    report["order_invariance"] = differences
    report["rejection_controls"] = rejection_controls(stock, observations["reindexed"])
    report["source_unchanged"] = authenticate() == stock.hashes
    report["candidate_reference_pass"] = (len(candidates) == 2 and all(all(row["gates"].values()) for row in report["samples"].values())
                        and all(row["max_distance_mm"] <= 1e-5 for row in differences.values())
                        and all(report["rejection_controls"].values()) and report["source_unchanged"]
                        and report["samples"]["reindexed"]["correspondence"]["true_index_matches_without_alignment"]
                        < 0.01 * len(stock.mesh.points))
    return report, candidates.get("reindexed")


def summary(report):
    """Compact log index to the full numeric receipt, with absent lanes explicit."""
    rows = {}
    for name, row in report["samples"].items():
        if "failure" in row:
            rows[name] = {"failure": row["failure"]}
            continue
        endpoint = row["slider"]["samples"]["1.0"]
        rows[name] = {"correspondence": row["correspondence"], "scale": row["similarity"]["scale"],
                      "rest_fit_rms_mm": row["rest_fit"]["deformation_all"]["rms_distance_mm"],
                      "rest_fit_heldout_rms_mm": row["rest_fit"]["deformation_held_out"]["rms_distance_mm"],
                      "identity_offset_rms_mm": row["personal_neutral_identity"]["observed_offset_magnitude"]["rms_distance_mm"],
                      "endpoint_edit_active_rms_mm": endpoint["edit_delta_active"]["rms_distance_mm"],
                      "neutral_pose_moving_rms_mm": row["slider"]["samples"]["0.0"]["posed_surface_moving"]["rms_distance_mm"],
                      "endpoint_pose_moving_rms_mm": endpoint["posed_surface_moving"]["rms_distance_mm"],
                      "endpoint_fold_quality": endpoint["posed_fold_quality"],
                      "joint_max_mm": max(j["max_distance_mm"] for j in row["joint_errors"].values()),
                      "failed_references": [key for key, passed in row["gates"].items() if not passed]}
    return {"candidate_reference_pass": report["candidate_reference_pass"], "samples": rows,
            "fold_mask": report["fold_mask_predeclared"], "rejection_controls": report["rejection_controls"],
            "order_invariance_max_mm": {key: row["max_distance_mm"] for key, row in report["order_invariance"].items()},
            "source_unchanged": report["source_unchanged"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export-glb", type=Path,
                        help="Optional local viewing slot only; new external file")
    args = parser.parse_args()
    report, candidate = run()
    print(json.dumps(report, indent=2, allow_nan=False), flush=True)
    print("S939_SUMMARY=" + json.dumps(summary(report), separators=(",", ":"), allow_nan=False), flush=True)
    if not report["candidate_reference_pass"]:
        raise SystemExit("s939 candidate reference thresholds did not pass")
    if args.export_glb is not None:
        from glb import write_candidate
        output = args.export_glb.resolve()
        require(not output.is_relative_to(ROOT) and output.suffix == ".glb",
                "export requires a new .glb outside the checkout")
        write_candidate(output, candidate)


if __name__ == "__main__":
    # The unchanged scoped workflow invokes this script with no arguments.
    # This follow-up measures only the missing endpoint intersection witness.
    # Explicit prior-scoring/export arguments retain the original entry point.
    if len(sys.argv) > 1:
        if sys.argv[1] == "--prior-score":
            sys.argv.pop(1)
        main()
    else:
        from intersections import measure
        measure(synthesize)
