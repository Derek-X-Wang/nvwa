'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {orderedIntegration,natural,reversed,digest,mirrorMap,bodyMirrorError}=require('./solver.js');
const reference=require('./reference.json');

const PINS={friction:'2dfd5bd4abd8ab936eb7bb9c2983bc71a9d19931',physics:'5bd590edc5f60d742788e247836d4148d56fbbd3',
  grade:'6ea5ba96c9600b7af8ddc610040915a1d09c6411',compare:'afa7b7112895dea07542b3bbdde8e406e1b3510e'};
const BEFORE=1200,HOLD=1620,AFTER=2040;
const DETECTABLE=.0054,REST=.00054,EQUIVARIANCE=1e-9;
const PROBES=[1201,1336,1441,1700,2040];
const POINTS=['v186','v188','v198'];
const REPORTED=['collarSides','collarRight','collarLeft',...POINTS,'torsoPanel'];

const [frictionRoot,physicsRoot,pinnedRoot]=process.argv.slice(2).map(p=>path.resolve(p));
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
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-order-mirror');
exact(root,process.env.GITHUB_SHA);
exact(frictionRoot,PINS.friction);
exact(physicsRoot,PINS.physics);
exact(pinnedRoot,PINS.grade);
assert.equal(git(pinnedRoot,'diff','--exit-code',PINS.compare,PINS.grade,'--',
  'experiments/s939-cloth-touch','experiments/s955-doll','experiments/s974-sleeve',
  'experiments/s974-fuller','experiments/s974-fuller-motion','experiments/s985-fuller-size',
  'experiments/s987-rib-neck'),'');

const num=v=>Number(v.toPrecision(8)),vec=v=>v.map(num);
const emit=(kind,value)=>console.log(kind+' '+JSON.stringify(value));
emit('SOURCE',{head:process.env.GITHUB_SHA,...PINS,trace:reference.trace,node:process.version});
emit('PREREGISTERED',{friction:.30,detectable:DETECTABLE,atRestLast60:REST,equivariance:EQUIVARIANCE,
  orderMaterial:'reversed corrected offset <= half of natural, or opposite sign',
  mirrorMaterial:'mirrored offset not opposite in sign and equal within detectable'});

const dir=path.join(physicsRoot,'experiments/s992-grow');
const runtime=require(path.join(dir,'runtime.js'));
const policy=require(path.join(dir,'joint-policy.js'));
const {runPhase}=require(path.join(dir,'trial.js'));
const {contactModel,MU}=require(path.join(frictionRoot,'experiments/s1007-shoulder-friction/friction.js'));
const {paper,immutable,forkSettled,poseProvider,integration}=runtime;
assert.equal(MU,.30);
const pinned=runtime.loadPinned(pinnedRoot);
const {api,cloth}=pinned;
const model=contactModel(pinned);
model.syntheticControls();
const frozenAdvance=integration(pinned);
const orderedAdvance=orderedIntegration(pinned,cloth.projectDistance,cloth.projectSelfContacts);

// Every step uses the reference contact response, from the previous body.
function withContact(live,action) {
  const stats=model.freshStats(live.mass.length);
  assert.equal(Object.hasOwn(live,'project'),false);
  live.project=model.projectFor(MU,live.parts,stats);
  action();
  delete live.project;
  assert.ok(stats.maximumRatio<=MU+1e-12);
}
const advanceNatural=(live,input,next)=>withContact(live,()=>frozenAdvance(live,input,next));
const advanceReversed=(live,input,next)=>withContact(live,()=>
  orderedAdvance(live,input,next,reversed(live,input.parts)));

function checkMark(live) {
  const expected=reference.marks[live.tick];
  if(expected===undefined)return 0;
  assert.equal(digest(live),expected,`complete state differs from the recorded run at tick ${live.tick}`);
  return 1;
}

