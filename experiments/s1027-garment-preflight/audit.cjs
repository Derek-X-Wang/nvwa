'use strict';

// Static enumeration of the public V15 default: unchanged sportsuit, unchanged
// body, unchanged rest pose. Nothing is stepped, moved, saved or uploaded.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const path = require('node:path');

const PINS = {geometry: 'c5b34abee73f15d262b835686c26ee80575093ab', proof: 'b577886d149ed8c20d54553e659b51af5bf28df8',
  audit: '6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
const root = path.resolve(__dirname, '../..');
const roots = Object.fromEntries(Object.keys(PINS).map((k, i) => [k, path.resolve(process.argv[i + 2])]));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'}).trim();
const log = (label, value) => console.log(label, JSON.stringify(value));
const num = (x, d = 2) => Number(x.toFixed(d));
const count = (items, key) => items.reduce((o, x) => {const k = key(x); o[k] = (o[k] || 0) + 1; return o;}, {});

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);
for (const [k, dir] of Object.entries(roots)) assert.equal(git(dir, 'rev-parse', 'HEAD'), PINS[k]);
assert.equal(git(roots.geometry, 'rev-parse', 'HEAD:assets/characters/mpfb-b1-v15'), 'f38a27dc4dba0b92fddc025ade94f6f561f47362');
const clean = () => {for (const dir of [root, ...Object.values(roots)]) assert.equal(git(dir, 'status', '--porcelain'), '');};
clean();

const audit = require(path.join(roots.audit, 'experiments/s955-doll/audit.js'));
const {closest} = require(path.join(roots.audit, 'experiments/s955-doll/doll.js'));
const {inside} = require(path.join(roots.proof, 'experiments/97-s1008-wall-cloth/swatch.cjs'));
const prior = path.join(roots.geometry, 'experiments/s1027-v15-drape');
const assets = path.join(roots.geometry, 'assets/characters/mpfb-b1-v15');
// The exact pinned broad phase and first-hit scan, taken from its own source.
const text = readFileSync(path.join(prior, 'preflight.cjs'), 'utf8');
const from = text.indexOf('function boxes('), to = text.indexOf('// The section plane');
assert.ok(from > 0 && to > from);
const {boxes, crossing} = new Function('audit', text.slice(from, to) + '\nreturn {boxes, crossing};')(audit);
const python = (...args) => JSON.parse(execFileSync('python3', ['-B', ...args], {maxBuffer: 32 * 1024 * 1024}));

function controls() {
  const t = [[0, 0, 0], [.01, 0, 0], [0, .01, 0]];
  const cases = {
    transverse: [[.002, .002, -.005], [.002, .002, .005], [.003, .009, .005]],
    coplanar: [[.001, .001, 0], [.006, .001, 0], [.001, .006, 0]],
    touch: [[.002, .002, 0], [.002, .002, .005], [.004, .002, .005]],
    apart: [[0, 0, .001], [.01, 0, .001], [0, .01, .001]],
  };
  const got = Object.fromEntries(Object.entries(cases).map(([k, b]) => {
    const h = audit.trianglePair(t, b);
    return [k, h.transverse ? 'transverse' : h.coplanar ? 'coplanar' : h.boundary ? 'touch' : 'apart'];
  }));
  for (const k of Object.keys(cases)) assert.equal(got[k], k);
  const v = [[0, 0, 0], [.01, 0, 0], [0, .01, 0], [0, 0, .01]];
  const tetra = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]].map(f => ({pts: f.map(i => v[i])}));
  assert.equal(inside([.002, .002, .002], tetra), true);
  assert.equal(inside([.009, .009, .009], tetra), false);
  log('CONTROLS', {triangle: Object.keys(cases), insideTetrahedron: 'pass'});
}

// Every pair, using the same boxes, pads, incidence skip and strict triangle test.
function enumerate(a, b = a) {
  const self = a === b, pairs = [];
  let tested = 0, touch = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    for (let j = self ? i + 1 : 0; j < b.length; j++) {
      const q = b[j];
      if (q.lo[1] > p.hi[1] + 1e-7) break;
      if ([0, 1, 2].some(k => p.lo[k] > q.hi[k] + 1e-7 || q.lo[k] > p.hi[k] + 1e-7)) continue;
      if (self && p.ids.some(v => q.ids.includes(v))) continue;
      tested++;
      const hit = audit.trianglePair(p.pts, q.pts);
      if (hit.transverse || hit.coplanar) pairs.push({a: p.i, b: q.i, coplanar: hit.coplanar && !hit.transverse});
      else if (hit.boundary) touch++;
    }
  }
  return {pairs, tested, touch};
}

