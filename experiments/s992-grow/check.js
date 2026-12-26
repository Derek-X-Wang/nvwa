'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const {loadPinned, poseProvider, integration, forkSettled, paper, targets} = require('./runtime.js');
const {runExperiment} = require('./trial.js');

const COMPARE = 'afa7b7112895dea07542b3bbdde8e406e1b3510e';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const BRANCH = 'refs/heads/brain/nvwa-s992-grow-build';
const root = path.resolve(__dirname, '..', '..');
const pinnedRoot = path.resolve(process.argv[2] ?? '');
const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], {encoding: 'utf8'}).trim();
assert.equal(process.platform, 'linux');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY, 'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF, BRANCH);
assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);
assert.equal(git(root, 'status', '--porcelain'), '');
assert.equal(git(pinnedRoot, 'rev-parse', 'HEAD'), GRADE);
assert.equal(git(pinnedRoot, 'status', '--porcelain'), '');
assert.notEqual(root, pinnedRoot);
assert.equal(git(pinnedRoot, 'diff', '--exit-code', COMPARE, GRADE, '--',
  '.github/workflows/s985-fuller-size-check.yml', '.github/workflows/s987-rib-neck-show.yml',
  'experiments/s939-cloth-touch', 'experiments/s955-doll', 'experiments/s974-sleeve',
  'experiments/s974-fuller', 'experiments/s974-fuller-motion', 'experiments/s985-fuller-size',
  'experiments/s987-rib-neck'), '');
console.log('SOURCE '+JSON.stringify({head: process.env.GITHUB_SHA, compare: COMPARE, grade: GRADE}));

const pinned = loadPinned(pinnedRoot);
assert.equal(pinned.api.DT, 1 / 120);
console.log('HISTORICAL_S985 '+JSON.stringify(pinned.stage1.HISTORICAL));
console.log('HISTORICAL_S987_RIB '+JSON.stringify(pinned.stage2.REFERENCE));
console.log('PINNED_MEASUREMENTS '+JSON.stringify(pinned.grade.reportMeasurements()));
if (process.argv[3] === '--preflight') {
  const result = require('./preflight.js').runPreflight(pinned, console.log);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '# Body-only anatomy preflight\n\n```json\n'+JSON.stringify(result,null,2)+'\n```\n');
  process.exit(0);
}
integration(pinned); // exact integration with the collider seam

// Control the adapter at the historical angles, including a fractional tick.
// No new geometry or pose choices are encoded here.
const historical = poseProvider(tick => ({pose: pinned.api.pose(tick, true), bodySpec: pinned.grade.REFERENCE_BODY}), pinned.buildParts);
const view = pinned.view(historical);
const requests = [];
const shared = {...view.api, bodyAt(tick, ...args) {
  const parts = view.api.bodyAt(tick, ...args);
  requests.push({tick, parts});
  return parts;
}};
const gl = new Proxy({}, {get: (_, key) => {
  if (['getShaderParameter', 'getProgramParameter'].includes(key)) return () => true;
  if (/^[A-Z_]+$/.test(key)) return 1;
  return () => ({});
}});
const canvas = {getContext: () => gl, clientWidth: 440, clientHeight: 480, width: 0, height: 0};
const context = {DollCloth: shared, window: {devicePixelRatio: 1}};
vm.createContext(context);
vm.runInContext(pinned.rendererSource(), context);
const garment = new pinned.rib.RibDoll();
const copy = forkSettled(garment);
assert.deepEqual(paper(copy), paper(garment));
assert.deepEqual(targets(copy), targets(garment));
assert.notEqual(copy.positions, garment.positions);
assert.notEqual(copy.previous, garment.previous);
assert.notEqual(copy.velocity, garment.velocity);
assert.notEqual(copy.edges[0], garment.edges[0]);
assert.notEqual(copy.bends[0], garment.bends[0]);
assert.notEqual(copy.parts[0], garment.parts[0]);
assert.notEqual(copy.contact, garment.contact);
const draw = context.SleeveRenderer(canvas, false, garment.bodySpec, true, true);
for (const tick of [0, 300, 540, 660, 900, 1080, 1200.5, 1320, 1500]) {
  const expected = pinned.api.bodyAt(tick, true, pinned.grade.REFERENCE_BODY);
  assert.deepEqual(view.api.bodyAt(tick), expected);
  assert.deepEqual(view.api.pose(tick), pinned.api.pose(tick, true));
  draw(tick, Array.from(garment.positions), garment);
  assert.equal(requests.at(-1).tick, tick);
  assert.equal(requests.at(-1).parts, historical.at(tick).parts);
}
assert.equal(requests.length, 9);
console.log('ADAPTER_CONTRACT '+JSON.stringify({historicalPoseTicks: requests.map(r => r.tick),
  materialVertices: garment.mass.length, edges: garment.edges.length, bends: garment.bends.length}));

