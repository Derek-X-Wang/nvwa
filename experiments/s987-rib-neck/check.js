'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const vm=require('node:vm');
const api=require('../s955-doll/doll.js');
const frozen=require('../s985-fuller-size/trial.js');
const {verifyPlacement}=require('../s985-fuller-size/release_check.js');
const metrics=require('./metrics.js');
const trial=require('./trial.js');
const {RIB,dimensions}=require('./rib.js');

const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const control=trial.makeDoll('graded');
assert.equal(hash(JSON.stringify(frozen.garmentState(control))),trial.HISTORICAL.garmentHash);
verifyPlacement(frozen.makeDoll('reference'),control);
assert.deepEqual(trial.BODY,{torso:[.54,.76,.29],chest:[.60,.39,.285]});
assert.equal(trial.DT,1/120);
assert.equal(trial.SAMPLE,6);
assert.equal(trial.RETURN_ARM,true);
assert.deepEqual(trial.PHASES.map(s=>s.ticks),[300,360,420,420]);
console.log('HISTORICAL_FIT_FAIL '+JSON.stringify(trial.HISTORICAL));
console.log('NEW_SHOW_ADVISORY_ONLY '+JSON.stringify(trial.ADVISORY));
console.log('DECLARED_CHECKS '+JSON.stringify({shoulder:metrics.SHOULDER,elementMinAreaRatio:metrics.AREA_FLOOR,
  recovery:metrics.RECOVERY,quiet:trial.QUIET,rib:RIB,initial:dimensions(control),wall:'not applicable'}));

// Objective area metric controls: ordinary rotation and translation keep
// positive area, while a material vertex-order reversal through a collapsed
// linear state is detected. The rendered path is tested separately per sample.
const a=Float64Array.from([0,0,0,1,0,0,0,1,0]);
const rotated=Float64Array.from([0,0,0,0,1,0,-1,0,0]);
const translated=Float64Array.from([1,2,3,2,2,3,1,3,3]);
const inverted=Float64Array.from([0,0,0,0,1,0,1,0,0]);
assert.ok(Math.abs(metrics.areaAlong(a,rotated,[0,1,2],1).ratio-.5)<1e-12);
assert.equal(metrics.areaAlong(a,translated,[0,1,2],1).ratio,1);
assert.ok(metrics.areaAlong(a,inverted,[0,1,2],1).ratio<=metrics.AREA_FLOOR);
assert.equal(metrics.boxWitness([0,0,0],[[-1,1],[-1,1],[-1,1]]).margin,1);
assert.deepEqual(metrics.boxWitness([2,0,0],[[-1,1],[-1,1],[-1,1]]),{margin:-1,point:[1,0,0]});

// Invoke the real renderer's draw path with a no-raster WebGL stub. Spy on
// the analytic body it requests, including fractional playback return ticks.
const requested=[];
const gl=new Proxy({}, {get:(_,key)=>{
  if(['getShaderParameter','getProgramParameter'].includes(key))return ()=>true;
  if(/^[A-Z_]+$/.test(key))return 1;
  return ()=>({});
}});
const canvas={getContext:()=>gl,clientWidth:440,clientHeight:480,width:0,height:0};
const shared={...api,bodyAt(tick,returnArm,body){
  const parts=api.bodyAt(tick,returnArm,body);
  requested.push({tick,returnArm,body,parts});
  return parts;
}};
const context={DollCloth:shared,window:{devicePixelRatio:1}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(require.resolve('../s974-sleeve/renderer.js'),'utf8'),context);
const draw=context.SleeveRenderer(canvas,false,trial.BODY,trial.RETURN_ARM,true);
const poses=[];
for(const tick of [0,300,540,660,900,1080,1140,1200.5,1260,1320,1500]){
  draw(tick,Array.from(control.positions),control);
  const event=requested.at(-1);
  assert.equal(event.tick,tick);
  assert.equal(event.returnArm,true);
  assert.deepEqual(event.body,trial.BODY);
  assert.deepEqual(event.parts,api.bodyAt(tick,true,trial.BODY));
  const p=api.pose(tick,true);
  poses.push({tick,yaw:metrics.round(p.yaw*180/Math.PI),arm:metrics.round(p.arm*180/Math.PI)});
}
assert.deepEqual(poses.filter(p=>[0,540,900,1080,1320,1500].includes(p.tick)).map(p=>[p.yaw,p.arm]),
  [[0,32],[30,32],[30,75],[30,75],[30,32],[30,32]]);
