'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {isDeepStrictEqual} = require('node:util');
const {NAMES, SOLID, create, sections, girth, ellipseGirth, limbGap, connectorOnset, thighMargin} = require('./body.js');

const BASE = '07becc97722c0d8b2e0d304cf88f8c10e7ebde93';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const POLICY = '5bd590edc5f60d742788e247836d4148d56fbbd3';
const REFERENCE = {chest: 2.808076069584332, waist: 2.667005942174617, hip: 2.2222574737273786};
const NEUTRAL_GAP = .07474965450541937, GROWN_GAP = .018205342241404354;
const SEAM_Y = .18, TICKS = 360;
const LIMIT = {pp: .10, gap: .018, opening: 5, ellipse: 1e-5, tickPp: .10, tickPp2: .001, tickOpening: .02};
const HALF_BAND = .04;

const root = path.resolve(__dirname, '..', '..');
const [pinnedRoot, policyRoot] = process.argv.slice(2).map(p => path.resolve(p));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'}).trim();
assert.equal(process.platform, 'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY, 'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF, 'refs/heads/brain/nvwa-s992-separate-body');
assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);
assert.equal(git(pinnedRoot, 'rev-parse', 'HEAD'), GRADE);
assert.equal(git(policyRoot, 'rev-parse', 'HEAD'), POLICY);
for (const dir of [root, pinnedRoot, policyRoot]) assert.equal(git(dir, 'status', '--porcelain'), '');
const changed = git(root, 'diff', '--name-only', BASE, 'HEAD').split('\n');
assert.ok(changed.every(f => f.startsWith('experiments/s992-separate-body/') || f === '.github/workflows/s992-separate-body.yml'), 'product source changed');
const log = (name, value) => console.log(name + ' ' + JSON.stringify(value));
log('SOURCE', {head: process.env.GITHUB_SHA, base: BASE, grade: GRADE, policy: POLICY, node: process.version, changed, limits: LIMIT});

const {loadPinned} = require(path.join(policyRoot, 'experiments/s992-grow/runtime.js'));
const growth = require(path.join(policyRoot, 'experiments/s992-grow/preflight.js'));
const {PREFLIGHT} = require(path.join(policyRoot, 'experiments/s992-grow/joint-policy.js'));
const pinned = loadPinned(pinnedRoot);
const body = create(pinnedRoot, pinned, growth);
const PLANES = pinned.grade.PLANES, A = PREFLIGHT.fraction;
assert.equal(100 * growth.FULL * A, PREFLIGHT.percent);
const zero = {chest: 0, waist: 0, hip: 0};
const percent = u => 100 * growth.FULL * u;
const units = p => p / (100 * growth.FULL);
const smallest = limits => limits.reduce((a, b) => a.gap < b.gap ? a : b);

// 1. Comparability. Any failure here is a blocker, not a result.
const pinnedNeutral = pinned.api.bodyAt(0, true, pinned.grade.REFERENCE_BODY);
const base = body.state(zero);
assert.deepEqual(base.parts, pinnedNeutral);
assert.deepEqual(body.api.bodyAt(0, true, null), pinned.api.bodyAt(0, true, null));
for (const [chest, torso] of [[0, 0], [A, A], [-A, 0], [A, 0], [0, A], [0, -A], [1, 1]]) {
  const r = pinned.grade.REFERENCE_BODY, f = u => 1 + growth.FULL * u;
  const spec = {torso: [r.torso[0] * f(torso), r.torso[1], r.torso[2] * f(torso)],
    chest: [r.chest[0] * f(chest), r.chest[1], r.chest[2] * f(chest)]};
  assert.deepEqual(body.measureBody(spec), pinned.grade.measureBody(spec));
  const pose = growth.growthInput(pinned, Math.max(0, torso), 5).pose;
  assert.deepEqual(body.build(pose, spec), pinned.buildParts(pose, spec));
}
const baseMeasure = body.measureBody(base.bodySpec);
assert.deepEqual(baseMeasure, pinned.grade.REFERENCE_MEASUREMENTS);
for (const name of NAMES) {
  assert.ok(Math.abs(baseMeasure[name].circumference - REFERENCE[name]) <= 1e-12);
  assert.equal(girth(base.parts, PLANES[name]), baseMeasure[name].circumference);
}
const inspect = (parts, grid) => growth.inspect(parts, SEAM_Y, LIMIT.gap, grid);
const armTop = parts => sign => Math.min(SEAM_Y, parts.find(p => p.name === `${sign} shoulder`).lo[1]);
assert.ok(Math.abs(inspect(base.parts, 64).gap - NEUTRAL_GAP) <= 1e-12);
assert.equal(limbGap(base.parts, ['upper arm'], () => ['torso', 'upper chest', 'pelvis'], armTop(base.parts)).gap, inspect(base.parts, 64).gap);
const bridge = body.state({chest: A, waist: A, hip: 0});
const grown = growth.growthInput(pinned, A, 5);
assert.deepEqual(bridge.pose, grown.pose);
assert.deepEqual(bridge.parts, pinned.buildParts(grown.pose, grown.bodySpec));
assert.ok(Math.abs(inspect(bridge.parts, 128).gap - GROWN_GAP) <= 1e-12);
log('COMPARABILITY', {pass: true, reference: baseMeasure, neutralGap: inspect(base.parts, 64).gap,
  bridgeGap: inspect(bridge.parts, 128).gap, openingDegrees: bridge.opening, pinnedHookBodies: 7});

