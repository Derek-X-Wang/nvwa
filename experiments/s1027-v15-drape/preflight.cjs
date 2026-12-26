'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');

const SOURCE = '07becc97722c0d8b2e0d304cf88f8c10e7ebde93';
const AUDIT = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const root = path.resolve(__dirname, '../..');
const pinned = path.resolve(process.argv[2]);
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding:'utf8'}).trim();
const log = (label, data) => console.log(label, JSON.stringify(data));
const edge = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
const distance = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));

assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);
assert.equal(git(root, 'rev-parse', 'HEAD:assets/characters/mpfb-b1-v15'), 'f38a27dc4dba0b92fddc025ade94f6f561f47362');
assert.equal(git(root, 'rev-parse', 'HEAD^'), SOURCE);
assert.equal(git(pinned, 'rev-parse', 'HEAD'), AUDIT);
for (const dir of [root, pinned]) assert.equal(git(dir, 'status', '--porcelain'), '');
const audit = require(path.join(pinned, 'experiments/s955-doll/audit.js'));
const data = JSON.parse(execFileSync('python3', ['-B', path.join(__dirname, 'geometry.py')], {maxBuffer: 16 * 1024 * 1024}));

// Use exactly the pinned triangle test. This broad phase only removes pairs
// with disjoint axis-aligned boxes. No collider approximations are made.
function boxes(points, faces) {
  return faces.map((ids, i) => {
    const pts = ids.map(v => points[v]);
    return {i, ids, pts, lo: [0,1,2].map(k => Math.min(...pts.map(p => p[k]))),
      hi: [0,1,2].map(k => Math.max(...pts.map(p => p[k])))};
  }).sort((a,b) => a.lo[1] - b.lo[1]);
}

function crossing(a, b = a) {
  const self = a === b;
  let tested = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    for (let j = self ? i + 1 : 0; j < b.length; j++) {
      const q = b[j];
      if (q.lo[1] > p.hi[1] + 1e-7) break;
      if ([0,1,2].some(k => p.lo[k] > q.hi[k] + 1e-7 || q.lo[k] > p.hi[k] + 1e-7)) continue;
      if (self && p.ids.some(v => q.ids.includes(v))) continue;
      tested++;
      const hit = audit.trianglePair(p.pts, q.pts);
      if (hit.transverse || hit.coplanar) return {tested, first: {a: p.i, b: q.i, aIds: p.ids, bIds: q.ids, transverse: hit.transverse, coplanar: hit.coplanar}};
    }
  }
  return {tested, first: null};
}

// The section plane is fixed from the default target-weighted height. The
// actual triangle/plane cut is joined through mesh edges. Choose the longest
// closed loop crossing the sagittal plane to exclude separated arm loops.
function circumference(points, faces, y) {
  const nodes = new Map();
  const point = (a, b) => {
    const key = edge(a,b);
    if (!nodes.has(key)) {
      const p = points[a], q = points[b], u = (y - p[1]) / (q[1] - p[1]);
      nodes.set(key, {xyz: p.map((x,k) => x + u*(q[k]-x)), neighbors: []});
    }
    return key;
  };
  for (const face of faces) {
    const cuts = [];
    for (let i = 0; i < 3; i++) {
      const a = face[i], b = face[(i+1)%3];
      if ((points[a][1] > y) !== (points[b][1] > y)) cuts.push(point(a,b));
    }
    if (cuts.length === 0) continue;
    assert.equal(cuts.length, 2);
    nodes.get(cuts[0]).neighbors.push(cuts[1]);
    nodes.get(cuts[1]).neighbors.push(cuts[0]);
  }
  const seen = new Set(), centerLoops = [];
  for (const [start] of nodes) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    let perimeter = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < queue.length; i++) {
      const n = nodes.get(queue[i]);
      assert.equal(n.neighbors.length, 2, 'section must be a closed contour');
      lo = Math.min(lo, n.xyz[0]);
      hi = Math.max(hi, n.xyz[0]);
      for (const key of n.neighbors) {
        perimeter += distance(n.xyz, nodes.get(key).xyz) / 2;
        if (!seen.has(key)) {seen.add(key); queue.push(key);}
      }
    }
    if (lo < 0 && hi > 0) centerLoops.push(perimeter);
  }
  assert.ok(centerLoops.length, 'missing torso section');
  return Math.max(...centerLoops);
}

function gate(label, result) {
  log(label, result);
  if (result.first) {
    log('FIRST_FAILURE', {stage: label, witness: result.first});
    process.exitCode = 1;
    return false;
  }
  return true;
}

function main() {
  log('SOURCE', {head: process.env.GITHUB_SHA, base: SOURCE, audit: AUDIT, manifest: data.manifest, cc0Files: data.count});
  log('SHAPE', {pose: 'unchanged model rest pose', weights: data.preset, vertices: data.body.length, triangles: data.bodyFaces.length,
    changed: data.body.filter((p,i) => distance(p,data.fuller[i]) > 0).length,
    maxDisplacementMm: 1000 * Math.max(...data.body.map((p,i) => distance(p,data.fuller[i])))});
  const sections = Object.entries(data.stations).map(([target, y]) => {
    const start = circumference(data.body, data.bodyFaces, y), end = circumference(data.fuller, data.bodyFaces, y);
    return {target, y, defaultCm: start*100, fullerCm: end*100, deltaCm: (end-start)*100, percent: 100*(end/start-1)};
  });
  log('CIRCUMFERENCE', sections);
  assert.ok(sections.every(s => s.percent > 0 && s.percent <= 10), 'preset outside first diagnostic girth cap');
  const body = boxes(data.body, data.bodyFaces), fuller = boxes(data.fuller, data.bodyFaces);
  if (!gate('DEFAULT_BODY_SELF', crossing(body))) return;
  if (!gate('FULLER_BODY_SELF', crossing(fuller))) return;
  const garment = boxes(data.garment, data.garmentFaces);
  log('GARMENT_SOURCE_FIT', {vertices: data.garment.length, triangles: data.garmentFaces.length, scales: data.garmentScales, bodyMask: 'none for physical collider'});
  if (!gate('DEFAULT_GARMENT_BODY', crossing(garment, body))) return;
  if (!gate('DEFAULT_GARMENT_SELF', crossing(garment))) return;
  log('RESULT', {firstGeometryGate: 'pass', physics: 'pending', visual: 'not run'});
}

main();
