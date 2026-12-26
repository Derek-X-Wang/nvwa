'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {execFileSync}=require('node:child_process');
const {BASE,VALUE,classify,apply}=require('./sleeve.js');
const recorded=require('./reference.json');

const PINS={order:'a23260e226a12a28724429a45fa2e1709a3a2fc6',friction:'2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931',
  control:'bac21cef927f6141d8d86a4e0f52b45a7a45d685',physics:'5bd590edc5f60d742788e247836d4148d56fbbd3',
  grade:'6ea5ba96c9600b7af8ddc610040915a1d09c6411',compare:'afa7b7112895dea07542b3bbdde8e406e1b3510e'};
const DETECTABLE=.0054;
const [orderRoot,frictionRoot,controlRoot,physicsRoot,pinnedRoot]=process.argv.slice(2).map(p=>path.resolve(p));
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
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-sleeve-mobility');
exact(root,process.env.GITHUB_SHA);
exact(orderRoot,PINS.order);
exact(frictionRoot,PINS.friction);
exact(controlRoot,PINS.control);
exact(physicsRoot,PINS.physics);
exact(pinnedRoot,PINS.grade);
assert.equal(git(pinnedRoot,'diff','--exit-code',PINS.compare,PINS.grade,'--',
  'experiments/s939-cloth-touch','experiments/s955-doll','experiments/s974-sleeve',
  'experiments/s974-fuller','experiments/s974-fuller-motion','experiments/s985-fuller-size',
  'experiments/s987-rib-neck'),'');

const num=v=>Number(v.toPrecision(8));
const emit=(kind,value)=>console.log(kind+' '+JSON.stringify(value));
emit('SOURCE',{head:process.env.GITHUB_SHA,...PINS,controlRun:recorded.run,node:process.version});
emit('PREREGISTERED',{friction:.30,sleeveStretchCompliance:{control:BASE,candidate:VALUE},constraints:160,
  collarDetectable:DETECTABLE,reversedOnlyIfNaturalPasses:true});

const dir=path.join(physicsRoot,'experiments/s992-grow');
const runtime=require(path.join(dir,'runtime.js'));
const policy=require(path.join(dir,'joint-policy.js'));
const {contactModel,MU}=require(path.join(frictionRoot,'experiments/s1007-shoulder-friction/friction.js'));
const {observeContact}=require(path.join(frictionRoot,'experiments/s1007-shoulder-friction/observe.js'));
const {diagnostics}=require(path.join(controlRoot,'experiments/s1007-shoulder/diagnostics.js'));
const {orderedIntegration,reversed,digest,mirrorMap}=require(path.join(orderRoot,'experiments/s1007-order-mirror/solver.js'));
const {marks}=require(path.join(orderRoot,'experiments/s1007-order-mirror/reference.json'));
const {paper,targets,immutable,forkSettled,integration}=runtime;
assert.equal(MU,.30);
assert.equal(policy.PREFLIGHT.percent,15.624794269166285);
const pinned=runtime.loadPinned(pinnedRoot),{api,cloth}=pinned;
const model=contactModel(pinned);
model.syntheticControls();

// The same read-only loading and hooks as the recorded control.
function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2);
  return source.replace(needle,()=>replacement);
}
function load(filename,source) {
  const mod={exports:{}};
  vm.runInThisContext('(function(exports,require,module){'+source+'\n})',{filename})(
    mod.exports,createRequire(filename),mod);
  return mod.exports;
}
const metricsFile=path.join(pinnedRoot,'experiments/s987-rib-neck/metrics.js');
const metrics=load(metricsFile,once(fs.readFileSync(metricsFile,'utf8'),
  'module.exports={SHOULDER,','module.exports={closestBodyPoint,SHOULDER,'));
const trialFile=path.join(dir,'trial.js');
let trial=fs.readFileSync(trialFile,'utf8');
trial=once(trial,'  takeSample();\n  checkStretch();','  takeSample();\n  context.observe(doll, phase, provider, view);\n  checkStretch();');
trial=once(trial,'    checkPath(doll.previous, doll.positions,','    context.observe(doll, phase, provider, view);\n    checkPath(doll.previous, doll.positions,');
const {runPhase}=load(trialFile,trial);

const reference=pinned.stage2.makeDoll('reference');
const initialTargets=immutable(targets(reference));
const {groups,selected,counts}=classify(pinned,reference);
assert.equal(reference.material.stretch,BASE);
assert.equal(reference.material.bend,12);