// 2. Actual renderer geometry, captured without raster and without a garment.
const captured = [];
const gl = new Proxy({}, {get: (_, key) => {
  if (['getShaderParameter', 'getProgramParameter'].includes(key)) return () => true;
  if (/^[A-Z_]+$/.test(key)) return key;
  if (key === 'bufferData') return (target, data) => captured.push({target, data});
  if (key === 'drawElements') return (mode, count) => captured.push({draw: count});
  return () => ({});
}});
let shown = null;
const context = {DollCloth: {...pinned.api, bodyAt: () => shown}, window: {devicePixelRatio: 1}};
vm.createContext(context); vm.runInContext(pinned.rendererSource(), context);
const paint = context.SleeveRenderer({getContext: () => gl, clientWidth: 440, clientHeight: 480, width: 0, height: 0},
  false, null, true, true);
const digest = data => createHash('sha256').update(data).digest('hex');
function mesh(parts) {
  shown = parts; captured.length = 0;
  paint(0, [], {faces: [], seams: [], neck: [], hem: [], cuffs: []});
  assert.equal(captured.length, 5 * (parts.length + 1));
  assert.equal(captured.at(-1).draw, 0); // the garment draw is empty
  return parts.map((part, i) => {
    const [p, n, f, index, draw] = captured.slice(5 * i, 5 * i + 5);
    assert.deepEqual([p.target, n.target, f.target, index.target], ['ARRAY_BUFFER', 'ARRAY_BUFFER', 'ARRAY_BUFFER', 'ELEMENT_ARRAY_BUFFER']);
    assert.equal(draw.draw, index.data.length);
    assert.ok(p.data.every(Number.isFinite) && n.data.every(Number.isFinite));
    return {name: part.name, vertices: p.data.length / 3, triangles: index.data.length / 3,
      positions: digest(p.data), normals: digest(n.data), indices: digest(index.data)};
  });
}
const pinnedMesh = mesh(pinnedNeutral), baseMesh = mesh(base.parts);
assert.deepEqual(baseMesh, pinnedMesh);
log('NEUTRAL', {parts: 'exact', measurements: 'exact', mesh: 'exact', joints: base.pose, openingDegrees: base.opening,
  solids: baseMesh.length, vertices: baseMesh.reduce((s, m) => s + m.vertices, 0),
  triangles: baseMesh.reduce((s, m) => s + m.triangles, 0), meshSha256: digest(JSON.stringify(baseMesh))});

// 3. Evaluation shared by points, trajectory and corner map.
const bandHeights = Object.fromEntries(NAMES.map(name => [name,
  Array.from({length: 9}, (_, i) => PLANES[name] + HALF_BAND * (i - 4) / 4)]));
