use crate::math::{
    SURFACE_SAMPLES, V, closest_triangle, cofactor, det, edges, inside_tet, interpolate, mul_mat,
};
use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

pub const FRAMES: usize = 180;
pub const PRESS_FRAMES: usize = 240;
pub const SUBSTEPS: usize = 4;
pub const ITERATIONS: usize = 12;
pub const H: f64 = 1.0 / (60.0 * SUBSTEPS as f64);
pub const DENSITY: f64 = 1.0;
pub const SHEAR: f64 = 60.0;
pub const BULK: f64 = 600.0;
pub const DAMPING: f64 = 4.0;
pub const MIN_J: f64 = 1e-6;
const N: usize = 2;

#[derive(Clone, Debug)]
pub struct Node {
    pub rest: V,
    pub x: V,
    pub v: V,
    pub mass: f64,
    pub inv_mass: f64,
}

#[derive(Clone, Debug)]
pub struct Tet {
    pub ids: [usize; 4],
    pub rest_volume: f64,
    // Rows of inverse rest-edge matrix, plus the gradient at vertex zero.
    pub rest_grad: [V; 4],
}

#[derive(Clone, Debug)]
pub struct Body {
    pub nodes: Range<usize>,
    pub tets: Vec<Tet>,
    pub surface: Vec<[usize; 3]>,
    pub interface: Vec<[usize; 3]>,
    pub interface_nodes: Vec<usize>,
    pub rest_extent: V,
    pub rest_volume: f64,
    pub outward_x: f64,
}

#[derive(Clone, Debug)]
pub struct Scene {
    pub nodes: Vec<Node>,
    pub bodies: [Body; 2],
    pub tick: usize,
    pub mode: Mode,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Growth,
    ZeroGrowth,
    Press,
}

impl Mode {
    pub fn name(self) -> &'static str {
        match self {
            Self::Growth => "growth",
            Self::ZeroGrowth => "zero-growth",
            Self::Press => "press",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "growth" => Some(Self::Growth),
            "zero-growth" => Some(Self::ZeroGrowth),
            "press" => Some(Self::Press),
            _ => None,
        }
    }

    pub fn frames(self) -> usize {
        if self == Self::Press {
            PRESS_FRAMES
        } else {
            FRAMES
        }
    }

    pub fn shift(self, body: usize, tick: usize) -> f64 {
        if self != Self::Press {
            return 0.0;
        }
        fn smooth(u: f64) -> f64 {
            let u = u.clamp(0.0, 1.0);
            u * u * (3.0 - 2.0 * u)
        }
        let t = tick as f64 * H;
        let displacement = 0.08 * (smooth((t - 0.25) / 1.25) - smooth((t - 2.0) / 1.25));
        if body == 0 {
            displacement
        } else {
            -displacement
        }
    }

    // Report timings by prescribed physical phase, using integer frame boundaries.
    pub fn phase(self, frame: usize) -> usize {
        match self {
            Self::Growth if frame > 135 => 2,
            Self::Growth if frame > 15 => 1,
            Self::Press if frame > 195 => 4,
            Self::Press if frame > 120 => 3,
            Self::Press if frame > 90 => 2,
            Self::Press if frame > 15 => 1,
            _ => 0,
        }
    }
}

pub fn growth(tick: usize, grow: bool) -> f64 {
    if !grow {
        return 1.0;
    }
    let u = ((tick as f64 * H - 0.25) / 2.0).clamp(0.0, 1.0);
    // Smoothstep avoids a discontinuous growth rate at either end.
    1.0 + 0.12 * u * u * (3.0 - 2.0 * u)
}

fn grid_id(offset: usize, [i, j, k]: [usize; 3]) -> usize {
    offset + (i * (N + 1) + j) * (N + 1) + k
}

