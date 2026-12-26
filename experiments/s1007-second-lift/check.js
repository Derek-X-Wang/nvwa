'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const recorded=require('./reference.json');

const PINS={order:'a23260e226a12a28724429a45fa2e1709a3a2fc6',friction:'2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931',
  physics:'5bd590edc5f60d742788e247836d4148d56fbbd3',grade:'6ea5ba96c9600b7af8ddc610040915a1d09c6411',
  compare:'afa7b7112895dea07542b3bbdde8e406e1b3510e'};
const BEFORE=1200,PEAK=1620,SECOND=2040,SPAN=SECOND-BEFORE,END=SECOND+SPAN;
const DETECTABLE=.0054,REST=.00054,TARGET=.054375323;
const POINTS=['v186','v188','v198'];
const REPORTED=['collarSides','collarRight','collarLeft',...POINTS,'torsoPanel'];

const [orderRoot,frictionRoot,physicsRoot,pinnedRoot]=process.argv.slice(2).map(p=>path.resolve(p));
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
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-lift-cycle');
exact(root,process.env.GITHUB_SHA);
exact(orderRoot,PINS.order);
exact(frictionRoot,PINS.friction);
exact(physicsRoot,PINS.physics);
exact(pinnedRoot,PINS.grade);
assert.equal(git(pinnedRoot,'diff','--exit-code',PINS.compare,PINS.grade,'--',
  'experiments/s939-cloth-touch','experiments/s955-doll','experiments/s974-sleeve',
  'experiments/s974-fuller','experiments/s974-fuller-motion','experiments/s985-fuller-size',
  'experiments/s987-rib-neck'),'');

const num=v=>Number(v.toPrecision(8)),vec=v=>v.map(num);
const emit=(kind,value)=>console.log(kind+' '+JSON.stringify(value));
emit('SOURCE',{head:process.env.GITHUB_SHA,...PINS,run:recorded.run,node:process.version});
emit('PREREGISTERED',{friction:.30,detectable:DETECTABLE,atRestLast60:REST,
  signFlips:'left-lift within detectable of +'+TARGET+' from tick 1200, no-lift within detectable of tick 2040',
  partial:'left-lift minus no-lift > detectable but not signFlips',noShift:'difference <= detectable'});

const {digest,bodyMirrorError}=require(path.join(orderRoot,'experiments/s1007-order-mirror/solver.js'));
const reference=require(path.join(orderRoot,'experiments/s1007-order-mirror/reference.json'));
const dir=path.join(physicsRoot,'experiments/s992-grow');
const runtime=require(path.join(dir,'runtime.js'));
const policy=require(path.join(dir,'joint-policy.js'));
const {runPhase}=require(path.join(dir,'trial.js'));
const {contactModel,MU}=require(path.join(frictionRoot,'experiments/s1007-shoulder-friction/friction.js'));
const {paper,immutable,forkSettled,poseProvider,integration}=runtime;
assert.equal(MU,.30);
const pinned=runtime.loadPinned(pinnedRoot),{api}=pinned;
const model=contactModel(pinned);
model.syntheticControls();
const frozenAdvance=integration(pinned);

// The unchanged reference step in its ordinary order.
function step(live,input,next) {
  const stats=model.freshStats(live.mass.length);
  assert.equal(Object.hasOwn(live,'project'),false);
  live.project=model.projectFor(MU,live.parts,stats);
  frozenAdvance(live,input,next);
  delete live.project;
  assert.ok(stats.maximumRatio<=MU+1e-12);
  return stats;
}
let marks=0;
function checkMark(live) {
  const expected=reference.marks[live.tick];
  if(expected===undefined)return;
  assert.equal(digest(live),expected,`complete state differs from the recorded run at tick ${live.tick}`);
  marks++;
}

const base=pinned.stage2.makeDoll('reference');
const original=immutable(paper(base));
const prepared=policy.build(pinned,base);
const targetsAt=input=>prepared.grade.at(input).targets;
function build(live,provider,end) {
  while(live.tick<end) {
    const input=provider.at(live.tick+1);
    step(live,input,targetsAt(input));
    checkMark(live);
  }
}
build(base,prepared.plain,840);
const live=forkSettled(base);
build(live,prepared.motion,BEFORE);
assert.equal(marks,6);

const lift=prepared.motion,held=lift.at(SECOND);
const inside=tick=>assert.ok(tick>=SECOND&&tick<=END);
const noLift={at(tick){inside(tick);return held;}};
const leftLift=poseProvider(tick=>{
  inside(tick);
  const {parts,...input}=held;
  return {...input,pose:{...input.pose,leftArm:lift.at(tick-SPAN).pose.arm}};
},pinned.buildParts);
const heldTargets=targetsAt(held);
let bodyError=0;
for(let tick=SECOND;tick<=END;tick++) {
  const first=lift.at(tick-SPAN),second=leftLift.at(tick);
  assert.deepEqual(second.bodySpec,held.bodySpec);
  assert.deepEqual(targetsAt(second),heldTargets);
  assert.equal(second.pose.yaw,held.pose.yaw);
  assert.equal(second.pose.arm,held.pose.arm);
  assert.equal(first.pose.leftArm,held.pose.arm);
  const still=pose=>pinned.buildParts({...pose,yaw:0},held.bodySpec);
  bodyError=Math.max(bodyError,bodyMirrorError(still(first.pose),still(second.pose)));
}
for(const provider of [noLift,leftLift])for(const tick of [SECOND,END])
  assert.deepEqual(provider.at(tick).parts,held.parts);
