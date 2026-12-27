'use strict';

// Static reference gate plus one throwaway step of the unedited pinned solver.
const assert = require('node:assert/strict');
const path = require('node:path');
const S = require('./skirt.cjs');
const {SCALE, SKIN, ROWS, RING, N} = S;
const log = (label, value) => console.log(label, JSON.stringify(value));
const num = (x, d = 2) => Number(x.toFixed(d)), mm = x => num(1000 * x / SCALE, 3);
const count = (items, key) => items.reduce((o, x) => {const k = key(x); o[k] = (o[k] || 0) + 1; return o;}, {});
const mix = (a, b, u) => u === 0 ? a : u === 1 ? b : a.map((p, i) => p.map((x, k) => x + u * (b[i][k] - x)));

S.clean();
const d = S.load(), {faces, bodyFaces} = d, {rows, oriented, openEdges} = S.grid(d.skirt, d.morph.quads);
const rowOf = [];
rows.forEach((r, i) => r.forEach(v => {rowOf[v] = i;}));
const floor = Math.min(...d.body.map(p => p[1])), height = Math.max(...d.body.map(p => p[1])) - floor;
const pct = y => num(100 * (y - floor) / height, 1);
const part = bodyFaces.map(f => {
  const sum = {};
  for (const v of f) for (const [name, w] of d.weights[v]) {const n = name.replace(/_[lr]$/, ''); sum[n] = (sum[n] || 0) + w;}
  return Object.entries(sum).sort((x, y) => y[1] - x[1])[0][0];
});
const LOWER = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'thigh', 'calf', 'foot', 'ball']);
const failed = [];
const gate = (name, ok) => {if (!ok) failed.push(name);};
const length = (pts, ids) => ids.reduce((s, v, i) => s + Math.hypot(...pts[v].map((x, k) => x - pts[ids[(i + 1) % ids.length]][k])), 0);

// Outward faces, and legs/hips inside while arms stay outside every ring.
// Rings are not perfectly flat, so allow 1% of section points at each ring.
function dressed(label, skirt, body) {
  const outward = faces.filter(f => {
    const c = [0, 1, 2].map(k => (skirt[f[0]][k] + skirt[f[1]][k] + skirt[f[2]][k]) / 3), r = rows[rowOf[f[0]]];
    const axis = [0, 2].map(k => r.reduce((s, v) => s + skirt[v][k], 0) / RING), n = S.normal(f.map(v => skirt[v]));
    return n[0] * (c[0] - axis[0]) + n[2] * (c[2] - axis[1]) > 0;
  }).length;
  let lower = 1, arms = 0, cuts = 0, tilt = 0;
  for (const r of rows) {
    const poly = r.map(v => [skirt[v][0], skirt[v][2]]), ys = r.map(v => skirt[v][1]), y = ys.reduce((a, b) => a + b, 0) / RING, tally = {lower: [0, 0], arms: [0, 0]};
    tilt = Math.max(tilt, Math.max(...ys) - Math.min(...ys));
    bodyFaces.forEach((f, i) => {
      for (let k = 0; k < 3; k++) {
        const a = body[f[k]], b = body[f[(k + 1) % 3]];
        if ((a[1] > y) === (b[1] > y)) continue;
        const u = (y - a[1]) / (b[1] - a[1]), x = a[0] + u * (b[0] - a[0]), z = a[2] + u * (b[2] - a[2]);
        let within = false;
        for (let m = 0; m < RING; m++) {const [px, pz] = poly[m], [qx, qz] = poly[(m + 1) % RING]; if ((pz > z) !== (qz > z) && x < px + (z - pz) / (qz - pz) * (qx - px)) within = !within;}
        const t = tally[LOWER.has(part[i]) ? 'lower' : 'arms']; t[0]++; t[1] += within; cuts++;
      }
    });
    assert.ok(tally.lower[0], 'ring misses the body');
    lower = Math.min(lower, tally.lower[1] / tally.lower[0]);
    if (tally.arms[0]) arms = Math.max(arms, tally.arms[1] / tally.arms[0]);
  }
  log('DRESSED', {input: label, outwardFaces: outward, faces: faces.length, minLowerBodyInside: num(lower, 4), maxArmInside: num(arms, 4), sectionPoints: cuts, maxRingTiltMm: mm(tilt),
    topPct: pct(skirt[rows[0][0]][1]), hemPct: pct(skirt[rows.at(-1)[0]][1]), topRingCm: num(100 * length(skirt, rows[0]) / SCALE), hemRingCm: num(100 * length(skirt, rows.at(-1)) / SCALE)});
  gate(label + ' dressed', outward === faces.length && lower >= .99 && arms <= .01);
}

function state(label, u, skirt, body, full) {
  const cloth = S.boxes(skirt, faces), solid = S.boxes(body, bodyFaces), g = S.gaps(cloth, solid), hit = S.enumerate(cloth, solid);
  assert.equal(hit.pairs.length, g.crossed.length, 'two scans disagree');
  const rowsOf = ids => count([...ids], i => Math.min(...faces[i].map(v => rowOf[v]))), crossed = new Set(hit.pairs.map(p => p.a));
  const ys = [...crossed].flatMap(i => faces[i].map(v => skirt[v][1])), row = {input: label, u, crossings: hit.pairs.length, crossedFaces: crossed.size,
    crossedPct: ys.length ? [pct(Math.min(...ys)), pct(Math.max(...ys))] : null, crossedRows: rowsOf(crossed), parts: count(hit.pairs, p => part[p.b]),
    supportBandCrossed: [...crossed].filter(i => faces[i].some(v => rowOf[v] === 0)).length, shellGapMm: mm(g.gap), facesInSkin: g.inSkin.length, skinRows: rowsOf(g.inSkin)};
  row.self = S.enumerate(cloth).pairs.length;
  if (full) {row.inside = skirt.filter(p => S.inside(p, solid)).length; log('STATE', row);}
  return row;
}

