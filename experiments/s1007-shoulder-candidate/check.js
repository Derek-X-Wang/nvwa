'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {execFileSync} = require('node:child_process');
const {diagnostics} = require('../s1007-shoulder/diagnostics.js');

const PHYSICS = '5bd590edc5f60d742788e247836d4148d56fbbd3';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const COMPARE = 'afa7b7112895dea07542b3bbdde8e406e1b3510e';
const CONTROL = {sha:'bac21cef927f6141d8d86a4e0f52b45a7a45d685',run:51985523097,
  firstTick:1335,firstMargin:-.0002648,sixTickFailure:1338,holdWorst:-.026803,
  staticRecoveryRms:.0372228,gestureRecoveryRms:.0489686,gestureShapeRms:.0453617};
const [physicsRoot,pinnedRoot] = process.argv.slice(2).map(p=>path.resolve(p));
const root = path.resolve(__dirname,'../..');
const git = (directory,...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8'}).trim();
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
exact(physicsRoot,PHYSICS);
exact(pinnedRoot,GRADE);
assert.equal(git(pinnedRoot,'diff','--exit-code',COMPARE,GRADE,'--',
  'experiments/s939-cloth-touch','experiments/s955-doll','experiments/s974-sleeve',
  'experiments/s974-fuller','experiments/s974-fuller-motion','experiments/s985-fuller-size',
  'experiments/s987-rib-neck'),'');
console.log('SOURCE '+JSON.stringify({head:process.env.GITHUB_SHA,physics:PHYSICS,grade:GRADE,compare:COMPARE,control:CONTROL}));

const dir = path.join(physicsRoot,'experiments/s992-grow');
const runtime = require(path.join(dir,'runtime.js'));
const policy = require(path.join(dir,'joint-policy.js'));
const pinned = runtime.loadPinned(pinnedRoot);
const {paper,targets,immutable,forkSettled,integration} = runtime;
const doll = pinned.stage2.makeDoll('reference');
const original = immutable(paper(doll));
const initialTargets = immutable(targets(doll));
const prepared = policy.build(pinned,doll);
assert.equal(policy.PREFLIGHT.percent,15.624794269166285);
assert.equal(doll.material.bend,12);

const seamKeys = new Set(doll.seams.map(([a,b])=>pinned.cloth.edgeKey(a,b)));
const seamIndices = doll.edges.filter(e=>e.opposite.length===2).flatMap((edge,i)=>{
  assert.deepEqual([doll.bends[i].a,doll.bends[i].b],edge.opposite);
  return seamKeys.has(pinned.cloth.edgeKey(edge.a,edge.b))?[i]:[];
});
assert.equal(seamIndices.length,seamKeys.size);
assert.equal(seamIndices.length,40);
const BASE = 12, CANDIDATE = 24;
let selected = new Set(), selectedCalls = 0, totalCalls = 0, ticks = 0;
// The frozen integration still validates its original step body. Only the
// numerical bending compliance passed to the exact distance function for
// the original seam hinges changes, symmetrically and from initial release.
const candidatePinned = {...pinned,cloth:{...pinned.cloth,projectDistance(p,mass,constraint,alpha) {
  totalCalls++;
  if (selected.has(constraint)) {
    assert.equal(alpha,BASE);
    selectedCalls++;
    alpha=CANDIDATE;
  }
  pinned.cloth.projectDistance(p,mass,constraint,alpha);
}}};
const baseAdvance = integration(candidatePinned);
function advance(live,input,next) {
  selected = new Set(seamIndices.map(i=>live.bends[i]));
  selectedCalls=0;
  totalCalls=0;
  baseAdvance(live,input,next);
  assert.equal(selectedCalls,8*seamIndices.length);
  assert.equal(totalCalls,8*(live.edges.length+live.bends.length));
  ticks++;
}
console.log('INTERVENTION '+JSON.stringify({seamBends:seamIndices.length,allBends:doll.bends.length,
  baseCompliance:BASE,candidateCompliance:CANDIDATE,scope:'both original sewn armhole hinges only'}));

const filename = path.join(dir,'trial.js');
let source = fs.readFileSync(filename,'utf8');
function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2);
  return source.replace(needle,replacement);
}
source=once(source,'  takeSample();\n  checkStretch();','  takeSample();\n  context.observe(doll, phase, provider, view);\n  checkStretch();');
source=once(source,'    checkPath(doll.previous, doll.positions,','    context.observe(doll, phase, provider, view);\n    checkPath(doll.previous, doll.positions,');
const mod={exports:{}};
vm.runInThisContext('(function(exports,require,module){'+source+'\n})',{filename})(
  mod.exports,createRequire(filename),mod);
