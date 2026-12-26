'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {execFileSync}=require('node:child_process');
const {contactModel,MU}=require('./friction.js');
const {observeContact}=require('./observe.js');

const CONTROL='bac21cef927f6141d8d86a4e0f52b45a7a45d685';
const PHYSICS='5bd590edc5f60d742788e247836d4148d56fbbd3';
const GRADE='6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const COMPARE='afa7b7112895dea07542b3bbdde8e406e1b3510e';
const [controlRoot,physicsRoot,pinnedRoot]=process.argv.slice(2).map(p=>path.resolve(p));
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
const identities={head:process.env.GITHUB_SHA,physics:PHYSICS,grade:GRADE,compare:COMPARE,
  control:CONTROL,controlRun:51985523097,trace:'e952c145908b6930c9c469732cccdfb31ec96ad1',traceRun:51988046596,
  rejected:'ab2dc29238b9c016b82bc86b0163bdcd68fdf617',rejectedRun:51986499137};
console.log('SOURCE '+JSON.stringify(identities));
console.log('PREREGISTERED '+JSON.stringify({coefficient:MU,zero:0,scope:'all active body triangle contacts',
  limit:'mu times barycentric normal correction',normalPolicy:'exact frozen original',separation:'no response'}));

const dir=path.join(physicsRoot,'experiments/s992-grow');
const runtime=require(path.join(dir,'runtime.js'));
const policy=require(path.join(dir,'joint-policy.js'));
const pinned=runtime.loadPinned(pinnedRoot);
const {paper,targets,immutable,forkSettled,integration}=runtime;
const {diagnostics}=require(path.join(controlRoot,'experiments/s1007-shoulder/diagnostics.js'));
function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2);
  return source.replace(needle,replacement);
}
const metricsFile=path.join(pinnedRoot,'experiments/s987-rib-neck/metrics.js');
const metricMod={exports:{}};
vm.runInThisContext('(function(exports,require,module){'+once(fs.readFileSync(metricsFile,'utf8'),
  'module.exports={SHOULDER,','module.exports={closestBodyPoint,SHOULDER,')+'\n})',{filename:metricsFile})(
  metricMod.exports,createRequire(metricsFile),metricMod);
const model=contactModel(pinned);
const synthetic=model.syntheticControls();
console.log('CONTROLS '+JSON.stringify(synthetic));

const filename=path.join(dir,'trial.js');
let source=fs.readFileSync(filename,'utf8');
source=once(source,'  takeSample();\n  checkStretch();','  takeSample();\n  context.observe(doll, phase, provider, view);\n  checkStretch();');
source=once(source,'    checkPath(doll.previous, doll.positions,','    context.observe(doll, phase, provider, view);\n    checkPath(doll.previous, doll.positions,');
const mod={exports:{}};
vm.runInThisContext('(function(exports,require,module){'+source+'\n})',{filename})(
  mod.exports,createRequire(filename),mod);
const {runPhase}=mod.exports;
const reference=pinned.stage2.makeDoll('reference');
const original=immutable(paper(reference)),initialTargets=immutable(targets(reference));
assert.equal(reference.material.bend,12);
assert.equal(policy.PREFLIGHT.percent,15.624794269166285);
const frozenAdvance=integration(pinned);