// Rebuild the exact recorded tick-1200 state.
const base=pinned.stage2.makeDoll('reference');
const original=immutable(paper(base));
const prepared=policy.build(pinned,base);
const targetsAt=input=>prepared.grade.at(input).targets;
let startMarks=0;
function build(live,provider,end) {
  while(live.tick<end) {
    const input=provider.at(live.tick+1);
    advanceNatural(live,input,targetsAt(input));
    startMarks+=checkMark(live);
  }
}
build(base,prepared.plain,840);
const snapshot=forkSettled(base);
build(snapshot,prepared.motion,BEFORE);
assert.equal(startMarks,6);

// Inputs. No-lift holds the tick-1200 input for the whole interval.
const lift=prepared.motion;
const hold={at(tick){assert.ok(tick>=BEFORE&&tick<=AFTER);return lift.at(BEFORE);}};
const mirrorLift=poseProvider(tick=>{
  const {parts,...input}=lift.at(tick),{yaw,arm,leftArm}=input.pose;
  return {...input,pose:{yaw:-yaw,arm:leftArm,leftArm:arm}};
},pinned.buildParts);
const targets1200=targetsAt(lift.at(BEFORE));
let bodyError=0;
for(let tick=BEFORE;tick<=AFTER;tick++) {
  bodyError=Math.max(bodyError,bodyMirrorError(lift.at(tick).parts,mirrorLift.at(tick).parts));
  assert.deepEqual(targetsAt(lift.at(tick)),targets1200);
  assert.deepEqual(targetsAt(mirrorLift.at(tick)),targets1200);
}
for(const provider of [lift,hold,mirrorLift])
  assert.deepEqual(provider.at(AFTER).parts,provider.at(BEFORE).parts);
const degrees=v=>num(v*180/Math.PI);
const poseRow=provider=>[BEFORE,HOLD,AFTER].map(t=>{
  const {yaw,arm,leftArm}=provider.at(t).pose;
  return {tick:t,yaw:degrees(yaw),right:degrees(arm),left:degrees(leftArm)};
});

const mirror=mirrorMap(pinned,snapshot),{sigma,reflect}=mirror;
const targetError=mirror.targetError(targets1200);
function mirrorDoll(source,parts) {
  const out=forkSettled(source);
  for(const name of ['positions','previous','velocity'])out[name].set(reflect(source[name]));
  out.parts=parts;
  return out;
}
const mirroredSnapshot=mirrorDoll(snapshot,mirrorLift.at(BEFORE).parts);
const roundTrip=mirrorDoll(mirroredSnapshot,snapshot.parts);
assert.deepEqual(roundTrip,snapshot);

// Fixed material groups, as in the recorded trace.
const groups=(()=>{
  const all=Array.from({length:base.mass.length},(_,i)=>i);
  const maxX=Math.max(...base.neck.map(id=>Math.abs(base.rest[3*id])));
  const side=sign=>base.neck.filter(id=>sign*base.rest[3*id]>=maxX*Math.cos(Math.PI/6)-1e-12);
  const right=side(1),left=side(-1),neck=new Set(base.neck),bodiceEnd=Math.max(...base.neck);
  assert.deepEqual([...right].sort((a,b)=>a-b),[186,187,188,208,209]);
  assert.deepEqual(right.map(id=>sigma[id]).sort((a,b)=>a-b),[...left].sort((a,b)=>a-b));
  return {collarSides:[...right,...left],collarRight:right,collarLeft:left,v186:[186],v188:[188],v198:[198],
    torsoPanel:all.filter(id=>id<=bodiceEnd&&!neck.has(id))};
})();
const mirroredGroups=Object.fromEntries(Object.entries(groups).map(([name,ids])=>[name,ids.map(id=>sigma[id])]));
function local(live,yaw) {
  const out=[];
  for(let id=0;id<live.mass.length;id++)
    out.push(api.yawPoint(Array.from(live.positions.subarray(3*id,3*id+3)),-yaw));
  return out;
}
function centroid(points,ids) {
  const sum=[0,0,0];
  for(const id of ids)for(let k=0;k<3;k++)sum[k]+=points[id][k];
  return sum.map(v=>v/ids.length);
}
const signedStart=[
  centroid(local(snapshot,lift.at(BEFORE).pose.yaw),groups.collarSides),
  centroid(local(mirroredSnapshot,mirrorLift.at(BEFORE).pose.yaw),mirroredGroups.collarSides)];