function step() {
  const api = require(path.join(S.roots.cloth, 'experiments/s939-cloth-touch/cloth.js'));
  const cloth = S.attach(S.makeCloth(api, d.skirt, faces, rows), d.body, bodyFaces), size = 3 * N, start = cloth.positions.slice(), before = new Float64Array(size), push = new Float64Array(size);
  const hits = [];
  let total = 0;
  cloth.traceStep = (stage, i, p) => {
    if (stage === 'release') {before.set(p.subarray(0, size)); total = cloth.selfContacts.total;}
    if (stage === 'contact') {for (let k = 0; k < size; k++) push[k] += p[k] - before[k]; if (i >= 4) hits.push(cloth.selfContacts.total - total);}
  };
  cloth.step();
  const p = cloth.positions, now = S.pointsOf(p, N), out = Array.from({length: N}, () => [0, 0, 0]);
  for (const f of faces) {const n = S.normal(f.map(v => d.skirt[v])); for (const v of f) for (let k = 0; k < 3; k++) out[v][k] += n[k];}
  const shove = now.map((_, v) => Math.hypot(push[3 * v], push[3 * v + 1], push[3 * v + 2])), moved = shove.map((x, v) => v).filter(v => shove[v] > 0);
  const inward = moved.filter(v => [0, 1, 2].reduce((s, k) => s + push[3 * v + k] * out[v][k], 0) < 0);
  const flipped = faces.filter(f => {const a = S.normal(f.map(v => d.skirt[v])), b = S.normal(f.map(v => now[v])); return a.reduce((s, x, k) => s + x * b[k], 0) <= 0;}).length;
  const ratio = [...cloth.edges.values()].map(e => api.distance(p, e.a, e.b) / e.rest), tri = S.boxes(now, faces), solid = S.boxes(d.body, bodyFaces), g = S.gaps(tri, solid);
  const fixed = rows[0].every(v => [0, 1, 2].every(k => p[3 * v + k] === start[3 * v + k])) && start.subarray(size).every((x, i) => x === p[size + i]);
  const worst = shove.indexOf(Math.max(...shove));
  const row = {solver: 'unedited', heldPoints: RING, edges: cloth.edges.size, bends: cloth.bends.length, contactsPerPass: hits, pointsShoved: moved.length, shovedInward: inward.length,
    maxShoveMm: mm(shove[worst]), worstRow: rowOf[worst], shovedRows: count(moved, v => rowOf[v]), maxMoveMm: mm(Math.max(...now.map((q, v) => Math.hypot(...q.map((x, k) => x - d.skirt[v][k]))))),
    minEdgeRatio: num(Math.min(...ratio), 5), maxEdgeRatio: num(Math.max(...ratio), 5), flippedFaces: flipped, crossings: g.crossed.length, self: S.enumerate(tri).pairs.length, shellGapMm: mm(g.gap), supportAndBodyExact: fixed};
  log('FIRST_STEP', row);
  gate('first step', p.every(Number.isFinite) && fixed && !flipped && !row.crossings && !row.self && row.maxEdgeRatio <= 1.35);
}

const spans = d.morph.default.map((p, v) => Math.hypot(...p.map((x, k) => 1000 * (d.morph.fuller[v][k] - x))));
log('SOURCE', {pins: S.PINS, points: N, triangles: faces.length, rings: ROWS, perRing: RING, openEdges, oriented, targetRows: d.morph.targetRows,
  mappedMoveMaxMm: num(Math.max(...spans)), mappedTopRingMoveMm: [Math.min, Math.max].map(f => num(f(...rows[0].map(v => spans[v])))), contactSkinMm: mm(SKIN)});
gate('orientation', oriented && openEdges === 2 * RING);
const edge = S.edges(faces), ratios = edge.map(({ids: [a, b]}) => Math.hypot(...d.fullerSkirt[a].map((x, k) => x - d.fullerSkirt[b][k])) / Math.hypot(...d.skirt[a].map((x, k) => x - d.skirt[b][k])));
log('MAPPED_VS_RAW_EDGES', {min: num(Math.min(...ratios), 4), max: num(Math.max(...ratios), 4), edgeMm: [Math.min, Math.max].map(f => mm(f(...edge.map(({ids: [a, b]}) => Math.hypot(...d.skirt[a].map((x, k) => x - d.skirt[b][k]))))))});
dressed('default', d.skirt, d.body);
dressed('fuller mapped', d.fullerSkirt, d.fullerBody);
for (const mapped of [true, false]) {
  const label = mapped ? 'mapped skirt' : 'raw skirt', seen = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10, full = i % 5 === 0 && (mapped || i > 0);
    seen.push(state(label, u, mapped ? mix(d.skirt, d.fullerSkirt, u) : d.skirt, mix(d.body, d.fullerBody, u), full));
  }
  const first = seen.find(r => r.crossings), band = seen.find(r => r.supportBandCrossed);
  log('PHASE', {input: label, samples: seen.length, minShellGapMm: Math.min(...seen.map(r => r.shellGapMm)), firstCrossing: first || null, firstSupportBandCrossing: band ? band.u : null});
  if (mapped) gate('mapped reference', seen.every(r => !r.crossings && !r.self && !r.inside));
}
step();
S.clean();
log('RESULT', {referenceGate: failed.length ? 'BLOCKED' : 'clear', failed, fitClaim: 'none', simulation: 'one throwaway step only'});
