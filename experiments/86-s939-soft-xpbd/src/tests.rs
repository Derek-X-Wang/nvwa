use crate::math::{V, det, edge_crosses_triangle, edges};
use crate::metrics::{crossing_witnesses, measure};
use crate::solver::{FRAMES, H, Mode, SUBSTEPS, Scene, growth};

fn close(a: f64, b: f64, tolerance: f64) {
    assert!(
        (a - b).abs() <= tolerance,
        "{a} vs {b}, tolerance {tolerance}"
    );
}

#[test]
fn structured_mesh_mass_and_surface_contract() {
    let scene = Scene::new(Mode::Growth);
    let initial = measure(&scene).unwrap();
    assert_eq!(scene.nodes.len(), 54);
    for (index, body) in scene.bodies.iter().enumerate() {
        assert_eq!(body.nodes.len(), 27);
        assert_eq!(body.tets.len(), 48);
        assert_eq!(body.surface.len(), 48);
        let unique: std::collections::BTreeSet<_> = body
            .surface
            .iter()
            .map(|face| {
                let mut key = *face;
                key.sort_unstable();
                key
            })
            .collect();
        assert_eq!(unique.len(), 48);
        assert!(
            body.surface
                .iter()
                .flatten()
                .all(|id| body.nodes.contains(id))
        );
        assert_eq!(body.interface.len(), 8);
        assert_eq!(body.interface_nodes.len(), 9);
        let volume = [1.0, 1.44][index];
        close(initial[index].volume, volume, 1e-12);
        close(initial[index].target, volume, 1e-12);
        close(initial[index].min_j, 1.0, 1e-12);
        close(initial[index].compression, 0.0, 1e-12);
        close(initial[index].bulge_y, 0.0, 1e-12);
        let mass = body.nodes.clone().map(|id| scene.nodes[id].mass).sum();
        close(mass, volume, 1e-12);
        assert_eq!(
            body.nodes
                .clone()
                .filter(|&id| scene.nodes[id].inv_mass == 0.0)
                .count(),
            9
        );
        for tet in &body.tets {
            close(
                det(edges(tet.ids.map(|id| scene.nodes[id].rest))) / 6.0,
                volume / 48.0,
                1e-12,
            );
        }
        let center =
            (scene.nodes[body.nodes.start].rest + scene.nodes[body.nodes.end - 1].rest) / 2.0;
        for face in &body.surface {
            let [a, b, c] = face.map(|id| scene.nodes[id].rest);
            assert!((b - a).cross(c - a).dot((a + b + c) / 3.0 - center) > 0.0);
        }
        assert_eq!(initial[index].penetration, 0.0);
        assert_eq!(initial[index].patch, 0.0);
        close(initial[index].closest_sample_gap, 0.04, 1e-12);
        assert_eq!(initial[index].inside_samples, 0);
        assert_eq!(initial[index].crossing_pairs, 0);
    }
}

#[test]
fn growth_is_stress_free_at_scaled_rest_and_rigid_rotation() {
    let scene = Scene::new(Mode::Growth);
    let tet = &scene.bodies[0].tets[0];
    for scale in [1.0, 1.12] {
        let x = tet.ids.map(|id| {
            let V(x, y, z) = scene.nodes[id].rest * scale;
            V(-y, x, z) + V(0.4, 0.2, -0.9)
        });
        for isochoric in [false, true] {
            close(tet.constraint(x, scale, isochoric).unwrap().0, 0.0, 1e-12);
        }
    }
    let shear = tet.ids.map(|id| {
        let V(x, y, z) = scene.nodes[id].rest;
        V(x + 0.2 * y, y, z)
    });
    close(tet.constraint(shear, 1.0, false).unwrap().0, 0.0, 1e-12);
    close(tet.constraint(shear, 1.0, true).unwrap().0, 0.2, 1e-12);
    let uniform = tet.ids.map(|id| scene.nodes[id].rest * 0.9);
    close(
        tet.constraint(uniform, 1.0, false).unwrap().0,
        0.9_f64.powi(3) - 1.0,
        1e-12,
    );
    close(tet.constraint(uniform, 1.0, true).unwrap().0, 0.0, 1e-12);
    close(growth(60, true), 1.0, 1e-12);
    close(growth(300, true), 1.06, 1e-12);
    close(growth(540, true), 1.12, 1e-12);
    close(growth(720, false), 1.0, 1e-12);
    close(Mode::Press.shift(0, 0), 0.0, 1e-12);
    close(Mode::Press.shift(0, 360), 0.08, 1e-12);
    close(Mode::Press.shift(1, 480), -0.08, 1e-12);
    close(Mode::Press.shift(0, 780), 0.0, 1e-12);
}

