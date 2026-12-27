'use strict';

// Exact replay of the frozen skirt trial, then an offline page of its states.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {Worker, isMainThread, parentPort, workerData} = require('node:worker_threads');
const S = require('../s1027-skirt-reference/skirt.cjs');
const {SCALE, RING, N, audit} = S;

// Displayed coordinates get the same crossing, self and inside tests.
if (!isMainThread) {
  parentPort.on('message', ({frame, arm, cloth, body, mark}) => {
    const pts = S.pointsOf(cloth, N), solid = S.boxes(S.pointsOf(body, body.length / 3), workerData.bodyFaces), tri = S.boxes(pts, workerData.faces), g = S.gaps(tri, solid);
    parentPort.postMessage({frame, arm, crossings: g.crossed.length, self: S.enumerate(tri).pairs.length, gap: g.gap, inside: mark ? pts.filter(p => S.inside(p, solid)).length : null});
  });
  return;
}

const TRIAL = '0611e39cd5aa01df1e9a2dc9f96f7f6ceddb1891', PLAYER = '73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3', LONG = '3135512129589155e1fc211eb7ecec4f1529292c';
const BLOBS = {'drape.cjs': 'a50d64864d1e8d0cce8de6828d590ea14dea79fc', 'skirt.cjs': '8e17c7cc903436e615b034e18dd52c9958f96805', 'morph.py': '6fe5a6c1c0c000bf5f76ac3eb8c865f91955cc36'};
const base = path.resolve(process.argv[2]), root = path.resolve(__dirname, '../..'), trialDir = path.join(root, 'experiments/s1027-skirt-reference');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'}).trim();
const log = (label, value) => console.log(label, JSON.stringify(value));
const sha = a => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
const num = (x, d = 3) => Number(x.toFixed(d)), SAMPLES = [0, 12, 24, 36, 50], INSIDE = [0, 30, 50], W = 600, H = 660;
for (const [f, blob] of Object.entries(BLOBS)) assert.equal(git(root, 'rev-parse', `HEAD:experiments/s1027-skirt-reference/${f}`), blob, f);
assert.equal(git(path.join(base, 'player'), 'rev-parse', 'HEAD'), PLAYER);
assert.equal(git(path.join(base, 'long'), 'rev-parse', 'HEAD'), LONG);
const {load, seam} = require(path.join(base, 'long/experiments/101-s1008-long-swatch/long.cjs'));
const player = path.join(base, 'player/experiments/s1027-v15-drape'), frames = [];
const f64 = createHash('sha256');
let context, rounding = 0;

function rounded(a) {
  f64.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  const out = Float32Array.from(a);
  for (let i = 0; i < a.length; i++) {assert.ok(Number.isFinite(out[i])); rounding = Math.max(rounding, Math.abs(out[i] - a[i]));}
  return out;
}
const view = {
  capture(tick, moving, still) {
    assert.equal(tick, frames.length * 12);
    const cut = 3 * N, a = moving.positions, b = still.positions;
    if (!tick) assert.equal(sha(a), sha(b));
    frames.push({moving: rounded(a.subarray(0, cut)), still: rounded(b.subarray(0, cut)), body: rounded(a.subarray(cut)), stillBody: rounded(b.subarray(cut))});
    assert.equal(sha(frames.at(-1).stillBody), sha(frames[0].stillBody), 'unchanged body');
  },
  complete(value) {context = value;},
};

