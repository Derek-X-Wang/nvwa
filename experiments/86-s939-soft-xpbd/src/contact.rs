//! Conservative spatial face/edge events for the ordered two-body benchmark.
//!
//! With yz coordinates frozen, each triangle is a piecewise-linear x height
//! field. A conservative separation is obtained by comparing every outward
//! +x face of the left body with every outward -x face of the right body at
//! the vertices of their projected overlap polygon. Those vertices are
//! projected triangle vertices and projected edge-edge intersections. Moving
//! the left nodes only toward -x and right nodes only toward +x makes every
//! previously satisfied event gap nondecreasing in the same sweep.

use crate::math::V;
use crate::solver::{Body, Node};

const PROJECTED_AREA_EPS: f64 = 1e-14; // square metres, twice projected area
const BARY_EPS: f64 = 1e-10; // dimensionless
const EVENT_CLEARANCE: f64 = 1e-8; // metres, numerical separation guard (10 nm)
const EDGES: [(usize, usize); 3] = [(0, 1), (1, 2), (2, 0)];

#[derive(Clone, Copy)]
struct ProjectedFace {
    ids: [usize; 3],
    points: [V; 3],
    area: f64,
    lo: V,
    hi: V,
}

fn yz_cross(a: V, b: V) -> f64 {
    a.1 * b.2 - a.2 * b.1
}

fn projected_faces(nodes: &[Node], body: &Body, direction: f64) -> Vec<ProjectedFace> {
    body.surface
        .iter()
        .filter_map(|&ids| {
            let points @ [a, b, c] = ids.map(|id| nodes[id].x);
            let area = yz_cross(b - a, c - a);
            if !area.is_finite() || area * direction <= PROJECTED_AREA_EPS {
                return None;
            }
            Some(ProjectedFace {
                ids,
                points,
                area,
                lo: a.min(b).min(c),
                hi: a.max(b).max(c),
            })
        })
        .collect()
}

fn weights_at(p: V, face: &ProjectedFace) -> Option<[f64; 3]> {
    let [a, b, c] = face.points;
    let v = yz_cross(p - a, c - a) / face.area;
    let w = yz_cross(b - a, p - a) / face.area;
    let weights = [1.0 - v - w, v, w];
    if weights.iter().any(|x| !x.is_finite() || *x < -BARY_EPS) {
        return None;
    }
    // Clamping roundoff at a projected boundary keeps the separation updates
    // monotone. The only negative weights admitted above are within BARY_EPS.
    let weights = weights.map(|x| x.max(0.0));
    let sum = weights.iter().sum::<f64>();
    Some(weights.map(|x| x / sum))
}

fn unit_weight(vertex: usize) -> [f64; 3] {
    let mut weights = [0.0; 3];
    weights[vertex] = 1.0;
    weights
}

fn edge_weights(edge: (usize, usize), t: f64) -> [f64; 3] {
    let mut weights = [0.0; 3];
    weights[edge.0] = 1.0 - t;
    weights[edge.1] = t;
    weights
}

fn projected_intersection(p: V, q: V, a: V, b: V) -> Option<(f64, f64)> {
    let r = q - p;
    let s = b - a;
    let determinant = yz_cross(r, s);
    if determinant.abs() <= PROJECTED_AREA_EPS {
        // Parallel/collinear overlap endpoints are covered by vertex events.
        return None;
    }
    let t = yz_cross(a - p, s) / determinant;
    let u = yz_cross(a - p, r) / determinant;
    if !(-BARY_EPS..=1.0 + BARY_EPS).contains(&t) || !(-BARY_EPS..=1.0 + BARY_EPS).contains(&u) {
        return None;
    }
    Some((t.clamp(0.0, 1.0), u.clamp(0.0, 1.0)))
}

fn project_gap(
    nodes: &mut [Node],
    left: &ProjectedFace,
    right: &ProjectedFace,
    lw: [f64; 3],
    rw: [f64; 3],
) -> Result<(), String> {
    let gap = (0..3)
        .map(|i| nodes[right.ids[i]].x.0 * rw[i] - nodes[left.ids[i]].x.0 * lw[i])
        .sum::<f64>();
    if !gap.is_finite() {
        return Err("non-finite face/edge event gap".into());
    }
    if gap >= EVENT_CLEARANCE {
        return Ok(());
    }
    let denominator = (0..3)
        .map(|i| {
            nodes[left.ids[i]].inv_mass * lw[i].powi(2)
                + nodes[right.ids[i]].inv_mass * rw[i].powi(2)
        })
        .sum::<f64>();
    if !denominator.is_finite() || denominator <= 0.0 {
        return Err(format!(
            "immovable face/edge event gap={gap} left={:?} right={:?}",
            left.ids, right.ids
        ));
    }
    let correction = (EVENT_CLEARANCE - gap) / denominator;
    for i in 0..3 {
        let a = &mut nodes[left.ids[i]];
        a.x.0 -= a.inv_mass * lw[i] * correction;
        let b = &mut nodes[right.ids[i]];
        b.x.0 += b.inv_mass * rw[i] * correction;
    }
    Ok(())
}

// This is a spatial conservative pass, not continuous collision detection.
// It includes tilted side faces in the two x-facing envelopes, instead of
// relying on the originally facing patch or fixed quadrature samples.
pub fn project_envelopes(nodes: &mut [Node], left: &Body, right: &Body) -> Result<(), String> {
    let left_faces = projected_faces(nodes, left, 1.0);
    let right_faces = projected_faces(nodes, right, -1.0);
    for a in &left_faces {
        for b in &right_faces {
            if a.hi.1 < b.lo.1 || b.hi.1 < a.lo.1 || a.hi.2 < b.lo.2 || b.hi.2 < a.lo.2 {
                continue;
            }
            for i in 0..3 {
                if let Some(weights) = weights_at(a.points[i], b) {
                    project_gap(nodes, a, b, unit_weight(i), weights)?;
                }
                if let Some(weights) = weights_at(b.points[i], a) {
                    project_gap(nodes, a, b, weights, unit_weight(i))?;
                }
            }
            for edge_a in EDGES {
                for edge_b in EDGES {
                    if let Some((t, u)) = projected_intersection(
                        a.points[edge_a.0],
                        a.points[edge_a.1],
                        b.points[edge_b.0],
                        b.points[edge_b.1],
                    ) {
                        project_gap(
                            nodes,
                            a,
                            b,
                            edge_weights(edge_a, t),
                            edge_weights(edge_b, u),
                        )?;
                    }
                }
            }
        }
    }
    Ok(())
}