assert.deepEqual(lift.at(BEFORE).parts,held.parts);

const groups=(()=>{
  const all=Array.from({length:live.mass.length},(_,i)=>i);
  const maxX=Math.max(...live.neck.map(id=>Math.abs(live.rest[3*id])));
  const side=sign=>live.neck.filter(id=>sign*live.rest[3*id]>=maxX*Math.cos(Math.PI/6)-1e-12);
  const right=side(1),left=side(-1),neck=new Set(live.neck),bodiceEnd=Math.max(...live.neck);
  assert.deepEqual([...right].sort((a,b)=>a-b),[186,187,188,208,209]);
  assert.deepEqual([...left].sort((a,b)=>a-b),[196,197,198,199,200]);
  return {collarSides:[...right,...left],collarRight:right,collarLeft:left,v186:[186],v188:[188],v198:[198],
    torsoPanel:all.filter(id=>id<=bodiceEnd&&!neck.has(id))};
})();
function local(doll,yaw) {
  return Array.from({length:doll.mass.length},(_,id)=>
    api.yawPoint(Array.from(doll.positions.subarray(3*id,3*id+3)),-yaw));
}
function centroid(points,ids) {
  const sum=[0,0,0];
  for(const id of ids)for(let k=0;k<3;k++)sum[k]+=points[id][k];
  return sum.map(v=>v/ids.length);
}
const shift=(from,to,group)=>centroid(to.map((p,id)=>p.map((v,k)=>v-from[id][k])),groups[group]);
const start1200=local(live,lift.at(BEFORE).pose.yaw);
const collar1200=centroid(start1200,groups.collarSides)[0];
const degrees=v=>num(v*180/Math.PI);
const poseRow=(provider,ticks)=>ticks.map(t=>{
  const {yaw,arm,leftArm}=provider.at(t).pose;
  return {tick:t,yaw:degrees(yaw),right:degrees(arm),left:degrees(leftArm)};
});
emit('GUARDS',{startStateMarks:marks,bodyTicks:SPAN+1,mirroredArmBodyMaximumError:bodyError,
  sameBodyAt1200And2040And2880:true,sameTargets:true,collarMeanX1200:num(collar1200),
  poses:{firstLift:poseRow(lift,[BEFORE,PEAK,SECOND]),noLift:poseRow(noLift,[SECOND,SECOND+420,END]),
    leftLift:poseRow(leftLift,[SECOND,SECOND+420,END])}});

const element=pinned.view(prepared.plain).metrics.elementData(live);
const shoulderRow=s=>({side:s.side,pass:s.pass,margin:s.margin,envelope:s.envelopeMargin,support:s.supportMargin,
  nearest:s.closestSupport.body,gap:s.closestSupport.gap,envelopeVertex:s.worstEnvelope.vertex});

