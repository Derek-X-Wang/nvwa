// Dependency-free classical XPBD on matched indexed radial triangle frames.
// Coordinates are metres, Y up. No asset loading or filesystem access.
export const SETTINGS = Object.freeze({
  dt: 1 / 300,
  iterations: 5,
  gravity: 9.81,
  damping: 3,
  density: 0.20,
  stretchStiffness: 400,
  bendStiffness: 1,
  bodyGap: 0.002,
});

function require(condition, message) {
  if (!condition) throw new Error(message);
}

function finite(points) {
  return Array.from(points).every(Number.isFinite);
}

function distance(points, a, b) {
  return Math.hypot(points[3 * a] - points[3 * b],
    points[3 * a + 1] - points[3 * b + 1],
    points[3 * a + 2] - points[3 * b + 2]);
}

function triangleArea(points, a, b, c) {
  const ax = points[3 * b] - points[3 * a];
  const ay = points[3 * b + 1] - points[3 * a + 1];
  const az = points[3 * b + 2] - points[3 * a + 2];
  const bx = points[3 * c] - points[3 * a];
  const by = points[3 * c + 1] - points[3 * a + 1];
  const bz = points[3 * c + 2] - points[3 * a + 2];
  return 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
}

function edgeKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function constraints(scene, bendingScale) {
  const count = scene.rest.length / 3;
  const mass = new Float64Array(count);
  const adjacency = new Map();
  for (const [a, b, c] of scene.triangles) {
    require([a, b, c].every(i => Number.isInteger(i) && i >= 0 && i < count)
      && new Set([a, b, c]).size === 3, 'Invalid cloth face');
    const area = triangleArea(scene.rest, a, b, c);
    require(area > 1e-12, 'Degenerate cloth rest face');
    for (const i of [a, b, c]) mass[i] += SETTINGS.density * area / 3;
    for (const [i, j, opposite] of [[a, b, c], [b, c, a], [c, a, b]]) {
      const key = edgeKey(i, j);
      if (!adjacency.has(key)) adjacency.set(key, []);
      adjacency.get(key).push(opposite);
    }
  }
  require(scene.edges.length === adjacency.size, 'Original edge coverage differs');
  const seen = new Set();
  const alpha = 1 / (SETTINGS.stretchStiffness * SETTINGS.dt ** 2);
  const stretch = scene.edges.map(({ a, b, length }) => {
    const key = edgeKey(a, b);
    require(adjacency.has(key) && !seen.has(key), 'Original edge index differs');
    require(length > 0 && Math.abs(distance(scene.rest, a, b) - length) <= 2e-9,
      'Original rest edge length differs');
    seen.add(key);
    return { a: a * 3, b: b * 3, wa: a, wb: b, length, alpha, lambda: 0 };
  });
  // An opposite-vertex distance across each internal hinge is a small
  // bending surrogate. It also couples in-plane deformation; it is not
  // an exact dihedral energy or calibrated fabric bending modulus.
  const bendAlpha = 1 / (SETTINGS.bendStiffness * bendingScale * SETTINGS.dt ** 2);
  const bend = [];
  for (const opposite of adjacency.values()) {
    require(opposite.length === 1 || opposite.length === 2, 'Non-manifold cloth edge');
    if (opposite.length === 2) {
      const [a, b] = opposite;
      const length = distance(scene.rest, a, b);
      require(length > 1e-10, 'Degenerate rest hinge');
      bend.push({ a: a * 3, b: b * 3, wa: a, wb: b, length, alpha: bendAlpha, lambda: 0 });
    }
  }
  const inverseMass = mass.map((m, i) => {
    require(m > 0, 'Unreferenced garment vertex');
    return scene.pins.has(i) ? 0 : 1 / m;
  });
  return { stretch, bend, inverseMass };
}