function runCondition(mu) {
  const label=mu===0?'friction-off':'friction-on';
  const doll=pinned.stage2.makeDoll('reference');
  assert.deepEqual(doll,reference);
  const prepared=policy.build(pinned,doll);
  const element=pinned.view(prepared.plain).metrics.elementData(doll);
  const monitor=diagnostics(pinned),contact=observeContact(pinned,metricMod.exports);
  const records=[];
  let origin=null,latestStats=null,ticks=0,zeroMatches=0;
  function advance(live,input,next) {
    const nextTick=live.tick+1;
    const verifyZero=mu===0&&[1,300,660,840,1200,1335,1338,1440,1620,2040,2400,2760,2940,1380].includes(nextTick);
    const shadow=verifyZero?forkSettled(live):null;
    latestStats=model.freshStats(live.mass.length);
    assert.equal(Object.hasOwn(live,'project'),false);
    const previousParts=live.parts;
    live.project=model.projectFor(mu,previousParts,latestStats);
    frozenAdvance(live,input,next);
    delete live.project;
    if(shadow) {
      frozenAdvance(shadow,input,next);
      assert.deepEqual(live,shadow,'zero coefficient changed the complete step state');
      zeroMatches++;
    }
    if(mu===0)assert.equal(latestStats.responses,0);
    else assert.ok(latestStats.maximumRatio<=MU+1e-12);
    ticks++;
  }
  function run(live,name,provider,phases) {
    const view=pinned.view(provider),gradeAt=input=>prepared.grade.at(input);
    const reports=[];
    let last;
    for(const phase of phases) {
      const result=runPhase(live,phase,{view,provider,advance,
        targetAt:tick=>gradeAt(provider.at(tick)).targets,original,origin,element,
        measureBody:pinned.grade.measureBody,gradeAt,interpolate:true,
        observe:(d,p,v,w)=>{
          monitor.observe(name,d,p,v,w);
          contact.observe(name,d,p,v,latestStats);
        }});
      const p=result.report;
      const observation=monitor.report(name,phase.name);
      const compact={condition:label,case:name,phase:p.phase,complete:p.complete,geometryPass:p.geometryPass,
        fitPass:p.fitPass,first:p.first,geometry:p.geometry,maxEdgeRatio:p.maxEdgeRatio,minArea:p.minArea,
        quiet:p.quiet,settled:p.settled,recovery:p.recovery,playback:p.playback,sampleCount:p.sampleCount,
        worstShoulder:p.worstShoulder,startShoulder:p.start.shoulders,endShoulder:p.end.shoulders,
        everyTickFirst:observation.first,everyTickWorst:observation.worst,holdWorst:observation.holdWorst,
        contact:contact.phaseReport(name,phase.name),drape:observation.marks.map(m=>({
          tick:m.tick,hem:m.hem,bending:m.bending}))};
      records.push(compact);
      console.log('PHASE '+JSON.stringify(compact));
      reports.push(p);
      last=result.last;
      if(!p.complete)break;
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
  const slip=contact.finish();
  const result={label,mu,complete,geometryPass,fitPass,ticks,zeroMatches,playbackSamples,cases,slip};
  console.log('CONDITION '+JSON.stringify(result));
  return {result,records};
}

const off=runCondition(0);
// Gate the candidate on the exact previously verified original result.
// The initial settlement is newly audited, but its physics is unchanged.
assert.equal(off.result.complete,true);
assert.equal(off.result.geometryPass,true);
assert.deepEqual(off.result.cases.map(c=>c.fitPass),[true,true,true,false]);
assert.ok(off.result.zeroMatches>=14);
const offRaise=off.records.find(p=>p.case==='gesture-shrink'&&p.phase==='raise');
assert.equal(offRaise.first.shoulder.tick,1338);
assert.equal(offRaise.first.shoulder.shoulders[1].margin,-.0028704);
assert.equal(offRaise.everyTickFirst.tick,1335);
assert.equal(offRaise.everyTickFirst.shoulders[1].margin,-.0002648);
assert.equal(offRaise.holdWorst[1].shoulders[1].margin,-.026803);
assert.deepEqual(off.result.cases[2].recovery,{
  referenceTick:300,com:.0143425,hem:.0240228,neck:[.0484346,.0487648],cuff:[.0413384,.0381783],
  vertexRms:.0372228,vertexMax:.0627068,shapeRms:.0343487,shapeMax:.0660452,
  worstVertex:261,centroidShift:[.0142057,-.0015349,.0012455],pass:true});
assert.deepEqual(off.result.cases[3].recovery,{
  referenceTick:300,com:.0184457,hem:.0315528,neck:[.0607375,.0617027],cuff:[.0529284,.0447731],
  vertexRms:.0489686,vertexMax:.2082596,shapeRms:.0453617,shapeMax:.1898698,
  worstVertex:263,centroidShift:[.0181796,-.0031191,.0001244],pass:false});
assert.ok(off.result.cases.slice(2).every(c=>c.exactTargetReturn));
assert.equal(Math.min(...off.records.filter(p=>p.case!=='initial-settle').map(p=>p.minArea.ratio)),.8884004);
assert.equal(Math.max(...off.records.map(p=>p.maxEdgeRatio)),1.2265062614401443);
assert.deepEqual(off.result.slip.find(g=>g.name==='approach').witness.netTangent,[-.0782717,.0253805,-.0032468]);
assert.deepEqual(off.result.slip.find(g=>g.name==='75-degree-hold').witness.netTangent,[-.0031715,-.0039061,-.0039486]);
console.log('MATCHED_OFF '+JSON.stringify({reproduced:true,zeroCompleteStateMatches:off.result.zeroMatches}));

const on=runCondition(MU);
const pass=on.result.complete&&on.result.geometryPass&&on.result.fitPass;
const result={identities,synthetic,controlReproduced:true,off:off.result,on:on.result,
  disposition:pass?'PASS':'FIT FAIL / HOLD'};
console.log('RESULT '+JSON.stringify(result));
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '# S1007 single bounded tangential contact comparison\n\n'+JSON.stringify(result,null,2)+'\n');
if(!pass)process.exitCode=1;
