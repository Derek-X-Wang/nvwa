use crate::math::V;
use crate::solver::{Mode, SUBSTEPS, Scene};
use std::io::Write;

pub fn write(scene: &Scene, mut out: impl Write) -> std::io::Result<()> {
    writeln!(
        out,
        "s939-v1 {} {}",
        scene.tick / SUBSTEPS,
        scene.mode.name()
    )?;
    for (body_id, body) in scene.bodies.iter().enumerate() {
        let offset = body.nodes.start;
        for id in body.nodes.clone() {
            let V(x, y, z) = scene.nodes[id].x;
            writeln!(
                out,
                "v {body_id} {} {x:.17e} {y:.17e} {z:.17e}",
                id - offset
            )?;
        }
        for face in &body.surface {
            let [a, b, c] = face.map(|id| id - offset);
            writeln!(out, "f {body_id} {a} {b} {c}")?;
        }
        for tet in &body.tets {
            let [a, b, c, d] = tet.ids.map(|id| id - offset);
            writeln!(out, "t {body_id} {a} {b} {c} {d}")?;
        }
    }
    out.flush()
}

// A common postprocessor can measure B without using A's contact solver.
// Canonical node IDs and topology are part of the fixed benchmark contract.
pub fn read(input: &str) -> Result<Scene, String> {
    let mut lines = input.lines();
    let header: Vec<_> = lines
        .next()
        .ok_or("missing snapshot header")?
        .split_whitespace()
        .collect();
    let ["s939-v1", frame, mode] = header.as_slice() else {
        return Err("expected s939-v1 FRAME growth|zero-growth|press".into());
    };
    let frame = frame.parse::<usize>().map_err(|_| "invalid frame")?;
    let mode = Mode::parse(mode).ok_or("invalid benchmark mode")?;
    if frame > mode.frames() {
        return Err("frame outside benchmark schedule".into());
    }
    let mut scene = Scene::new(mode);
    scene.tick = frame * SUBSTEPS;
    for (body_id, body) in scene.bodies.iter().enumerate() {
        let offset = body.nodes.start;
        for id in body.nodes.clone() {
            let fields: Vec<_> = lines
                .next()
                .ok_or("missing vertex")?
                .split_whitespace()
                .collect();
            let ["v", b, vertex, x, y, z] = fields.as_slice() else {
                return Err("invalid vertex record".into());
            };
            if b.parse::<usize>().ok() != Some(body_id)
                || vertex.parse::<usize>().ok() != Some(id - offset)
            {
                return Err("vertex IDs are out of order".into());
            }
            let p = V(
                x.parse().map_err(|_| "invalid x")?,
                y.parse().map_err(|_| "invalid y")?,
                z.parse().map_err(|_| "invalid z")?,
            );
            if !p.finite() {
                return Err("non-finite vertex".into());
            }
            if scene.nodes[id].inv_mass == 0.0
                && (p - scene.nodes[id].rest - V(mode.shift(body_id, scene.tick), 0.0, 0.0)).norm()
                    > 1e-6
            {
                return Err(format!(
                    "body {body_id} vertex {} moved off its prescribed support",
                    id - offset
                ));
            }
            scene.nodes[id].x = p;
        }
        for face in &body.surface {
            let [a, b, c] = face.map(|id| id - offset);
            let expected = format!("f {body_id} {a} {b} {c}");
            if lines.next() != Some(expected.as_str()) {
                return Err("boundary triangle topology/order differs from benchmark".into());
            }
        }
        for tet in &body.tets {
            let [a, b, c, d] = tet.ids.map(|id| id - offset);
            let expected = format!("t {body_id} {a} {b} {c} {d}");
            if lines.next() != Some(expected.as_str()) {
                return Err("tetrahedron topology/order differs from benchmark".into());
            }
        }
    }
    if lines.next().is_some() {
        return Err("unexpected trailing snapshot records".into());
    }
    scene.validate_volume_state(scene.tick)?;
    Ok(scene)
}