// XPBD distance constraint, with the multiplier accumulated within one step.
// The compliance is 1/k, so a fourfold stiffness is one quarter compliance.
export function projectDistance(points, inverseMass, constraint) {
  const { a, b, wa, wb, length, alpha } = constraint;
  const w0 = inverseMass[wa], w1 = inverseMass[wb];
  if (w0 + w1 === 0) return;
  const dx = points[b] - points[a];
  const dy = points[b + 1] - points[a + 1];
  const dz = points[b + 2] - points[a + 2];
  const current = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (current < 1e-12) return;
  const dl = (length - current - alpha * constraint.lambda) / (w0 + w1 + alpha);
  constraint.lambda += dl;
  const first = w0 * dl / current, second = w1 * dl / current;
  points[a] -= first * dx;
  points[a + 1] -= first * dy;
  points[a + 2] -= first * dz;
  points[b] += second * dx;
  points[b + 1] += second * dy;
  points[b + 2] += second * dz;
}

// The archived collider is a closed radial triangle graph. Index the two
// actual triangles in each angular/height wedge. No analytic circle,
// capsule, signed-distance volume or independently normalized geometry.
export class TriangleBody {
  constructor(points, triangles) {
    this.points = new Float64Array(points);
    this.sectors = 1;
    while (points[3 * this.sectors + 1] === points[1]) this.sectors++;
    const rings = (points.length / 3 - 2) / this.sectors;
    require(Number.isInteger(rings) && rings >= 2 && this.sectors >= 8,
      'Expected closed ring-indexed triangular body');
    this.heights = Array.from({ length: rings }, (_, i) => points[3 * i * this.sectors + 1]);
    this.wedges = Array.from({ length: (rings - 1) * this.sectors }, () => []);
    for (let ring = 0; ring < rings; ring++) {
      require(ring === 0 || this.heights[ring] > this.heights[ring - 1], 'Body heights not ordered');
      for (let j = 0; j < this.sectors; j++) {
        const i = 3 * (ring * this.sectors + j);
        const angle = 2 * Math.PI * j / this.sectors;
        const r = Math.hypot(points[i], points[i + 2]);
        require(points[i + 1] === this.heights[ring] && r > 0
          && Math.hypot(points[i] - r * Math.cos(angle), points[i + 2] - r * Math.sin(angle)) < 2e-9,
        'Body index-to-ray correspondence differs');
      }
    }
    const bodyEdges = new Map();
    for (const face of triangles) {
      require(face.length === 3 && face.every(i => Number.isInteger(i) && i >= 0
        && i < points.length / 3) && new Set(face).size === 3, 'Invalid body triangle');
      const [a, b, c] = face;
      for (const [i, j] of [[a,b], [b,c], [c,a]]) {
        const k = edgeKey(i,j);
        const existing = bodyEdges.get(k) ?? [0, 0];
        existing[0]++;
        existing[1] += i < j ? 1 : -1;
        bodyEdges.set(k, existing);
      }
      const ys = face.map(i => points[3 * i + 1]);
      if (Math.min(...ys) === Math.max(...ys)) continue; // caps
      const low = Math.min(...face.map(i => Math.floor(i / this.sectors)));
      const cols = [...new Set(face.map(i => i % this.sectors))];
      require(cols.length === 2 && face.every(i => i < rings * this.sectors),
        'Body side has unexpected indexing');
      const col = cols.find(j => cols.includes((j + 1) % this.sectors));
      require(col !== undefined && low < rings - 1, 'Invalid body wedge');
      this.wedges[low * this.sectors + col].push(face.map(i => 3 * i));
    }
    require([...bodyEdges.values()].every(([count, direction]) => count === 2 && direction === 0),
      'Body must be closed, consistently oriented');
    require(this.wedges.every(w => w.length === 2), 'Every wedge must have its two indexed triangles');
  }

  setFrame(from, to, alpha) {
    require(from.length === this.points.length && to.length === from.length, 'Body frame count changed');
    for (let i = 0; i < from.length; i++) this.points[i] = from[i] + alpha * (to[i] - from[i]);
  }