fn make_body(nodes: &mut Vec<Node>, lo: V, extent: V, outward_x: f64) -> Body {
    let offset = nodes.len();
    for i in 0..=N {
        for j in 0..=N {
            for k in 0..=N {
                let rest = lo
                    + V(
                        extent.0 * i as f64 / N as f64,
                        extent.1 * j as f64 / N as f64,
                        extent.2 * k as f64 / N as f64,
                    );
                nodes.push(Node {
                    rest,
                    x: rest,
                    v: V::ZERO,
                    mass: 0.0,
                    inv_mass: 0.0,
                });
            }
        }
    }
    let end = nodes.len();
    let mut tets = Vec::new();
    // Freudenthal triangulation: all six axis permutations per cell.
    // Neighboring cells share the same face diagonals.
    let permutations = [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
    ];
    let mut faces: BTreeMap<[usize; 3], (usize, [usize; 3])> = BTreeMap::new();
    for i in 0..N {
        for j in 0..N {
            for k in 0..N {
                for permutation in permutations {
                    let mut corner = [i, j, k];
                    let mut ids = [grid_id(offset, corner); 4];
                    for (step, axis) in permutation.into_iter().enumerate() {
                        corner[axis] += 1;
                        ids[step + 1] = grid_id(offset, corner);
                    }
                    if det(edges(ids.map(|id| nodes[id].rest))) < 0.0 {
                        ids.swap(2, 3);
                    }
                    let rest_edges = edges(ids.map(|id| nodes[id].rest));
                    let determinant = det(rest_edges);
                    assert!(determinant > 0.0);
                    let [g1, g2, g3] = cofactor(rest_edges).map(|g| g / determinant);
                    let rest_volume = determinant / 6.0;
                    for id in ids {
                        nodes[id].mass += DENSITY * rest_volume / 4.0;
                    }
                    tets.push(Tet {
                        ids,
                        rest_volume,
                        rest_grad: [-(g1 + g2 + g3), g1, g2, g3],
                    });
                    let [a, b, c, d] = ids;
                    for face in [[b, c, d], [a, d, c], [a, b, d], [a, c, b]] {
                        let mut key = face;
                        key.sort_unstable();
                        faces
                            .entry(key)
                            .and_modify(|e| e.0 += 1)
                            .or_insert((1, face));
                    }
                }
            }
        }
    }
    let rear_i = if outward_x > 0.0 { 0 } else { N };
    let front_i = N - rear_i;
    let x_index = |id: usize| (id - offset) / ((N + 1) * (N + 1));
    for (id, node) in nodes.iter_mut().enumerate().take(end).skip(offset) {
        if x_index(id) != rear_i {
            node.inv_mass = 1.0 / node.mass;
        }
    }
    let surface: Vec<_> = faces
        .into_values()
        .filter_map(|(count, face)| (count == 1).then_some(face))
        .collect();
    let interface: Vec<_> = surface
        .iter()
        .copied()
        .filter(|face| face.iter().all(|&id| x_index(id) == front_i))
        .collect();
    let interface_nodes = interface
        .iter()
        .flatten()
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let rest_volume = tets.iter().map(|tet| tet.rest_volume).sum();
    Body {
        nodes: offset..end,
        tets,
        surface,
        interface,
        interface_nodes,
        rest_extent: extent,
        rest_volume,
        outward_x,
    }
}

impl Tet {
    pub fn deformation(&self, x: [V; 4], scale: f64) -> [V; 3] {
        let [g1, g2, g3] = [self.rest_grad[1], self.rest_grad[2], self.rest_grad[3]];
        let [a, b, c] = edges(x);
        [
            (a * g1.0 + b * g2.0 + c * g3.0) / scale,
            (a * g1.1 + b * g2.1 + c * g3.1) / scale,
            (a * g1.2 + b * g2.2 + c * g3.2) / scale,
        ]
    }

    pub fn constraint(
        &self,
        x: [V; 4],
        scale: f64,
        deviatoric: bool,
    ) -> Result<(f64, [V; 4]), String> {
        let f = self.deformation(x, scale);
        let j = det(f);
        if !j.is_finite() || j <= MIN_J {
            return Err(format!("invalid elastic determinant J={j}"));
        }
        let cof = cofactor(f);
        if !deviatoric {
            return Ok((j - 1.0, self.rest_grad.map(|g| mul_mat(cof, g) / scale)));
        }
        // Isochoric Neo-Hookean invariant Ibar = J^(-2/3) tr(F^T F).
        // C = sqrt(Ibar - 3), so elastic energy is shear * Vg * C^2 / 2.
        let i1 = f.iter().map(|&column| column.norm2()).sum::<f64>();
        let j_factor = j.powf(-2.0 / 3.0);
        let squared = j_factor * i1 - 3.0;
        if !squared.is_finite() || squared < -1e-10 {
            return Err(format!("invalid isochoric invariant {squared}"));
        }
        if squared <= 1e-12 {
            return Ok((0.0, [V::ZERO; 4]));
        }
        let c = squared.sqrt();
        let gradient_columns =
            std::array::from_fn(|k| (f[k] - cof[k] * (i1 / (3.0 * j))) * (j_factor / c));
        Ok((
            c,
            self.rest_grad.map(|g| mul_mat(gradient_columns, g) / scale),
        ))
    }
}