async function replay() {
  const accepted = fs.readFileSync(path.join(__dirname, 'accepted.txt'), 'utf8').trim().split('\n'), print = console.log;
  let seen = 0;
  const plain = (label, value) => {if (label === 'SETTLED') delete value.elapsed; if (label === 'RESULT') delete value.seconds; return [label, value];};
  try {
    console.log = (label, raw) => {
      const line = accepted[seen++], at = line?.indexOf(' ');
      assert.ok(line, 'extra receipt ' + label);
      assert.deepEqual(plain(label, JSON.parse(raw)), plain(line.slice(0, at), JSON.parse(line.slice(at + 1))), `receipt ${seen} ${label}`);
    };
    await load(path.join(trialDir, 'drape.cjs'), [
      ['assert.equal(hash(moving.cloth.positions), hash(still.cloth.positions));', 'assert.equal(hash(moving.cloth.positions), hash(still.cloth.positions));\n  module.view.capture(0, moving.cloth, still.cloth);'],
      ['    if (mark) {const r = response(', '    if (t % SETUP.sample === 0) module.view.capture(t, moving.cloth, still.cloth);\n    if (mark) {const r = response('],
      ["  log('RESULT', {status: 'early diagnostic pass'", "  module.view.complete({faces: d.faces, bodyFaces: d.bodyFaces, rows, rowOf, edges: [...still.cloth.edges.values()], totals});\n  log('RESULT', {status: 'early diagnostic pass'"],
      ['main().catch(e => {console.error(e); process.exit(1);});', 'module.exports = main();'],
    ], {view});
  } finally {console.log = print;}
  assert.equal(seen, accepted.length, 'receipt count');
  assert.ok(context && frames.length === 51);
  log('PHYSICS_REPLAY', {trial: TRIAL, run: 52031699068, receipts: seen, identical: true, frames: 51, statesF64: f64.digest('hex'), maxRoundingMm: rounding * 1000 / SCALE});
}

async function displayAudit() {
  const {faces, bodyFaces, edges, totals, rows, rowOf} = context, rowsOut = [], jobs = [];
  frames.forEach((f, frame) => {for (const arm of ['moving', 'still']) jobs.push({frame, arm, cloth: f[arm], body: arm === 'moving' ? f.body : f.stillBody, mark: INSIDE.includes(frame)});});
  const pending = jobs.slice();
  await Promise.all(Array.from({length: 4}, () => new Promise((ok, no) => {
    const w = new Worker(__filename, {argv: [process.argv[2]], workerData: {faces, bodyFaces}});
    const next = () => {const j = pending.shift(); if (j) w.postMessage(j); else {w.terminate(); ok();}};
    w.on('error', no); w.on('message', r => {rowsOut.push(r); next();}); next();
  })));
  assert.equal(rowsOut.length, 102);
  // Start, end of the 360 growth steps, end of hold: 0, 3 and 5 s, both bodies.
  const insideFrames = rowsOut.filter(r => r.inside !== null).map(r => r.frame).sort((a, b) => a - b);
  assert.deepEqual(insideFrames, [0, 0, 360 / 12, 360 / 12, 50, 50]);
  for (const r of rowsOut) assert.ok(!r.crossings && !r.self && !r.inside, 'display geometry ' + JSON.stringify(r));
  const at = (a, v) => [a[3 * v], a[3 * v + 1], a[3 * v + 2]], gap = (a, b, v) => 1000 / SCALE * Math.hypot(...at(a, v).map((x, k) => x - b[3 * v + k]));
  let stretch = {moving: 0, still: 0};
  for (const f of frames) for (const arm of ['moving', 'still']) for (const e of edges) stretch[arm] = Math.max(stretch[arm], Math.hypot(...at(f[arm], e.a).map((x, k) => x - f[arm][3 * e.b + k])) / e.rest);
  assert.ok(stretch.moving <= totals.moving.stretch + 1e-5 && stretch.still <= totals.static.stretch + 1e-5, 'display stretch');
  const end = frames[50], ring = rows[0].map(v => gap(end.moving, frames[0].moving, v)), free = rowOf.map((r, v) => ({r, v, mm: gap(end.moving, end.still, v)})).filter(x => x.r > 0).sort((a, b) => b.mm - a.mm);
  assert.ok(frames.every(f => rows[0].every(v => gap(f.still, frames[0].still, v) === 0)), 'still waist support moved');
  assert.ok(Math.abs(free[0].mm - 15.211) < .001 && Math.abs(Math.max(...ring) - 13.41) < .01);
  log('DISPLAY_GEOMETRY', {pairs: 102, crossings: 0, self: 0, insidePairs: insideFrames.length, insideFrames: [...new Set(insideFrames)], inside: 0, minGapMm: num(1000 * Math.min(...rowsOut.map(r => r.gap)) / SCALE),
    waistSupportMoveMm: [num(Math.min(...ring), 2), num(Math.max(...ring), 2)], peak: {mm: num(free[0].mm, 2), ringsBelowWaist: free[0].r}, stretch: Object.values(stretch).map(x => num(x, 5))});
}

