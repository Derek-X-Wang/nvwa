'use strict';
const assert=require('node:assert/strict');
const {Doll,GRAVITY,bodyAt,pose}=require('../s955-doll/doll.js');
const {CONDITIONS,replay,judge}=require('./trial.js');
const condition=process.argv[2];
assert.ok(Object.hasOwn(CONDITIONS,condition));
const original=new Doll(),trial=new Doll({...CONDITIONS[condition],returnArm:true});
assert.equal(trial.gravity,GRAVITY);
assert.ok(trial.mass.every(m=>m===1));
assert.deepEqual(trial.mass,original.mass);
for(const key of ['faces','seams','neck','hem','cuffs'])assert.deepEqual(trial[key],original[key]);
if(!CONDITIONS[condition].ease)assert.deepEqual(trial.rest,original.rest);
for(const tick of [0,300,540,660,900,1080])assert.deepEqual(bodyAt(tick,true),bodyAt(tick));
assert.equal(pose(1320,true).arm,pose(0).arm);
console.log('TRIAL '+JSON.stringify({condition,settings:CONDITIONS[condition],material:trial.material,gravity:trial.gravity,allFree:true,vertices:trial.mass.length,faces:trial.faces.length}));
const frames=[],phases=[];
for(const event of replay(condition)){
  if(event.frame)frames.push(event.frame);
  else{
    phases.push(event.summary);
    console.log('PHASE '+JSON.stringify(event.summary));
  }
}
assert.deepEqual(frames.map(f=>f.tick),Array.from({length:251},(_,i)=>i*6));
const result=judge(condition,frames,phases);
console.log('RESULT '+JSON.stringify(result));
if(condition==='baseline'){
  assert.ok(phases.slice(0,3).every(p=>p.pass),'original stages changed');
  assert.ok(Math.abs(result.hemRise-.2461872)<.00001,'original hem rise changed');
}else if(!result.accepted)process.exitCode=1;
