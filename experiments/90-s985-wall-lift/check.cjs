'use strict';
const assert = require('node:assert/strict');
const {H,SWEEPS,N,MIN_J,GUARD,makeBody,createScene,step,measure,validate,tetReport,strictCross,crossingReport,envelopes,norm,sub,mul,add} = require('./physics.js');
const STEPS = {ramp:120,hold:180,release:120,settle:180,window:30};
const LIMIT = {drift:.001,speed:.003,residual:.005,volume:.05,lift:.005,offLift:1e-6};
const LEVELS = [1.8,1.6,1.35];
const log=(label,data)=>console.log(label,JSON.stringify(data));
const close=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<=e, `${a} != ${b}`);
const smooth=t=>t*t*(3-2*t);
const TOTAL=STEPS.ramp+STEPS.hold+STEPS.release+STEPS.settle;
const HOLD_END=STEPS.ramp+STEPS.hold;
function growthAt(tick,peak){
  if(tick<=STEPS.ramp)return 1+(peak-1)*smooth(tick/STEPS.ramp);
  if(tick<=HOLD_END)return peak;
  if(tick<=HOLD_END+STEPS.release)return 1+(peak-1)*(1-smooth((tick-HOLD_END)/STEPS.release));
  return 1;
}
function controls(){
  const scene=createScene(), initial=measure(scene);
  validate(initial,true);
  assert.ok(initial.minimum>.02);
  for (const b of scene.bodies){
    assert.equal(b.x.length,343);assert.equal(b.tets.length,1296);assert.equal(b.surface.length,432);
    assert.equal(b.anchors.length,25);assert.equal(b.inv.filter(i=>i===0).length,25);
    assert.ok(b.anchors.every(i=>b.rest[i][2]===0));
    assert.equal(new Set(b.surface.map(ids=>[...ids].sort((a,b)=>a-b).join(','))).size,b.surface.length);
    close(b.mass.reduce((s,m)=>s+m,0),b.volume);
    assert.ok(b.tets.every(t=>t.volume>0));
  }
  const inverted=makeBody(-1),[a,b]=inverted.tets[0].ids;
  [inverted.x[a],inverted.x[b]]=[inverted.x[b],inverted.x[a]];
  assert.ok(tetReport(inverted).inverted>0);
  const grown=makeBody(-1);grown.growth=1.1**3;grown.x=grown.rest.map(p=>mul(p,1.1));
  close(tetReport(grown).volumeError,0);
  const wall=createScene();wall.bodies[0].x[wall.bodies[0].anchors[0]][2]=-.01;
  assert.throws(()=>validate(measure(wall),true),/Invalid output geometry/);
  const overlapping=createScene('off');
  overlapping.bodies[1].x=overlapping.bodies[1].x.map(p=>add(p,[-.12,0,0]));
  const overlap=measure(overlapping);
  assert.ok(overlap.minimum<0&&overlap.crossBody>0);
  assert.throws(()=>validate(overlap,true),/Invalid output geometry/);
  const triangle=[[0,0,0],[0,2,0],[0,0,2]], line=[[-1,.5,.5],[1,.5,.5],[1,.5,1.5]];
  assert.ok(strictCross(line[0],line[1],triangle));
  assert.equal(strictCross([0,.5,.5],[1,.5,.5],triangle),false);
  assert.equal(strictCross([0,.5,.5],[0,.5,1.5],triangle),false);
  const self=crossingReport([{surface:[[0,1,2],[3,4,5]],x:[...triangle,...line]},{surface:[],x:[]}]);
  assert.equal(self.self,1);
  log('CONTROLS',{initialGap:initial.minimum,overlapGap:overlap.minimum,overlapCross:overlap.crossBody,inverted:tetReport(inverted).inverted,thresholds:LIMIT,steps:STEPS,h:H,sweeps:SWEEPS,N});
}
function run(peak,mode,capture=false){
  const scene=createScene(mode), contact=mode==='pair';
  const rows=[], frames=[], mesh=scene.bodies.map(b=>{
    const ids=[...new Set(b.surface.flat())].sort((a,b)=>a-b), index=new Map(ids.map((id,k)=>[id,k]));
    return {ids,triangles:b.surface.flatMap(face=>face.map(id=>index.get(id)))};
  });
  const coverage={states:0,minGap:Infinity,cross:0,self:0,minJ:Infinity,volume:[0,0],wall:Infinity,anchor:0,peakLift:0,maxUpperOffResidual:0,contactStates:0};
  let drift=0,holdSpeed=0,holdStart,holdEnd,holdMinLift=Infinity,held=null,failed=null;
  const save=(r,tick)=>{
    validate(r,contact);
    assert.equal(r.bodies[0].growth,growthAt(tick,peak));assert.equal(r.bodies[1].growth,1);
    coverage.states++;
    coverage.minGap=Math.min(coverage.minGap,r.minimum);coverage.cross=Math.max(coverage.cross,r.crossBody);coverage.self=Math.max(coverage.self,r.self);
    coverage.minJ=Math.min(coverage.minJ,...r.bodies.map(b=>b.minJ));
    coverage.volume=coverage.volume.map((v,i)=>Math.max(v,Math.abs(r.bodies[i].volumeError)));
    coverage.wall=Math.min(coverage.wall,...r.bodies.map(b=>b.wallGap));coverage.anchor=Math.max(coverage.anchor,...r.bodies.map(b=>b.anchorError));
    coverage.peakLift=Math.max(coverage.peakLift,r.bodies[1].lift);
    coverage.maxUpperOffResidual=Math.max(coverage.maxUpperOffResidual,r.bodies[1].residual);
    if(r.contacts>0)coverage.contactStates++;
    const contactLoads=scene.lastLoads.map(l=>l.contact.reduce((s,f)=>s+f[0],0));
    assert.ok(scene.lastLoads.every((l,j)=>l.contact.every(f=>scene.bodies[j].side*f[0]>=-1e-12)&&l.wall.every(f=>f[2]>=0)));
    assert.ok(Math.abs(contactLoads[0]+contactLoads[1])<1e-8*Math.max(1,Math.abs(contactLoads[1])));
    if(!contact)assert.equal(contactLoads[1],0);
    rows.push({growth:r.bodies[0].growth,lift:r.bodies[1].lift,gap:r.minimum,contact:r.contacts,volume:r.bodies.map(b=>b.volumeError)});
    if(capture)frames.push(mesh.flatMap((m,j)=>m.ids.flatMap(i=>scene.bodies[j].x[i])));
    if(tick===HOLD_END-STEPS.window) holdStart=scene.bodies.map(b=>b.x.map(p=>[...p]));
    if(tick>HOLD_END-STEPS.window&&tick<=HOLD_END){
      for(let j=0;j<2;j++)for(let i=0;i<scene.bodies[j].x.length;i++)drift=Math.max(drift,norm(sub(scene.bodies[j].x[i],holdStart[j][i])));
      holdSpeed=Math.max(holdSpeed,...r.bodies.map(b=>b.speed));
      holdMinLift=Math.min(holdMinLift,r.bodies[1].lift);
    }
    if(tick===HOLD_END){held=r;holdEnd={drift,maxSpeed:holdSpeed,minLift:holdMinLift,upperContactLoad:contactLoads[1]};}
  };
  let last=measure(scene);
  try{
    save(last,0);
    for(let tick=1;tick<=TOTAL;tick++){
      const target=growthAt(tick,peak);
      try{last=step(scene,target);save(last,tick);}
      catch(error){failed={tick,seconds:tick*H,target,reason:String(error)};break;}
    }
  }catch(error){failed={tick:0,reason:String(error)};}
  const gates={complete:!failed&&coverage.states===TOTAL+1,settled:!!holdEnd&&holdEnd.drift<=LIMIT.drift&&holdEnd.maxSpeed<=LIMIT.speed,
    recovery:!failed&&last.bodies.every(b=>b.residual<LIMIT.residual&&b.speed<=LIMIT.speed),
    lift:!!held&&(contact?holdEnd.minLift>=LIMIT.lift&&held.contacts>0&&holdEnd.upperContactLoad>0:coverage.maxUpperOffResidual<=LIMIT.offLift),
    separated:!failed&&last.minimum>.02&&last.contacts===0&&last.bodies[0].growth===1};
  const report={peak,mode,gates,failed,coverage,checkedMinJ:scene.checkedMinJ,hold:holdEnd,held:held?.bodies,release:last.bodies,solverMs:scene.solverMs,metricsMs:scene.metricsMs};
  log('TRAJECTORY',report);
  return {report,mesh,frames,rows};
}
function passed(result){return Object.values(result.report.gates).every(Boolean);}
function candidate(peak,capture=false){
  const on=run(peak,'pair',capture);
  if(!passed(on))return {on,pass:false};
  const off=run(peak,'off');
  const delta=on.report.held[1].lift-off.report.held[1].lift;
  const pass=passed(off)&&delta>=LIMIT.lift&&off.report.coverage.minGap<0&&off.report.coverage.cross>0;
  log('MATCHED_CONTACT', {peak,delta,offCross:off.report.coverage.cross,offGap:off.report.coverage.minGap,pass});
  return {on,off,pass};
}
function select(levels,capture=false){
  controls();
  for(const peak of levels){
    const result=candidate(peak,capture);
    if(result.pass){log('RESULT',{status:'PASS',peak,scope:'discrete sampled dynamic playback, no static equilibrium claim'});return result;}
    log('REJECTED',{peak,on:result.on.report.gates,off:result.off?.report.gates});
  }
  log('RESULT',{status:'FAIL',levels});
  return null;
}
if(require.main===module){
  if(process.argv.length!==2)throw Error('Routine hosted check accepts no arguments');
  if(!select(LEVELS))process.exitCode=1;
}
module.exports={select,LEVELS,STEPS,LIMIT,TOTAL,H};