assert.ok(Math.abs(signedStart[0][0]+signedStart[1][0])<1e-12);

// Record the visited sequence of one real step in both traversals.
function traversal(kind) {
  const live=forkSettled(snapshot),input=lift.at(BEFORE+1),events=[];
  const E=live.edges.length,B=live.bends.length,F=live.faces.length,P=input.parts.length;
  const ids=new Map([...live.edges.map((e,i)=>[e,i]),...live.bends.map((e,i)=>[e,E+i])]);
  const faceId=new Map(live.faces.map((f,i)=>[f,i])),partId=new Map(input.parts.map((p,i)=>[p,i]));
  const step=orderedIntegration(pinned,
    (p,m,e,a)=>{events.push(ids.get(e));cloth.projectDistance(p,m,e,a);},
    (p,q,m,f)=>{assert.equal(f,live.faces);events.push(-1);cloth.projectSelfContacts(p,q,m,f);});
  withContact(live,()=>{
    const project=live.project;
    live.project=function(f,part){events.push(E+B+P*faceId.get(f)+partId.get(part));project.call(this,f,part);};
    step(live,input,targets1200,(kind==='natural'?natural:reversed)(live,input.parts));
  });
  const run=(start,count)=>{
    const list=Array.from({length:count},(_,i)=>start+i);
    return kind==='natural'?list:list.reverse();
  };
  const expected=[];
  for(let i=0;i<8;i++)expected.push(...run(0,E),...run(E,B),...(i>=5?[-1]:[]),...run(E+B,F*P));
  assert.equal(events.length,expected.length);
  assert.ok(events.every((v,i)=>v===expected[i]),`${kind} traversal is not the declared sequence`);
  return {live,events:events.length};
}
const visits={natural:traversal('natural'),reversed:traversal('reversed')};
const oneStepDifference=visits.natural.live.positions.reduce((m,v,i)=>
  Math.max(m,Math.abs(v-visits.reversed.live.positions[i])),0);
assert.ok(oneStepDifference>0);

emit('GUARDS',{startStateMarks:startMarks,
  traversal:{visitsPerStep:visits.natural.events,naturalSequence:true,reversedSequence:visits.reversed.events===visits.natural.events,
    firstStepMaximumDifference:num(oneStepDifference)},
  mirrorMesh:{...mirror.counts,maximumRestError:mirror.restError,maximumTargetError:targetError,
    partners:[186,187,188,196,197,198,208,209].map(id=>[id,sigma[id]])},
  mirrorBody:{ticks:AFTER-BEFORE+1,maximumError:bodyError},
  mirrorState:{roundTripExact:true,collarMeanX:signedStart.map(p=>num(p[0]))},
  sameBodyBeforeAndAfter:true,poses:{lift:poseRow(lift),hold:poseRow(hold),mirrorLift:poseRow(mirrorLift)}});

const phases=prepared.motionPhases.filter(p=>['raise','lower'].includes(p.name));
assert.deepEqual(phases.map(p=>[p.start,p.end]),[[BEFORE,HOLD],[HOLD,AFTER]]);
const element=pinned.view(prepared.plain).metrics.elementData(base);

// At a probe tick of the control: the injectable step in natural order is
// the frozen step, and the mirrored state steps to the mirrored result when
// the traversal is relabelled with it. Remaining differences between a
// mirrored and an original run are then traversal, sweep side and roundoff.
const relabelledAdvance=orderedIntegration(pinned,cloth.projectDistance,mirror.relabelledSelf);
const probes=[];
function probe(before,live,input,next) {
  const same=forkSettled(before);
  withContact(same,()=>orderedAdvance(same,input,next,natural(same,input.parts)));
  assert.deepEqual(same,live,'injectable natural step differs from the frozen step');
  const other=mirrorLift.at(live.tick),image=mirrorDoll(before,mirrorLift.at(before.tick).parts);
  withContact(image,()=>relabelledAdvance(image,other,next,mirror.relabelled(image,other.parts)));
  const expected=reflect(live.positions);
  probes.push([live.tick,image.positions.reduce((m,v,i)=>Math.max(m,Math.abs(v-expected[i])),0)]);
}