function makePage() {
  const B = frames[0].body.length, C = 3 * N, stride = B + 2 * C, data = new Float32Array(stride * 51), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  frames.forEach((f, i) => {data.set(f.body, i * stride); data.set(f.moving, i * stride + B); data.set(f.still, i * stride + B + C);});
  for (let i = 0; i < data.length; i++) {lo[i % 3] = Math.min(lo[i % 3], data[i]); hi[i % 3] = Math.max(hi[i % 3], data[i]);}
  const bodyIndices = context.bodyFaces.flat(), clothIndices = context.faces.flat();
  const meta = {body: B / 3, cloth: N, frames: 51, stride, fps: 10, lo, hi, bodyIndices, clothIndices, support: context.rows[0], dataHash: sha(data), bodyIndexHash: sha(Uint16Array.from(bodyIndices)), clothIndexHash: sha(Uint16Array.from(clothIndices))};
  let page = fs.readFileSync(path.join(player, 'visual.html'), 'utf8');
  for (const [from, to] of require('./page.cjs')) page = seam(page, from, to);
  page = seam(seam(page, '__META__', JSON.stringify(meta)), '__FRAMES__', Buffer.from(data.buffer).toString('base64'));
  log('DISPLAY_PACK', {dataHash: meta.dataHash, bodyIndexHash: meta.bodyIndexHash, clothIndexHash: meta.clothIndexHash, pageSha256: createHash('sha256').update(page).digest('hex'), bytes: Buffer.byteLength(page)});
  return {page, meta};
}

// Independent expectation: which surface is in front at a lattice of pixels,
// ray cast here from the Float64-checked states, not from the page's drawing.
function expected(meta) {
  const s = Math.SQRT1_2, views = {angle: [[s, 0, s], [s, 0, -s]], side: [[1, 0, 0], [0, 0, -1]]}, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [0, 1, 2].map(k => (i >> k & 1 ? meta.hi : meta.lo)[k])), across = r => {const x = corners.map(c => dot(c, r)); return [Math.min(...x), Math.max(...x)];};
  const ppu = Math.min((H - 28) / (meta.hi[1] - meta.lo[1]), (W - 28) / Math.max(...Object.values(views).map(([, r]) => {const [a, b] = across(r); return b - a;}))), STEP = 12, out = [];
  const shift = [[0, 0], [-.7, -.7], [.7, -.7], [-.7, .7], [.7, .7]], cols = Math.floor(W / STEP), rowsN = Math.floor(H / STEP);
  for (const [name, [camera, right]] of Object.entries(views)) for (const frame of SAMPLES) for (const pane of [0, 1]) {
    const f = frames[frame], [a, b] = across(right), cx = (a + b) / 2, cy = (meta.lo[1] + meta.hi[1]) / 2, depth = shift.map(() => new Float64Array(cols * rowsN).fill(-Infinity)), kind = shift.map(() => new Uint8Array(cols * rowsN));
    const project = (p, v) => {const q = [p[3 * v], p[3 * v + 1], p[3 * v + 2]]; return [(dot(q, right) - cx) * ppu + W / 2, (q[1] - cy) * ppu + H / 2, dot(q, camera)];};
    for (const [pts, faces, id] of [[pane ? f.stillBody : f.body, context.bodyFaces, 1], [pane ? f.still : f.moving, context.faces, 2]]) for (const face of faces) {
      const [p, q, r] = face.map(v => project(pts, v)), area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (Math.abs(area) < 1e-9) continue;
      const lim = k => [Math.max(0, Math.floor((Math.min(p[k], q[k], r[k]) - 1.3) / STEP)), Math.ceil((Math.max(p[k], q[k], r[k]) + 1.3) / STEP)], [x0, x1] = lim(0), [y0, y1] = lim(1);
      for (let y = y0; y <= Math.min(y1, rowsN - 1); y++) for (let x = x0; x <= Math.min(x1, cols - 1); x++) shift.forEach(([dx, dy], n) => {
        const X = x * STEP + .5 + dx, Y = y * STEP + .5 + dy, u = ((X - p[0]) * (r[1] - p[1]) - (Y - p[1]) * (r[0] - p[0])) / area, v = ((q[0] - p[0]) * (Y - p[1]) - (q[1] - p[1]) * (X - p[0])) / area;
        if (u < 0 || v < 0 || u + v > 1) return;
        const z = p[2] + u * (q[2] - p[2]) + v * (r[2] - p[2]), i = y * cols + x;
        if (z > depth[n][i]) {depth[n][i] = z; kind[n][i] = id;}
      });
    }
    const marks = context.rows[0].map(v => project(pane ? f.still : f.moving, v)), points = [];
    for (let i = 0; i < cols * rowsN; i++) {
      const x = i % cols * STEP, y = Math.floor(i / cols) * STEP;
      if (kind.every(k => k[i] === kind[0][i]) && marks.every(m => Math.hypot(m[0] - x, m[1] - y) > 6)) points.push([x, y, kind[0][i]]);
    }
    out.push({view: name, frame, pane, points});
  }
  return out;
}