assert.equal(requested.length,poses.length);
console.log('RENDERER_COLLIDER_SHARED_RETURN '+JSON.stringify(poses));

let result;
const clocks={};
for(const event of trial.replay()){
  if(event.kind==='sample'){
    const {name,doll}=event.state,f=event.frame;
    assert.equal(f.tick,(clocks[name]??-trial.SAMPLE)+trial.SAMPLE);
    clocks[name]=f.tick;
    assert.deepEqual(doll.parts,api.bodyAt(f.tick,trial.RETURN_ARM,trial.BODY));
    assert.deepEqual(f.pose,api.pose(f.tick,trial.RETURN_ARM));
    assert.ok(event.frame.shoulders.every(s=>s.materialVertices.length===5));
    if(trial.MARKS.includes(f.tick))console.log('MARK '+JSON.stringify({name,...event.mark}));
  }else if(event.kind==='phase'){
    console.log('STAGE '+JSON.stringify(event.stage));
  }else if(event.kind==='history'){
    console.log('HISTORICAL_PREFIX_REPRODUCED '+JSON.stringify(event.historicalPrefix));
  }else if(event.kind==='comparison'){
    console.log('ISOLATED_RIB_CHANGE '+JSON.stringify(event.comparison));
  }else if(event.kind==='result'){
    result=event;
    console.log('RESULT '+JSON.stringify({summary:event.summary,comparison:event.comparison,prototypeSkipped:event.prototypeSkipped}));
  }
}
assert.ok(result);
for(const s of result.summary)assert.equal(s.endTick,clocks[s.name]);
const [graded,rib]=result.summary;
assert.equal(graded.historicalPrefix,true);
assert.equal(Boolean(rib),graded.physicallySafe);
if(process.env.GITHUB_STEP_SUMMARY){
  const lines=['# S987 stage 1 — separate show experiment',
    '', 'Historical S985 remains **FIT FAIL** at tick 798, stopped at 1080. Commit 412148ca890c6e2ada8bcaed09834f4ffababe62, run 51963448910.',
    '', '**.12 right-neck travel is advisory for this demo only.** The historical .08 tilt metric is also reported.',
    '', '| Cut | Coverage | Show disposition | First failed phase / tick | Right travel (advisory) | Recovery positional RMS | Recovery shape RMS |',
    '| --- | --- | --- | --- | --- | --- | --- |'];
  for(const s of result.summary){
    const first=s.firstFailure;
    lines.push(`| ${s.name} | ${s.endTick}/1500 | ${s.showPass?'PASS':'FIT FAIL'} | ${first?first.phaseName+' / '+first.tick:'none'} | ${s.oldTravelAdvisory?.rightPeak??'unreached'} | ${s.recovery?.settledStart.vertexRms??'unreached'} | ${s.recovery?.settledStart.shapeRms??'unreached'} |`);
  }
  if(result.prototypeSkipped)lines.push('',result.prototypeSkipped);
  lines.push('','See STAGE and MARK logs for exact geometry, quiet holds, the signed shoulder margins with closest points, historical tilt and positions, and recovery. No visual acceptance has been performed.');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
console.log('NEW_SHOW_DISPOSITION='+((rib&&result.summary.every(s=>s.showPass))?'PASS':'FIT FAIL'));
if(!rib||result.summary.some(s=>!s.showPass))process.exitCode=1;
