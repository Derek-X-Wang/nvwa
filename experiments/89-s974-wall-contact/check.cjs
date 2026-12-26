'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, 'physics.js'), 'utf8');
new Function('assert', 'performance', 'process', source + String.raw`
const LEVELS = [1.6, 2.2, 2.4, 2.6, 2.8, 3];
const HOLD = 3, WINDOW = .5;
const THRESHOLDS = {drift:.001, speed:.003, force:.05, torque:.05, nodal:.10};
const log = (label, value) => console.log(label, JSON.stringify(value));
const close = (a,b,e=1e-9) => assert.ok(Math.abs(a-b)<=e, a+' != '+b);
const initial = createScene();
const free = measure(initial);
assert.ok(free.minimum>.02 && !free.crossBody && !free.self);
for (const b of initial.bodies) {
  assert.equal(b.x.length,343); assert.equal(b.tets.length,1296);
  assert.equal(b.surface.length,432); assert.equal(b.anchors.length,25);
  assert.equal(b.inv.filter(i=>i===0).length,25);
  assert.ok(b.anchors.every(i=>b.rest[i][2]===0));
  close(b.mass.reduce((s,m)=>s+m,0),b.volume);
}
const overlapping=createScene('off');
overlapping.bodies[1].x=overlapping.bodies[1].x.map(p=>add(p,[-.12,0,0]));
const overlapReport=measure(overlapping);
assert.ok(overlapReport.minimum<0&&overlapReport.crossBody>0);
assert.throws(()=>validate(overlapReport,true));
const inverted=makeBody(-1),[a,b]=inverted.tets[0].ids;
[inverted.x[a],inverted.x[b]]=[inverted.x[b],inverted.x[a]];
assert.ok(tetReport(inverted).inverted>0);
log('CONTROLS',{mesh:initial.bodies.map(b=>({nodes:b.x.length,tets:b.tets.length,triangles:b.surface.length,anchors:b.anchors.length})),
  initialGap:free.minimum,overlapGap:overlapReport.minimum,overlapCross:overlapReport.crossBody,inversion:tetReport(inverted).inverted,thresholds:THRESHOLDS});
function emptyCoverage(){return {steps:0,minGap:Infinity,maxCross:0,maxSelf:0,minJ:Infinity,maxVolume:0,maxAnchor:0,minWall:Infinity,minContactForce:0,maxActionReactionError:0};}
function inspect(scene, report, coverage){
  const loads=scene.lastLoads;
  const l=loads[0].contact.reduce((s,f)=>s+f[0],0),r=loads[1].contact.reduce((s,f)=>s+f[0],0);
  const minContact=Math.min(...loads.flatMap((load,j)=>load.contact.map(f=>scene.bodies[j].side*f[0])));
  assert.ok(minContact>=-1e-12);
  assert.ok(loads.every(load=>load.wall.every(f=>f[2]>=0)));
  assert.ok(Math.abs(l+r)<1e-8*Math.max(1,Math.abs(l),Math.abs(r)));
  if(scene.mode==='off')assert.equal(r,0);
  coverage.steps++;
  coverage.minGap=Math.min(coverage.minGap,report.minimum);
  coverage.maxCross=Math.max(coverage.maxCross,report.crossBody);
  coverage.maxSelf=Math.max(coverage.maxSelf,report.self);
  coverage.minJ=Math.min(coverage.minJ,...report.bodies.map(b=>b.minJ));
  coverage.maxVolume=Math.max(coverage.maxVolume,...report.bodies.map(b=>Math.abs(b.volumeError)));
  coverage.maxAnchor=Math.max(coverage.maxAnchor,...report.bodies.map(b=>b.anchorError));
  coverage.minWall=Math.min(coverage.minWall,...report.bodies.map(b=>b.wallGap));
  coverage.minContactForce=Math.min(coverage.minContactForce,minContact);
  coverage.maxActionReactionError=Math.max(coverage.maxActionReactionError,Math.abs(l+r));
}
function advance(scene,target,coverage){
  const n=Math.ceil(Math.abs(scene.growth-target)/(RATE*scene.h))+2;
  for(let i=0;scene.growth!==target&&i<n;i++)inspect(scene,step(scene,target),coverage);
  assert.equal(scene.growth,target);
}
function summarize(scene,report,loads,drift,extra={}){
  const support=reactions(scene,loads);
  const settled=drift<=THRESHOLDS.drift&&support.every(b=>b.maxSpeed<=THRESHOLDS.speed);
  const balanced=support.every(b=>b.forceRatio<=THRESHOLDS.force&&b.torqueRatio<=THRESHOLDS.torque&&b.nodalRatio<=THRESHOLDS.nodal);
  const upper=report.bodies[1];
  const forces=support.map(b=>({contact:b.contact.force,anchor:b.anchor.force,wall:b.wall.force,net:b.external.force}));
  return {growth:scene.growth,mode:scene.mode,h:scene.h,settled,balanced,supported:settled&&balanced,
    drift,fullCompression:-upper.extent[0],poleCompression:upper.poleCompression,lift:upper.lift,
    lowerPoleLift:upper.contactLift,upperPoleLift:upper.topLift,extent:upper.extent,
    lowerExtent:report.bodies[0].extent,lowerTopLift:report.bodies[0].topLift,
    gap:report.minimum,cross:report.crossBody,self:report.self,minJ:Math.min(...report.bodies.map(b=>b.minJ)),
    volumeErrors:report.bodies.map(b=>b.volumeError),forces,support,
    combinedExternalForce:add(...support.map(b=>b.external.force)),combinedExternalTorque:add(...support.map(b=>b.external.torque)),...extra};
}
function held(scene,target,coverage){
  const n=Math.round(HOLD/scene.h),window=Math.round(WINDOW/scene.h);
  const loads=newLoads(scene.bodies);
  let report,begin,drift=0,minForce=Infinity,maxForce=-Infinity;
  for(let i=0;i<n;i++){
    if(i===n-window)begin=snapshot(scene);
    report=step(scene,target);inspect(scene,report,coverage);
    if(i>=n-window){
      const f=scene.lastLoads[1].contact.reduce((s,f)=>s+f[0],0);
      minForce=Math.min(minForce,f);maxForce=Math.max(maxForce,f);
      for(let j=0;j<scene.bodies.length;j++)for(let k=0;k<scene.bodies[j].x.length;k++){
        drift=Math.max(drift,norm(sub(scene.bodies[j].x[k],begin.bodies[j].x[k])));
        for(const kind of ['contact','wall'])loads[j][kind][k]=add(loads[j][kind][k],mul(scene.lastLoads[j][kind][k],1/window));
      }
    }
  }
  return summarize(scene,report,loads,drift,{windowSeconds:WINDOW,contactForceRange:[minForce,maxForce]});
}
function runDynamic(mode,h,levels,primary=false){
  const scene=createScene(mode,h),coverage=emptyCoverage(),rows=[],attempted=[];
  let lastValid=snapshot(scene),lastSupported=lastValid,failure=null;
  log('DYNAMIC_START',{mode,h,levels,holdSeconds:HOLD,sweeps:SWEEPS});
  for(const target of levels){
    attempted.push(target);
    try{
      advance(scene,target,coverage);
      const row=held(scene,target,coverage); rows.push(row);lastValid=snapshot(scene);
      if(row.supported)lastSupported=lastValid;
      log('HELD',row);
      // Two common checkpoints are always observed if geometric checks pass.
      // No further deep increment after an unsupported deep held state.
      if(primary&&target>=2.4&&!row.supported){failure={target,growth:scene.growth,reason:'Held-state equilibrium criterion failed'};break;}
    }catch(error){failure={target,growth:scene.growth,reason:String(error)};break;}
  }
  if(failure)log('FORWARD_FAILURE',{mode,h,...failure,lastValid:lastValid.growth,lastSupported:lastSupported.growth});
  // Reverse from the last fully checked held geometry. Preserve a failed
  // trajectory as a failure, with its last accepted step reported above.
  restore(scene,lastValid);
  const reverse=[];let reverseFailure=null;
  const reverseTargets=[...new Set([2.2,1.6,1])].filter(t=>t<scene.growth);
  for(const target of reverseTargets){
    try{
      advance(scene,target,coverage);
      const row=held(scene,target,coverage);reverse.push(row);log('REVERSE_HELD',row);
    }catch(error){reverseFailure={target,growth:scene.growth,reason:String(error)};log('REVERSE_FAILURE',{mode,h,...reverseFailure});break;}
  }
  const released=reverse.at(-1);
  const noTension=coverage.minContactForce>=0&&released?.growth===1&&released.gap>.02&&released.contactForceRange.every(f=>Math.abs(f)<1e-9);
  log('DYNAMIC_END',{mode,h,attempted,lastValid:lastValid.growth,lastSupported:lastSupported.growth,failure,reverseFailure,noTension,coverage,checkedMinJ:scene.checkedMinJ});
  return {scene,rows,attempted,lastValid,lastSupported,failure,reverseFailure,noTension};
}
const on=runDynamic('pair',H,LEVELS,true);
const off=runDynamic('off',H,on.attempted);
const fine=runDynamic('pair',H/2,on.attempted);
function compare(a,b,label){
  for(const row of a.rows){
    const other=b.rows.find(r=>r.growth===row.growth);if(!other)continue;
    log('COMPARISON',{label,growth:row.growth,aSupported:row.supported,bSupported:other.supported,
      aCompression:row.fullCompression,bCompression:other.fullCompression,compressionDelta:other.fullCompression-row.fullCompression,
      aLift:row.lift,bLift:other.lift,liftDelta:other.lift-row.lift,
      aContactPole:row.lowerPoleLift,bContactPole:other.lowerPoleLift,aTopPole:row.upperPoleLift,bTopPole:other.upperPoleLift,
      aContactForce:row.forces[1].contact[0],bContactForce:other.forces[1].contact[0],aGap:row.gap,bGap:other.gap});
  }
}
compare(on,off,'contact-on vs contact-off');compare(on,fine,'1/60 vs 1/120 same mesh');
let fallback={attempted:false};
if(on.failure&&on.failure.target>=2.2){
  const scene=createScene('pair'),coverage=emptyCoverage();
  // Use the last valid held geometry as a seed; it is not accepted until its
  // equilibrium has independently passed. Never change mounts or material.
  restore(scene,on.lastValid);
  const baseline=on.lastSupported.growth;
  let supported=on.lastSupported,alpha=1e-4,reason=null;
  const seed=scene.growth,targets=[seed,seed+.05,seed+.10,seed+.15].filter(t=>t<=on.failure.target+1e-10);
  log('STATIC_START',{seed,baseline,targets,maxIterationsPerIncrement:180,maxLineSearch:20});
  for(const target of targets){
    let row=null,iterations=0;
    try{
      for(;iterations<180;iterations++){
        const trial=staticIteration(scene,target,alpha);
        alpha=Math.min(1e-3,trial.alpha*1.4);inspect(scene,trial.report,coverage);
        if(iterations%20===19||iterations===179){
          row=summarize(scene,trial.report,scene.lastLoads,trial.move,{algorithm:'projected-energy-descent',iterations:iterations+1,alpha:trial.alpha,energy:trial.energy,
            projectedSpeed:trial.move/trial.alpha});
          // Unlike physical time integration, a small move alone gives no
          // static convergence indication; also require small mass-rate.
          row.supported=row.balanced&&row.projectedSpeed<=THRESHOLDS.speed;
          row.settled=row.projectedSpeed<=THRESHOLDS.speed;
          if(row.supported)break;
        }
      }
      log('STATIC_HELD',row);
      if(!row?.supported){reason='Static equilibrium budget exhausted';break;}
      supported=snapshot(scene);
    }catch(error){reason=String(error);break;}
  }
  restore(scene,supported);
  fallback={attempted:true,seed,lastSupported:supported.growth,reason,coverage};
  log('STATIC_END',fallback);
}
const result={primaryLastSupported:on.lastSupported.growth,primaryLastValid:on.lastValid.growth,
  primaryFailure:on.failure,offFailure:off.failure,fineFailure:fine.failure,
  reverseNoTension:{on:on.noTension,off:off.noTension,fine:fine.noTension},fallback,
  target30Proven:on.rows.some(r=>r.supported&&r.fullCompression>=.30&&fine.rows.some(s=>s.growth===r.growth&&s.supported&&s.fullCompression>=.30))};
result.status=result.target30Proven&&on.noTension&&fine.noTension&&!on.failure&&!fine.failure&&!off.failure?'SUPPORTED':'INCOMPLETE';
log('RESULT',result);
if(result.status==='INCOMPLETE')process.exitCode=1;
`)(assert, performance, process);