const baseBand = Object.fromEntries(NAMES.map(name => [name, bandHeights[name].map(y => girth(base.parts, y))]));
function planeDeltas(measured) {
  return Object.fromEntries(NAMES.map(name => [name, 100 * (measured[name].circumference / baseMeasure[name].circumference - 1)]));
}
function separation(state) {
  const measured = body.measureBody(state.bodySpec), delta = planeDeltas(measured), result = {};
  for (const name of NAMES) {
    const requested = percent(state.u[name]);
    const band = bandHeights[name].map((y, i) => ({y, error: 100 * (girth(state.parts, y) / baseBand[name][i] - 1) - requested}));
    result[name] = {requested, measured: delta[name], planeError: delta[name] - requested,
      bandWorst: band.reduce((a, b) => Math.abs(b.error) > Math.abs(a.error) ? b : a)};
  }
  return {measured, axes: result, pass: NAMES.every(name =>
    Math.abs(result[name].planeError) <= LIMIT.pp && Math.abs(result[name].bandWorst.error) <= LIMIT.pp)};
}
function clearance(parts) {
  const upper = [64, 128].map(grid => inspect(parts, grid));
  const lower = limbGap(parts, ['forearm', 'hand'],
    sign => ['torso', 'upper chest', 'pelvis', `${sign} thigh`, `${sign} shin`]);
  const thigh = Math.min(...bandHeights.hip.map(y => thighMargin(parts, y)));
  const witness = smallest(upper);
  return {upperArm: {gap: witness.gap, body: witness.body, y: witness.y, z: witness.z}, forearmHand: lower,
    thighInsideHip: thigh, pass: upper.every(r => r.gap >= LIMIT.gap) && lower.gap >= LIMIT.gap && thigh > 0};
}
// Everything a control is not allowed to touch must be bit-identical.
function rig(state) {
  let armShift = 0;
  state.parts.forEach((part, i) => {
    const before = base.parts[i], name = NAMES.find(n => SOLID[n] === part.name);
    assert.equal(part.name, before.name);
    if (name) {
      assert.deepEqual([part.c, part.a, part.radii[1]], [before.c, before.a, before.radii[1]]);
      if (state.u[name] === 0) assert.deepEqual(part, before);
    } else if (state.opening !== 0 && /shoulder|arm|hand/.test(part.name)) {
      assert.deepEqual(part.radii, before.radii);
      armShift = Math.max(armShift, Math.hypot(...part.c.map((v, k) => v - before.c[k])));
    } else assert.deepEqual(part, before);
  });
  const now = mesh(state.parts);
  now.forEach((m, i) => {
    assert.deepEqual([m.vertices, m.triangles, m.indices], [baseMesh[i].vertices, baseMesh[i].triangles, baseMesh[i].indices]);
    if (isDeepStrictEqual(state.parts[i], base.parts[i])) assert.deepEqual(m, baseMesh[i]);
  });
  return {openingDegrees: state.opening, maxArmCenterShift: armShift,
    changedSolids: state.parts.filter((p, i) => !isDeepStrictEqual(p, base.parts[i])).map(p => p.name),
    pass: state.opening <= LIMIT.opening};
}
const heights = Array.from({length: 89}, (_, i) => Number((-.82 + .02 * i).toFixed(2)));
const baseProfile = heights.map(y => girth(base.parts, y));
function reach(state) {
  const deltas = heights.map((y, i) => ({y, pp: baseProfile[i] ? 100 * (girth(state.parts, y) / baseProfile[i] - 1) : 0}));
  const touched = deltas.filter(d => Math.abs(d.pp) > LIMIT.pp).map(d => d.y);
  return {from: touched[0] ?? null, to: touched.at(-1) ?? null, profile: deltas.filter((_, i) => i % 4 === 0)};
}

// 4. Predeclared points.
const points = [['neutral', zero]];
for (const name of NAMES) for (const sign of [1, -1]) points.push([`${name} ${sign > 0 ? '+' : '-'}`, {...zero, [name]: sign * A}]);
points.push(['mixed', {chest: units(-5), waist: units(10), hip: units(8)}]);
const results = points.map(([name, u]) => {
  const state = body.state(u), split = separation(state), clear = clearance(state.parts), joints = rig(state);
  const closed = Object.fromEntries(NAMES.map(n => {
    const exact = ellipseGirth(state.parts, PLANES[n]);
    return [n, exact === null ? null : Math.abs(exact - split.measured[n].circumference)];
  }));
  const formula = Object.values(closed).every(e => e !== null && e <= LIMIT.ellipse);
  const record = {name, axes: split.axes, separationPass: split.pass, clearance: clear, joints, closedFormError: closed,
    connectorOverlapFromY: connectorOnset(state.parts), pass: split.pass && clear.pass && joints.pass && formula};
  log('POINT', record);
  log('REACH', {name, ...reach(state)});
  return record;
});

// 5. Continuous path through every point, each time back to neutral.
const path0 = {ticks: 0, maxPlaneError: 0, maxStepPp: 0, maxSecondPp: 0, maxOpening: 0, maxOpeningStep: 0,
  minGap: null, exactReturns: 0, firstFailure: null};