// Run the two audited phases (raise and hold, lower and settle). Reads only.
function run(name,doll,provider,begin) {
  const view=pinned.view(provider),track=new Map(),everyTick=[null,null],failing=[0,0],firstFail=[null,null];
  const readings=[0,240,420,660,840].map(t=>begin+t),rows=[];
  let points=null;
  function read(stats) {
    points=local(doll,provider.at(doll.tick).pose.yaw);
    track.set(doll.tick,centroid(points,groups.collarSides)[0]);
    const sides=view.metrics.shoulders(doll,points);
    sides.forEach((s,i)=>{
      if(!everyTick[i]||s.margin<everyTick[i].margin)everyTick[i]={tick:doll.tick,...shoulderRow(s)};
      if(!s.pass){failing[i]++;firstFail[i]??=doll.tick;}
    });
    if(readings.includes(doll.tick))rows.push({tick:doll.tick,shoulders:sides.map(shoulderRow),
      activeCollar:stats?{right:groups.collarRight.filter(id=>stats.vertices[id]).length,
        left:groups.collarLeft.filter(id=>stats.vertices[id]).length,of:5}:null});
  }
  assert.equal(doll.tick,begin);
  read(null);
  const startPoints=points,reports=[];
  for(const phase of [{name:'raise',start:begin,end:begin+420,quiet:true,recovery:false},
    {name:'lower',start:begin+420,end:begin+SPAN,quiet:true,recovery:false}]) {
    const {report}=runPhase(doll,phase,{view,provider,
      advance:(d,input,next)=>{
        assert.equal(d,doll);
        const stats=step(d,input,next);
        checkMark(d);
        read(stats);
      },
      targetAt:tick=>targetsAt(provider.at(tick)),original,origin:null,element,
      measureBody:pinned.grade.measureBody,gradeAt:input=>prepared.grade.at(input),interpolate:true});
    reports.push(report);
    if(!report.complete)break;
  }
  const complete=reports.length===2&&reports.every(r=>r.complete)&&doll.tick===begin+SPAN;
  const audits=reports.map(r=>({phase:r.phase,complete:r.complete,geometryPass:r.geometryPass,fitPass:r.fitPass,
    settled:r.settled,peakVertexSpeed:r.quiet.peakVertexSpeed,failed:Object.keys(r.first).filter(k=>r.first[k]),
    samples:r.sampleCount,playbackSamples:r.playback.samples,
    playbackClean:!r.playback.firstCrossing&&!r.playback.firstFoldover,
    playbackBodyClearance:r.playback.bodyClearance,playbackSelfClearance:r.playback.selfClearance,
    maxEdgeRatio:r.maxEdgeRatio,minArea:r.minArea.ratio,
    worstShoulder:r.worstShoulder.map(s=>[s.side,s.tick,s.margin])}));
  const result={name,complete,geometry:complete&&audits.every(a=>a.geometryPass&&a.playbackClean),audits,
    points,startPoints,track,last60:complete?track.get(begin+SPAN)-track.get(begin+SPAN-60):null};
  emit('BRANCH',{name,complete,geometry:result.geometry,audits,
    shoulderEveryTick:everyTick.map((w,i)=>({...w,failingTicks:failing[i],firstFail:firstFail[i]})),
    readings:rows,...(complete?{
      from1200:Object.fromEntries(REPORTED.map(g=>[g,vec(shift(start1200,points,g))])),
      ...(begin===BEFORE?{}:{from2040:Object.fromEntries(REPORTED.map(g=>[g,vec(shift(startPoints,points,g))]))}),
      collarTrackX:[60,135,150,180,240,420,540,660,780,840].map(t=>[begin+t,num(track.get(begin+t)-collar1200)]),
      last60:num(result.last60)}:{})});
  return result;
}

// Exact reproduction gate. Neither branch runs if this fails.
const first=run('first-right-lift',live,lift,BEFORE);
assert.equal(first.complete&&first.geometry,true);
assert.equal(marks,11);
for(const [name,key] of [...REPORTED.slice(0,-1).map(g=>[g,g]),['torsoPanel','body']])
  assert.deepEqual(vec(shift(start1200,first.points,name)),reference.offsets[key],`recorded ${key} offset`);
assert.deepEqual(recorded.collarTrackX.map(([t])=>[t,num(first.track.get(t)-collar1200)]),recorded.collarTrackX);
assert.equal(num(first.last60),recorded.last60);
assert.deepEqual(first.audits.map(a=>a.worstShoulder),recorded.worstShoulder);
assert.deepEqual(first.audits.map(a=>[a.maxEdgeRatio,a.minArea]),recorded.stretchAndArea);
const startHash=digest(live);
assert.equal(startHash,reference.marks[SECOND]);
emit('CONTROL',{reproduced:true,completeStateMarks:marks,branchStart:startHash});

const results={};
for(const [name,provider] of [['no-lift',noLift],['left-lift',leftLift]]) {
  const doll=forkSettled(live);
  assert.equal(digest(doll),startHash);
  results[name]=run(name,doll,provider,SECOND);
  assert.equal(digest(live),startHash);
}

const N=results['no-lift'],L=results['left-lift'];
const usable=Object.fromEntries([N,L].map(r=>[r.name,r.complete&&r.geometry&&Math.abs(r.last60)<=REST]));
const drift=N.complete?Object.fromEntries(['collarSides',...POINTS].map(g=>[g,shift(N.startPoints,N.points,g)[0]])):null;
const noLiftStable=usable['no-lift']&&Object.values(drift).every(v=>Math.abs(v)<=DETECTABLE);
let outcome={reading:'inconclusive'};
if(N.complete&&L.complete) {
  const n=shift(start1200,N.points,'collarSides')[0],l=shift(start1200,L.points,'collarSides')[0],change=l-n;
  let reading='inconclusive';
  if(noLiftStable&&usable['left-lift'])reading=Math.abs(l-TARGET)<=DETECTABLE?'sign flips':
    change>DETECTABLE?'partial opposite shift':change<-DETECTABLE?'further same-side shift':'no shift';
  outcome={reading,noLift:num(n),leftLift:num(l),difference:num(change),
    points:Object.fromEntries(POINTS.map(g=>[g,{noLift:num(shift(start1200,N.points,g)[0]),
      leftLift:num(shift(start1200,L.points,g)[0])}]))};
}
emit('RESULT',{...outcome,usable,noLiftStable,noLiftDriftX:drift&&Object.fromEntries(Object.entries(drift).map(([g,v])=>[g,num(v)])),
  limits:['no curvature or restoring-force evidence','two end points only','one friction value, one grade, one order'],
  garmentDisposition:'FIT FAIL / HOLD (unchanged)'});
