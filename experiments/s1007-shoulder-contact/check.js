'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {execFileSync} = require('node:child_process');
const {contactTrace} = require('./trace.js');
const CONTROL = 'bac21cef927f6141d8d86a4e0f52b45a7a45d685';
const PHYSICS = '5bd590edc5f60d742788e247836d4148d56fbbd3';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const COMPARE = 'afa7b7112895dea07542b3bbdde8e406e1b3510e';
const [controlRoot,physicsRoot,pinnedRoot] = process.argv.slice(2).map(p=>path.resolve(p));
const root=path.resolve(__dirname,'../..');
const git=(directory,...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8'}).trim();
function exact(directory,sha) {
  assert.equal(git(directory,'rev-parse','HEAD'),sha);
  assert.equal(git(directory,'status','--porcelain'),'');
}
assert.equal(process.platform,'linux');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-shoulder');
exact(root,process.env.GITHUB_SHA);
exact(controlRoot,CONTROL);
exact(physicsRoot,PHYSICS);
exact(pinnedRoot,GRADE);
assert.equal(git(pinnedRoot,'diff','--exit-code',COMPARE,GRADE,'--',
  'experiments/s939-cloth-touch','experiments/s955-doll','experiments/s974-sleeve',
  'experiments/s974-fuller','experiments/s974-fuller-motion','experiments/s985-fuller-size',
  'experiments/s987-rib-neck'),'');
const identities={head:process.env.GITHUB_SHA,player:'e535380b4483f3405c20edf73372c7813c22afca',
  playerRun:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51980719168',
  control:CONTROL,controlRun:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51985523097',
  rejected:'ab2dc29238b9c016b82bc86b0163bdcd68fdf617',
  rejectedRun:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51986499137',
  physics:PHYSICS,grade:GRADE,compare:COMPARE};
console.log('SOURCE '+JSON.stringify(identities));

const dir=path.join(physicsRoot,'experiments/s992-grow');
const runtime=require(path.join(dir,'runtime.js'));
const policy=require(path.join(dir,'joint-policy.js'));
const pinned=runtime.loadPinned(pinnedRoot);
function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2);
  return source.replace(needle,replacement);
}
// Export the exact existing individual closest-surface routine for
// observations. Leave the actual fit measurement and solver untouched.
const metricsFile=path.join(pinnedRoot,'experiments/s987-rib-neck/metrics.js');
const metricsSource=once(fs.readFileSync(metricsFile,'utf8'),
  'module.exports={SHOULDER,','module.exports={closestBodyPoint,SHOULDER,');
const metricMod={exports:{}};
vm.runInThisContext('(function(exports,require,module){'+metricsSource+'\n})',{filename:metricsFile})(
  metricMod.exports,createRequire(metricsFile),metricMod);
const trace=contactTrace(pinned,runtime,metricMod.exports);
const {diagnostics}=require(path.join(controlRoot,'experiments/s1007-shoulder/diagnostics.js'));
const monitor=diagnostics(pinned);

const filename=path.join(dir,'trial.js');
let source=fs.readFileSync(filename,'utf8');
source=once(source,'  takeSample();\n  checkStretch();','  takeSample();\n  context.observe(doll, phase, provider, view);\n  checkStretch();');
source=once(source,'    checkPath(doll.previous, doll.positions,','    context.observe(doll, phase, provider, view);\n    checkPath(doll.previous, doll.positions,');
source=once(source,'{view,provider,advance,\n        targetAt:','{view,provider,advance:(d,i,n)=>trace.advance(name,d,i,n,advance),\n        targetAt:');
source=once(source,'measureBody:pinned.grade.measureBody,gradeAt,interpolate});',
  'measureBody:pinned.grade.measureBody,gradeAt,interpolate,observe:(d,p,v,w)=>observe(name,d,p,v,w)});');
const mod={exports:{}};
vm.runInThisContext('(function(exports,require,module,observe,trace){'+source+'\n})',{filename})(
  mod.exports,createRequire(filename),mod,(name,d,p,v,w)=>{
    monitor.observe(name,d,p,v,w);
    trace.observe(name,d,p,v,w);
  },trace);
const reports=[];
const report=mod.exports.runExperiment(pinned,policy,record=>{
  if(record.case==='frozen-exact'||!record.phase)return;
  reports.push(record);
  console.log('PHASE '+JSON.stringify({case:record.case,phase:record.phase,complete:record.complete,
    geometryPass:record.geometryPass,fitPass:record.fitPass,settled:record.settled,
    first:record.first,minimumArea:record.minArea.ratio,maximumStretch:record.maxEdgeRatio,
    playback:record.playback,recovery:record.recovery,worstShoulder:record.worstShoulder}));
},()=>{},true);

// Rebind to the previously completed full control, including identical
// failure, full return, minimum area, stretch and interpolation checks.
const [historical,growth,shrink,gesture]=report.cases;
assert.equal(report.complete,true);
assert.deepEqual(report.cases.map(c=>c.endTick),[1500,840,1380,2940]);
assert.deepEqual(report.cases.map(c=>c.fitPass),[false,true,true,false]);
assert.ok(report.cases.every(c=>c.geometryPass));
assert.equal(historical.historical.oldTravelAdvisory.rightPeak,.1614571);
assert.equal(historical.historical.firstFailure.tick,804);
assert.equal(shrink.exactTargetReturn,true);
assert.equal(gesture.exactTargetReturn,true);
assert.deepEqual(shrink.phases.at(-1).recovery,{
  referenceTick:300,com:.0143425,hem:.0240228,neck:[.0484346,.0487648],cuff:[.0413384,.0381783],
  vertexRms:.0372228,vertexMax:.0627068,shapeRms:.0343487,shapeMax:.0660452,
  worstVertex:261,centroidShift:[.0142057,-.0015349,.0012455],pass:true});
assert.deepEqual(gesture.phases.at(-1).recovery,{
  referenceTick:300,com:.0184457,hem:.0315528,neck:[.0607375,.0617027],cuff:[.0529284,.0447731],
  vertexRms:.0489686,vertexMax:.2082596,shapeRms:.0453617,shapeMax:.1898698,
  worstVertex:263,centroidShift:[.0181796,-.0031191,.0001244],pass:false});
const first=gesture.phases.find(p=>p.phase==='raise').first.shoulder;
assert.equal(first.tick,1338);
assert.equal(first.shoulders[1].margin,-.0028704);
const raise=monitor.report('gesture-shrink','raise');
assert.equal(raise.first.tick,1335);
assert.equal(raise.first.shoulders[1].margin,-.0002648);
assert.equal(raise.holdWorst[1].shoulders[1].margin,-.026803);
assert.equal(Math.min(...reports.map(p=>p.minArea.ratio)),.8884004);
assert.equal(Math.max(...reports.map(p=>p.maxEdgeRatio)),1.2265062614401443);
assert.equal(reports.reduce((sum,p)=>sum+p.playback.samples,0),1590);
assert.ok(reports.every(p=>!p.playback.firstCrossing&&!p.playback.firstFoldover));
const result=trace.finish();
console.log('RESULT '+JSON.stringify({exactControlReproduced:true,disposition:'FIT FAIL',
  firstTick:1335,holdWorst:-.026803,physicalReturn:gesture.phases.at(-1).recovery,...result}));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '# Frozen control FIT FAIL — observational contact trace\n\n'+JSON.stringify({identities,exactControlReproduced:true,...result},null,2)+'\n');