// Joint direction and exact preliminary receipt are required before physics.
const policyFile = path.join(__dirname, 'joint-policy.js');
assert.ok(fs.existsSync(policyFile), 'HOLD: joint Astra/Fable policy pending; no physics run admitted');
const policy = require(policyFile);
function verifyRenderer(provider, garment, ticks) {
  const view=pinned.view(provider), requests=[];
  const api={...view.api,bodyAt(tick) {const parts=view.api.bodyAt(tick);requests.push({tick,parts});return parts;}};
  const ctx={DollCloth:api,window:{devicePixelRatio:1}};
  vm.createContext(ctx);vm.runInContext(pinned.rendererSource(),ctx);
  const draw=ctx.SleeveRenderer(canvas,false,garment.bodySpec,true,true);
  for(const tick of ticks) {
    draw(tick,Array.from(garment.positions),garment);
    assert.equal(requests.at(-1).tick,tick);
    assert.equal(requests.at(-1).parts,provider.at(tick).parts);
  }
  assert.equal(requests.length,ticks.length);
  console.log('JOINT_SHARED_POSE '+JSON.stringify(ticks.map(tick=>({tick,pose:provider.at(tick).pose,growthPercent:provider.at(tick).growthPercent}))));
}
const interpolate = process.argv[3] === '--interpolation';
const report = runExperiment(pinned, policy, record => console.log('PHASE '+JSON.stringify(record)), verifyRenderer, interpolate);
if (interpolate) {
  // Bind this diagnostic to the already completed numerical experiment.
  // The extra samples may not change the physical track or its classification.
  assert.equal(report.complete,true);
  const growth=report.cases.find(c=>c.name==='growth');
  const shrink=report.cases.find(c=>c.name==='shrink');
  const gesture=report.cases.find(c=>c.name==='gesture-shrink');
  assert.deepEqual([growth.endTick,shrink.endTick,gesture.endTick],[840,1380,2940]);
  assert.deepEqual([growth.geometryPass,shrink.geometryPass,gesture.geometryPass],[true,true,true]);
  assert.deepEqual([growth.fitPass,shrink.fitPass,gesture.fitPass],[true,true,false]);
  assert.equal(shrink.phases.at(-1).recovery.vertexRms,.0372228);
  assert.equal(gesture.phases.at(-1).recovery.vertexRms,.0489686);
  assert.equal(gesture.phases.find(p=>p.phase==='raise').first.shoulder.tick,1338);
  const phases=report.cases.filter(c=>c.name!=='frozen-exact').flatMap(c=>c.phases.map(p=>({case:c.name,phase:p.phase,...p.playback})));
  assert.ok(phases.every(p=>p.samples>0));
  report.playback={numericReceipt:{sha:'5b4e80ef4dcb85e2116b19c34dfb05f329ad77a1',run:51977719699},
    samples:phases.reduce((sum,p)=>sum+p.samples,0),pass:phases.every(p=>!p.firstCrossing&&!p.firstFoldover),phases};
  console.log('PLAYBACK '+JSON.stringify(report.playback));
}
console.log('RESULT '+JSON.stringify(report));
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = ['# S992③ live size-change experiment', '', `Source: ${process.env.GITHUB_SHA}`,
    '', 'Historical S985 and S987 rib FIT FAIL retained.', '',
    '| Case | Last tick | Coverage | Geometry | Shoulder / fit | Exact return of inputs |',
    '| --- | ---: | --- | --- | --- | --- |'];
  for (const condition of report.cases ?? []) {
    lines.push(`| ${condition.name} | ${condition.endTick} | ${condition.complete} | ${condition.geometryPass} | ${condition.fitPass} | ${condition.exactTargetReturn} |`);
  }
  if (report.blocker) lines.push('', report.blocker);
  if (report.playback) lines.push('', `Interpolated body/self geometry samples: ${report.playback.samples}, pass: ${report.playback.pass}.`);
  lines.push('', 'First sampled crossings, phase clocks, rank loss, and fit witnesses are in the numeric logs.');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n')+'\n');
}
if (!report.complete || report.playback?.pass === false || report.cases.some(c => c.name !== 'frozen-exact' && (!c.geometryPass || !c.fitPass || c.exactTargetReturn === false))) process.exitCode = 1;