// Isolation: the candidate differs from the control in 160 numbers.
{
  const candidate=pinned.stage2.makeDoll('reference');
  apply(candidate,selected,VALUE);
  mirrorMap(pinned,candidate); // Asserts mirror-equal compliance, rest and topology.
  const before=paper(reference),after=paper(candidate),changed=new Set(selected);
  assert.deepEqual(targets(candidate),initialTargets);
  assert.deepEqual(candidate.positions,reference.positions);
  assert.equal(after.edges.filter(e=>e.compliance===VALUE).length,160);
  after.edges=after.edges.map((e,i)=>{
    if(!changed.has(i))return e;
    const {compliance,...rest}=e;
    return rest;
  });
  assert.deepEqual(after,before);
  emit('ISOLATION',{changed:selected.length,perSide:80,groups:counts,mirrorSymmetric:true,
    unchangedOtherwise:true});
}

const frozenAdvance=integration(pinned);
const reversedStep=orderedIntegration(pinned,cloth.projectDistance,cloth.projectSelfContacts);
const steps={natural:frozenAdvance,
  reversed:(live,input,next)=>reversedStep(live,input,next,reversed(live,input.parts))};
function withContact(live,action) {
  const stats=model.freshStats(live.mass.length);
  assert.equal(Object.hasOwn(live,'project'),false);
  live.project=model.projectFor(MU,live.parts,stats);
  action();
  delete live.project;
  assert.ok(stats.maximumRatio<=MU+1e-12);
  return stats;
}
const collar=(()=>{
  const maxX=Math.max(...reference.neck.map(id=>Math.abs(reference.rest[3*id])));
  const ids=reference.neck.filter(id=>Math.abs(reference.rest[3*id])>=maxX*Math.cos(Math.PI/6)-1e-12);
  assert.deepEqual([...ids].sort((a,b)=>a-b),[186,187,188,196,197,198,199,200,208,209]);
  // Fixed summation order of the recorded offsets: right side, then left.
  return [...ids.filter(id=>reference.rest[3*id]>0),...ids.filter(id=>reference.rest[3*id]<0)];
})();
const MARKS={'initial-settle':[300],growth:[840],shrink:[1200,1380],
  'gesture-shrink':[1200,1335,1440,1620,1645,2040,2400,2760,2940]};

// Reads only: stretch by group, collar position, cuff and hem placement.
function sleeveObserver() {
  const rows=new Map(),peaks=new Map(),collarX=new Map();
  function observe(name,doll,phase,provider,view) {
    const yaw=provider.at(doll.tick).pose.yaw;
    if(name==='gesture-shrink') {
      const points=collar.map(id=>api.yawPoint(Array.from(doll.positions.subarray(3*id,3*id+3)),-yaw));
      collarX.set(doll.tick,points.reduce((sum,p)=>sum+p[0],0)/points.length);
    }
    const ratios=doll.edges.map(e=>cloth.distance(doll.positions,e.a,e.b)/e.rest);
    const key=name+'/'+phase.name;
    if(!peaks.has(key))peaks.set(key,{});
    const peak=peaks.get(key);
    for(const [group,ids] of Object.entries(groups))for(const i of ids)
      if(!peak[group]||ratios[i]>peak[group][0])peak[group]=[ratios[i],doll.tick];
    if(!MARKS[name].includes(doll.tick)||rows.has(name+doll.tick))return;
    const frame=view.sleeve.measure(doll,null);
    rows.set(name+doll.tick,{case:name,tick:doll.tick,
      stretch:Object.fromEntries(Object.entries(groups).map(([group,ids])=>{
        const values=ids.map(i=>ratios[i]);
        return [group,{mean:num(values.reduce((s,v)=>s+v,0)/ids.length-1),min:num(Math.min(...values)-1),
          max:num(Math.max(...values)-1),
          lambdaRms:num(Math.sqrt(ids.reduce((s,i)=>s+doll.edges[i].lambda**2,0)/ids.length))}];
      })),
      cuffAlongArm:{right:frame.cuffs[0].axial,left:frame.cuffs[1].axial},
      hem:frame.hem.relative,com:frame.com,neck:frame.sides.map(s=>s.center),neckTiltDegrees:frame.tiltDegrees,
      shoulderMargin:view.metrics.shoulders(doll,view.metrics.localPositions(doll)).map(s=>[s.side,s.margin])});
  }
  return {observe,rows,collarX,
    peak:(name,phase)=>Object.fromEntries(Object.entries(peaks.get(name+'/'+phase)).map(([g,[v,t]])=>[g,[num(v),t]]))};
}