fn project_elastic(
    nodes: &mut [Node],
    tet: &Tet,
    scale: f64,
    deviatoric: bool,
    lambda: &mut f64,
) -> Result<(), String> {
    let (c, gradient) = tet.constraint(tet.ids.map(|id| nodes[id].x), scale, deviatoric)?;
    if deviatoric && c == 0.0 {
        *lambda = 0.0;
        return Ok(());
    }
    let modulus = if deviatoric { SHEAR } else { BULK };
    let alpha = 1.0 / (modulus * tet.rest_volume * scale.powi(3) * H * H);
    let w = tet.ids.map(|id| nodes[id].inv_mass);
    let denominator = alpha + (0..4).map(|i| w[i] * gradient[i].norm2()).sum::<f64>();
    let delta = (-c - alpha * *lambda) / denominator;
    if !delta.is_finite() || gradient.iter().any(|g| !g.finite()) {
        return Err("non-finite elastic correction".into());
    }
    *lambda += delta;
    for i in 0..4 {
        nodes[tet.ids[i]].x = nodes[tet.ids[i]].x + gradient[i] * (w[i] * delta);
    }
    Ok(())
}

// Project a point along x onto a triangle in the opposing interface's yz
// footprint. The normalized triangle normal and barycentric weights linearize
// the gap at the interface. Unilateral, frictionless, zero compliance.
fn contact_vertex(nodes: &mut [Node], id: usize, other: &Body) -> Result<(), String> {
    let p = nodes[id].x;
    let mut deepest = None;
    for &face in &other.interface {
        let [a, b, c] = face.map(|j| nodes[j].x);
        let n = (b - a).cross(c - a);
        if !n.finite() || n.0 * other.outward_x <= 1e-10 {
            return Err("interface triangle folded in yz projection".into());
        }
        let q = p - a;
        let v = (q.1 * (c.2 - a.2) - q.2 * (c.1 - a.1)) / n.0;
        let w = ((b.1 - a.1) * q.2 - (b.2 - a.2) * q.1) / n.0;
        let u = 1.0 - v - w;
        if u.min(v).min(w) < -1e-10 {
            continue;
        }
        let normal = n / n.norm();
        let gap = (p - a).dot(normal);
        if gap < 0.0
            && deepest
                .as_ref()
                .is_none_or(|&(old_gap, _, _, _)| gap < old_gap)
        {
            deepest = Some((gap, face, [u, v, w], normal));
        }
    }
    if let Some((gap, face, barycentric, normal)) = deepest {
        let w = nodes[id].inv_mass;
        let face_weights = face.map(|j| nodes[j].inv_mass);
        let denominator = w
            + (0..3)
                .map(|i| face_weights[i] * barycentric[i].powi(2))
                .sum::<f64>();
        if !denominator.is_finite() || denominator <= 0.0 {
            return Err("invalid contact effective mass".into());
        }
        let correction = normal * (-gap / denominator);
        nodes[id].x = nodes[id].x + correction * w;
        for i in 0..3 {
            nodes[face[i]].x = nodes[face[i]].x - correction * (face_weights[i] * barycentric[i]);
        }
    }
    Ok(())
}

// The first facing-vertex pass misses intersections between coarse face
// witnesses and near the interface rim. Project penetrating surface samples
// on both bodies against the closest point of the full opposing boundary.
fn contact_samples(nodes: &mut [Node], source: &Body, other: &Body) -> Result<(), String> {
    fn bounds(nodes: &[Node], body: &Body) -> (V, V) {
        let first = nodes[body.nodes.start].x;
        body.nodes.clone().fold((first, first), |(lo, hi), id| {
            (lo.min(nodes[id].x), hi.max(nodes[id].x))
        })
    }
    let (mut lo, mut hi) = bounds(nodes, other);
    for &face in &source.surface {
        for source_weights in SURFACE_SAMPLES {
            let p = interpolate(face.map(|id| nodes[id].x), source_weights);
            if p.0 < lo.0 || p.0 > hi.0 || p.1 < lo.1 || p.1 > hi.1 || p.2 < lo.2 || p.2 > hi.2 {
                continue;
            }
            if !other
                .tets
                .iter()
                .any(|tet| inside_tet(p, tet.ids.map(|id| nodes[id].x)))
            {
                continue;
            }
            let mut nearest = None;
            let mut best_squared = f64::INFINITY;
            for &target in &other.surface {
                let (q, bary) = closest_triangle(p, target.map(|id| nodes[id].x));
                let squared = (q - p).norm2();
                if squared < best_squared {
                    best_squared = squared;
                    nearest = Some((target, q, bary));
                }
            }
            let (target, q, target_weights) = nearest.ok_or("no valid closest contact triangle")?;
            // q-p is the outward penetration vector. Points already on the
            // boundary need no projection; avoid a zero normal.
            if best_squared <= 1e-18 {
                continue;
            }
            let denominator = (0..3)
                .map(|i| {
                    nodes[face[i]].inv_mass * source_weights[i].powi(2)
                        + nodes[target[i]].inv_mass * target_weights[i].powi(2)
                })
                .sum::<f64>();
            if !denominator.is_finite() || denominator <= 0.0 {
                return Err("invalid sampled contact effective mass".into());
            }
            let correction = (q - p) / denominator;
            for i in 0..3 {
                nodes[face[i]].x =
                    nodes[face[i]].x + correction * (nodes[face[i]].inv_mass * source_weights[i]);
                nodes[target[i]].x = nodes[target[i]].x
                    - correction * (nodes[target[i]].inv_mass * target_weights[i]);
            }
            (lo, hi) = bounds(nodes, other);
        }
    }
    Ok(())
}

