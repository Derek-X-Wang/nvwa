'use strict';

// The pinned S992 paired schedule, output checks and gates, evaluated after
// every solver step. substeps=2 halves the step and repeats every check.
const assert=require('node:assert/strict');
const {H,validate,norm,sub}=require('../90-s985-wall-lift/physics.js');
const {LIMIT}=require('../90-s985-wall-lift/check.cjs');
const {domeAdmission}=require('../91-s986-wall-signal/geometry.cjs');
const {bodyGeometry}=require('../91-s986-wall-signal/metrics.cjs');
const {stepAttached,measureAttached}=require('./attached-step.cjs');
const {geometryFor,buildScene}=require('./scene.cjs');

const STEPS={ramp:300,hold:180,release:300,settle:360,window:30};
const KNOTS=[[0,1],[120,1.8],[180,2.2],[240,2.6],[300,3]];
const PEAK=3, RISE=.25;
const smooth=t=>t*t*(3-2*t);
const log=(label,data)=>console.log(label,JSON.stringify(data));

function continuation(tick) {
  const {ramp,hold,release}=STEPS;
  if(tick>ramp+hold+release)return 1;
  if(tick>ramp+hold)tick=release-(tick-ramp-hold);
  else if(tick>ramp)return PEAK;
  for(let i=1;i<KNOTS.length;i++){
    const [a,lo]=KNOTS[i-1],[b,hi]=KNOTS[i];
    if(tick<=b)return lo+(hi-lo)*smooth((tick-a)/(b-a));
  }
  throw Error('Invalid continuation tick '+tick);
}