async function main() {
  const began = performance.now();
  await replay();
  await displayAudit();
  const {page, meta} = makePage(), plan = expected(meta);
  const surface = c => c[0] === 15 && c[1] === 23 && c[2] === 31 ? 0 : c[0] > c[2] && c[2] > c[1] ? 3 : c[0] > c[1] ? 2 : 1;
  const check = async evaluate => {
    const tally = {frames: SAMPLES, sets: 0, background: 0, body: 0, skirt: 0, mismatches: 0, supportPixels: []};
    for (const view of ['angle', 'side']) {
      await evaluate(`document.getElementById('${view}').click()`);
      for (const set of plan.filter(p => p.view === view)) {
        const got = await evaluate(`diagnostic.sample(${set.frame},${set.pane},${JSON.stringify(set.points.map(p => p.slice(0, 2)))})`), here = [0, 0, 0];
        assert.equal(got.clock, (set.frame / 10).toFixed(1) + ' s');
        got.colors.forEach((c, i) => {here[set.points[i][2]]++; tally.mismatches += surface(c) !== set.points[i][2];});
        assert.ok(here[1] > 20 && here[2] > 20 && got.support > 0, 'thin sample ' + JSON.stringify({view, here, support: got.support}));
        tally.sets++; tally.background += here[0]; tally.body += here[1]; tally.skirt += here[2]; tally.supportPixels.push(got.support);
      }
    }
    log('DISPLAYED_PIXELS', tally);
    assert.equal(tally.mismatches, 0, 'displayed surface differs from the computed state');
  };
  const browser = load(path.join(player, 'visual-browser.cjs'), [
    ["stage='details';", "stage='displayed pixels';await module.check(evaluate);stage='details';"],
    ["d.textContent.includes('52024225501')&&d.textContent.includes('52023376357')", "['52023376357','52030678601','52031349149','52024225501'].every(x=>d.textContent.includes(x))"],
  ], {check});
  await browser.browserCheck(page, meta);
  S.clean();
  assert.equal(git(path.join(base, 'player'), 'status', '--porcelain'), '');
  log('VIEW_RESULT', {status: 'offline page checked', exported: false, viewed: false, fitClaim: 'none', seconds: num((performance.now() - began) / 1000, 1)});
}
main().catch(e => {console.error(String(e.stack || e).slice(0, 1800)); process.exit(1);});
