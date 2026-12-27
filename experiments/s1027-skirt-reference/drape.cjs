'use strict';

// One preregistered trial: settle the raw reference skirt on the default V15
// body, then one growing continuation beside one unchanged-body continuation.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {Worker, isMainThread, parentPort, workerData} = require('node:worker_threads');
const S = require('./skirt.cjs');
const {SCALE, SKIN, ROWS, RING, N} = S;
const SIZE = 3 * N;
const SETUP = Object.freeze({minSettle: 240, maxSettle: 1440, growth: 360, hold: 240, sample: 12, window: 60, near: .012,
  stretch: 1.35, meanSpeed: .16, maxDrift: .01, centerDrift: .05, responseMax: .012, responseRms: .002, responseOut: .009});
const num = (x, d = 3) => Number(x.toFixed(d)), mm = x => num(1000 * x / SCALE);
const flatMix = (a, b, u) => {if (u === 0) return a; if (u === 1) return b; return a.map((x, i) => x + u * (b[i] - x));};

// Audits are pure functions of one recorded state, so they run beside the solver.
if (!isMainThread) {
  const {faces, bodyFaces, body, fuller, rowOf} = workerData;
  let at = null, solid = null;
  parentPort.on('message', ({phase, tick, u, points, mark}) => {
    if (at !== u) {solid = S.boxes(S.pointsOf(flatMix(body, fuller, u), body.length / 3), bodyFaces); at = u;}
    const pts = S.pointsOf(points, N), tri = S.boxes(pts, faces), g = S.gaps(tri, solid), row = i => Math.min(...faces[i].map(v => rowOf[v]));
    parentPort.postMessage({phase, tick, u, crossings: g.crossed.length, firstCrossing: g.crossed.length ? {...g.crossed[0], row: row(g.crossed[0].a)} : null,
      self: S.enumerate(tri).pairs.length, gapMm: mm(g.gap), facesInSkin: g.inSkin.filter(i => i >= 0).length,
      skinRows: g.inSkin.reduce((o, i) => {o[row(i)] = (o[row(i)] || 0) + 1; return o;}, {}), inside: mark ? pts.filter(p => S.inside(p, solid)).length : null});
  });
  return;
}

const log = (label, value) => console.log(label, JSON.stringify(value));
const hash = a => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
const smooth = t => t * t * t * (10 + t * (-15 + 6 * t));