impl Scene {
    pub fn new(mode: Mode) -> Self {
        let mut nodes = Vec::new();
        let a = make_body(&mut nodes, V(-1.02, -0.5, -0.5), V(1.0, 1.0, 1.0), 1.0);
        let b = make_body(&mut nodes, V(0.02, -0.6, -0.6), V(1.0, 1.2, 1.2), -1.0);
        Self {
            nodes,
            bodies: [a, b],
            tick: 0,
            mode,
        }
    }

    pub fn scale(&self, body: usize, tick: usize) -> f64 {
        growth(tick, self.mode == Mode::Growth && body == 0)
    }

    pub fn validate_volume_state(&self, tick: usize) -> Result<(), String> {
        if self
            .nodes
            .iter()
            .any(|node| !node.x.finite() || !node.v.finite())
        {
            return Err("non-finite node state".into());
        }
        for (body_index, body) in self.bodies.iter().enumerate() {
            let scale = self.scale(body_index, tick);
            for (tet_index, tet) in body.tets.iter().enumerate() {
                let j = det(tet.deformation(tet.ids.map(|id| self.nodes[id].x), scale));
                if !j.is_finite() || j <= MIN_J {
                    return Err(format!(
                        "body {body_index} tet {tet_index}: invalid elastic J={j}"
                    ));
                }
            }
        }
        Ok(())
    }

    pub fn validate(&self, tick: usize) -> Result<(), String> {
        self.validate_volume_state(tick)?;
        for (body_index, body) in self.bodies.iter().enumerate() {
            for &face in &body.interface {
                let [a, b, c] = face.map(|id| self.nodes[id].x);
                let n = (b - a).cross(c - a);
                if !n.finite() || n.0 * body.outward_x <= 1e-10 {
                    return Err(format!("body {body_index}: folded interface"));
                }
            }
        }
        Ok(())
    }

    fn solve(&mut self, next: usize) -> Result<(), String> {
        let mut lambdas = self.bodies.each_ref().map(|b| vec![[0.0; 2]; b.tets.len()]);
        for _ in 0..ITERATIONS {
            for (index, body) in self.bodies.iter().enumerate() {
                let scale = growth(next, self.mode == Mode::Growth && index == 0);
                for (tet_index, tet) in body.tets.iter().enumerate() {
                    let lambda = &mut lambdas[index][tet_index];
                    project_elastic(&mut self.nodes, tet, scale, false, &mut lambda[0])?;
                    project_elastic(&mut self.nodes, tet, scale, true, &mut lambda[1])?;
                }
            }
            for source in 0..2 {
                for &id in &self.bodies[source].interface_nodes {
                    contact_vertex(&mut self.nodes, id, &self.bodies[1 - source])?;
                }
                contact_samples(
                    &mut self.nodes,
                    &self.bodies[source],
                    &self.bodies[1 - source],
                )?;
            }
            self.validate(next)?;
        }
        crate::contact::project_envelopes(&mut self.nodes, &self.bodies[0], &self.bodies[1])?;
        self.validate(next)?;
        Ok(())
    }

    pub fn step(&mut self) -> Result<(), String> {
        self.validate(self.tick)?;
        let previous: Vec<_> = self.nodes.iter().map(|node| (node.x, node.v)).collect();
        let next = self.tick + 1;
        for (body_index, body) in self.bodies.iter().enumerate() {
            let shift = V(self.mode.shift(body_index, next), 0.0, 0.0);
            for id in body.nodes.clone() {
                let node = &mut self.nodes[id];
                if node.inv_mass > 0.0 {
                    node.x = node.x + node.v * H;
                } else {
                    node.x = node.rest + shift;
                }
            }
        }
        let result = self
            .validate(next)
            .and_then(|()| self.solve(next))
            .and_then(|()| {
                for (node, &(x, _)) in self.nodes.iter_mut().zip(&previous) {
                    node.v = (node.x - x) * ((-DAMPING * H).exp() / H);
                }
                self.validate(next)
            });
        if let Err(error) = result {
            for (node, &(x, v)) in self.nodes.iter_mut().zip(&previous) {
                node.x = x;
                node.v = v;
            }
            return Err(format!("substep {next} rejected: {error}"));
        }
        self.tick = next;
        Ok(())
    }
}