function run(config,mode) {
  const {scene,field,attachment}=buildScene(config,mode),contact=mode==='pair',n=config.substeps;
  const holdEnd=(STEPS.ramp+STEPS.hold)*n,total=holdEnd+(STEPS.release+STEPS.settle)*n,windowStart=holdEnd-STEPS.window*n;
  const geometry=geometryFor(config.cells);
  const initial=measureAttached(scene);
  validate(initial,true);
  assert.ok(Math.abs(initial.minimum-.03)<1e-10);
  const admission=scene.bodies.map((b,i)=>domeAdmission(b,i===0?geometry.lower:geometry.upper,config.cells));
  log('SCENE',{config,mode,h:scene.h,field,attachment,admission:admission.map(a=>({nodes:a.nodes,tetrahedra:a.tetrahedra,faces:a.faces,
    backingArea:a.backingArea,curvedArea:a.curvedArea,restVolume:a.restVolume,analyticVolume:a.analyticVolume}))});
  const coverage={states:0,minGap:Infinity,cross:0,self:0,minJ:Infinity,volume:[0,0],wall:Infinity,anchor:0,backingError:0,
    maxUpperOffResidual:0,contactStates:0,peakMassLiftFraction:0};
  const hold={drift:[0,0],maxSpeed:[0,0],minLift:Infinity,minMassLiftFraction:Infinity,minVolumeRatio:Infinity,maxVolumeRatio:-Infinity,upperContactLoad:0};
  let holdStart=null,held=null,snapshot=null,failed=null,last=initial;
  function save(r,index) {
    validate(r,contact);
    assert.equal(r.bodies[0].growth,continuation(index/n));
    assert.equal(r.bodies[1].growth,1);
    const actual=scene.bodies.map(bodyGeometry);
    actual.forEach((v,i)=>assert.ok(Math.abs(v.volumeRatio/r.bodies[i].growth-1-r.bodies[i].volumeError)<1e-10));
    coverage.states++;
    coverage.minGap=Math.min(coverage.minGap,r.minimum);
    coverage.cross=Math.max(coverage.cross,r.crossBody);coverage.self=Math.max(coverage.self,r.self);
    coverage.minJ=Math.min(coverage.minJ,...r.bodies.map(b=>b.minJ));
    coverage.volume=coverage.volume.map((v,i)=>Math.max(v,Math.abs(r.bodies[i].volumeError)));
    coverage.wall=Math.min(coverage.wall,...r.bodies.map(b=>b.wallGap));
    coverage.anchor=Math.max(coverage.anchor,...r.bodies.map(b=>b.anchorError));
    coverage.backingError=Math.max(coverage.backingError,...r.bodies.map(b=>b.backingError));
    coverage.maxUpperOffResidual=Math.max(coverage.maxUpperOffResidual,r.bodies[1].residual);
    coverage.peakMassLiftFraction=Math.max(coverage.peakMassLiftFraction,actual[1].massLiftFraction);
    if(r.contacts>0)coverage.contactStates++;
    const loads=scene.lastLoads.map(l=>l.contact.reduce((s,f)=>s+f[0],0));
    assert.ok(scene.lastLoads.every((l,j)=>l.contact.every(f=>scene.bodies[j].side*f[0]>=-1e-12)&&l.wall.every(f=>f[2]>=0)));
    assert.ok(Math.abs(loads[0]+loads[1])<1e-8*Math.max(1,Math.abs(loads[1])));
    if(!contact)assert.equal(loads[1],0);
    if(index===windowStart)holdStart=scene.bodies.map(b=>b.x.map(p=>[...p]));
    if(index>windowStart&&index<=holdEnd){
      scene.bodies.forEach((b,j)=>{
        for(let i=0;i<b.x.length;i++)hold.drift[j]=Math.max(hold.drift[j],norm(sub(b.x[i],holdStart[j][i])));
        hold.maxSpeed[j]=Math.max(hold.maxSpeed[j],r.bodies[j].speed);
      });
      hold.minLift=Math.min(hold.minLift,r.bodies[1].lift);
      hold.minMassLiftFraction=Math.min(hold.minMassLiftFraction,actual[1].massLiftFraction);
      hold.minVolumeRatio=Math.min(hold.minVolumeRatio,actual[0].volumeRatio);
      hold.maxVolumeRatio=Math.max(hold.maxVolumeRatio,actual[0].volumeRatio);
    }
    if(index===holdEnd){
      hold.upperContactLoad=loads[1];
      held={contacts:r.contacts,nearSpan:r.nearSpan,volumeErrors:r.bodies.map(b=>b.volumeError),minJ:r.bodies.map(b=>b.minJ)};
      // selfPairs is large and unused by the shape measures.
      snapshot={bodies:scene.bodies.map(b=>({...b,selfPairs:null,x:b.x.map(p=>[...p])}))};
      log('HELD',{name:config.name,mode,hold,...held});
    }
  }
  // Evidence-only runs stop at one tick of the same ramp and keep that state.
  const stop=config.stopAt?config.stopAt[mode]*n:total;
  let index=0;
  try {
    save(initial,0);
    for(index=1;index<=stop;index++){last=stepAttached(scene,continuation(index/n));save(last,index);}
  } catch(error){failed={index,tick:index/n,seconds:index/n*H,target:continuation(index/n),reason:String(error).slice(0,900)};}
  if(config.stopAt){
    const state=failed?null:{bodies:scene.bodies.map(b=>({...b,selfPairs:null,x:b.x.map(p=>[...p])}))};
    const report={name:config.name,mode,partial:true,tick:config.stopAt[mode],target:continuation(config.stopAt[mode]),failed,coverage,
      volumeErrors:last.bodies.map(b=>b.volumeError),speed:last.bodies.map(b=>b.speed)};
    log('PARTIAL',report);
    return {report,snapshot:state};
  }
  const done=!!held;
  const gates={complete:!failed&&coverage.states===total+1,
    settled:done&&Math.max(...hold.drift)<=LIMIT.drift&&Math.max(...hold.maxSpeed)<=LIMIT.speed,
    recovery:!failed&&last.bodies.every(b=>b.residual<LIMIT.residual&&b.speed<=LIMIT.speed),
    lift:done&&(contact?hold.minLift>=LIMIT.lift&&held.contacts>0&&hold.upperContactLoad>0:coverage.maxUpperOffResidual<=LIMIT.offLift),
    separated:!failed&&last.minimum>.02&&last.contacts===0&&last.bodies[0].growth===1,
    actualGrowth:done&&hold.minVolumeRatio>PEAK*(1-LIMIT.volume)&&hold.maxVolumeRatio<PEAK*(1+LIMIT.volume),
    centroidRise:done&&(contact?hold.minMassLiftFraction>=RISE:coverage.maxUpperOffResidual<=LIMIT.offLift),
    backing:coverage.backingError===0};
  const report={name:config.name,mode,gates,pass:Object.values(gates).every(Boolean),
    firstUnmet:failed?'complete':Object.keys(gates).find(g=>!gates[g])||null,failed,coverage,checkedMinJ:scene.checkedMinJ,hold,held,
    final:last.bodies.map(b=>({residual:b.residual,speed:b.speed})),finalGap:last.minimum,solverMs:scene.solverMs,metricsMs:scene.metricsMs};
  log('TRAJECTORY',report);
  return {report,snapshot};
}

module.exports={run,PEAK};
