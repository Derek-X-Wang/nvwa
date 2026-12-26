#!/usr/bin/env python3
"""Hosted-only analytic wrong-sheet diagnosis with independently frozen truth."""
from pathlib import Path
import json
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 's939-body-transfer'))
from alignment import dot, length, require, sub
from surface import TriangleSurface, adjacent_angles, cross, distribution, face_normal
from intersections import controls, pairs
from fixture import GAPS, LENGTH, freeze, strip, digest
from mapping import geometric_queries, match_points

SHARP_DEGREES = 45.


def intersections(points, faces):
    eligible = tuple(f for f in faces if length(cross(sub(points[f[1]], points[f[0]]),
                                                      sub(points[f[2]], points[f[0]]))) > 1e-14)
    require(eligible, 'all triangles collapsed')
    return {'proper_nonincident_noncoplanar_pairs': len(pairs(points, eligible)),
            'eligible_triangles': len(eligible), 'degenerate_triangles_excluded': len(faces)-len(eligible)}


def normal_evidence(points, truth, faces):
    actual_normals = [face_normal(points, f) for f in faces]
    true_normals = [face_normal(truth, f) for f in faces]
    require(all(n is not None for n in true_normals), 'degenerate truth face')
    return {'face_count': len(faces), 'degenerate_faces': sum(n is None for n in actual_normals),
            'flipped_faces_dot_lt_zero': sum(a is not None and dot(a, t) < 0. for a, t in zip(actual_normals, true_normals))}


def measure_masks(source, target, chosen, truth, masks):
    points = tuple(q for q, _ in chosen)
    a_surface = TriangleSurface(points, source.mesh.faces)
    t_surface = TriangleSurface(truth, source.mesh.faces)
    observed_surface = TriangleSurface(target.mesh.points, target.mesh.faces)
    result = {}
    for name, (ids, edges) in masks.items():
        scored = [i for i in ids if source.parameters[i][0] < LENGTH-1e-10]
        classifications = [(source.vertex_sheet[i], target.triangle_sheet[chosen[i][1]]) for i in scored]
        wrong = sum(a != b and b in ('lower', 'upper') for a,b in classifications)
        other = sum(b == 'bend' for _,b in classifications)
        actual_angles = adjacent_angles(points, source.mesh.faces, edges)
        truth_angles = adjacent_angles(truth, source.mesh.faces, edges)
        sharp = sum(t is not None and t >= SHARP_DEGREES for t in truth_angles)
        kept = sum(t is not None and t >= SHARP_DEGREES and a is not None and a >= SHARP_DEGREES
                   for a,t in zip(actual_angles,truth_angles))
        result[name] = {
            'query_count': len(ids), 'sheet_eligible_count': len(scored), 'wrong_sheet_count': wrong,
            'assigned_bend_count': other,
            'correct_correspondence_mm': distribution([1000.*length(sub(points[i], truth[i])) for i in ids]),
            'candidate_to_truth_surface_mm': distribution([1000.*t_surface.distance(points[i]) for i in ids]),
            'truth_to_candidate_surface_mm': distribution([1000.*a_surface.distance(truth[i]) for i in ids]),
            'truth_to_observed_sampling_floor_mm': distribution([1000.*observed_surface.distance(truth[i]) for i in ids]),
            'adjacent_face_count': len(edges),
            'candidate_angle_deg': distribution([a for a in actual_angles if a is not None]),
            'truth_angle_deg': distribution([t for t in truth_angles if t is not None]),
            'degenerate_adjacent_pairs': sum(a is None or t is None for a,t in zip(actual_angles,truth_angles)),
            'truth_sharp_edges': sharp, 'retained_sharp_edges': kept,
            'newly_sharp_edges': sum(a is not None and t is not None and a >= SHARP_DEGREES and t < SHARP_DEGREES
                                      for a,t in zip(actual_angles,truth_angles))}
    return result


def lane(name, gap):
    source = strip(gap, target=False)
    target = strip(gap, target=True)
    masks, truth = freeze(source)
    require(len(source.mesh.points) != len(target.mesh.points), 'target is only a reorder')
    # Freeze and log the masks and known correspondence separately *before*
    # computing queries or invoking either matcher. Truth labels are never
    # passed to mapping; only triangle positions and geometry normals cross.
    receipt = {'lane': name, 'gap_mm': gap*1000., 'source_points': len(source.mesh.points),
               'source_triangles': len(source.mesh.faces), 'target_points': len(target.mesh.points),
               'target_triangles': len(target.mesh.faces),
               'mask_receipt': {label: {'count': len(ids), 'edge_count': len(edges), 'sha256': digest((ids, edges))}
                                for label,(ids,edges) in masks.items()},
               'known_correspondence_sha256': digest(truth),
               'target_sheet_scoring_metadata_sha256': digest(target.triangle_sheet)}
    print('S955_SUPPLEMENT_FREEZE='+json.dumps(receipt, separators=(',',':')), flush=True)
    queries = geometric_queries(source.mesh.points, source.mesh.faces)
    triangles = tuple(tuple(target.mesh.points[i] for i in f) for f in target.mesh.faces)
    report = {'freeze': receipt, 'source_intersection': intersections(source.mesh.points, source.mesh.faces),
              'observed_folded_target_intersection': intersections(target.mesh.points, target.mesh.faces),
              'truth_intersection': intersections(truth, source.mesh.faces), 'methods': {}}
    for method, cue in [('nearest', False), ('normal_cue', True)]:
        chosen = match_points(queries, triangles, cue)
        points = tuple(q for q, _ in chosen)
        report['methods'][method] = {'masks': measure_masks(source,target,chosen,truth,masks),
                                     'normal_evidence': normal_evidence(points,truth,source.mesh.faces),
                                     'intersection': intersections(points,source.mesh.faces)}
    base = report['methods']['nearest']['masks']['all']
    alternative = report['methods']['normal_cue']['masks']['all']
    report['diagnosis'] = {'nearest_really_chooses_wrong_sheet': base['wrong_sheet_count'] > 0,
                           'wrong_sheet_count_reduced': alternative['wrong_sheet_count'] < base['wrong_sheet_count'],
                           'pointwise_p95_reduced': alternative['correct_correspondence_mm']['p95'] < base['correct_correspondence_mm']['p95']}
    print('S955_SUPPLEMENT_RESULT='+json.dumps(report, separators=(',',':'),allow_nan=False),flush=True)
    return report


def main():
    controls()
    reports = [lane(name,gap) for name,gap in GAPS.items()]
    print('S955_SUPPLEMENT_SUMMARY='+json.dumps({r['freeze']['lane']:r['diagnosis'] for r in reports}),flush=True)


if __name__ == '__main__':
    main()