S.clean();
const longRoot = path.join(path.resolve(process.argv[2]), 'long');
assert.equal(execFileSync('git', ['-C', longRoot, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), '3135512129589155e1fc211eb7ecec4f1529292c');
const {load} = require(path.join(longRoot, 'experiments/101-s1008-long-swatch/long.cjs'));
const clothFile = path.join(S.roots.cloth, 'experiments/s939-cloth-touch/cloth.js'), original = require(clothFile);
const d = S.load(), OWN = d.faces.length, {rows} = S.grid(d.skirt, d.morph.quads), rowOf = [];
rows.forEach((r, i) => r.forEach(v => {rowOf[v] = i;}));

// Broad phase only: skip body faces that share no 5 cm cell with a cloth box,
// and body/body pairs, whose correction is always zero. Order, narrow phase and
// constraints are the pinned text. control() proves bit equality on this mesh.
const CELL = .2, HALF = 8, DIM = Math.ceil(2 * HALF / CELL), used = new Uint8Array(DIM ** 3), fixedBoxes = new WeakMap();
const cells = (b, skin) => [0, 1, 2].flatMap(k => {
  const lo = Math.floor((b.low[k] - skin + HALF) / CELL), hi = Math.floor((b.high[k] + skin + HALF) / CELL);
  assert.ok(lo >= 0 && hi < DIM, 'outside contact grid');
  return [lo, hi];
});
function prune(faces, skin, box) {
  const own = [];
  for (let i = 0; i < OWN; i++) own.push(box(faces[i]));
  let fixed = fixedBoxes.get(faces);
  if (!fixed) {
    fixed = [];
    for (let i = OWN; i < faces.length; i++) {const b = box(faces[i]); b.fixed = true; b.cells = cells(b, 0); fixed.push(b);}
    fixedBoxes.set(faces, fixed);
  }
  used.fill(0);
  for (const b of own) {const c = cells(b, skin); for (let x = c[0]; x <= c[1]; x++) for (let y = c[2]; y <= c[3]; y++) for (let z = c[4]; z <= c[5]; z++) used[(x * DIM + y) * DIM + z] = 1;}
  for (const b of fixed) {
    const c = b.cells; let near = false;
    for (let x = c[0]; x <= c[1] && !near; x++) for (let y = c[2]; y <= c[3] && !near; y++) for (let z = c[4]; z <= c[5] && !near; z++) near = used[(x * DIM + y) * DIM + z] === 1;
    if (near) own.push(b);
  }
  return own;
}
const api = load(clothFile, [
  ['const boxes = faces.map(face => {', 'const boxes = module.prune(faces, SELF_SKIN, face => {'],
  ['        if (b.low[0] > a.high[0] + SELF_SKIN) break;', '        if (b.low[0] > a.high[0] + SELF_SKIN) break;\n        if (a.fixed && b.fixed) continue;'],
  ['          contacts.total++;', '          contacts.total++;\n          if (a.fixed || b.fixed) {contacts.body = (contacts.body || 0) + 1; module.touched((a.fixed ? b : a).face);}'],
], {prune, touched: face => {touchRows[Math.min(...face.map(v => rowOf[v]))]++;}});
let touchRows = new Array(ROWS).fill(0);

const body = Float64Array.from(d.body.flat()), fuller = Float64Array.from(d.fullerBody.flat());
const ringOf = pts => Float64Array.from(rows[0].flatMap(v => pts[v])), rawRing = ringOf(d.skirt), mappedRing = ringOf(d.fullerSkirt);
const goal = u => ({u, body: flatMix(body, fuller, u), ring: flatMix(rawRing, mappedRing, u)});

// Moves only the 36 held waist points and the body. Everything else is solved.
function drive(cloth) {
  let next, last;
  cloth.traceStep = (stage, i, p) => {
    if (stage !== 'predicted') return;
    p.set(next.body, SIZE);
    rows[0].forEach((v, k) => p.set(next.ring.subarray(3 * k, 3 * k + 3), 3 * v));
  };
  return {cloth, step(g) {
    next = g;
    if (g.body !== last) {fixedBoxes.delete(cloth.faces); last = g.body;}
    cloth.step();
    const p = cloth.positions;
    for (let i = 0; i < g.body.length; i++) if (p[SIZE + i] !== g.body[i]) throw Error('cloth moved the body');
    rows[0].forEach((v, k) => {for (let j = 0; j < 3; j++) if (p[3 * v + j] !== g.ring[3 * k + j]) throw Error('cloth moved the waist support');});
  }};
}
const fresh = which => drive(S.attach(S.makeCloth(which, d.skirt, d.faces, rows), d.body, d.bodyFaces));
function fork({cloth}) {
  const {traceStep, ...state} = cloth, copy = Object.assign(Object.create(Object.getPrototypeOf(cloth)), structuredClone(state));
  for (const k of ['positions', 'previous', 'velocities', 'rest', 'baseMass']) {assert.deepEqual(copy[k], cloth[k]); assert.notEqual(copy[k], cloth[k]);}
  return drive(copy);
}

function control() {
  const a = fresh(original), b = fresh(api);
  let contacts = 0;
  for (const u of [0, .01, .02]) {
    const g = goal(u);
    a.step(g); b.step(g);
    assert.equal(hash(a.cloth.positions), hash(b.cloth.positions), 'broad phase changed positions');
    assert.equal(hash(a.cloth.velocities), hash(b.cloth.velocities), 'broad phase changed velocities');
    assert.equal(a.cloth.selfContacts.total, b.cloth.selfContacts.total);
    contacts += b.cloth.selfContacts.body || 0;
  }
  assert.ok(contacts > 0);
  touchRows.fill(0);
  log('BROADPHASE_CONTROL', {steps: 3, movingBody: true, bitIdentical: true, bodyContacts: contacts});
}

// Exact horizontal cuts of the skirt surface itself, so tilted rings are fine
// and there is no tolerance. Covers every height where the tube is complete.
const LOWER = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03', 'thigh', 'calf', 'foot', 'ball']);
const part = d.bodyFaces.map(f => {
  const sum = {};
  for (const v of f) for (const [name, w] of d.weights[v]) {const n = name.replace(/_[lr]$/, ''); sum[n] = (sum[n] || 0) + w;}
  return Object.entries(sum).sort((x, y) => y[1] - x[1])[0][0];
});
function dressed(label, skirt, solid) {
  const cut = (pts, f, y) => {
    const out = [];
    for (let k = 0; k < 3; k++) {const a = pts[f[k]], b = pts[f[(k + 1) % 3]]; if ((a[1] > y) !== (b[1] > y)) {const u = (y - a[1]) / (b[1] - a[1]); out.push([a[0] + u * (b[0] - a[0]), a[2] + u * (b[2] - a[2])]);}}
    return out;
  };
  const high = Math.min(...rows[0].map(v => skirt[v][1])), low = Math.max(...rows.at(-1).map(v => skirt[v][1])), total = {lower: [0, 0], arms: [0, 0]};
  for (let i = 1; i < 40; i++) {
    const y = low + (high - low) * i / 40, loop = d.faces.map(f => cut(skirt, f, y)).filter(s => s.length === 2);
    assert.ok(loop.length >= 3);
    d.bodyFaces.forEach((f, n) => {
      for (const [x, z] of cut(solid, f, y)) {
        let within = false;
        for (const [[px, pz], [qx, qz]] of loop) if ((pz > z) !== (qz > z) && x < px + (z - pz) / (qz - pz) * (qx - px)) within = !within;
        const t = total[LOWER.has(part[n]) ? 'lower' : 'arms']; t[0]++; t[1] += within;
      }
    });
  }
  const pass = total.lower[0] > 0 && total.lower[1] === total.lower[0] && total.arms[1] === 0;
  log('DRESSED_EXACT', {state: label, heights: 39, legsAndHips: total.lower, armsAndHands: total.arms, pass});
  return pass;
}

function pool(size) {
  const wait = [], rowsOut = [], workers = Array.from({length: size}, () => new Worker(__filename, {argv: [process.argv[2]], workerData: {faces: d.faces, bodyFaces: d.bodyFaces, body, fuller, rowOf}}));
  let next = 0, open = 0, error = null;
  const settle = () => {if (error || !open) while (wait.length) {const [ok, no] = wait.shift(); error ? no(error) : ok();}};
  for (const w of workers) {w.on('message', r => {rowsOut.push(r); open--; settle();}); w.on('error', e => {error = e; settle();});}
  return {rows: rowsOut, send(phase, tick, u, cloth, mark = false) {open++; workers[next++ % size].postMessage({phase, tick, u, points: cloth.positions.slice(0, SIZE), mark});},
    done: () => new Promise((ok, no) => {wait.push([ok, no]); settle();}), close: () => Promise.all(workers.map(w => w.terminate()))};
}
const stretch = cloth => {let max = 0; for (const e of cloth.edges.values()) max = Math.max(max, api.distance(cloth.positions, e.a, e.b) / e.rest); return max;};
function windowed(lane) {
  let from = null, now = null, at = 0;
  return () => {
    if (at % SETUP.window === 0) {from = from ? from : lane.start; now = {max: 0, center: 0, meanSpeed: 0, point: null};}
    at++;
    const p = lane.cloth.positions, v = lane.cloth.velocities, c = [0, 0, 0]; let speed = 0;
    for (let i = 0; i < SIZE; i += 3) {
      const m = [p[i] - from[i], p[i + 1] - from[i + 1], p[i + 2] - from[i + 2]], len = Math.hypot(...m);
      if (len > now.max) {now.max = len; now.point = i / 3;}
      for (let k = 0; k < 3; k++) c[k] += m[k] / N;
      speed += Math.hypot(v[i], v[i + 1], v[i + 2]) / N;
    }
    now.center = Math.max(now.center, Math.hypot(...c)); now.meanSpeed = Math.max(now.meanSpeed, speed);
    if (at % SETUP.window) return null;
    from = p.slice(0, SIZE);
    return {maxMm: mm(now.max), centerMm: mm(now.center), meanSpeed: num(now.meanSpeed, 5), row: now.point === null ? null : rowOf[now.point],
      stable: now.max <= SETUP.maxDrift && now.center <= SETUP.centerDrift && now.meanSpeed <= SETUP.meanSpeed};
  };
}
function response(a, b) {
  const byRow = new Array(ROWS).fill(0); let max = 0, sum = 0, out = 0;
  for (let i = 1; i < ROWS; i++) for (const v of rows[i]) {
    const m = [0, 1, 2].map(k => a.positions[3 * v + k] - b.positions[3 * v + k]), len = Math.hypot(...m);
    byRow[i] = Math.max(byRow[i], len); max = Math.max(max, len); sum += len * len; out = Math.max(out, m[2]);
  }
  return {max, rms: Math.sqrt(sum / (N - RING)), out, byRow};
}

async function main() {
  const began = performance.now(), seconds = () => num((performance.now() - began) / 1000, 1);
  const bodies = [hash(body), hash(fuller)];
  log('SETUP', {...SETUP, solver: S.PINS.cloth, broadphaseLoader: '3135512', heldPoints: RING, freePoints: N - RING, support: 'waist ring only; follows the V15 target rows during growth', rest: 'raw default skirt, fixed'});
  const stop = (gate, detail) => {log('FIRST_FAILURE', {gate, ...detail}); log('RESULT', {status: 'FAIL', gate, seconds: seconds()}); process.exitCode = 1;};
  if (!dressed('default', d.skirt, d.body) || !dressed('fuller mapped', d.fullerSkirt, d.fullerBody)) return stop('dressed', {});
  control();
  const audits = pool(3), lane = fresh(api), start = goal(0), restHash = hash(lane.cloth.rest);
  const totals = {settle: {steps: 0, contacts: 0, stretch: 1}, moving: {steps: 0, contacts: 0, stretch: 1}, static: {steps: 0, contacts: 0, stretch: 1}};
  let broke = null;
  function advance(l, g, phase, tick, mark = false) {
    l.step(g);
    const t = totals[phase], ratio = stretch(l.cloth);
    t.steps++; t.contacts += l.cloth.selfContacts.body || 0; t.stretch = Math.max(t.stretch, ratio);
    if (!broke && !(ratio <= SETUP.stretch)) broke = {phase, tick, ratio};
    if (mark || tick % SETUP.sample === 0) audits.send(phase, tick, g.u, l.cloth, mark);
  }
  async function check() {
    await audits.done();
    const order = {settle: 0, moving: 1, static: 1}, bad = audits.rows.filter(r => r.crossings || r.self || r.inside).sort((x, y) => order[x.phase] - order[y.phase] || x.tick - y.tick)[0];
    const summary = Object.keys(totals).filter(k => totals[k].steps).map(k => {const r = audits.rows.filter(x => x.phase === k); return {phase: k, ...totals[k], stretch: num(totals[k].stretch, 5), samples: r.length, minGapMm: Math.min(...r.map(x => x.gapMm)), maxFacesInSkin: Math.max(...r.map(x => x.facesInSkin)), crossings: r.reduce((s, x) => s + x.crossings, 0), self: r.reduce((s, x) => s + x.self, 0), insideChecks: r.filter(x => x.inside !== null).length, inside: r.reduce((s, x) => s + (x.inside || 0), 0)};});
    for (const s of summary) log('PHASE', s);
    if (broke) return {gate: 'stretch', detail: broke};
    if (bad) return {gate: 'sampled geometry', detail: bad};
    assert.equal(hash(lane.cloth.rest), restHash);
    return null;
  }
  lane.start = lane.cloth.positions.slice(0, SIZE);
  let watch = windowed(lane), streak = 0, tick = 0, contacts = 0;
  while (streak < 2 && tick < SETUP.maxSettle && !broke) {
    tick++;
    advance(lane, start, 'settle', tick, tick === 1);
    const w = watch();
    if (!w) continue;
    const touching = totals.settle.contacts - contacts; contacts = totals.settle.contacts;
    streak = w.stable && touching && tick > SETUP.minSettle ? streak + 1 : 0;
    log('SETTLE_WINDOW', {endTick: tick, ...w, contacts: touching, streak});
  }
  audits.send('settle', tick, 0, lane.cloth, true);
  let bad = await check();
  log('FIRST_STEP_AUDIT', audits.rows.find(r => r.phase === 'settle' && r.tick === 1));
  log('SETTLED', {tick, seconds: tick / 120, quiet: streak === 2, state: hash(lane.cloth.positions), contactRows: touchRows, elapsed: seconds()});
  if (!bad && streak < 2) bad = {gate: 'default quiet', detail: {tick}};
  if (bad) {await audits.close(); return stop(bad.gate, bad.detail);}

  const moving = fork(lane), still = fork(lane), watches = {};
  assert.equal(hash(moving.cloth.positions), hash(still.cloth.positions));
  const arms = {moving, static: still}, quiet = {moving: [], static: []}, growthContacts = {moving: 0, static: 0}, rowTouch = {moving: null, static: null}, checkpoints = [];
  for (const [name, l] of Object.entries(arms)) {l.start = l.cloth.positions.slice(0, SIZE); watches[name] = windowed(l); rowTouch[name] = new Array(ROWS).fill(0);}
  for (let t = 1; t <= SETUP.growth + SETUP.hold && !broke; t++) {
    const mark = t === SETUP.growth || t === SETUP.growth + SETUP.hold, u = smooth(Math.min(t / SETUP.growth, 1));
    const grown = t > SETUP.growth ? checkpoints.end : goal(u);
    if (t === SETUP.growth) checkpoints.end = grown;
    for (const [name, l] of Object.entries(arms)) {
      touchRows = rowTouch[name];
      advance(l, name === 'moving' ? grown : start, name, t, mark);
      if (t === SETUP.growth) growthContacts[name] = totals[name].contacts;
      const w = watches[name]();
      if (w && t > SETUP.growth) quiet[name].push({endTick: t, ...w});
    }
    if (mark) {const r = response(moving.cloth, still.cloth); log('RESPONSE', {tick: t, maxMm: mm(r.max), rmsMm: mm(r.rms), forwardMm: mm(r.out), maxMmByRow: r.byRow.map(x => num(1000 * x / SCALE, 1))}); checkpoints.response = r;}
  }
  bad = await check();
  await audits.close();
  assert.deepEqual([hash(body), hash(fuller)], bodies, 'body source changed');
  for (const l of Object.values(arms)) assert.equal(hash(l.cloth.rest), restHash, 'rest changed');
  for (const name of ['moving', 'static']) log('HOLD', {arm: name, windows: quiet[name], growthContacts: growthContacts[name], contactRows: rowTouch[name], state: hash(arms[name].cloth.positions)});
  if (bad) return stop(bad.gate, bad.detail);
  const ends = {moving: S.pointsOf(moving.cloth.positions, N), static: S.pointsOf(still.cloth.positions, N)};
  if (!dressed('moving end', ends.moving, d.fullerBody) || !dressed('static end', ends.static, d.body)) return stop('dressed end', {});
  if (['moving', 'static'].some(k => quiet[k].slice(-2).some(w => !w.stable))) return stop('hold quiet', {});
  const r = checkpoints.response;
  if (!growthContacts.moving || r.max < SETUP.responseMax || r.rms < SETUP.responseRms || r.out < SETUP.responseOut) return stop('body response', {});
  S.clean();
  log('RESULT', {status: 'early diagnostic pass', fitClaim: 'none', visual: 'not run', seconds: seconds()});
}

main().catch(e => {console.error(e); process.exit(1);});