function groups(items, links) {
  const parent = new Map(items.map(i => [i, i]));
  const find = i => {while (parent.get(i) !== i) {parent.set(i, parent.get(parent.get(i))); i = parent.get(i);} return i;};
  for (const set of links) for (const i of set) if (parent.has(i) && parent.has(set[0])) parent.set(find(i), find(set[0]));
  const out = new Map();
  for (const i of items) {const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i);}
  return [...out.values()].sort((x, y) => y.length - x.length);
}
// Links require every member present, so chain only the members that are.
const present = (sets, items) => {const s = new Set(items); return sets.map(x => x.filter(i => s.has(i))).filter(x => x.length > 1);};
function edges(faces) {
  const out = new Map();
  faces.forEach((f, i) => {for (let k = 0; k < 3; k++) {
    const x = f[k], y = f[(k + 1) % 3], key = x < y ? `${x}:${y}` : `${y}:${x}`;
    if (!out.has(key)) out.set(key, {ids: [x, y], faces: [], sum: 0});
    const e = out.get(key); e.faces.push(i); e.sum += x < y ? 1 : -1;
  }});
  return [...out.values()];
}
function nearest(point, solid) {
  let best = Infinity, at = -1;
  for (const s of solid) {
    let d = 0;
    for (let k = 0; k < 3; k++) {const g = Math.max(s.lo[k] - point[k], 0, point[k] - s.hi[k]); d += g * g;}
    if (d >= best * best) continue;
    const {rho} = closest(s.pts.map(p => p.map((x, k) => x - point[k])));
    if (rho < best) {best = rho; at = s.i;}
  }
  return {mm: best * 1000, face: at};
}