const {runPhase}=mod.exports;
const monitor=diagnostics(pinned),records=[];
const element=pinned.view(prepared.plain).metrics.elementData(doll);
let origin=null;

function run(live,name,provider,phases) {
  const view=pinned.view(provider),gradeAt=input=>prepared.grade.at(input);
  const reports=[];
  let last;
  for (const phase of phases) {
    const result=runPhase(live,phase,{view,provider,advance,
      targetAt:tick=>gradeAt(provider.at(tick)).targets,original,origin,element,
      measureBody:pinned.grade.measureBody,gradeAt,interpolate:true,
      observe:(d,p,v,w)=>monitor.observe(name,d,p,v,w)});
    const p=result.report;
    const observation=monitor.report(name,phase.name);
    const compact={case:name,phase:p.phase,complete:p.complete,geometryPass:p.geometryPass,
      fitPass:p.fitPass,first:p.first,geometry:p.geometry,maxEdgeRatio:p.maxEdgeRatio,
      minArea:p.minArea,quiet:p.quiet,settled:p.settled,recovery:p.recovery,playback:p.playback,
      sampleCount:p.sampleCount,worstShoulder:p.worstShoulder,startShoulder:p.start.shoulders,
      endShoulder:p.end.shoulders,bodyMeasuresStart:p.bodyMeasuresStart,bodyMeasuresEnd:p.bodyMeasuresEnd,
      everyTickFirst:observation.first,everyTickWorst:observation.worst,holdWorst:observation.holdWorst};
    records.push(compact);
    console.log('PHASE '+JSON.stringify(compact));
    console.log('OBSERVATION '+JSON.stringify(observation));
    reports.push(p);
    last=result.last;
    if (!p.complete) break;
  }
  const complete=reports.length===phases.length&&reports.every(p=>p.complete);
  return {complete,last,reports,endTick:live.tick,geometryPass:complete&&reports.every(p=>p.geometryPass&&
    !p.playback.firstCrossing&&!p.playback.firstFoldover),
    fitPass:complete&&reports.every(p=>p.fitPass&&!monitor.report(name,p.phase).first)};
}
function summarize(name,result,live,returned=false) {
  const exactTargetReturn=returned&&result.complete&&
    require('node:util').isDeepStrictEqual(live.parts,prepared.plain.at(300).parts)&&
    require('node:util').isDeepStrictEqual(targets(live),initialTargets);
  return {name,complete:result.complete,endTick:result.endTick,geometryPass:result.geometryPass,
    fitPass:result.fitPass,exactTargetReturn:returned?exactTargetReturn:null,
    recovery:result.reports.at(-1)?.recovery??null};
}
assert.deepEqual(doll.parts,prepared.plain.at(0).parts);
const settle=run(doll,'initial-settle',prepared.plain,[{name:'initial-settle',start:0,end:300,quiet:true,recovery:false}]);
const cases=[summarize('initial-settle',settle,doll)];
if(settle.complete&&settle.geometryPass&&settle.reports.at(-1).settled) {
  origin={frame:settle.last.frame,local:settle.last.local};
  const growth=run(doll,'growth',prepared.plain,prepared.growthPhases);
  cases.push(summarize('growth',growth,doll));
  if(growth.complete&&growth.geometryPass&&growth.reports.at(-1).settled) {
    for(const [name,provider,phases] of [['shrink',prepared.plain,prepared.plainPhases],
      ['gesture-shrink',prepared.motion,prepared.motionPhases]]) {
      const live=forkSettled(doll);
      assert.deepEqual(live.parts,provider.at(live.tick).parts);
      assert.deepEqual(targets(live),prepared.grade.at(provider.at(live.tick)).targets);
      const outcome=run(live,name,provider,phases);
      cases.push(summarize(name,outcome,live,true));
    }
  }
}

const complete=cases.length===4&&cases.every(c=>c.complete);
const geometryPass=complete&&cases.every(c=>c.geometryPass);
const fitPass=complete&&cases.every(c=>c.fitPass&&c.exactTargetReturn!==false);
const playbackSamples=records.reduce((sum,p)=>sum+p.playback.samples,0);
if(complete) {
  assert.equal(ticks,3480);
  assert.equal(playbackSamples,1740);
  assert.deepEqual(cases.map(c=>c.endTick),[300,840,1380,2940]);
}
const result={control:CONTROL,oneChange:{count:seamIndices.length,base:BASE,candidate:CANDIDATE},
  complete,geometryPass,fitPass,disposition:geometryPass&&fitPass?'PASS':'FIT FAIL / HOLD',
  ticks,playbackSamples,cases};
console.log('RESULT '+JSON.stringify(result));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '# S1007 one seam-bending candidate\n\n'+JSON.stringify(result,null,2)+'\n');
if(!geometryPass||!fitPass)process.exitCode=1;
