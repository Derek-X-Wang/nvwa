use crate::math::{V, det, edge_crosses_triangle, edges, inside_tet, triangle_distance2};
use crate::solver::{Body, Scene};

pub const CONTACT_TOLERANCE: f64 = 0.005;
const BARYCENTRIC_SAMPLES: [[f64; 3]; 3] = [
    [2.0 / 3.0, 1.0 / 6.0, 1.0 / 6.0],
    [1.0 / 6.0, 2.0 / 3.0, 1.0 / 6.0],
    [1.0 / 6.0, 1.0 / 6.0, 2.0 / 3.0],
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BodyMetrics {
    pub volume: f64,
    pub target: f64,
    pub volume_error: f64,
    pub min_j: f64,
    pub compression: f64,
    pub bulge_y: f64,
    pub bulge_z: f64,
    pub penetration: f64,
    pub patch: f64,
    pub closest_sample_gap: f64,
    pub inside_samples: usize,
    pub crossing_pairs: usize,
    pub inverted_tets: usize,
    pub recovery_p95_mm: f64,
    pub recovery_max_mm: f64,
    pub face_angle_p95_deg: [f64; 3],
    pub face_angle_max_deg: [f64; 3],
}

fn signed_distance(scene: &Scene, body: &Body, p: V) -> Result<f64, String> {
    let mut squared = f64::INFINITY;
    for face in &body.surface {
        let distance = triangle_distance2(p, face.map(|id| scene.nodes[id].x));
        if !distance.is_finite() {
            return Err("non-finite surface distance".into());
        }
        squared = squared.min(distance);
    }
    let distance = squared.sqrt();
    if body
        .tets
        .iter()
        .any(|tet| inside_tet(p, tet.ids.map(|id| scene.nodes[id].x)))
    {
        Ok(-distance)
    } else {
        Ok(distance)
    }
}

fn surface_metrics(
    scene: &Scene,
    body: &Body,
    other: &Body,
) -> Result<(f64, f64, f64, usize), String> {
    let mut penetration: f64 = 0.0;
    let mut patch = 0.0;
    let mut closest_gap = f64::INFINITY;
    let mut inside_samples = 0;
    for face in &body.surface {
        let [a, b, c] = face.map(|id| scene.nodes[id].x);
        let area = (b - a).cross(c - a).norm() / 2.0;
        if !area.is_finite() || area <= 0.0 {
            return Err("invalid surface area".into());
        }
        // Penetration witnesses include vertices, edge midpoints, centroid
        // and all patch quadrature points. This is a sampled lower bound.
        for p in [
            a,
            b,
            c,
            (a + b) / 2.0,
            (b + c) / 2.0,
            (c + a) / 2.0,
            (a + b + c) / 3.0,
        ] {
            let d = signed_distance(scene, other, p)?;
            penetration = penetration.max(-d);
            closest_gap = closest_gap.min(d);
            inside_samples += (d < -1e-9) as usize;
        }
        for [u, v, w] in BARYCENTRIC_SAMPLES {
            let d = signed_distance(scene, other, a * u + b * v + c * w)?;
            penetration = penetration.max(-d);
            closest_gap = closest_gap.min(d);
            inside_samples += (d < -1e-9) as usize;
            if d <= CONTACT_TOLERANCE {
                patch += area / 3.0;
            }
        }
    }
    Ok((penetration, patch, closest_gap, inside_samples))
}

fn p95_max(mut values: Vec<f64>) -> (f64, f64) {
    if values.is_empty() {
        return (0.0, 0.0);
    }
    values.sort_by(f64::total_cmp);
    (
        values[(values.len() * 95).div_ceil(100) - 1],
        values[values.len() - 1],
    )
}

fn angle(a: V, b: V) -> f64 {
    a.cross(b).norm().atan2(a.dot(b)).to_degrees()
}

// Adjacent surface triangles, grouped into facing interior, facing rim, and
// all other boundary edges. Measure absolute change of angle from rest.
fn face_angles(scene: &Scene, body: &Body) -> ([f64; 3], [f64; 3]) {
    let normals: Vec<_> = body
        .surface
        .iter()
        .map(|face| {
            let [a, b, c] = face.map(|id| scene.nodes[id].x);
            let [ar, br, cr] = face.map(|id| scene.nodes[id].rest);
            ((b - a).cross(c - a), (br - ar).cross(cr - ar))
        })
        .collect();
    let mut samples: [Vec<f64>; 3] = std::array::from_fn(|_| Vec::new());
    for (i, face) in body.surface.iter().enumerate() {
        for (j, other) in body.surface.iter().enumerate().skip(i + 1) {
            if face.iter().filter(|id| other.contains(id)).count() != 2 {
                continue;
            }
            let region = 2
                - body.interface.contains(face) as usize
                - body.interface.contains(other) as usize;
            let (a, ar) = normals[i];
            let (b, br) = normals[j];
            samples[region].push((angle(a, b) - angle(ar, br)).abs());
        }
    }
    let result = samples.map(p95_max);
    (result.map(|v| v.0), result.map(|v| v.1))
}

fn measure_body(scene: &Scene, index: usize) -> Result<BodyMetrics, String> {
    let body = &scene.bodies[index];
    let scale = scene.scale(index, scene.tick);
    let target = body.rest_volume * scale.powi(3);
    let mut volume = 0.0;
    let mut min_j = f64::INFINITY;
    for tet in &body.tets {
        let x = tet.ids.map(|id| scene.nodes[id].x);
        let tet_volume = det(edges(x)) / 6.0;
        if !tet_volume.is_finite() || tet_volume <= 0.0 {
            return Err("invalid signed tetrahedron volume".into());
        }
        volume += tet_volume;
        min_j = min_j.min(det(tet.deformation(x, scale)));
    }
    let mut lo = V(f64::INFINITY, f64::INFINITY, f64::INFINITY);
    let mut hi = -lo;
    for id in body.nodes.clone() {
        let p = scene.nodes[id].x;
        lo = lo.min(p);
        hi = hi.max(p);
    }
    let extent = hi - lo;
    // Area-weighted mean interface x in the initial (material) surface.
    // The rear plane is prescribed, so this is the mean axial thickness.
    let rear = scene.nodes[body.nodes.start].rest.0
        + scene.mode.shift(index, scene.tick)
        + if body.outward_x < 0.0 {
            body.rest_extent.0
        } else {
            0.0
        };
    let mut integral = 0.0;
    let mut area_sum = 0.0;
    for face in &body.interface {
        let [a, b, c] = face.map(|id| scene.nodes[id].rest);
        let area = (b - a).cross(c - a).norm() / 2.0;
        let mean_x = face.iter().map(|&id| scene.nodes[id].x.0).sum::<f64>() / 3.0;
        integral += area * body.outward_x * (mean_x - rear);
        area_sum += area;
    }
    let thickness = integral / area_sum;
    let (penetration, patch, closest_sample_gap, inside_samples) =
        surface_metrics(scene, body, &scene.bodies[1 - index])?;
    let (recovery_p95_mm, recovery_max_mm) = p95_max(
        body.nodes
            .clone()
            .map(|id| (scene.nodes[id].x - scene.nodes[id].rest).norm() * 1000.0)
            .collect(),
    );
    let (face_angle_p95_deg, face_angle_max_deg) = face_angles(scene, body);
    let measured = BodyMetrics {
        volume,
        target,
        volume_error: (volume - target) / target,
        min_j,
        compression: 1.0 - thickness / (body.rest_extent.0 * scale),
        bulge_y: extent.1 / (body.rest_extent.1 * scale) - 1.0,
        bulge_z: extent.2 / (body.rest_extent.2 * scale) - 1.0,
        penetration,
        patch,
        closest_sample_gap,
        inside_samples,
        crossing_pairs: 0, // populated once for both directions by measure
        inverted_tets: 0,  // validation rejects any non-positive elastic J
        recovery_p95_mm,
        recovery_max_mm,
        face_angle_p95_deg,
        face_angle_max_deg,
    };
    let values = [
        volume,
        target,
        measured.volume_error,
        min_j,
        measured.compression,
        measured.bulge_y,
        measured.bulge_z,
        penetration,
        patch,
        closest_sample_gap,
        recovery_p95_mm,
        recovery_max_mm,
    ];
    if values
        .iter()
        .chain(&face_angle_p95_deg)
        .chain(&face_angle_max_deg)
        .any(|v| !v.is_finite())
    {
        return Err("non-finite benchmark measurement".into());
    }
    Ok(measured)
}

// Independent geometric referee: identical to the baseline's crossing
// predicate and pair count. Report the first canonical pair of face indices
// for a localized numeric regression witness. Same-body adjacency is absent.
pub fn crossing_witnesses(scene: &Scene) -> (usize, Option<(usize, usize)>) {
    let mut crossing_pairs = 0;
    let mut first = None;
    for (left_index, left) in scene.bodies[0].surface.iter().enumerate() {
        let l = left.map(|id| scene.nodes[id].x);
        for (right_index, right) in scene.bodies[1].surface.iter().enumerate() {
            let r = right.map(|id| scene.nodes[id].x);
            if [(0, 1), (1, 2), (2, 0)].iter().any(|&(a, b)| {
                edge_crosses_triangle(l[a], l[b], r) || edge_crosses_triangle(r[a], r[b], l)
            }) {
                crossing_pairs += 1;
                first.get_or_insert((left_index, right_index));
            }
        }
    }
    (crossing_pairs, first)
}

pub fn measure(scene: &Scene) -> Result<[BodyMetrics; 2], String> {
    scene.validate_volume_state(scene.tick)?;
    let mut result = [measure_body(scene, 0)?, measure_body(scene, 1)?];
    let (crossing_pairs, _) = crossing_witnesses(scene);
    for body in &mut result {
        body.crossing_pairs = crossing_pairs;
    }
    Ok(result)
}
