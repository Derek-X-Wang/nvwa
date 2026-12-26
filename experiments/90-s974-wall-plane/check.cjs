'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const retained=fs.readFileSync(path.join(__dirname,'../89-s974-wall-contact/physics.js'),'utf8');
const plane=fs.readFileSync(path.join(__dirname,'plane.js'),'utf8');
new Function('assert','performance','process',retained+'\n'+plane+String.raw`
const HOLD=3,WINDOW=.5;
const LIMITS={drift:.001,speed:.003,force:.05,torque:.05,nodal:.10};
const log=(label,value)=>console.log(label,JSON.stringify(value));
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
// Analytic geometry/constraint calibration, independent of bulk continuum
// assumptions. A two-unit-mass free point at z=.9 hits a plate at z=.7.
const p={x:[[.3,.4,.9]],inv:[.5]},pLoads=planeLoads(p);
const scale=H*H,expected=-(.9-.7)/(.5*scale);
projectPlane(p,.7,pLoads,scale);
assert.deepEqual(p.x[0],[.3,.4,.7]);close(pLoads.contact[0][2],expected);
assert.equal(pLoads.contact[0][0],0);assert.equal(pLoads.contact[0][1],0);
const pointTorque=loadSum(p.x,pLoads.contact).torque;
const expectedTorque=[.4*expected,-.3*expected,0];
pointTorque.forEach((value,k)=>close(value,expectedTorque[k]));
const releaseLoads=planeLoads(p);projectPlane(p,.8,releaseLoads,scale);
assert.deepEqual(releaseLoads.contact[0],zero());assert.deepEqual(p.x[0],[.3,.4,.7]);
const wallPoint={x:[[.3,.4,-.2]],inv:[.5]},wallLoads=planeLoads(wallPoint);
projectWall(wallPoint,wallLoads,scale);close(wallLoads.wall[0][2],.2/(.5*scale));
assert.deepEqual(wallPoint.x[0],[.3,.4,0]);
const initial=createPlaneScene(H),initialGeometry=planeGeometry(initial),rest=elasticState(initial.body);
assert.equal(initial.body.x.length,343);assert.equal(initial.body.tets.length,1296);
assert.equal(initial.body.surface.length,432);assert.equal(initial.body.anchors.length,25);
assert.ok(initial.body.anchors.every(i=>initial.body.rest[i][2]===0&&initial.body.inv[i]===0));
assert.equal(initial.body.inv.filter(i=>i===0).length,25);
assert.ok(initialGeometry.gap>0&&!initialGeometry.self);close(rest.energy,0);
assert.ok(rest.force.every(f=>norm(f)<1e-8));
log('GEOMETRY_CONTROL',{expectedNormal:[0,0,-1],expectedPointForce:expected,actualPointForce:pLoads.contact[0],expectedTorque,pointTorque,expectedWallForce:.2/(.5*scale),actualWallForce:wallLoads.wall[0],
  releasedPointForce:releaseLoads.contact[0],restHeight:initial.height,baselineGap:initialGeometry.gap,restEnergy:rest.energy,limits:LIMITS,mesh:{nodes:343,tets:1296,triangles:432,anchors:25}});
function coverage(){return {steps:0,minGap:Infinity,minWall:Infinity,maxSelf:0,minOutputJ:Infinity,maxAnchor:0,maxVolumeError:0,maxLedgerRatio:0,maxStepMs:0,minCompressionLoad:0};}
function inspect(scene,row,c){
  const g=row.geometry,b=g.bodies[0];c.steps++;
  c.minGap=Math.min(c.minGap,g.gap);c.minWall=Math.min(c.minWall,g.wallGap);c.maxSelf=Math.max(c.maxSelf,g.self);
  c.minOutputJ=Math.min(c.minOutputJ,b.minJ);c.maxAnchor=Math.max(c.maxAnchor,b.anchorError);
  c.maxVolumeError=Math.max(c.maxVolumeError,Math.abs(b.volumeError));
  c.maxLedgerRatio=Math.max(c.maxLedgerRatio,row.ledgerRatio);c.maxStepMs=Math.max(c.maxStepMs,row.ms);
  c.minCompressionLoad=Math.min(c.minCompressionLoad,...row.loads.contact.map(f=>-f[2]));
}
function advance(scene,target,c){
  const n=Math.ceil(Math.abs(target-scene.position)/(PLANE_RATE*scene.height*scene.h))+2;
  for(let i=0;scene.position!==target&&i<n;i++)inspect(scene,planeStep(scene,target),c);
  assert.equal(scene.position,target);
}
function hold(scene,target,label,displacement,c){
  const n=Math.round(HOLD/scene.h),window=Math.round(WINDOW/scene.h),loads=planeLoads(scene.body);
  let begin,drift=0,minLoad=Infinity,maxLoad=-Infinity,row;
  for(let i=0;i<n;i++){
    if(i===n-window)begin=scene.body.x.map(p=>[...p]);
    row=planeStep(scene,target);inspect(scene,row,c);
    if(i>=n-window){
      const load=-row.loads.contact.reduce((sum,f)=>sum+f[2],0);
      minLoad=Math.min(minLoad,load);maxLoad=Math.max(maxLoad,load);
      for(let j=0;j<scene.body.x.length;j++){
        drift=Math.max(drift,norm(sub(scene.body.x[j],begin[j])));
        for(const kind of ['contact','wall','elastic','anchor'])loads[kind][j]=add(loads[kind][j],mul(row.loads[kind][j],1/window));
      }
    }
  }
  const g=row.geometry,support=supportReport(scene,loads),loaded=displacement>0;
  const settled=drift<=LIMITS.drift&&support.maxSpeed<=LIMITS.speed;
  const balanced=support.forceRatio<=LIMITS.force&&support.torqueRatio<=LIMITS.torque&&support.nodalRatio<=LIMITS.nodal;
  // At an imposed compression the mounted specimen must span the prescribed
  // gap, transmit a compressive normal force, and remain in the two halfspaces.
  const normalOK=loaded?Math.abs(g.gap)<=1e-8&&support.contact.force[2]<0&&Math.abs(g.height-target)<=1e-8:
    g.gap>0&&minLoad===0&&maxLoad===0;
  const summary={label,h:scene.h,imposedDisplacement:displacement,plane:scene.position,height:g.height,restHeight:scene.height,
    measuredCompression:1-g.height/scene.height,heightError:g.height-target,gap:g.gap,wallGap:g.wallGap,
    cross:g.crossBody,self:g.self,minJ:g.bodies[0].minJ,volumeError:g.bodies[0].volumeError,
    anchorError:g.bodies[0].anchorError,maxRestDisplacement:g.maxRestDisplacement,drift,loadRange:[minLoad,maxLoad],
    settled,balanced,normalOK,supported:settled&&balanced&&normalOK,support};
  log('PLANE_HELD',summary);return summary;
}
function run(h){
  const scene=createPlaneScene(h),c=coverage(),rows=[];
  const start=scene.position;
  let failure=null,lastHeld=null,lastSupported=null,firstUnsupported=null;
  log('PLANE_START',{h,sweeps:SWEEPS,rateFractionOfHeightPerSecond:PLANE_RATE,holdSeconds:HOLD,windowSeconds:WINDOW,
    displacements:[-CLEARANCE,LOW,DEEP]});
  for(const [label,d] of [['zero',-CLEARANCE],['low',LOW],['deep',DEEP]]){
    const target=scene.height*(1-d);
    try{
      advance(scene,target,c);
      const held=hold(scene,target,label,d,c);rows.push(held);lastHeld=held;
      if(held.supported)lastSupported=held;
      else if(!firstUnsupported){firstUnsupported={label,settled:held.settled,balanced:held.balanced,normalOK:held.normalOK};log('FIRST_UNSUPPORTED',{h,...firstUnsupported});}
      // Geometry failure stops loading. A failed held force/motion criterion
      // remains failed, while the other predeclared displacement is diagnostic.
      if(label==='zero'&&!held.supported)break;
    }catch(error){failure={label,requestedDisplacement:d,acceptedDisplacement:1-scene.position/scene.height,reason:String(error)};log('PLANE_FAILURE',{h,...failure});break;}
  }
  let reverse=null,reverseFailure=null;
  // Reverse from the last accepted step, without dropping or repositioning
  // the deforming body. The same plane is withdrawn to its initial clearance.
  try{advance(scene,start,c);reverse=hold(scene,start,'reverse',-CLEARANCE,c);}
  catch(error){reverseFailure={acceptedDisplacement:1-scene.position/scene.height,reason:String(error)};log('REVERSE_FAILURE',{h,...reverseFailure});}
  const noAdhesion=!!reverse&&reverse.normalOK&&reverse.maxRestDisplacement<=LIMITS.drift&&reverse.supported&&c.minCompressionLoad>=0;
  const complete=!failure&&!firstUnsupported&&!reverseFailure&&noAdhesion&&rows.length===3;
  log('PLANE_END',{h,firstUnsupported,failure,reverseFailure,lastHeld:lastHeld?.label,lastSupported:lastSupported?.label,
    noAdhesion,complete,coverage:c,minPredictionSweepJ:scene.minJ});
  return {h,rows,firstUnsupported,failure,reverseFailure,noAdhesion,complete};
}
const coarse=run(H),fine=run(H/2);
for(const row of coarse.rows){
  const other=fine.rows.find(r=>r.label===row.label);if(!other)continue;
  log('STEP_COMPARISON',{label:row.label,coarseSupported:row.supported,fineSupported:other.supported,
    coarseHeight:row.height,fineHeight:other.height,coarseCompression:row.measuredCompression,fineCompression:other.measuredCompression,
    coarseLoad:-row.support.contact.force[2],fineLoad:-other.support.contact.force[2],
    loadDelta:row.support.contact.force[2]-other.support.contact.force[2],
    coarseForceRatio:row.support.forceRatio,fineForceRatio:other.support.forceRatio,
    coarseTorqueRatio:row.support.torqueRatio,fineTorqueRatio:other.support.torqueRatio,
    coarseNodalRatio:row.support.nodalRatio,fineNodalRatio:other.support.nodalRatio,
    coarseDrift:row.drift,fineDrift:other.drift});
}
const supported=coarse.complete&&fine.complete;
log('PLANE_RESULT',{status:supported?'SUPPORTED':'INCOMPLETE',coarse:{firstUnsupported:coarse.firstUnsupported,failure:coarse.failure,reverseFailure:coarse.reverseFailure,noAdhesion:coarse.noAdhesion},
  fine:{firstUnsupported:fine.firstUnsupported,failure:fine.failure,reverseFailure:fine.reverseFailure,noAdhesion:fine.noAdhesion}});
if(!supported)process.exitCode=1;
`)(assert,performance,process);