  // Intersection of the horizontal ray (0,y,0)+r*(dx,0,dz) with a triangle.
  rayTriangle(y, dx, dz, [a,b,c]) {
    const p = this.points;
    const ex = p[b] - p[a], ey = p[b+1] - p[a+1], ez = p[b+2] - p[a+2];
    const fx = p[c] - p[a], fy = p[c+1] - p[a+1], fz = p[c+2] - p[a+2];
    const hx = -dz * fy, hy = dz * fx - dx * fz, hz = dx * fy;
    const det = ex * hx + ey * hy + ez * hz;
    if (Math.abs(det) < 1e-14) return -1;
    const tx = -p[a], ty = y - p[a+1], tz = -p[a+2];
    const u = (tx * hx + ty * hy + tz * hz) / det;
    if (u < -1e-8 || u > 1 + 1e-8) return -1;
    const qx = ty * ez - tz * ey, qy = tz * ex - tx * ez, qz = tx * ey - ty * ex;
    const v = (dx * qx + dz * qz) / det;
    if (v < -1e-8 || u + v > 1 + 1e-8) return -1;
    const radius = (fx * qx + fy * qy + fz * qz) / det;
    return radius >= 0 ? radius : -1;
  }

  radius(y, dx, dz) {
    const heights = this.heights;
    if (y < heights[0] || y > heights[heights.length - 1]) return -1;
    let lo = 0, hi = heights.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (y < heights[m]) hi = m; else lo = m;
    }
    const angle = (Math.atan2(dz, dx) + 2 * Math.PI) % (2 * Math.PI);
    const sector = Math.floor(angle * this.sectors / (2 * Math.PI)) % this.sectors;
    // Neighboring wedges handle a ray on a rounded shared boundary.
    for (let offset = 0; offset < 3; offset++) {
      const j = (sector + (offset === 0 ? 0 : offset === 1 ? -1 : 1) + this.sectors) % this.sectors;
      const [a,b] = this.wedges[lo * this.sectors + j];
      const hit = Math.max(this.rayTriangle(y, dx, dz, a), this.rayTriangle(y, dx, dz, b));
      if (hit >= 0) return hit;
    }
    throw new Error('Body ray missed corresponding triangle wedge');
  }

  gap(points, i) {
    const x = points[i], z = points[i+2];
    const r = Math.hypot(x,z);
    const surface = this.radius(points[i+1], r > 1e-12 ? x/r : 1, r > 1e-12 ? z/r : 0);
    return surface < 0 ? Infinity : r - surface;
  }

  project(points, i) {
    const x = points[i], z = points[i+2];
    const r = Math.hypot(x,z);
    const dx = r > 1e-12 ? x/r : 1, dz = r > 1e-12 ? z/r : 0;
    const surface = this.radius(points[i+1], dx, dz);
    if (surface < 0 || r >= surface + SETTINGS.bodyGap) return;
    // Unilateral discrete vertex contact along a horizontal ray. Friction,
    // swept contact, self-contact and triangle-interior projection omitted.
    const target = surface + SETTINGS.bodyGap;
    points[i] = dx * target;
    points[i+2] = dz * target;
  }
}

function validate(scene) {
  require(scene.rest.length === scene.initial.length && scene.rest.length % 3 === 0,
    'Rest and initial vertices differ in count');
  require(finite(scene.rest) && finite(scene.initial), 'Non-finite garment');
  require(scene.keys.length >= 2 && scene.keys[0].tick === 0
    && scene.keys.every((key, i) => Number.isInteger(key.tick)
      && (i === 0 || key.tick > scene.keys[i-1].tick)), 'Invalid keyframe schedule');
  require(scene.samples[0] === 0 && scene.samples.at(-1) === scene.keys.at(-1).tick
    && scene.samples.every((t,i) => Number.isInteger(t) && (i === 0 || t > scene.samples[i-1])),
    'Invalid sample schedule');
  const count = scene.rest.length / 3;
  require(scene.pins.size > 0 && scene.pins.size < count
    && [...scene.pins].every(i => Number.isInteger(i) && i >= 0 && i < count), 'Invalid pin mask');
  const base = scene.keys[0].body;
  for (const key of scene.keys) {
    require(key.targets.length === scene.initial.length && key.body.length === base.length
      && finite(key.targets) && finite(key.body), 'Invalid keyframe arrays');
    for (let i = 1; i < base.length; i += 3) require(key.body[i] === base[i], 'Body Y correspondence changed');
  }
  require(scene.initial.every((v,i) => v === scene.keys[0].targets[i]), 'Initial fit differs from starting target');
}