#[test]
fn analytic_constraints_match_central_differences() {
    let scene = Scene::new(Mode::Growth);
    let tet = &scene.bodies[1].tets[7];
    let scale = 1.08;
    let x = tet.ids.map(|id| {
        let V(x, y, z) = scene.nodes[id].rest;
        V(1.07 * x + 0.2 * y, 0.91 * y + 0.1 * z, 1.13 * z - 0.08 * x)
    });
    let epsilon = 1e-6;
    for isochoric in [false, true] {
        let (_, gradient) = tet.constraint(x, scale, isochoric).unwrap();
        close(
            gradient.iter().fold(V::ZERO, |sum, &g| sum + g).norm(),
            0.0,
            1e-12,
        );
        for i in 0..4 {
            for direction in [V(1.0, 0.0, 0.0), V(0.0, 1.0, 0.0), V(0.0, 0.0, 1.0)] {
                let mut plus = x;
                let mut minus = x;
                plus[i] = plus[i] + direction * epsilon;
                minus[i] = minus[i] - direction * epsilon;
                let numerical = (tet.constraint(plus, scale, isochoric).unwrap().0
                    - tet.constraint(minus, scale, isochoric).unwrap().0)
                    / (2.0 * epsilon);
                close(numerical, gradient[i].dot(direction), 2e-7);
            }
        }
    }
}

#[test]
fn signed_surface_measure_detects_known_overlap() {
    // Freeze the geometric referee: a strict crossing counts, a coplanar
    // segment or intended endpoint touch does not. Units are metres.
    let face = [V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0), V(0.0, 0.0, 1.0)];
    assert!(edge_crosses_triangle(
        V(-0.01, 0.25, 0.25),
        V(0.01, 0.25, 0.25),
        face
    ));
    assert!(edge_crosses_triangle(
        V(-2e-9, 0.25, 0.25),
        V(2e-9, 0.25, 0.25),
        face
    ));
    assert!(!edge_crosses_triangle(
        V(-0.5e-9, 0.25, 0.25),
        V(0.5e-9, 0.25, 0.25),
        face
    ));
    assert!(!edge_crosses_triangle(
        V(0.0, 0.25, 0.25),
        V(0.01, 0.25, 0.25),
        face
    ));
    assert!(!edge_crosses_triangle(
        V(0.0, 0.25, 0.25),
        V(0.0, 0.4, 0.25),
        face
    ));
    let mut scene = Scene::new(Mode::ZeroGrowth);
    // Initial 0.04 gap, rigid +0.06 translation yields 0.02 overlap.
    // This intentionally changes the support pose for measurement only.
    for id in scene.bodies[0].nodes.clone() {
        scene.nodes[id].x = scene.nodes[id].x + V(0.06, 0.0, 0.0);
    }
    let m = measure(&scene).unwrap();
    close(m[0].penetration, 0.02, 1e-12);
    close(m[1].penetration, 0.02, 1e-12);
    close(m[0].patch, 1.0, 1e-12);
    assert!(m[1].patch > 0.0);
    assert!(m[0].inside_samples > 0 && m[1].inside_samples > 0);
    assert!(m[0].crossing_pairs > 0);
    assert_eq!(m[0].crossing_pairs, m[1].crossing_pairs);
    assert_eq!(m[0].crossing_pairs, crossing_witnesses(&scene).0);
    close(m[0].volume_error, 0.0, 1e-12);
    close(m[1].volume_error, 0.0, 1e-12);
    // The independent referee must see the event projection remove the
    // deliberate overlap, without changing the old crossing predicate.
    crate::contact::project_envelopes(&mut scene.nodes, &scene.bodies[0], &scene.bodies[1])
        .unwrap();
    let repaired = measure(&scene).unwrap();
    assert_eq!(
        repaired[0].crossing_pairs, 0,
        "analytic overlap persisted: {repaired:?}"
    );
}

#[test]
fn invalid_state_and_failed_prediction_do_not_advance() {
    let mut inverted = Scene::new(Mode::ZeroGrowth);
    let ids = inverted.bodies[0].tets[0].ids;
    inverted.nodes[ids[3]].x = inverted.nodes[ids[2]].x;
    assert!(inverted.step().unwrap_err().contains("invalid elastic J"));
    assert_eq!(inverted.tick, 0);

    let mut nonfinite = Scene::new(Mode::ZeroGrowth);
    nonfinite.nodes[13].x.1 = f64::NAN;
    assert!(nonfinite.step().unwrap_err().contains("non-finite"));
    assert_eq!(nonfinite.tick, 0);

    let mut scene = Scene::new(Mode::ZeroGrowth);
    scene.nodes[13].v = V(10.0 / H, 0.0, 0.0);
    let previous: Vec<_> = scene.nodes.iter().map(|n| (n.x, n.v)).collect();
    assert!(scene.step().unwrap_err().contains("rejected"));
    assert_eq!(scene.tick, 0);
    assert_eq!(
        previous,
        scene.nodes.iter().map(|n| (n.x, n.v)).collect::<Vec<_>>()
    );
}

