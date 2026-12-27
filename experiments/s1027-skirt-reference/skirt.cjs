'use strict';

// Pinned inputs and the helper-skirt expressed as data for the pinned solver.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const path = require('node:path');

const PINS = {geometry: 'c5b34abee73f15d262b835686c26ee80575093ab', first: 'dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7',
  proof: 'b577886d149ed8c20d54553e659b51af5bf28df8', audit: '6ea5ba96c9600b7af8ddc610040915a1d09c6411', cloth: '49cb68572cadce25e15f17f3c31306a0f33c85d4'};
const SCALE = 4, SKIN = .009, ROWS = 20, RING = 36, N = ROWS * RING;
const root = path.resolve(__dirname, '../..'), base = path.resolve(process.argv[2]);
const roots = Object.fromEntries(Object.keys(PINS).map(k => [k, path.join(base, k)]));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'}).trim();
const clean = () => {for (const dir of [root, ...Object.values(roots)]) assert.equal(git(dir, 'status', '--porcelain'), '');};

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);
for (const [k, dir] of Object.entries(roots)) assert.equal(git(dir, 'rev-parse', 'HEAD'), PINS[k]);
assert.equal(git(roots.geometry, 'rev-parse', 'HEAD:assets/characters/mpfb-b1-v15'), 'f38a27dc4dba0b92fddc025ade94f6f561f47362');

const audit = require(path.join(roots.audit, 'experiments/s955-doll/audit.js'));
const {closest} = require(path.join(roots.audit, 'experiments/s955-doll/doll.js'));
const {inside} = require(path.join(roots.proof, 'experiments/97-s1008-wall-cloth/swatch.cjs'));
const prior = path.join(roots.geometry, 'experiments/s1027-v15-drape'), first = path.join(roots.first, 'experiments/s1027-garment-preflight');
function cut(file, from, to, names, scope) {
  const text = readFileSync(file, 'utf8'), a = text.indexOf(from), b = text.indexOf(to);
  assert.ok(a > 0 && b > a, 'pinned source seam');
  return new Function(...Object.keys(scope), text.slice(a, b) + `\nreturn {${names}};`)(...Object.values(scope));
}
const {boxes} = cut(path.join(prior, 'preflight.cjs'), 'function boxes(', '// The section plane', 'boxes', {audit});
const tools = cut(path.join(first, 'audit.cjs'), '// Every pair, using', 'function main()', 'enumerate, groups, edges, nearest', {audit, closest});
const python = (...args) => JSON.parse(execFileSync('python3', ['-B', ...args], {maxBuffer: 32 * 1024 * 1024}));

function load() {
  const data = python(path.join(prior, 'geometry.py')), old = python(path.join(first, 'helpers.py'), prior), morph = python(path.join(__dirname, 'morph.py'), prior);
  assert.deepEqual(old.helpers['helper-skirt'].points, morph.default, 'same skirt points as run 52030678601');
  const faces = old.helpers['helper-skirt'].faces;
  assert.deepEqual(faces, morph.quads.flatMap(q => [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]), 'same skirt faces');
  assert.deepEqual([morph.default.length, faces.length], [N, 1368]);
  const up = pts => pts.map(p => p.map(x => x * SCALE));
  return {data, weights: old.weights, morph, faces, bodyFaces: data.bodyFaces, body: up(data.body), fullerBody: up(data.fuller), skirt: up(morph.default), fullerSkirt: up(morph.fuller)};
}

// Rows and columns from connectivity alone: rings by steps from the upper
// opening, columns by the one edge joining a point to the next ring.
function grid(points, quads) {
  const near = points.map(() => new Set()), uses = new Map();
  for (const q of quads) for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4], key = a < b ? `${a}:${b}` : `${b}:${a}`;
    near[a].add(b); near[b].add(a);
    if (!uses.has(key)) uses.set(key, []);
    uses.get(key).push(a < b ? 1 : -1);
  }
  const rim = [...uses].filter(([, u]) => u.length === 1).map(([k]) => k.split(':').map(Number));
  const oriented = [...uses.values()].every(u => u.length === 1 || (u.length === 2 && u[0] + u[1] === 0));
  const loops = tools.groups([...new Set(rim.flat())], rim), mean = ids => ids.reduce((s, v) => s + points[v][1], 0) / ids.length;
  assert.deepEqual(loops.map(l => l.length), [RING, RING]);
  const top = mean(loops[0]) > mean(loops[1]) ? loops[0] : loops[1], bottom = new Set(top === loops[0] ? loops[1] : loops[0]);
  const ring = [top[0]], used = new Set(ring), rimSet = new Set(top);
  while (ring.length < RING) {const next = [...near[ring.at(-1)]].find(v => rimSet.has(v) && !used.has(v)); assert.notEqual(next, undefined); ring.push(next); used.add(next);}
  assert.ok(near[ring.at(-1)].has(ring[0]), 'closed ring');
  const rows = [ring];
  while (rows.length < ROWS) rows.push(rows.at(-1).map(v => {const next = [...near[v]].filter(w => !used.has(w)); assert.equal(next.length, 1, 'regular tube'); return next[0];})), rows.at(-1).forEach(v => used.add(v));
  assert.equal(used.size, N);
  assert.ok(rows.at(-1).every(v => bottom.has(v)), 'last ring is the lower opening');
  for (const r of rows) r.forEach((v, i) => assert.ok(near[v].has(r[(i + 1) % RING]), 'ring order'));
  return {rows, oriented, openEdges: rim.length};
}