function main() {
  controls();
  const data = python(path.join(prior, 'geometry.py'));
  const extra = python(path.join(__dirname, 'helpers.py'), prior);
  const {body, bodyFaces, garment, garmentFaces} = data;
  // Dense body index is the original source id: prove it with the pinned order hash.
  assert.equal(createHash('sha256').update(JSON.stringify(body.map((_, i) => i))).digest('hex'),
    'f1f405f8f2141c96d1cfe264bacff2135cfb61cdcd71940ec593adfcf9c60b43');
  assert.deepEqual([body.length, bodyFaces.length, garment.length, garmentFaces.length], [13380, 26756, 1797, 3436]);
  const bodyEdges = edges(bodyFaces);
  assert.ok(bodyEdges.every(e => e.faces.length === 2 && e.sum === 0), 'inside test needs a closed oriented body');
  const floor = Math.min(...body.map(p => p[1])), height = Math.max(...body.map(p => p[1])) - floor;
  const pct = y => num(100 * (y - floor) / height, 1);

  // The source rule as the runtime applies it: a skin quad is hidden only when
  // all four corners are listed. Hidden skin stays in every geometric test here.
  const listed = new Set(extra.mask);
  const hidden = bodyFaces.map((_, i) => [...new Set([...bodyFaces[i - i % 2], ...bodyFaces[i - i % 2 + 1]])].every(v => listed.has(v)));
  const part = bodyFaces.map(f => {
    const sum = {};
    for (const v of f) for (const [name, w] of extra.weights[v]) {const n = name.replace(/_[lr]$/, ''); sum[n] = (sum[n] || 0) + w;}
    return Object.entries(sum).sort((x, y) => y[1] - x[1])[0][0];
  });
  const facing = bodyFaces.map(f => {
    const [a, b, c] = f.map(v => body[v]), u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s = n[2] / Math.hypot(...n);
    return s > .5 ? 'front' : s < -.5 ? 'back' : 'side';
  });
  log('BASELINE', {pose: 'unchanged rest', parameters: 'all zero', manifest: data.manifest, cc0Files: data.count,
    heightCm: num(height * 100), stationsPct: Object.fromEntries(Object.entries(data.stations).map(([k, y]) => [k, pct(y)])),
    fitScales: data.garmentScales, mapping: extra.mapping, bodyEdges: bodyEdges.length, bodyClosed: true,
    maskPoints: listed.size, hiddenTriangles: hidden.filter(Boolean).length, displayedTriangles: hidden.filter(x => !x).length});

  const gEdges = edges(garmentFaces), all = garmentFaces.map((_, i) => i);
  const pieces = groups(all, gEdges.map(e => e.faces)), pieceOf = [];
  const open = new Set(gEdges.filter(e => e.faces.length === 1).flatMap(e => e.ids));
  // Edge steps from the nearest open garment edge (neck, arm, waist, leg opening).
  const ring = garment.map((_, v) => open.has(v) ? 0 : Infinity);
  for (let changed = true; changed;) {changed = false; for (const {ids: [x, y]} of gEdges) for (const [p, q] of [[x, y], [y, x]]) if (ring[p] + 1 < ring[q]) {ring[q] = ring[p] + 1; changed = true;}}
  pieces.forEach((faces, k) => {
    for (const i of faces) pieceOf[i] = k;
    const own = [...new Set(faces.flatMap(i => garmentFaces[i]))], rim = gEdges.filter(e => e.faces.length === 1 && pieceOf[e.faces[0]] === k);
    const ids = [...new Set(rim.flatMap(e => e.ids))], ys = own.map(v => garment[v][1]);
    log('PIECE', {piece: k, triangles: faces.length, points: own.length, heightPct: [pct(Math.min(...ys)), pct(Math.max(...ys))],
      openings: groups(ids, rim.map(e => e.ids)).map(o => ({points: o.length, heightPct: [pct(Math.min(...o.map(v => garment[v][1]))), pct(Math.max(...o.map(v => garment[v][1])))]})),
      nonManifoldEdges: gEdges.filter(e => e.faces.length > 2 && pieceOf[e.faces[0]] === k).length});
  });

  const solid = boxes(body, bodyFaces), cloth = boxes(garment, garmentFaces);
  const first = crossing(cloth, solid);
  assert.deepEqual([first.tested, first.first.a, first.first.b], [954, 2924, 22152], 'accepted first witness');
  const hit = enumerate(cloth, solid);
  assert.deepEqual([hit.pairs[0].a, hit.pairs[0].b], [2924, 22152]);
  log('WITNESS', {replayed: true, testedBefore: 954, garmentPiece: pieceOf[2924], skin: hidden[22152] ? 'hidden' : 'displayed', bodyPart: part[22152], facing: facing[22152], ring: Math.min(...garmentFaces[2924].map(v => ring[v]))});
  const scaled = enumerate(boxes(garment.map(p => p.map(x => 4 * x)), garmentFaces), boxes(body.map(p => p.map(x => 4 * x)), bodyFaces));
  const key = p => `${p.a}:${p.b}`, one = new Set(hit.pairs.map(key)), four = new Set(scaled.pairs.map(key));
  const gTris = [...new Set(hit.pairs.map(p => p.a))];

  const points = garment.map(p => ({in: inside(p, solid), ...nearest(p, solid)}));
  const deep = ids => {const d = ids.map(v => points[v].mm).sort((x, y) => x - y); return d.length ? {points: d.length, medianMm: num(d[d.length >> 1]), maxMm: num(d.at(-1)), over1mm: d.filter(x => x > 1).length, over3mm: d.filter(x => x > 3).length} : {points: 0};};
  const under = garment.map((_, v) => v).filter(v => points[v].in);
  const summary = pairs => ({pairs: pairs.length, garmentTriangles: new Set(pairs.map(p => p.a)).size, bodyTriangles: new Set(pairs.map(p => p.b)).size});
  log('CROSSINGS', {tested: hit.tested, ...summary(hit.pairs), coplanarOnly: hit.pairs.filter(p => p.coplanar).length, touches: hit.touch,
    onHiddenSkin: summary(hit.pairs.filter(p => hidden[p.b])), onDisplayedSkin: summary(hit.pairs.filter(p => !hidden[p.b])),
    byPiece: count(hit.pairs, p => pieceOf[p.a]), byPart: count(hit.pairs, p => part[p.b]), byFacing: count(hit.pairs, p => facing[p.b]),
    trianglesByRing: count(gTris, i => Math.min(...garmentFaces[i].map(v => ring[v]))),
    scale4: {pairs: four.size, onlyAt1: [...one].filter(k => !four.has(k)).length, onlyAt4: [...four].filter(k => !one.has(k)).length}});
  log('POINTS_INSIDE_BODY', {of: garment.length, all: deep(under), nearestHidden: deep(under.filter(v => hidden[points[v].face])),
    nearestDisplayed: deep(under.filter(v => !hidden[points[v].face])), rim: deep(under.filter(v => ring[v] === 0)), awayFromRim: deep(under.filter(v => ring[v] > 1)),
    outside: deep(garment.map((_, v) => v).filter(v => !points[v].in))});

  // Region: crossing garment triangles joined through a shared garment point.
  const byPoint = garment.map(() => []);
  gTris.forEach(i => garmentFaces[i].forEach(v => byPoint[v].push(i)));
  const regions = groups(gTris, present(byPoint, gTris));
  log('REGION_COUNT', {regions: regions.length, sizes: regions.map(r => r.length)});
  regions.slice(0, 40).forEach((faces, k) => {
    const s = new Set(faces), pairs = hit.pairs.filter(p => s.has(p.a)), own = [...new Set(faces.flatMap(i => garmentFaces[i]))];
    const ys = own.map(v => garment[v][1]), xs = own.map(v => garment[v][0]);
    log('REGION', {region: k, piece: pieceOf[faces[0]], garmentTriangles: faces.length, pairs: pairs.length,
      heightPct: [pct(Math.min(...ys)), pct(Math.max(...ys))], side: Math.min(...xs) > 0 ? 'left' : Math.max(...xs) < 0 ? 'right' : 'both',
      facing: count(pairs, p => facing[p.b]), part: count(pairs, p => part[p.b]), hidden: pairs.filter(p => hidden[p.b]).length, displayed: pairs.filter(p => !hidden[p.b]).length,
      ring: [Math.min(...own.map(v => ring[v])), Math.max(...own.map(v => ring[v]))], inside: deep(own.filter(v => points[v].in))});
  });

  const self = enumerate(cloth);
  log('GARMENT_SELF', {...summary(self.pairs), tested: self.tested, touches: self.touch, coplanarOnly: self.pairs.filter(p => p.coplanar).length,
    byPiecePair: count(self.pairs, p => [pieceOf[p.a], pieceOf[p.b]].sort().join('-')),
    heightPct: self.pairs.length ? [pct(Math.min(...self.pairs.flatMap(p => garmentFaces[p.a]).map(v => garment[v][1]))), pct(Math.max(...self.pairs.flatMap(p => garmentFaces[p.a]).map(v => garment[v][1])))] : null});

  // Existing MPFB helper surfaces in the same base mesh. They are reference
  // surfaces, not admitted garments; this is the same static test only.
  for (const [name, h] of Object.entries(extra.helpers)) {
    const ids = [...new Set(h.faces.flat())], tri = boxes(h.points, h.faces), c = enumerate(tri, solid), own = enumerate(tri);
    const state = new Map(ids.map(v => [v, {in: inside(h.points[v], solid), ...nearest(h.points[v], solid)}]));
    const mm = keep => {const d = ids.filter(v => state.get(v).in === keep).map(v => state.get(v).mm).sort((x, y) => x - y); return d.length ? {points: d.length, minMm: num(d[0]), medianMm: num(d[d.length >> 1]), maxMm: num(d.at(-1))} : {points: 0};};
    const ys = ids.map(v => h.points[v][1]);
    log('HELPER', {name, triangles: h.faces.length, points: ids.length, pieces: groups(h.faces.map((_, i) => i), edges(h.faces).map(e => e.faces)).length,
      heightPct: [pct(Math.min(...ys)), pct(Math.max(...ys))], bodyCrossings: {...summary(c.pairs), byPart: count(c.pairs, p => part[p.b])},
      inside: mm(true), outside: mm(false), selfCrossings: summary(own.pairs)});
  }
  clean();
  const blocked = hit.pairs.length + under.length + self.pairs.length > 0;
  log('RESULT', {enumeration: 'complete', sportsuitAsClothStart: blocked ? 'BLOCKED' : 'clear', sourcesClean: true, fitClaim: 'none'});
}

main();
