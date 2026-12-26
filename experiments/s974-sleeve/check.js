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
}
if(process.argv[3]==='--verify-dispositions'){
  // Preserve the two rejected alternatives as observed negative controls.
  // A green experiment run means the accepted candidate and rejections match.
  const expected={
    baseline:{allPhases:true,hem:false,neckline:false,recovered:true},
    armhole:{allPhases:true,hem:false,neckline:true,recovered:true},
    knit:{allPhases:false,hem:false,neckline:false,recovered:true},
    combined:{allPhases:true,hem:true,neckline:true,recovered:true},
  };
  assert.deepEqual(result.checks,expected[condition]);
  assert.equal(result.accepted,condition==='combined');
  assert.equal(phases.every(p=>Object.values(p.maxima.solid).every(x=>x.crossings===0)&&p.maxima.self.transverse===0&&p.maxima.self.coplanar===0),true);
  if(condition==='knit'){
    assert.equal(phases[2].firstFailure.reason,'edge extension exceeds 35%');
    assert.ok(phases[2].maxTickRatio>1.35);
    assert.ok([0,1,3].every(i=>phases[i].pass));
  }
  console.log('EXPECTED_DISPOSITION='+ (result.accepted?'ACCEPTED':'REJECTED'));
}else if(condition!=='baseline'&&!result.accepted)process.exitCode=1;
