/* Original, dependency-free square cloth experiment. Coordinates are unitless. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ClothTouch = api;
})(globalThis, function () {
  'use strict';

  const GRID = 15;
  const SIDE = 2.4;
  const SPACING = SIDE / (GRID - 1);
  const DT = 1 / 120;
  const ITERATIONS = 7;
  const CYLINDER_RADIUS = 0.63;
  const SKIN = 0.025;
  const CONTACT_RADIUS = CYLINDER_RADIUS + SKIN;
  const CYLINDER_DRAW_HALF_LENGTH = 2.8; // extends beyond the interactive grip range
  const GRAB_SPEED = 5; // units per simulated second
  const RELEASE_CONTACT_TICKS = 8;
  const TEAR_RATIO = 1.8;
  const TEAR_TICKS = 4;
  const ALPHA_MIN = 0.32;
  const THIN_START = 1.08;
  const THREAD_START = 1.12;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const index = (row, col) => row * GRID + col;
  const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const distance = (p, a, b) => {
    a *= 3;
    b *= 3;
    return Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
  };
  const point = (p, vertex) => Array.from(p.subarray(3 * vertex, 3 * vertex + 3));
  const delta = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const alphaForRatio = ratio => 0.98 - (0.98 - ALPHA_MIN) * clamp((ratio - THIN_START) / 0.72, 0, 1);
  // XPBD compliance divided by dt². The slider changes only elastic distance
  // resistance; it does not change time, gravity, grab motion or tear threshold.
  const stretchAlpha = elasticity => 0.025 + 2.0 * elasticity * elasticity;

  function projectCylinder(p, offset) {
    const y = p[offset + 1];
    const z = p[offset + 2];
    const radius = Math.hypot(y, z);
    if (radius < CONTACT_RADIUS) {
      p[offset + 1] = radius > 1e-10 ? y * CONTACT_RADIUS / radius : CONTACT_RADIUS;
      p[offset + 2] = radius > 1e-10 ? z * CONTACT_RADIUS / radius : 0;
    }
  }

  // The rendered triangle is continuous, not three isolated collision points.
  // Find the closest material point to the cylinder axis in its yz projection.
  // A small physical clearance leaves room for neighboring constraints to
  // converge; the vertex skin still handles the individual point contacts.
  function projectCylinderFace(p, previous, inverseMass, face) {
    const offsets = face.map(vertex => 3 * vertex);
    const y = offsets.map(i => p[i + 1]);
    const z = offsets.map(i => p[i + 2]);
    const radius = CYLINDER_RADIUS + SKIN / 4;
    if (Math.min(...y) >= radius || Math.max(...y) <= -radius ||
        Math.min(...z) >= radius || Math.max(...z) <= -radius) return;
    if (offsets.every(i => p[i] > CYLINDER_DRAW_HALF_LENGTH) ||
        offsets.every(i => p[i] < -CYLINDER_DRAW_HALF_LENGTH)) return;

    let closest = Infinity;
    let weights;
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      const dy = y[b] - y[a], dz = z[b] - z[a];
      const denom = dy * dy + dz * dz;
      const t = denom > 1e-16 ? clamp(-(y[a] * dy + z[a] * dz) / denom, 0, 1) : 0;
      const distanceSquared = (y[a] + t * dy) ** 2 + (z[a] + t * dz) ** 2;
      if (distanceSquared < closest) {
        closest = distanceSquared;
        weights = [0, 0, 0];
        weights[a] = 1 - t;
        weights[b] = t;
      }
    }
    const det = (y[1] - y[0]) * (z[2] - z[0]) - (z[1] - z[0]) * (y[2] - y[0]);
    if (Math.abs(det) > 1e-14) {
      const b = (-y[0] * (z[2] - z[0]) + z[0] * (y[2] - y[0])) / det;
      const c = (-z[0] * (y[1] - y[0]) + y[0] * (z[1] - z[0])) / det;
      if (b >= 0 && c >= 0 && b + c <= 1) {
        weights = [1 - b - c, b, c];
        closest = 0;
      }
    }
    if (closest >= radius * radius) return;
    let ny = 0, nz = 0;
    for (let i = 0; i < 3; i++) {
      ny += weights[i] * y[i];
      nz += weights[i] * z[i];
    }
    const distance = Math.sqrt(closest);
    if (distance < 1e-9) {
      // A triangle straddling the axis has no radial normal there. Retain the
      // side of its previous material point instead of choosing a random side.
      ny = 0; nz = 0;
      for (let i = 0; i < 3; i++) {
        ny += weights[i] * previous[offsets[i] + 1];
        nz += weights[i] * previous[offsets[i] + 2];
      }
      if (Math.hypot(ny, nz) < 1e-9) {
        ny = y[0]; nz = z[0];
      }
    }
    const normalLength = Math.hypot(ny, nz);
    if (normalLength < 1e-12) return;
    let mass = 0;
    for (let i = 0; i < 3; i++) mass += inverseMass[face[i]] * weights[i] ** 2;
    if (mass < 1e-12) return;
    const correction = (radius - distance) / (mass * normalLength);
    for (let i = 0; i < 3; i++) {
      const scale = inverseMass[face[i]] * weights[i] * correction;
      p[offsets[i] + 1] += scale * ny;
      p[offsets[i] + 2] += scale * nz;
    }
  }

  const SELF_SKIN = 0.018;

  // Near-field vertex/face constraints for the hanging sheet. The previous
  // material side is retained through a crossing; no release/reset changes
  // topology or silently pins a free corner.
  function projectSelfContact(p, previous, mass, vertex, face) {
    const a = face[0] * 3, b = face[1] * 3, c = face[2] * 3, v = vertex * 3;
    const ex = p[b] - p[a], ey = p[b + 1] - p[a + 1], ez = p[b + 2] - p[a + 2];
    const fx = p[c] - p[a], fy = p[c + 1] - p[a + 1], fz = p[c + 2] - p[a + 2];
    let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
    const normal = Math.hypot(nx, ny, nz);
    if (normal < 1e-10) return;
    nx /= normal; ny /= normal; nz /= normal;
    const vx = p[v] - p[a], vy = p[v + 1] - p[a + 1], vz = p[v + 2] - p[a + 2];
    const signed = vx * nx + vy * ny + vz * nz;
    const ee = ex * ex + ey * ey + ez * ez, ef = ex * fx + ey * fy + ez * fz;
    const ff = fx * fx + fy * fy + fz * fz;
    const ev = ex * vx + ey * vy + ez * vz, fv = fx * vx + fy * vy + fz * vz;
    const denom = ee * ff - ef * ef;
    if (denom < 1e-16) return;
    const wb = (ff * ev - ef * fv) / denom, wc = (ee * fv - ef * ev) / denom;
    const wa = 1 - wb - wc;
    if (wa < 0 || wb < 0 || wc < 0) return;

    const pe = [previous[b] - previous[a], previous[b + 1] - previous[a + 1], previous[b + 2] - previous[a + 2]];
    const pf = [previous[c] - previous[a], previous[c + 1] - previous[a + 1], previous[c + 2] - previous[a + 2]];
    const pn = [pe[1] * pf[2] - pe[2] * pf[1], pe[2] * pf[0] - pe[0] * pf[2], pe[0] * pf[1] - pe[1] * pf[0]];
    const before = pn[0] * (previous[v] - previous[a]) + pn[1] * (previous[v + 1] - previous[a + 1]) +
      pn[2] * (previous[v + 2] - previous[a + 2]);
    const priorLength = Math.hypot(...pn);
    const oldSigned = priorLength > 1e-10 ? before / priorLength : signed;
    const side = Math.abs(oldSigned) > 1e-6 ? Math.sign(oldSigned) : Math.sign(signed) || 1;
    if (side * signed >= SELF_SKIN) return;
    // A plane is infinite, a triangle is not. Reject old remote plane-side
    // changes that could not have swept through this local face in one tick.
    if (side * signed < -SELF_SKIN) {
      const motion = i => Math.hypot(p[i] - previous[i], p[i + 1] - previous[i + 1], p[i + 2] - previous[i + 2]);
      if (Math.abs(signed - oldSigned) > motion(v) + Math.max(motion(a), motion(b), motion(c)) + SELF_SKIN) return;
    }
    const weights = [wa, wb, wc];
    let w = mass[vertex];
    for (let i = 0; i < 3; i++) w += mass[face[i]] * weights[i] ** 2;
    if (w < 1e-12) return;
    const correction = side * (SELF_SKIN - side * signed) / w;
    p[v] += mass[vertex] * correction * nx;
    p[v + 1] += mass[vertex] * correction * ny;
    p[v + 2] += mass[vertex] * correction * nz;
    for (let i = 0; i < 3; i++) {
      const offset = face[i] * 3;
      const scale = mass[face[i]] * weights[i] * correction;
      p[offset] -= scale * nx;
      p[offset + 1] -= scale * ny;
      p[offset + 2] -= scale * nz;
    }
  }

  function projectSelfContacts(p, previous, mass, faces, neighbors) {
    // Local broad phase, rebuilt for the current positions. A swept face box
    // includes its previous position so a moving face can meet a nearby vertex.
    const cellSize = 2 * SPACING;
    const bins = new Map();
    const cell = value => Math.floor(value / cellSize);
    const key = (x, y, z) => (x + 128) * 65536 + (y + 128) * 256 + z + 128;
    for (let v = 0; v < mass.length; v++) {
      const i = v * 3;
      const id = key(cell(p[i]), cell(p[i + 1]), cell(p[i + 2]));
      if (!bins.has(id)) bins.set(id, []);
      bins.get(id).push(v);
    }
    for (const face of faces) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (const v of face) for (let k = 0; k < 3; k++) {
        const i = 3 * v + k;
        min[k] = Math.min(min[k], p[i], previous[i]);
        max[k] = Math.max(max[k], p[i], previous[i]);
      }
      for (let x = cell(min[0] - SELF_SKIN); x <= cell(max[0] + SELF_SKIN); x++) {
        for (let y = cell(min[1] - SELF_SKIN); y <= cell(max[1] + SELF_SKIN); y++) {
          for (let z = cell(min[2] - SELF_SKIN); z <= cell(max[2] + SELF_SKIN); z++) {
            const vertices = bins.get(key(x, y, z));
            if (!vertices) continue;
            for (const v of vertices) {
              if (face.some(a => a === v || neighbors[v].has(a))) continue;
              const i = 3 * v;
              if (p[i] < min[0] - SELF_SKIN || p[i] > max[0] + SELF_SKIN ||
                  p[i + 1] < min[1] - SELF_SKIN || p[i + 1] > max[1] + SELF_SKIN ||
                  p[i + 2] < min[2] - SELF_SKIN || p[i + 2] > max[2] + SELF_SKIN) continue;
              projectSelfContact(p, previous, mass, v, face);
            }
          }
        }
      }
    }
  }

  // One distance constraint update, with accumulated multiplier within a tick.
  // Zero inverse mass means a fixed anchor or a kinematic pinch.
  function projectDistance(p, inverseMass, edge, alpha) {
    const a = edge.a * 3;
    const b = edge.b * 3;
    const wa = inverseMass[edge.a];
    const wb = inverseMass[edge.b];
    if (wa + wb === 0) return;
    const dx = p[b] - p[a];
    const dy = p[b + 1] - p[a + 1];
    const dz = p[b + 2] - p[a + 2];
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-10) return;
    const dl = (edge.rest - length - alpha * edge.lambda) / (wa + wb + alpha);
    edge.lambda += dl;
    const scale = dl / length;
    p[a] -= wa * scale * dx;
    p[a + 1] -= wa * scale * dy;
    p[a + 2] -= wa * scale * dz;
    p[b] += wb * scale * dx;
    p[b + 1] += wb * scale * dy;
    p[b + 2] += wb * scale * dz;
  }

  class Cloth {
    constructor({ mode = 'flat', elasticity = 0.45, tear = false, gravity = 6 } = {}) {
      if (mode !== 'flat' && mode !== 'cylinder') throw new Error('invalid cloth mode');
      this.mode = mode;
      this.gravity = gravity;
      this.elasticity = clamp(elasticity, 0, 1);
      this.tearEnabled = tear;
      this.tick = 0;
      this.positions = new Float64Array(GRID * GRID * 3);
      this.previous = new Float64Array(this.positions.length);
      this.velocities = new Float64Array(this.positions.length);
      this.baseMass = new Float64Array(GRID * GRID).fill(1);
      this.inverseMass = this.baseMass.slice();
      this.grabs = new Map();
      this.releaseContacts = new Map();
      this.cells = [];
      this.tearEvent = null;
      this.maxStep = 0;
      this.gripError = 0;
      this.targetLag = 0;

      for (let row = 0; row < GRID; row++) {
        for (let col = 0; col < GRID; col++) {
          const v = index(row, col);
          const x = col * SPACING - SIDE / 2;
          // Equal undeformed square dimensions in both orientations.
          const y = mode === 'flat' ? SIDE / 2 - row * SPACING : CONTACT_RADIUS + 0.015;
          const z = mode === 'flat' ? 0 : row * SPACING - SIDE / 2;
          this.positions.set([x, y, z], v * 3);
          // In drape mode only the two ends of the central ridge are held.
          const anchor = mode === 'flat' ? row === 0 : row === (GRID - 1) / 2 && (col === 0 || col === GRID - 1);
          if (anchor) this.baseMass[v] = 0;
        }
      }
      this.rest = this.positions.slice();
      this.previous.set(this.positions);
      this.inverseMass.set(this.baseMass);
      for (let row = 0; row < GRID - 1; row++) {
        for (let col = 0; col < GRID - 1; col++) {
          const a = index(row, col);
          const b = a + 1;
          const c = a + GRID;
          const d = c + 1;
          // Alternate diagonals to avoid a single diagonal bias. Every live
          // stretch edge is derived from these triangles.
          const faces = (row + col) % 2 === 0 ? [[a, c, d], [a, d, b]] : [[a, c, b], [b, c, d]];
          const keys = new Set();
          for (const face of faces) {
            for (let k = 0; k < 3; k++) keys.add(edgeKey(face[k], face[(k + 1) % 3]));
          }
          this.cells.push({ row, col, faces, keys, alive: true, over: 0 });
        }
      }
      this.rebuildTopology();
    }

    setElasticity(value) {
      if (Number.isFinite(value)) this.elasticity = clamp(value, 0, 1);
    }

    setTearEnabled(enabled) {
      this.tearEnabled = Boolean(enabled);
      for (const cell of this.cells) cell.over = 0;
    }

    rebuildTopology() {
      this.faces = [];
      this.edges = new Map();
      for (const cell of this.cells) {
        if (!cell.alive) continue;
        for (const face of cell.faces) {
          this.faces.push(face);
          for (let k = 0; k < 3; k++) {
            const a = Math.min(face[k], face[(k + 1) % 3]);
            const b = Math.max(face[k], face[(k + 1) % 3]);
            const key = edgeKey(a, b);
            const existing = this.edges.get(key);
            if (existing) existing.faces++;
            else this.edges.set(key, { a, b, rest: distance(this.rest, a, b), lambda: 0, faces: 1 });
          }
        }
      }
      this.neighbors = Array.from({ length: this.baseMass.length }, () => new Set());
      for (const edge of this.edges.values()) {
        this.neighbors[edge.a].add(edge.b);
        this.neighbors[edge.b].add(edge.a);
      }
      // A weak two-edge bending proxy. It can only follow live triangle edges,
      // so a removed connection is never reintroduced by a bending link.
      this.bends = [];
      const addBend = (a, middle, b) => {
        if (this.edges.has(edgeKey(a, middle)) && this.edges.has(edgeKey(middle, b))) {
          this.bends.push({ a, b, rest: distance(this.rest, a, b), lambda: 0 });
        }
      };
      for (let row = 0; row < GRID; row++) {
        for (let col = 0; col < GRID; col++) {
          const a = index(row, col);
          if (col + 2 < GRID) addBend(a, a + 1, a + 2);
          if (row + 2 < GRID) addBend(a, a + GRID, a + 2 * GRID);
        }
      }
    }

    beginGrab(id, vertex) {
      if (this.grabs.size >= 2 || !Number.isInteger(vertex) || vertex < 0 || vertex >= this.baseMass.length ||
          !this.baseMass[vertex] || this.grabs.has(id) ||
          Array.from(this.grabs.values()).some(grab => grab.vertex === vertex)) return false;
      const at = point(this.positions, vertex);
      this.releaseContacts.delete(vertex);
      this.grabs.set(id, { vertex, target: at.slice(), applied: at });
      return true;
    }

    moveGrab(id, target) {
      const grab = this.grabs.get(id);
      if (!grab || !target || target.length !== 3 || !Array.from(target).every(Number.isFinite)) return;
      grab.target = [clamp(target[0], -2.6, 2.6), clamp(target[1], -2.8, 2.6), clamp(target[2], -2.6, 2.6)];
      if (this.mode === 'cylinder') projectCylinder(grab.target, 0);
    }

    endGrab(id) {
      const grab = this.grabs.get(id);
      if (!grab) return;
      this.grabs.delete(id);
      // Let contact resistance disappear continuously. The temporary contact
      // starts at the actual released position, so it has no initial strain.
      // Its target never follows the unfulfilled pointer request. The vertex
      // keeps its existing velocity and free mass; no release impulse is set.
      this.releaseContacts.set(grab.vertex, { target: point(this.positions, grab.vertex), age: 0, alpha: 0, lambda: [0, 0, 0] });
    }

    edgeRatio(edge) {
      return distance(this.positions, edge.a, edge.b) / edge.rest;
    }

    faceRatio(face) {
      let ratio = 1;
      for (let k = 0; k < 3; k++) {
        const a = face[k];
        const b = face[(k + 1) % 3];
        ratio = Math.max(ratio, distance(this.positions, a, b) / distance(this.rest, a, b));
      }
      return ratio;
    }

    step() {
      this.tick++;
      this.previous.set(this.positions);
      const p = this.positions;
      this.inverseMass.set(this.baseMass);
      for (const grab of this.grabs.values()) this.inverseMass[grab.vertex] = 0;
      for (let v = 0; v < this.inverseMass.length; v++) {
        if (!this.inverseMass[v]) continue;
        const i = 3 * v;
        this.velocities[i + 1] -= this.gravity * DT;
        for (let k = 0; k < 3; k++) p[i + k] += this.velocities[i + k] * DT;
      }
      this.targetLag = 0;
      for (const grab of this.grabs.values()) {
        const travel = delta(grab.applied, grab.target);
        const fraction = travel > 0 ? Math.min(1, GRAB_SPEED * DT / travel) : 0;
        for (let k = 0; k < 3; k++) grab.applied[k] += (grab.target[k] - grab.applied[k]) * fraction;
        if (this.mode === 'cylinder') projectCylinder(grab.applied, 0);
        p.set(grab.applied, grab.vertex * 3);
        this.targetLag = Math.max(this.targetLag, delta(grab.applied, grab.target));
      }
      const stretch = stretchAlpha(this.elasticity);
      for (const e of this.edges.values()) e.lambda = 0;
      for (const e of this.bends) e.lambda = 0;
      for (const [vertex, contact] of this.releaseContacts) {
        contact.age++;
        if (contact.age > RELEASE_CONTACT_TICKS) {
          this.releaseContacts.delete(vertex);
          continue;
        }
        // A stationary weakening XPBD contact. Resistance falls as the
        // contact opens, without changing any of the cloth's edge compliance.
        contact.alpha = (contact.age / (RELEASE_CONTACT_TICKS + 1 - contact.age)) ** 2;
        contact.lambda.fill(0);
      }
      for (let iteration = 0; iteration < ITERATIONS; iteration++) {
        for (const e of this.edges.values()) projectDistance(p, this.inverseMass, e, stretch);
        for (const e of this.bends) projectDistance(p, this.inverseMass, e, 8 + 6 * this.elasticity);
        for (const [vertex, contact] of this.releaseContacts) {
          const offset = vertex * 3;
          const w = this.inverseMass[vertex];
          for (let k = 0; k < 3; k++) {
            const error = p[offset + k] - contact.target[k];
            const dl = (-error - contact.alpha * contact.lambda[k]) / (w + contact.alpha);
            contact.lambda[k] += dl;
            p[offset + k] += w * dl;
          }
        }
        if (this.mode === 'cylinder') {
          for (let v = 0; v < this.inverseMass.length; v++) {
            if (this.inverseMass[v]) projectCylinder(p, 3 * v);
          }
          for (const face of this.faces) projectCylinderFace(p, this.previous, this.inverseMass, face);
          // Other faces can move a shared vertex. Restore point clearance.
          for (let v = 0; v < this.inverseMass.length; v++) {
            if (this.inverseMass[v]) projectCylinder(p, 3 * v);
          }
        } else if (iteration >= ITERATIONS - 2) {
          projectSelfContacts(p, this.previous, this.inverseMass, this.faces, this.neighbors);
        }
      }
      this.maxStep = 0;
      for (let v = 0; v < this.baseMass.length; v++) {
        const i = 3 * v;
        const dx = p[i] - this.previous[i];
        const dy = p[i + 1] - this.previous[i + 1];
        const dz = p[i + 2] - this.previous[i + 2];
        this.maxStep = Math.max(this.maxStep, Math.hypot(dx, dy, dz));
        // Damp inertial motion. Fixed anchors are never integrated.
        this.velocities[i] = this.baseMass[v] * dx / DT * 0.965;
        this.velocities[i + 1] = this.baseMass[v] * dy / DT * 0.965;
        this.velocities[i + 2] = this.baseMass[v] * dz / DT * 0.965;
      }
      this.gripError = 0;
      for (const grab of this.grabs.values()) {
        this.gripError = Math.max(this.gripError, delta(point(p, grab.vertex), grab.applied));
      }
      if (this.tearEnabled && !this.tearEvent) this.advanceTear();
    }

    advanceTear() {
      let candidate = null;
      let highest = TEAR_RATIO;
      for (const cell of this.cells) {
        // One interior cell only; no arbitrary edge or anchor breakage.
        if (!cell.alive || cell.row === 0 || cell.col === 0 || cell.row === GRID - 2 || cell.col === GRID - 2) continue;
        let ratio = 1;
        for (const key of cell.keys) ratio = Math.max(ratio, this.edgeRatio(this.edges.get(key)));
        cell.over = ratio >= TEAR_RATIO ? cell.over + 1 : 0;
        // Strict comparison after the first candidate gives row-major ties.
        if (cell.over >= TEAR_TICKS && (candidate === null || ratio > highest)) {
          candidate = cell;
          highest = ratio;
        }
      }
      if (candidate === null) return;
      const previousFaces = this.faces.length;
      const oldEdges = new Set(this.edges.keys());
      candidate.alive = false;
      this.rebuildTopology();
      this.tearEvent = {
        tick: this.tick, row: candidate.row, col: candidate.col, ratio: highest,
        overTicks: candidate.over, facesRemoved: previousFaces - this.faces.length,
        edgesRemoved: Array.from(oldEdges).filter(key => !this.edges.has(key)),
        boundary: Array.from(candidate.keys).filter(key => this.edges.has(key)),
      };
    }

    metrics() {
      let maxRatio = 1;
      let sumTension = 0;
      let threadEdges = 0;
      let minRadius = Infinity;
      let maxFreeRatio = 1;
      for (const edge of this.edges.values()) {
        const ratio = this.edgeRatio(edge);
        maxRatio = Math.max(maxRatio, ratio);
        sumTension += Math.max(0, ratio - 1);
        if (ratio >= THREAD_START) threadEdges++;
        if (this.inverseMass[edge.a] && this.inverseMass[edge.b]) maxFreeRatio = Math.max(maxFreeRatio, ratio);
      }
      if (this.mode === 'cylinder') {
        for (let i = 0; i < this.positions.length; i += 3) {
          minRadius = Math.min(minRadius, Math.hypot(this.positions[i + 1], this.positions[i + 2]));
        }
      }
      return {
        tick: this.tick, faces: this.faces.length, edges: this.edges.size,
        maxRatio, meanTension: sumTension / this.edges.size, maxFreeRatio,
        minAlpha: alphaForRatio(maxRatio), threadEdges,
        maxStep: this.maxStep, gripError: this.gripError, targetLag: this.targetLag,
        minRadius: this.mode === 'cylinder' ? minRadius : null,
        tearTick: this.tearEvent ? this.tearEvent.tick : null,
      };
    }
  }

  // Same fixed-step input driver for the viewer and the hosted CPU replay.
  // 30 settle, 48 ramp, 12 hold, 90 release (1.5 simulated seconds total).
  const REPLAY_TICKS = 180;
  const GRAB_TICK = 30;
  const RAMP_TICKS = 48;
  const RELEASE_TICK = 90;
  class Replay {
    constructor(cloth, load = 1) {
      this.cloth = cloth;
      this.load = load;
      this.frame = 0;
      const row = cloth.mode === 'flat' ? 8 : 10;
      // The optional tear case puts two hard grips on one interior edge, so
      // threshold dwell can be measured independently of rendering/opacity.
      this.vertices = cloth.tearEnabled ? [index(row, 6), index(row, 7)] : [index(row, 5), index(row, 9)];
      this.reach = cloth.tearEnabled ? 0.16 : 0.28;
      this.origins = null;
    }

    next() {
      if (this.frame >= REPLAY_TICKS) return false;
      const cloth = this.cloth;
      const frame = this.frame;
      if (frame === GRAB_TICK) {
        this.origins = this.vertices.map(v => point(cloth.positions, v));
        cloth.beginGrab('replay-left', this.vertices[0]);
        cloth.beginGrab('replay-right', this.vertices[1]);
      }
      if (frame >= GRAB_TICK && frame < RELEASE_TICK) {
        const progress = clamp((frame - GRAB_TICK) / RAMP_TICKS, 0, 1) * this.load;
        for (let i = 0; i < 2; i++) {
          const target = this.origins[i].slice();
          target[0] += (i === 0 ? -1 : 1) * this.reach * progress;
          cloth.moveGrab(i === 0 ? 'replay-left' : 'replay-right', target);
        }
      }
      if (frame === RELEASE_TICK) {
        cloth.endGrab('replay-left');
        cloth.endGrab('replay-right');
      }
      cloth.step();
      this.frame++;
      return true;
    }
  }

  function runReplay(options = {}, load = 1) {
    const cloth = new Cloth(options);
    const replay = new Replay(cloth, load);
    const frames = [];
    while (replay.next()) {
      frames.push({ ...cloth.metrics(), pinchSpan: distance(cloth.positions, ...replay.vertices) });
    }
    return { frames, tearEvent: cloth.tearEvent };
  }

  function compareReplay(options = {}) {
    const control = runReplay(options, 0);
    const loaded = runReplay(options, 1);
    const held = RELEASE_TICK - 1;
    const firstResponse = loaded.frames.findIndex((frame, i) => i >= GRAB_TICK &&
      Math.abs(frame.pinchSpan - control.frames[i].pinchSpan) > 0.0001);
    function summarize(run) {
      // Record the actual largest whole-step displacement, including every
      // transitional release tick and every subsequent unrestricted tick.
      const releasePeak = run.frames.slice(RELEASE_TICK).reduce((a, b) => a.maxStep >= b.maxStep ? a : b);
      return {
        heldSpan: run.frames[held].pinchSpan,
        heldMeanTension: run.frames[held].meanTension,
        heldFreeRatio: run.frames[held].maxFreeRatio,
        releasedSpan: run.frames.at(-1).pinchSpan,
        peakRatio: Math.max(...run.frames.map(frame => frame.maxRatio)),
        lowestAlpha: Math.min(...run.frames.map(frame => frame.minAlpha)),
        maxVertexStep: Math.max(...run.frames.map(frame => frame.maxStep)),
        releaseMaxVertexStep: releasePeak.maxStep,
        releaseMaxVertexStepTick: releasePeak.tick,
        maxGripError: Math.max(...run.frames.map(frame => frame.gripError)),
        maxTargetLag: Math.max(...run.frames.map(frame => frame.targetLag)),
        minRadius: options.mode === 'cylinder' ? Math.min(...run.frames.map(frame => frame.minRadius)) : null,
        finalFaces: run.frames.at(-1).faces,
        tearEvent: run.tearEvent,
        samples: [GRAB_TICK - 1, GRAB_TICK + 1, held, RELEASE_TICK, REPLAY_TICKS - 1]
          .map(i => run.frames[i]),
      };
    }
    const idle = summarize(control);
    const pull = summarize(loaded);
    return {
      options: { ...options }, dt: DT, ticks: REPLAY_TICKS,
      firstResponseTicksAfterFirstNonzeroCommand: firstResponse < 0 ? null : firstResponse - (GRAB_TICK + 1) + 1,
      control: idle, loaded: pull,
      loadedMinusControl: {
        heldSpan: pull.heldSpan - idle.heldSpan,
        heldMeanTension: pull.heldMeanTension - idle.heldMeanTension,
        releasedSpan: pull.releasedSpan - idle.releasedSpan,
        maxVertexStep: pull.maxVertexStep - idle.maxVertexStep,
      },
    };
  }

  return {
    Cloth, Replay, runReplay, compareReplay, projectDistance, stretchAlpha, alphaForRatio,
    GRID, SIDE, SPACING, DT, CYLINDER_RADIUS, CONTACT_RADIUS, CYLINDER_DRAW_HALF_LENGTH, TEAR_RATIO, TEAR_TICKS,
    ALPHA_MIN, THREAD_START, REPLAY_TICKS, GRAB_TICK, RELEASE_TICK, index, point, distance, edgeKey,
  };
});
