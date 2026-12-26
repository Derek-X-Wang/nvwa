#!/usr/bin/env python3
"""Fixed synthetic S955 comparison, log-only unless a new offline viewer is requested."""
import argparse
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 's939-body-transfer'))
from alignment import length, require, sub
from intersections import controls, pairs
from stock import ROOT, authenticate, load_stock
from surface import TriangleSurface, adjacent_angles, distribution
from fixture import declare_masks, frames, mask_in_target, mask_receipt, sample, truth_state
from regional import METHODS, edited, transfer_all

STATES = (0., 0.5, 1.)
SHARP = 45.


def score(actual, expected, triangles, masks, truth_surface, truth_angles):
    surface = TriangleSurface(actual, triangles)
    rows = {}
    for name, (ids, edges) in masks.items():
        angles = adjacent_angles(actual, triangles, edges)
        true_angles = truth_angles[name]
        valid = [(a, b) for a, b in zip(angles, true_angles) if a is not None and b is not None]
        true_sharp = sum(b >= SHARP for _, b in valid)
        retained = sum(a >= SHARP and b >= SHARP for a, b in valid)
        rows[name] = {
            'candidate_to_truth_mm': distribution([1000 * truth_surface.distance(actual[i]) for i in ids]),
            'truth_to_candidate_mm': distribution([1000 * surface.distance(expected[i]) for i in ids]),
            'paired_point_error_mm_scoring_only': distribution([1000 * length(sub(actual[i], expected[i])) for i in ids]),
            'adjacent_face_angle_deg': distribution([a for a, _ in valid]),
            'truth_angle_deg': distribution([b for _, b in valid]),
            'absolute_angle_error_deg': distribution([abs(a-b) for a, b in valid]),
            'edge_count': len(edges), 'degenerate_edges': len(edges)-len(valid),
            'truth_sharp_count': true_sharp, 'retained_sharp_count': retained,
            'newly_sharp_count': sum(a >= SHARP and b < SHARP for a, b in valid),
            'sharp_recall': retained / true_sharp if true_sharp else None,
        }
    return rows


def setup():
    stock = load_stock()
    regions = frames()
    masks = declare_masks(stock.mesh, regions)
    observed, permutation = sample(stock.mesh, regions)
    # The only candidate entry point. The hidden analytic function, exact
    # permutation, truth states and fixed scoring cohorts are absent.
    sliders = transfer_all(stock.mesh.points, stock.morph, observed, regions)
    target_masks = mask_in_target(masks, permutation, observed.faces)
    truth = {str(v): truth_state(stock, regions, permutation, v) for v in STATES}
    require(truth['0.0'] == observed.points, 'truth neutral mismatch')
    require(all(edited(observed.points, s, 0.) is observed.points for s in sliders.values()), 'neutral changed')
    return stock, regions, masks, observed, permutation, sliders, target_masks, truth


def run():
    controls()
    stock, regions, masks, observed, permutation, sliders, target_masks, truth = setup()
    report = {
        'source_hashes': stock.hashes, 'points': len(observed.points), 'triangles': len(observed.faces),
        'source_faces': len(stock.mesh.faces), 'same_index_matches_scoring_only': sum(i == j for i, j in enumerate(permutation)),
        'mask_receipts': mask_receipt(masks), 'sharp_threshold_degrees': SHARP, 'states': {},
        'anchor_planes_source_target': {r.name: [r.source_planes, r.target_planes] for r in regions},
        'source_proper_intersection_pairs': len(pairs(stock.mesh.points, tuple((f[0], f[j], f[j+1])
                                                    for f in stock.mesh.faces for j in range(1, len(f)-1)))),
    }
    for state in STATES:
        key = str(state)
        expected = truth[key]
        triangle_tree = TriangleSurface(expected, observed.faces)
        angles = {name: adjacent_angles(expected, observed.faces, edges) for name, (_, edges) in target_masks.items()}
        count = len(pairs(expected, observed.faces))
        row = {'truth_proper_intersection_pairs': count, 'methods': {}}
        report['states'][key] = row
        for method, slider in sliders.items():
            candidate = edited(observed.points, slider, state)
            measures = score(candidate, expected, observed.faces, target_masks, triangle_tree, angles)
            row['methods'][method] = {'proper_intersection_pairs': count if state == 0 else len(pairs(candidate, observed.faces)),
                                      'masks': measures,
                                      'slider_nonzero_vertices': sum(length(d) > 1e-12 for d in slider.delta)}
        print('S955_STATE=' + json.dumps({'value': state, **row}, separators=(',', ':'), allow_nan=False), flush=True)
    endpoint = report['states']['1.0']['methods']
    baseline = endpoint['nearest']
    verdict = {}
    for method in METHODS[1:]:
        result = endpoint[method]
        core = [name for name in masks if name.endswith('_core')]
        improves = all(result['masks'][name][direction]['p95'] < baseline['masks'][name][direction]['p95']
                       for name in core for direction in ('candidate_to_truth_mm', 'truth_to_candidate_mm'))
        preserves = all(result['masks'][name]['retained_sharp_count'] >= baseline['masks'][name]['retained_sharp_count']
                        for name in core)
        verdict[method] = {'core_p95_improves_both_directions_both_sides': improves,
                           'no_increase_in_intersections': result['proper_intersection_pairs'] <= baseline['proper_intersection_pairs'],
                           'no_loss_of_core_sharp_edges': preserves}
        verdict[method]['promising'] = all(verdict[method].values())
    report['decision'] = verdict
    report['source_unchanged'] = authenticate() == stock.hashes
    require(report['source_unchanged'], 'source changed')
    require(report['same_index_matches_scoring_only'] < .01 * len(observed.points), 'reorder control failed')
    print('S955_SUMMARY=' + json.dumps({k: v for k, v in report.items() if k != 'states'}, separators=(',', ':'), allow_nan=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--viewer', type=Path, help='Generate one offline HTML outside this checkout; never open it')
    args = parser.parse_args()
    if args.viewer:
        from viewer import write_viewer
        output = args.viewer.resolve()
        require(not output.is_relative_to(ROOT) and output.suffix == '.html', 'viewer needs new external HTML')
        write_viewer(output, setup())
    else:
        run()


if __name__ == '__main__':
    main()