const history = [baseMeasure, baseMeasure].map(planeDeltas);
let lastOpening = 0;
for (const [name, target] of points.slice(1)) for (const back of [false, true]) for (let t = 1; t <= TICKS; t++) {
  const s = growth.smooth(t / TICKS), k = back ? 1 - s : s;
  const state = body.state(Object.fromEntries(NAMES.map(n => [n, target[n] * k + 0])));
  const delta = planeDeltas(body.measureBody(state.bodySpec)), gap = inspect(state.parts, 64);
  path0.ticks++;
  let error = 0, step = 0, second = 0;
  for (const n of NAMES) {
    error = Math.max(error, Math.abs(delta[n] - percent(state.u[n])));
    step = Math.max(step, Math.abs(delta[n] - history[1][n]));
    second = Math.max(second, Math.abs(delta[n] - 2 * history[1][n] + history[0][n]));
  }
  const openingStep = Math.abs(state.opening - lastOpening);
  history.shift(); history.push(delta); lastOpening = state.opening;
  path0.maxPlaneError = Math.max(path0.maxPlaneError, error);
  path0.maxStepPp = Math.max(path0.maxStepPp, step);
  path0.maxSecondPp = Math.max(path0.maxSecondPp, second);
  path0.maxOpening = Math.max(path0.maxOpening, state.opening);
  path0.maxOpeningStep = Math.max(path0.maxOpeningStep, openingStep);
  if (!path0.minGap || gap.gap < path0.minGap.gap) path0.minGap = {gap: gap.gap, point: name, back, tick: t};
  if (error > LIMIT.pp || step > LIMIT.tickPp || second > LIMIT.tickPp2 || state.opening > LIMIT.opening ||
      openingStep > LIMIT.tickOpening || gap.gap < LIMIT.gap)
    path0.firstFailure ??= {point: name, back, tick: t, error, step, second, openingStep, gap: gap.gap};
  if (back && t === TICKS && isDeepStrictEqual(state.parts, base.parts) && isDeepStrictEqual(state.pose, base.pose) &&
      isDeepStrictEqual(body.measureBody(state.bodySpec), baseMeasure) && isDeepStrictEqual(mesh(state.parts), baseMesh)) path0.exactReturns++;
}
path0.expectedReturns = points.length - 1;
path0.pass = !path0.firstFailure && path0.exactReturns === path0.expectedReturns;
log('TRAJECTORY', path0);

// 6. Corner map and the containment rule computed from the neutral solids.
const ratios = bandHeights.chest.map(y => {
  const cut = Object.fromEntries(sections(base.parts, y).map(e => [e.name, e]));
  return {y, ratio: Math.min(cut['upper chest'].x / cut.torso.x, cut['upper chest'].z / cut.torso.z)};
});
const rule = ratios.reduce((a, b) => a.ratio < b.ratio ? a : b);
const levels = [-A, -A / 2, 0, A / 2, A], corners = [];
for (const chest of levels) for (const waist of levels) for (const hip of levels) {
  const state = body.state({chest, waist, hip}), split = separation(state), clear = clearance(state.parts);
  corners.push({request: {chest: percent(chest), waist: percent(waist), hip: percent(hip)},
    ratio: (1 + growth.FULL * waist) / (1 + growth.FULL * chest), axes: split.axes, separated: split.pass,
    clear: clear.pass, gap: clear.upperArm.gap, thigh: clear.thighInsideHip});
}
const admitted = corners.filter(c => c.ratio <= rule.ratio), outside = corners.filter(c => c.ratio > rule.ratio);
const bad = corners.filter(c => !c.separated || !c.clear);
const ruleHolds = admitted.every(c => c.separated && c.clear);
log('CORNERS', {total: corners.length, admittedByRule: admitted.length, outsideRule: outside.length, ruleHolds,
  rule: 'waist factor / chest factor <= ratio', ruleRatio: rule, planeRatio: ratios[4],
  separationFailures: corners.filter(c => !c.separated).length, clearanceFailures: corners.filter(c => !c.clear).length,
  minimumGap: Math.min(...corners.map(c => c.gap)), minimumThighMargin: Math.min(...corners.map(c => c.thigh))});
for (const c of bad.filter(c => c.request.hip === 0)) log('UNSUPPORTED', c);
log('UNSUPPORTED_REQUESTS', bad.map(c => c.request));

const pass = results.every(r => r.pass) && path0.pass && ruleHolds;
const verdict = {decision: pass ? 'SEPARATE_WITHIN_ENVELOPE' : 'NOT_SEPARATE', points: results.map(r => [r.name, r.pass]),
  trajectory: path0.pass, ruleHolds, envelope: {eachControlPercent: PREFLIGHT.percent, waistOverChestFactorMax: rule.ratio},
  coupling: 'positive waist opens both arms by the pinned policy', garmentTested: false, fitCredit: false, visualAcceptance: false};
log('RESULT', verdict);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '# Independent body controls (body only)\n\n```json\n' + JSON.stringify(verdict, null, 2) + '\n```\n');
if (!pass) process.exitCode = 1;
