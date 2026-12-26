'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const api=require('../s955-doll/doll.js');
const grade=require('./grade.js');
const trial=require('./trial.js');
const metrics=require('../s987-rib-neck/metrics.js');
const stage1=require('../s987-rib-neck/trial.js');
const code=fs.readFileSync(require.resolve('./trial.js'),'utf8');
const frozen=fs.readFileSync(require.resolve('../s987-rib-neck/trial.js'),'utf8');
const block=(source,end)=>source.slice(source.indexOf('function pathPeak'),source.indexOf(end));
assert.equal(block(code,'function releaseBlockedStage'),block(frozen,'function verifyHistoricalPrefix'),
  'Stage 1 show measurement or gate changed');
assert.equal(trial.QUIET,stage1.QUIET);
assert.equal(trial.ADVISORY,stage1.ADVISORY);
assert.equal(trial.DT,1/120);
assert.equal(trial.SAMPLE,6);
assert.equal(trial.RETURN_ARM,true);
assert.deepEqual(trial.PHASES.map(s=>s.ticks),[300,360,420,420]);
console.log('PINNED_STAGE1_FIT_FAIL '+JSON.stringify(trial.REFERENCE));
console.log('HISTORICAL_S985_FIT_FAIL '+JSON.stringify(trial.HISTORICAL));
console.log('UNCHANGED_SHOW_GATES '+JSON.stringify({advisory:trial.ADVISORY,shoulder:metrics.SHOULDER,
  areaFloor:metrics.AREA_FLOOR,recovery:metrics.RECOVERY,quiet:trial.QUIET,wall:'N/A'}));
const measurements=grade.reportMeasurements();
console.log('MEASUREMENT_DRIVEN_GRADE '+JSON.stringify(measurements));

const reference=trial.makeDoll('reference'),auto=trial.makeDoll('auto');
console.log('PATTERN_CONSTRUCTION '+JSON.stringify(grade.verifyGrade(reference,auto)));

// Verify actual renderer call path without raster. Both bodies use the
// same renderer, camera, analytic collider, and return motion as Stage 1.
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
const poses=[];
for(const [name,doll] of [['reference',reference],['auto',auto]]){
  const draw=context.SleeveRenderer(canvas,false,doll.bodySpec,true,true);
  for(const tick of [0,300,540,660,900,1080,1140,1200.5,1260,1320,1500]){
    draw(tick,Array.from(doll.positions),doll);
    const event=requested.at(-1);
    assert.equal(event.tick,tick);
    assert.equal(event.returnArm,true);
    assert.deepEqual(event.body,doll.bodySpec);
    assert.deepEqual(event.parts,api.bodyAt(tick,true,doll.bodySpec));
    const p=api.pose(tick,true);
    poses.push({name,tick,yaw:metrics.round(p.yaw*180/Math.PI),arm:metrics.round(p.arm*180/Math.PI)});
  }
}
assert.deepEqual(poses.filter(p=>p.name==='auto').map(({tick,yaw,arm})=>({tick,yaw,arm})),
  poses.filter(p=>p.name==='reference').map(({tick,yaw,arm})=>({tick,yaw,arm})));
assert.equal(requested.length,poses.length);
console.log('SHARED_RENDERER_COLLIDER_RETURN '+JSON.stringify(poses));

let result;
const clocks={};
for(const event of trial.replay()){
  if(event.kind==='sample'){
    const {name,doll}=event.state,f=event.frame;
    assert.equal(f.tick,(clocks[name]??-trial.SAMPLE)+trial.SAMPLE);
    clocks[name]=f.tick;
    assert.deepEqual(doll.parts,api.bodyAt(f.tick,true,doll.bodySpec));
    assert.deepEqual(f.pose,api.pose(f.tick,true));
    assert.ok(f.shoulders.every(s=>s.materialVertices.length===5));
    if(trial.MARKS.includes(f.tick))console.log('MARK '+JSON.stringify({name,...event.mark}));
  }else if(event.kind==='phase')console.log('STAGE '+JSON.stringify(event.stage));
  else if(event.kind==='reference')console.log('REFERENCE_REPRODUCED '+JSON.stringify(event));
  else if(event.kind==='comparison')console.log('COMPARISON '+JSON.stringify(event.comparison));
  else if(event.kind==='result'){
    result=event;
    console.log('RESULT '+JSON.stringify({summary:event.summary,comparison:event.comparison,measurements:event.measurements}));
  }
}
assert.ok(result);
for(const s of result.summary)assert.equal(s.endTick,clocks[s.name]);
const [base,candidate]=result.summary;
trial.verifyReference(base);
if(process.env.GITHUB_STEP_SUMMARY){
  const lines=['# S987 stage 2 — automatic grading',
    '', 'Stage 1 rib reference remains **FIT FAIL** (afa7b7112895dea07542b3bbdde8e406e1b3510e / 51966980758).',
    '', 'The historical .12 right-neck displacement limit is advisory in this separate show experiment only.',
    '', '| Body plane | Stage 1 circumference | Larger circumference | Change |',
    '| --- | --- | --- | --- |'];
  for(const [name,m] of Object.entries(measurements.body.auto))
    lines.push(`| ${name} | ${m.referenceCircumference.toFixed(6)} | ${m.circumference.toFixed(6)} | ${m.percentIncrease.toFixed(2)}% |`);
  lines.push('','| Cut | Coverage | Show disposition | First failed phase / tick | Right travel (advisory) | Recovery position RMS | Recovery shape RMS |',
    '| --- | --- | --- | --- | --- | --- | --- |');
  for(const s of result.summary){
    const first=s.firstFailure;
    lines.push(`| ${s.name} | ${s.endTick}/1500 | ${s.showPass?'PASS':'FIT FAIL'} | ${first?first.phaseName+' / '+first.tick:'none'} | ${s.oldTravelAdvisory?.rightPeak??'unreached'} | ${s.recovery?.settledStart.vertexRms??'unreached'} | ${s.recovery?.settledStart.shapeRms??'unreached'} |`);
    if(s.blocker)lines.push(`| ${s.name} blocker | ${JSON.stringify(s.blocker)} | | | | | |`);
  }
  lines.push('','Exact measurements, garment dimensions, margins, nearest points, recovery, and geometry are in the numeric logs. Visual acceptance is pending the private presentation slot.');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
console.log('AUTO_GRADE_SHOW_DISPOSITION='+(candidate.showPass?'PASS':'FIT FAIL'));
if(!candidate.showPass)process.exitCode=1;