#[test]
fn zero_growth_no_forces_preserves_rest_and_gap() {
    let mut scene = Scene::new(Mode::ZeroGrowth);
    for _ in 0..FRAMES * SUBSTEPS {
        scene.step().unwrap();
    }
    for node in &scene.nodes {
        close((node.x - node.rest).norm(), 0.0, 1e-8);
        close(node.v.norm(), 0.0, 1e-8);
    }
    for m in measure(&scene).unwrap() {
        close(m.volume_error, 0.0, 1e-8);
        assert_eq!(m.penetration, 0.0);
        assert_eq!(m.patch, 0.0);
    }
}

#[test]
fn growth_loads_other_body_and_replays_exactly() {
    let mut scene = Scene::new(Mode::Growth);
    let mut replay = Scene::new(Mode::Growth);
    let mut worst_penetration: f64 = 0.0;
    let mut worst_at = (0, 0);
    for tick in 1..=FRAMES * SUBSTEPS {
        scene.step().unwrap();
        replay.step().unwrap();
        for (a, b) in scene.nodes.iter().zip(&replay.nodes) {
            assert_eq!(a.x, b.x);
            assert_eq!(a.v, b.v);
            if a.inv_mass == 0.0 {
                assert_eq!(a.x, a.rest);
                assert_eq!(a.v, V::ZERO);
            }
        }
        if tick % SUBSTEPS == 0 {
            for (body, m) in measure(&scene).unwrap().into_iter().enumerate() {
                if m.penetration > worst_penetration {
                    worst_penetration = m.penetration;
                    worst_at = (tick / SUBSTEPS, body);
                }
                assert!(m.volume_error.abs() < 0.15, "volume drift {m:?}");
                assert!(m.min_j > 0.1, "nearly collapsed element {m:?}");
            }
        }
    }
    let result = measure(&scene).unwrap();
    assert_eq!(result, measure(&replay).unwrap());
    assert_eq!(scene.tick, FRAMES * SUBSTEPS);
    close(result[0].target, 1.12_f64.powi(3), 1e-12);
    close(result[1].target, 1.44, 1e-12);
    assert!(result[0].volume > 1.20, "A did not grow: {result:?}");
    assert!(
        result[0].patch > 0.02 && result[1].patch > 0.02,
        "no resolved contact: {result:?}"
    );
    assert!(
        result[1].compression > 0.001,
        "B did not compress: {result:?}"
    );
    assert!(
        result[1].bulge_y.max(result[1].bulge_z) > 0.001,
        "B did not bulge: {result:?}"
    );
    assert!(
        worst_penetration < 0.03,
        "excess sampled penetration {worst_penetration} at (frame, body) {worst_at:?}; final metrics {result:?}"
    );

    // Exact historical regression: 0bdcca7 reported 8 cross-body triangle
    // pairs at fixed-rest press frame 120 (t=2 s), with patch areas ~1.084
    // and ~1.023 m², despite all ten distance samples per triangle clearing.
    // The same mesh starts separated by 40 mm and with zero crossings.
    let mut press = Scene::new(Mode::Press);
    let initial = measure(&press).unwrap();
    for body in initial {
        close(body.closest_sample_gap, 0.04, 1e-12);
        assert_eq!(body.crossing_pairs, 0);
        assert_eq!(body.inside_samples, 0);
    }
    for _ in 0..120 * SUBSTEPS {
        press.step().unwrap();
    }
    let hold = measure(&press).unwrap();
    let (crossings, first) = crossing_witnesses(&press);
    assert!(
        hold.iter().all(|body| body.patch > 0.02),
        "press lost contact at frame 120: {hold:?}"
    );
    assert_eq!(
        crossings, 0,
        "press frame 120 t=2s crossed {crossings} triangle pairs, first canonical face pair {first:?}, patch/gap/penetration {hold:?}"
    );
}

#[test]
fn common_snapshot_round_trip_and_rejections() {
    let scene = Scene::new(Mode::Growth);
    let mut bytes = Vec::new();
    crate::snapshot::write(&scene, &mut bytes).unwrap();
    let input = String::from_utf8(bytes).unwrap();
    let parsed = crate::snapshot::read(&input).unwrap();
    assert_eq!(measure(&scene).unwrap(), measure(&parsed).unwrap());
    assert_eq!(
        scene.nodes.iter().map(|n| n.x).collect::<Vec<_>>(),
        parsed.nodes.iter().map(|n| n.x).collect::<Vec<_>>()
    );
    assert!(
        crate::snapshot::read(&input.replace("s939-v1 0 growth", "s939-v1 181 growth")).is_err()
    );
    assert!(crate::snapshot::read(&input.replacen("v 0 0 ", "v 0 1 ", 1)).is_err());
    assert!(crate::snapshot::read(&input.replacen("f 0 ", "f 1 ", 1)).is_err());
    assert!(crate::snapshot::read(&format!("{input}garbage\n")).is_err());
    let mut moved_support = scene.clone();
    moved_support.nodes[0].x.0 += 0.1;
    let mut invalid = Vec::new();
    crate::snapshot::write(&moved_support, &mut invalid).unwrap();
    assert!(
        crate::snapshot::read(std::str::from_utf8(&invalid).unwrap())
            .unwrap_err()
            .contains("support")
    );
}