export function simulate(scene, bendingScale, progress = () => {}) {
  require(bendingScale === 1 || bendingScale === 4, 'Only the two precommitted bending settings');
  validate(scene);
  const points = new Float64Array(scene.initial);
  const previous = points.slice();
  const velocity = new Float64Array(points.length);
  const { stretch, bend, inverseMass } = constraints(scene, bendingScale);
  const body = new TriangleBody(scene.keys[0].body, scene.bodyTriangles);
  const frames = new Map([[0, points.slice()]]);
  const settle = new Map();
  const saved = new Set(scene.samples);
  const holdSamples = new Set(scene.holdSamples);
  const all = [...stretch, ...bend];
  const dt = SETTINGS.dt;
  const damping = Math.exp(-SETTINGS.damping * dt);
  for (let interval = 0; interval < scene.keys.length - 1; interval++) {
    const from = scene.keys[interval], to = scene.keys[interval+1];
    for (let tick = from.tick + 1; tick <= to.tick; tick++) {
      const t = (tick - from.tick) / (to.tick - from.tick);
      body.setFrame(from.body, to.body, t);
      previous.set(points);
      for (let vertex = 0; vertex < inverseMass.length; vertex++) {
        const i = 3 * vertex;
        if (inverseMass[vertex] === 0) {
          for (let j = i; j < i + 3; j++) points[j] = from.targets[j] + t * (to.targets[j] - from.targets[j]);
        } else {
          velocity[i] *= damping;
          velocity[i+1] = velocity[i+1] * damping - SETTINGS.gravity * dt;
          velocity[i+2] *= damping;
          points[i] += dt * velocity[i];
          points[i+1] += dt * velocity[i+1];
          points[i+2] += dt * velocity[i+2];
        }
      }
      for (const constraint of all) constraint.lambda = 0;
      for (let iter = 0; iter < SETTINGS.iterations; iter++) {
        // Alternate traversal order to reduce a deterministic ordering bias.
        if ((tick + iter) % 2 === 0) {
          for (const c of all) projectDistance(points, inverseMass, c);
        } else {
          for (let i = all.length - 1; i >= 0; i--) projectDistance(points, inverseMass, all[i]);
        }
        for (let vertex = 0; vertex < inverseMass.length; vertex++) {
          if (inverseMass[vertex] !== 0) body.project(points, 3 * vertex);
        }
      }
      for (let i = 0; i < velocity.length; i++) velocity[i] = (points[i] - previous[i]) / dt;
      if (holdSamples.has(tick) || saved.has(tick)) {
        require(finite(points) && finite(velocity), 'Non-finite dynamics');
        if (holdSamples.has(tick)) {
          let max = 0;
          for (let v = 0; v < inverseMass.length; v++) {
            if (inverseMass[v] !== 0) max = Math.max(max, Math.hypot(velocity[3*v], velocity[3*v+1], velocity[3*v+2]));
          }
          settle.set(tick, max);
        }
        if (saved.has(tick)) frames.set(tick, points.slice());
      }
    }
    progress(to.tick, bendingScale);
  }
  require(frames.size === scene.samples.length && settle.size === holdSamples.size, 'Incomplete sample coverage');
  return { frames, settle };
}