function runCondition({value,order,off=false}) {
  const label=off?'friction-on':`sleeve-${value}-${order}`;
  const doll=pinned.stage2.makeDoll('reference');
  assert.deepEqual(doll,reference);
  if(!off)apply(doll,selected,value);
  const original=immutable(paper(doll));
  const prepared=policy.build(pinned,doll);
  const element=pinned.view(prepared.plain).metrics.elementData(doll);
  const monitor=diagnostics(pinned),contact=observeContact(pinned,metrics),sleeve=sleeveObserver();
  const records=[],lines=[];
  let origin=null,latestStats=null,ticks=0,states=0,explicit=0,running=null;
  function advance(live,input,next) {
    const tick=live.tick+1,marked=off&&running!=='shrink'&&marks[tick]!==undefined;
    const shadow=marked?forkSettled(live):null;
    latestStats=withContact(live,()=>steps[order](live,input,next));
    if(marked) {
      assert.equal(digest(live),marks[tick],`complete state differs from the recorded run at tick ${tick}`);
      states++;
      apply(shadow,selected,BASE);
      withContact(shadow,()=>steps[order](shadow,input,next));
      assert.equal(digest(shadow),marks[tick],'writing the control value changed a complete step');
      explicit++;
    }
    ticks++;
  }
  function run(live,name,provider,phases) {
    running=name;
    const view=pinned.view(provider),gradeAt=input=>prepared.grade.at(input);
    const reports=[];
    let last,stopped=null;
    for(const phase of phases) {
      const result=runPhase(live,phase,{view,provider,advance,
        targetAt:tick=>gradeAt(provider.at(tick)).targets,original,origin,element,
        measureBody:pinned.grade.measureBody,gradeAt,interpolate:true,
        observe:(d,p,v,w)=>{
          monitor.observe(name,d,p,v,w);
          contact.observe(name,d,p,v,latestStats);
          sleeve.observe(name,d,p,v,w);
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
      lines.push('PHASE '+JSON.stringify(compact));
      const {drape,contact:contactSummary,holdWorst,startShoulder,...brief}=compact;
      brief.everyTickFirst=observation.first&&{tick:observation.first.tick,armDegrees:observation.first.armDegrees,
        margins:observation.first.shoulders.map(s=>s.margin)};
      brief.everyTickWorst=observation.worst.map((w,i)=>[w.shoulders[i].side,w.tick,w.shoulders[i].margin]);
      brief.worstShoulder=p.worstShoulder.map(s=>[s.side,s.tick,s.margin]);
      brief.endShoulder=p.end.shoulders.map(s=>[s.side,s.margin]);
      emit(off?'CONTROL_PHASE':'PHASE',brief);
      emit(off?'CONTROL_PEAK':'PEAK',{condition:label,case:name,phase:phase.name,peakStretchByGroup:sleeve.peak(name,phase.name)});
      reports.push(p);
      last=result.last;
      const geometry=p.geometryPass&&!p.playback.firstCrossing&&!p.playback.firstFoldover;
      if(!p.complete||!geometry){stopped=phase.name;break;}
    }
    const complete=reports.length===phases.length&&reports.every(p=>p.complete);
    return {complete,last,reports,stopped,endTick:live.tick,geometryPass:complete&&reports.every(p=>p.geometryPass&&
      !p.playback.firstCrossing&&!p.playback.firstFoldover),
      fitPass:complete&&reports.every(p=>p.fitPass&&!monitor.report(name,p.phase).first)};
  }
  function summarize(name,result,live,returned=false) {
    const exactTargetReturn=returned&&result.complete&&
      isDeepStrictEqual(live.parts,prepared.plain.at(300).parts)&&
      isDeepStrictEqual(targets(live),initialTargets);
    return {name,complete:result.complete,endTick:result.endTick,geometryPass:result.geometryPass,
      fitPass:result.fitPass,exactTargetReturn:returned?exactTargetReturn:null,
      recovery:result.reports.at(-1)?.recovery??null};
  }
  assert.deepEqual(doll.parts,prepared.plain.at(0).parts);
  const stops={};
  const settle=run(doll,'initial-settle',prepared.plain,[{name:'initial-settle',start:0,end:300,quiet:true,recovery:false}]);
  const cases=[summarize('initial-settle',settle,doll)];
  stops['initial-settle']=settle.stopped;
  if(settle.complete&&settle.geometryPass&&settle.reports.at(-1).settled) {
    origin={frame:settle.last.frame,local:settle.last.local};
    const growth=run(doll,'growth',prepared.plain,prepared.growthPhases);
    cases.push(summarize('growth',growth,doll));
    stops.growth=growth.stopped;
    if(growth.complete&&growth.geometryPass&&growth.reports.at(-1).settled) {
      for(const [name,provider,phases] of [['shrink',prepared.plain,prepared.plainPhases],
        ['gesture-shrink',prepared.motion,prepared.motionPhases]]) {
        const live=forkSettled(doll);
        assert.deepEqual(live.parts,provider.at(live.tick).parts);
        assert.deepEqual(targets(live),prepared.grade.at(provider.at(live.tick)).targets);
        const outcome=run(live,name,provider,phases);
        cases.push(summarize(name,outcome,live,true));
        stops[name]=outcome.stopped;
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
  const result={label,mu:MU,complete,geometryPass,fitPass,ticks,zeroMatches:0,playbackSamples,cases,slip};
  lines.push('CONDITION '+JSON.stringify(result));
  const x=sleeve.collarX,at=t=>x.has(t)&&x.has(1200)?num(x.get(t)-x.get(1200)):null;
  const track=Object.fromEntries([1260,1335,1350,1380,1440,1620,1740,1860,2040,2400,2760,2940].map(t=>[t,at(t)]));
  for(const row of sleeve.rows.values())emit(off?'CONTROL_SLEEVE':'SLEEVE',{condition:label,...row});
  emit(off?'CONTROL_SUMMARY':'SUMMARY',{condition:label,complete,geometryPass,fitPass,stops,ticks,playbackSamples,cases,
    collarXFrom1200:track});
  return {result,records,lines,track,states,explicit,stops};
}

const hash=line=>createHash('sha256').update(line).digest('hex');
const off=runCondition({order:'natural',off:true});
const got=off.lines.map(hash);
emit('CONTROL_HASHES',{phases:got.slice(0,-1).map((h,i)=>h===recorded.phases[i]),condition:got.at(-1)===recorded.condition});
assert.deepEqual(got,[...recorded.phases,recorded.condition],'recorded control lines were not reproduced');
assert.equal(off.states,11);
assert.equal(off.explicit,11);
assert.equal(off.track[1620],recorded.collarX[1620]);
assert.equal(off.track[2040],recorded.collarX[2040]);
assert.deepEqual([off.result.complete,off.result.geometryPass,off.result.fitPass],[true,true,false]);
emit('CONTROL',{reproduced:true,recordedLines:got.length,completeStates:off.states,explicitBaseEqual:off.explicit,
  disposition:'FIT FAIL / HOLD'});

const passes=r=>r.result.complete&&r.result.geometryPass&&r.result.fitPass;
const natural=runCondition({value:VALUE,order:'natural'});
let backwards=null;
if(passes(natural))backwards=runCondition({value:VALUE,order:'reversed'});
else emit('REVERSED',{run:false,reason:'natural order failed a gate; stopped as preregistered'});

const travel=t=>{
  const c=off.track[t],v=natural.track[t];
  if(v===null)return {control:c,candidate:null,reading:'not reached'};
  const change=Math.abs(v)-Math.abs(c);
  return {control:c,candidate:v,sizeChange:num(change),
    reading:change<-DETECTABLE?'reduced':change>DETECTABLE?'increased':'no detectable change'};
};
const pass=passes(natural)&&backwards!==null&&passes(backwards);
emit('RESULT',{candidate:VALUE,natural:{pass:passes(natural),stops:natural.stops},
  reversed:backwards?{pass:passes(backwards),stops:backwards.stops}:'not run',
  collarTravel:{holdEnd1620:travel(1620),afterLowering2040:travel(2040)},
  controlDisposition:'FIT FAIL / HOLD',
  candidateDisposition:pass?'NUMERIC PASS, visible side and 45 degree check pending':'FIT FAIL / HOLD'});
if(!pass)process.exitCode=1;