// Same data-only override the accepted long swatch used. Same unit point mass,
// cotton setting, edge rule and two-apart bend rule, here closed around rings.
// Rest lengths come once from the raw default skirt and never change.
function makeCloth(api, points, faces, rows) {
  const cloth = new api.Cloth({mode: 'flat', material: 'cotton'});
  cloth.rest = Float64Array.from(points.flat());
  cloth.positions = cloth.rest.slice(); cloth.previous = cloth.rest.slice();
  cloth.velocities = new Float64Array(3 * N); cloth.baseMass = new Float64Array(N).fill(1);
  for (const v of rows[0]) cloth.baseMass[v] = 0;
  cloth.inverseMass = cloth.baseMass.slice();
  cloth.cells = []; cloth.faces = faces.slice(); cloth.edges = new Map(); cloth.bends = [];
  for (const f of faces) for (let k = 0; k < 3; k++) {
    const a = Math.min(f[k], f[(k + 1) % 3]), b = Math.max(f[k], f[(k + 1) % 3]), key = api.edgeKey(a, b), old = cloth.edges.get(key);
    if (old) old.faces++; else cloth.edges.set(key, {a, b, rest: api.distance(cloth.rest, a, b), lambda: 0, faces: 1});
  }
  const bend = (a, b) => cloth.bends.push({a, b, rest: api.distance(cloth.rest, a, b), lambda: 0});
  rows.forEach((r, i) => r.forEach((v, j) => {bend(v, r[(j + 2) % RING]); if (i + 2 < ROWS) bend(v, rows[i + 2][j]);}));
  return cloth;
}
function attach(cloth, body, bodyFaces) {
  const join = (a, b) => {const out = new Float64Array(a.length + b.length); out.set(a); out.set(b, a.length); return out;};
  const flat = Float64Array.from(body.flat());
  cloth.positions = join(cloth.positions, flat); cloth.previous = cloth.positions.slice();
  cloth.velocities = join(cloth.velocities, new Float64Array(flat.length));
  cloth.baseMass = join(cloth.baseMass, new Float64Array(body.length)); cloth.inverseMass = cloth.baseMass.slice();
  cloth.faces = cloth.faces.concat(bodyFaces.map(f => f.map(v => v + N)));
  return cloth;
}
const normal = ([a, b, c]) => {const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];};
const pointsOf = (p, count) => Array.from({length: count}, (_, v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]]);

// Euclidean triangle gap in solver units, capped at the audit pad.
function gaps(cloth, solid) {
  let gap = audit.PAD;
  const inSkin = new Set(), crossed = [];
  const lo = [0, 1, 2].map(k => Math.min(...cloth.map(t => t.lo[k]))), hi = [0, 1, 2].map(k => Math.max(...cloth.map(t => t.hi[k])));
  const near = solid.filter(b => b.lo.every((x, k) => x <= hi[k] + audit.PAD && lo[k] <= b.hi[k] + audit.PAD));
  for (const a of cloth) for (const b of near) {
    if (b.lo[1] > a.hi[1] + audit.PAD) break;
    if (a.lo.some((x, k) => x > b.hi[k] + audit.PAD || b.lo[k] > a.hi[k] + audit.PAD)) continue;
    const hit = audit.trianglePair(a.pts, b.pts);
    gap = Math.min(gap, hit.gap);
    if (hit.gap < SKIN) inSkin.add(a.i);
    if (hit.transverse || hit.coplanar) crossed.push({a: a.i, b: b.i});
  }
  return {gap, inSkin: [...inSkin], crossed};
}

module.exports = {PINS, SCALE, SKIN, ROWS, RING, N, roots, clean, audit, inside, boxes, ...tools, load, grid, makeCloth, attach, normal, pointsOf, gaps};