const results={};
function branch(name,{start,provider,traverse,mirrored=false,control=false}) {
  const live=forkSettled(start),view=pinned.view(provider),track=new Map(),full=new Map();
  const step=traverse==='natural'?advanceNatural:advanceReversed;
  const ids=mirrored?mirroredGroups:groups;
  let marks=0;
  function read() {
    const points=local(live,provider.at(live.tick).pose.yaw);
    track.set(live.tick,centroid(points,ids.collarSides));
    if([BEFORE,HOLD,AFTER].includes(live.tick))full.set(live.tick,points);
  }
  function advance(doll,input,next) {
    const before=control&&PROBES.includes(doll.tick+1)?forkSettled(doll):null;
    step(doll,input,next);
    if(control)marks+=checkMark(doll);
    if(before)probe(before,doll,input,next);
    read();
  }
  read();
  const reports=[];
  for(const phase of phases) {
    const {report}=runPhase(live,phase,{view,provider,advance,
      targetAt:tick=>targetsAt(provider.at(tick)),original,origin:null,element,
      measureBody:pinned.grade.measureBody,gradeAt:input=>prepared.grade.at(input),interpolate:true});
    reports.push(report);
    if(!report.complete)break;
  }
  const complete=reports.length===2&&reports.every(r=>r.complete)&&live.tick===AFTER;
  const audits=reports.map(r=>({phase:r.phase,complete:r.complete,geometryPass:r.geometryPass,fitPass:r.fitPass,
    settled:r.settled,failed:Object.keys(r.first).filter(k=>r.first[k]),
    playbackClean:!r.playback.firstCrossing&&!r.playback.firstFoldover,maxEdgeRatio:r.maxEdgeRatio,
    minArea:r.minArea.ratio,worstShoulder:r.worstShoulder.map(s=>[s.side,s.tick,s.margin])}));
  const geometry=complete&&audits.every(a=>a.geometryPass&&a.playbackClean);
  const result={name,traverse,mirrored,complete,geometry,audits};
  if(complete) {
    const offset=(group,from,to)=>{
      const a=full.get(from),b=full.get(to);
      return centroid(b.map((p,id)=>p.map((v,k)=>v-a[id][k])),ids[group]);
    };
    result.offsets=Object.fromEntries(REPORTED.map(g=>[g,offset(g,BEFORE,AFTER)]));
    result.holdEnd=Object.fromEntries(['collarSides',...POINTS].map(g=>[g,offset(g,BEFORE,HOLD)[0]]));
    result.last60=track.get(AFTER)[0]-track.get(AFTER-60)[0];
    const torso=t=>provider.at(t).parts.find(p=>p.name==='torso').c;
    result.torsoCollider=torso(AFTER).map((v,k)=>v-torso(BEFORE)[k]);
    assert.deepEqual(result.torsoCollider,[0,0,0]);
  }
  results[name]=result;
  emit('BRANCH',{name,traverse,mirrored,complete,geometry,audits,...(complete?{
    offsets2040minus1200:Object.fromEntries(Object.entries(result.offsets).map(([g,v])=>[g,vec(v)])),
    ...(mirrored?{reflectedBackX:Object.fromEntries(Object.entries(result.offsets).map(([g,v])=>[g,num(-v[0])]))}:{}),
    holdEnd1620x:Object.fromEntries(Object.entries(result.holdEnd).map(([g,v])=>[g,num(v)])),
    collarTrackX:[1260,1335,1350,1380,1440,1620,1740,1860,1980,2040].map(t=>[t,num(track.get(t)[0]-track.get(BEFORE)[0])]),
    last60:num(result.last60),torsoCollider:result.torsoCollider}:{})});
  if(control) {
    // Exact reproduction gate. Nothing else runs if this fails.
    assert.equal(complete&&geometry,true);
    assert.equal(marks,5);
    for(const [name,key] of [...REPORTED.slice(0,-1).map(g=>[g,g]),['torsoPanel','body']])
      assert.deepEqual(vec(result.offsets[name]),reference.offsets[key],`recorded ${key} offset`);
    assert.deepEqual(audits.map(a=>[a.maxEdgeRatio,a.minArea,a.worstShoulder[1][1],a.worstShoulder[1][2]]),
      [[1.2831783546609328,.8844779,1620,.0003104],[1.2773954996829024,.8853905,1644,.0002719]]);
    emit('CONTROL',{reproduced:true,completeStateMarks:marks,naturalStepEqualTicks:PROBES,
      equivarianceMaximum:probes,equivariancePass:probes.every(([,e])=>e<=EQUIVARIANCE)});
  }
}
branch('lift-natural',{start:snapshot,provider:lift,traverse:'natural',control:true});
branch('lift-reversed',{start:snapshot,provider:lift,traverse:'reversed'});
branch('hold-natural',{start:snapshot,provider:hold,traverse:'natural'});
branch('hold-reversed',{start:snapshot,provider:hold,traverse:'reversed'});
branch('mirror-lift-natural',{start:mirroredSnapshot,provider:mirrorLift,traverse:'natural',mirrored:true});
branch('mirror-lift-reversed',{start:mirroredSnapshot,provider:mirrorLift,traverse:'reversed',mirrored:true});

