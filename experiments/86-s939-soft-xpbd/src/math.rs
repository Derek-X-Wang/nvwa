use std::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V(pub f64, pub f64, pub f64);

impl V {
    pub const ZERO: Self = Self(0.0, 0.0, 0.0);

    pub fn dot(self, b: Self) -> f64 {
        self.0 * b.0 + self.1 * b.1 + self.2 * b.2
    }

    pub fn cross(self, b: Self) -> Self {
        Self(
            self.1 * b.2 - self.2 * b.1,
            self.2 * b.0 - self.0 * b.2,
            self.0 * b.1 - self.1 * b.0,
        )
    }

    pub fn norm2(self) -> f64 {
        self.dot(self)
    }

    pub fn norm(self) -> f64 {
        self.norm2().sqrt()
    }

    pub fn finite(self) -> bool {
        self.0.is_finite() && self.1.is_finite() && self.2.is_finite()
    }

    pub fn min(self, b: Self) -> Self {
        Self(self.0.min(b.0), self.1.min(b.1), self.2.min(b.2))
    }

    pub fn max(self, b: Self) -> Self {
        Self(self.0.max(b.0), self.1.max(b.1), self.2.max(b.2))
    }
}

impl Add for V {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self(self.0 + b.0, self.1 + b.1, self.2 + b.2)
    }
}
impl Sub for V {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        Self(self.0 - b.0, self.1 - b.1, self.2 - b.2)
    }
}
impl Mul<f64> for V {
    type Output = Self;
    fn mul(self, k: f64) -> Self {
        Self(self.0 * k, self.1 * k, self.2 * k)
    }
}
impl Div<f64> for V {
    type Output = Self;
    fn div(self, k: f64) -> Self {
        self * (1.0 / k)
    }
}
impl Neg for V {
    type Output = Self;
    fn neg(self) -> Self {
        self * -1.0
    }
}

pub fn mul_mat(columns: [V; 3], v: V) -> V {
    columns[0] * v.0 + columns[1] * v.1 + columns[2] * v.2
}

pub fn det(columns: [V; 3]) -> f64 {
    columns[0].dot(columns[1].cross(columns[2]))
}

pub fn cofactor([a, b, c]: [V; 3]) -> [V; 3] {
    [b.cross(c), c.cross(a), a.cross(b)]
}

pub fn edges([a, b, c, d]: [V; 4]) -> [V; 3] {
    [b - a, c - a, d - a]
}

// Vertices, edge midpoints, centroid and the three patch quadrature samples.
pub const SURFACE_SAMPLES: [[f64; 3]; 10] = [
    [1.0, 0.0, 0.0],
    [0.0, 1.0, 0.0],
    [0.0, 0.0, 1.0],
    [0.5, 0.5, 0.0],
    [0.0, 0.5, 0.5],
    [0.5, 0.0, 0.5],
    [1.0 / 3.0; 3],
    [2.0 / 3.0, 1.0 / 6.0, 1.0 / 6.0],
    [1.0 / 6.0, 2.0 / 3.0, 1.0 / 6.0],
    [1.0 / 6.0, 1.0 / 6.0, 2.0 / 3.0],
];

pub fn interpolate([a, b, c]: [V; 3], [u, v, w]: [f64; 3]) -> V {
    a * u + b * v + c * w
}

// Closest point on the closed triangle and its barycentric weights.
pub fn closest_triangle(p: V, triangle @ [a, b, c]: [V; 3]) -> (V, [f64; 3]) {
    let ab = b - a;
    let ac = c - a;
    let q = p - a;
    let normal = ab.cross(ac);
    let n2 = normal.norm2();
    if n2 > 0.0 {
        let v = q.cross(ac).dot(normal) / n2;
        let w = ab.cross(q).dot(normal) / n2;
        if v >= 0.0 && w >= 0.0 && v + w <= 1.0 {
            let weights = [1.0 - v - w, v, w];
            return (interpolate(triangle, weights), weights);
        }
    }
    let mut best = (a, [1.0, 0.0, 0.0]);
    for (i, j) in [(0, 1), (1, 2), (2, 0)] {
        let e = triangle[j] - triangle[i];
        let t = if e.norm2() > 0.0 {
            ((p - triangle[i]).dot(e) / e.norm2()).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let mut weights = [0.0; 3];
        weights[i] = 1.0 - t;
        weights[j] = t;
        let point = interpolate(triangle, weights);
        if (p - point).norm2() < (p - best.0).norm2() {
            best = (point, weights);
        }
    }
    best
}

// Squared distance to the closed triangle. Interior plane projection or
// closest point on an edge; no assumption that the surface is convex.
pub fn triangle_distance2(p: V, [a, b, c]: [V; 3]) -> f64 {
    let ab = b - a;
    let ac = c - a;
    let q = p - a;
    let normal = ab.cross(ac);
    let n2 = normal.norm2();
    if n2 > 0.0 {
        let v = q.cross(ac).dot(normal) / n2;
        let w = ab.cross(q).dot(normal) / n2;
        if v >= 0.0 && w >= 0.0 && v + w <= 1.0 {
            return q.dot(normal).powi(2) / n2;
        }
    }
    [(a, b), (b, c), (c, a)]
        .into_iter()
        .map(|(u, v)| {
            let e = v - u;
            let t = if e.norm2() > 0.0 {
                ((p - u).dot(e) / e.norm2()).clamp(0.0, 1.0)
            } else {
                0.0
            };
            (p - (u + e * t)).norm2()
        })
        .fold(f64::INFINITY, f64::min)
}

pub fn inside_tet(p: V, tetra: [V; 4]) -> bool {
    let columns = edges(tetra);
    let determinant = det(columns);
    let cof = cofactor(columns);
    let q = p - tetra[0];
    let b = cof[0].dot(q) / determinant;
    let c = cof[1].dot(q) / determinant;
    let d = cof[2].dot(q) / determinant;
    let a = 1.0 - b - c - d;
    [a, b, c, d].into_iter().all(|w| w >= -1e-10)
}

// Strict edge penetration through a triangle plane (excludes coplanar touch
// and segment endpoints within 1 nm of the plane). A crossing witness, not
// an exhaustive exact intersection predicate.
pub fn edge_crosses_triangle(p: V, q: V, [a, b, c]: [V; 3]) -> bool {
    let ab = b - a;
    let ac = c - a;
    let n = ab.cross(ac);
    let length = n.norm();
    if length == 0.0 || !length.is_finite() {
        return false;
    }
    let dp = (p - a).dot(n) / length;
    let dq = (q - a).dot(n) / length;
    if !((dp > 1e-9 && dq < -1e-9) || (dp < -1e-9 && dq > 1e-9)) {
        return false;
    }
    let r = p + (q - p) * (dp / (dp - dq)) - a;
    let v = r.cross(ac).dot(n) / n.norm2();
    let w = ab.cross(r).dot(n) / n.norm2();
    v >= -1e-10 && w >= -1e-10 && v + w <= 1.0 + 1e-10
}
