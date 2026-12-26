'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {execFileSync} = require('node:child_process');
const {diagnostics} = require('./diagnostics.js');

const PLAYER = 'e535380b4483f3405c20edf73372c7813c22afca';
const PHYSICS = '5bd590edc5f60d742788e247836d4148d56fbbd3';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const COMPARE = 'afa7b7112895dea07542b3bbdde8e406e1b3510e';
const [playerRoot, physicsRoot, pinnedRoot] = process.argv.slice(2).map(p => path.resolve(p));
const root = path.resolve(__dirname, '../..');
const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], {encoding:'utf8'}).trim();
function exact(directory, sha) {
  assert.equal(git(directory, 'rev-parse', 'HEAD'), sha);
  assert.equal(git(directory, 'status', '--porcelain'), '');
}
assert.equal(process.platform, 'linux');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY, 'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF, 'refs/heads/brain/nvwa-s1007-shoulder');
exact(root, process.env.GITHUB_SHA);
exact(playerRoot, PLAYER);
exact(physicsRoot, PHYSICS);
exact(pinnedRoot, GRADE);
assert.equal(git(pinnedRoot, 'diff', '--exit-code', COMPARE, GRADE, '--',
  'experiments/s939-cloth-touch', 'experiments/s955-doll', 'experiments/s974-sleeve',
  'experiments/s974-fuller', 'experiments/s974-fuller-motion', 'experiments/s985-fuller-size',
  'experiments/s987-rib-neck'), '');
console.log('SOURCE ' + JSON.stringify({head:process.env.GITHUB_SHA, player:PLAYER, playerRun:51980719168, physics:PHYSICS, compare:COMPARE, grade:GRADE}));

const dir = path.join(physicsRoot, 'experiments/s992-grow');
const runtime = require(path.join(dir, 'runtime.js'));
const policy = require(path.join(dir, 'joint-policy.js'));
const pinned = runtime.loadPinned(pinnedRoot);
const filename = path.join(dir, 'trial.js');
const original = fs.readFileSync(filename, 'utf8');
function once(source, needle, replacement) {
  assert.equal(source.split(needle).length, 2);
  return source.replace(needle, replacement);
}
// Read-only observers, after the actual step and at phase start. The
// historical six-tick geometric, fit and interpolation gates stay intact.
let source = once(original, '  takeSample();\n  checkStretch();', '  takeSample();\n  context.observe(doll, phase, provider, view);\n  checkStretch();');
source = once(source, '    checkPath(doll.previous, doll.positions,', '    context.observe(doll, phase, provider, view);\n    checkPath(doll.previous, doll.positions,');
source = once(source, 'measureBody:pinned.grade.measureBody,gradeAt,interpolate});',
  'measureBody:pinned.grade.measureBody,gradeAt,interpolate,observe:(d,p,v,w)=>observe(name,d,p,v,w)});');

const monitor = diagnostics(pinned);
const mod = {exports:{}};
vm.runInThisContext('(function(exports,require,module,observe){'+source+'\n})', {filename})(
  mod.exports, createRequire(filename), mod, monitor.observe);
const phaseReports = [];
const report = mod.exports.runExperiment(pinned, policy, record => {
  if (record.case === 'frozen-exact') return;
  if (!record.phase) return;
  const compact = {case:record.case, phase:record.phase, complete:record.complete,
    geometryPass:record.geometryPass, fitPass:record.fitPass, first:record.first,
    geometry:record.geometry, maxEdgeRatio:record.maxEdgeRatio, minArea:record.minArea,
    quiet:record.quiet, settled:record.settled, recovery:record.recovery,
    playback:record.playback, sampleCount:record.sampleCount, worstShoulder:record.worstShoulder,
    startShoulder:record.start.shoulders, endShoulder:record.end.shoulders,
    bodyMeasuresStart:record.bodyMeasuresStart, bodyMeasuresEnd:record.bodyMeasuresEnd};
  phaseReports.push(compact);
  console.log('PHASE ' + JSON.stringify(compact));
  console.log('OBSERVATION ' + JSON.stringify(monitor.report(record.case,record.phase)));
}, () => {}, true);

const [historical, growth, shrink, gesture] = report.cases;
assert.equal(report.complete, true);
assert.deepEqual(report.cases.map(c=>c.endTick), [1500,840,1380,2940]);
assert.deepEqual(report.cases.map(c=>c.fitPass), [false,true,true,false]);
assert.ok(report.cases.every(c=>c.geometryPass));
assert.equal(historical.historical.oldTravelAdvisory.rightPeak,.1614571);
assert.equal(historical.historical.firstFailure.tick,804);
assert.equal(shrink.exactTargetReturn,true);
assert.equal(gesture.exactTargetReturn,true);
assert.equal(shrink.phases.at(-1).recovery.vertexRms,.0372228);
assert.equal(gesture.phases.at(-1).recovery.vertexRms,.0489686);
const first = gesture.phases.find(p=>p.phase==='raise').first.shoulder;
assert.equal(first.tick,1338);
assert.equal(first.shoulders[1].margin,-.0028704);
const playback = phaseReports.map(p=>p.playback);
assert.equal(playback.reduce((sum,p)=>sum+p.samples,0),1590);
assert.ok(playback.every(p=>!p.firstCrossing&&!p.firstFoldover));
const result = {controlReproduced:true, actualFit:'FAIL', growthPercent:policy.PREFLIGHT.percent,
  firstSampledShoulder:first, recovery:gesture.phases.at(-1).recovery,
  staticRecovery:shrink.phases.at(-1).recovery, playbackSamples:1590,
  shoulderEveryTick:monitor.report('gesture-shrink','raise'),
  holdAndReturn: ['lower','turn-return','shrink','return-settle'].map(p=>monitor.report('gesture-shrink',p))};
console.log('RESULT ' + JSON.stringify(result));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '# S1007 frozen control reproduced — FIT FAIL\n\n'+JSON.stringify(result,null,2)+'\n');