assert.equal(probes.length,PROBES.length);
const equivariant=probes.every(([,error])=>error<=EQUIVARIANCE);
const usable=name=>results[name].complete&&results[name].geometry&&Math.abs(results[name].last60)<=REST;
const x=(name,group='collarSides')=>results[name].offsets[group][0];
const holds=['hold-natural','hold-reversed'];
const noLiftStable=holds.every(name=>usable(name)&&['collarSides',...POINTS].every(g=>Math.abs(x(name,g))<=DETECTABLE));
let order={reading:'inconclusive',noLiftStable};
if(noLiftStable&&usable('lift-natural')&&usable('lift-reversed')) {
  const corrected=g=>['natural','reversed'].map(k=>x('lift-'+k,g)-x('hold-'+k,g));
  const [n,r]=corrected('collarSides'),ratio=r/n;
  order={noLiftStable,correctedNatural:num(n),correctedReversed:num(r),ratio:num(ratio),difference:num(r-n),
    points:Object.fromEntries(POINTS.map(g=>{const [a,b]=corrected(g);return [g,{natural:num(a),reversed:num(b),ratio:num(b/a)}];})),
    reading:ratio<=.5?'order material':Math.abs(r-n)<=DETECTABLE?'no detectable order effect':
      'detectable order effect, below the material bar'};
}
const mirrorReading=Object.fromEntries(['natural','reversed'].map(kind=>{
  const a='lift-'+kind,b='mirror-lift-'+kind;
  if(!equivariant||!noLiftStable||!usable(a)||!usable(b))return [kind,{reading:'inconclusive'}];
  const o=x(a),m=x(b),inverts=o*m<0&&Math.abs(o+m)<=DETECTABLE;
  return [kind,{original:num(o),mirroredRaw:num(m),sum:num(o+m),
    points:Object.fromEntries(POINTS.map(g=>[g,{original:num(x(a,g)),mirroredRaw:num(x(b,g)),sum:num(x(a,g)+x(b,g))}])),
    reading:inverts?'approximately inverts':'mirror material'}];
}));
const usableByBranch=Object.fromEntries(Object.keys(results).map(name=>[name,usable(name)]));
emit('RESULT',{order,mirror:mirrorReading,usable:usableByBranch,equivariant,
  noLiftX:Object.fromEntries(holds.filter(n=>results[n].complete).map(n=>[n,num(x(n))])),
  limits:['no mirrored no-lift branch','order changed only from tick 1200','one friction value, one grade'],
  garmentDisposition:'FIT FAIL / HOLD (unchanged)'});
if(!equivariant)process.exitCode=1;
