'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const api=require('../s955-doll/doll.js');
const trial=require('./trial.js');
const {verifyPlacement}=require('./release_check.js');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const expected={
  '../s939-cloth-touch/cloth.js':'9a66ba32c6d86f5bd9885061496a77151dff2118dee237f32accbfe1953a7790',
  '../s955-doll/audit.js':'cd5cad63d96ff29a118dd57a6098c783d05dff8b648216a087ae0897c37c4686',
  '../s974-sleeve/trial.js':'68f4bd2daf986122b28bcda0d6299bc8b181d3285a2db4fa698b5c31d090072e',
  '../s974-fuller/static.js':'9c14aac5e78bad1f4df455f5dc6b5dffd6a89407032aadae1081b4496d55371e',
};
for(const [file,sha] of Object.entries(expected))assert.equal(hash(fs.readFileSync(path.join(__dirname,file))),sha,file);
assert.deepEqual(trial.BODY,{torso:[.54,.76,.29],chest:[.60,.39,.285]});
assert.equal(trial.RETURN_ARM,true);
assert.equal(trial.DT,1/120);
assert.equal(trial.SAMPLE,6);
assert.deepEqual(trial.PHASES.map(s=>s.ticks),[300,360,420,420]);
const reference=trial.makeDoll('reference'),graded=trial.makeDoll('graded');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const referenceHash=hash(JSON.stringify(trial.garmentState(reference)));
assert.equal(referenceHash,'34a6ef84ff9cf8add15b7e30fbd0d786c80cb52fc042186283d29e094915e59e');
const gradedHash=hash(JSON.stringify(trial.garmentState(graded)));
assert.notEqual(gradedHash,referenceHash);
for(const key of ['faces','seams','neck','hem','cuffs','mass','material','gravity','bodySpec','returnArm','parts'])assert.ok(same(graded[key],reference[key]),key);
for(const id of [...reference.neck,...reference.hem])assert.ok(same(graded.rest.slice(3*id,3*id+3),reference.rest.slice(3*id,3*id+3)),'neck or hem changed');
verifyPlacement(reference,graded);
for(const doll of [reference,graded]){
  assert.ok(doll.mass.every(m=>m===1));
  assert.ok(same(doll.rest,doll.positions));
  assert.ok(same(doll.rest,doll.previous));
  assert.ok(doll.velocity.every(v=>v===0));
  for(const c of [...doll.edges,...doll.bends])assert.equal(c.rest,Math.hypot(...api.sub(Array.from(doll.rest.slice(3*c.a,3*c.a+3)),Array.from(doll.rest.slice(3*c.b,3*c.b+3)))));
}
const before=trial.gradeMeasurements(reference),after=trial.gradeMeasurements(graded);
const round=n=>Number(n.toFixed(7));
const increment={chestCircumference:round(after.chestCircumference-before.chestCircumference),armholes:after.armholes.map((n,i)=>round(n-before.armholes[i]))};
assert.ok(increment.chestCircumference>0&&increment.armholes.every(n=>n>0),'size step must enlarge chest and both sewn armholes');
console.log('GRADE '+JSON.stringify({referenceHash,gradedHash,before,after,increment,body:trial.BODY,material:graded.material,gravity:graded.gravity,dt:trial.DT,skin:api.SKIN}));
let summary;
const marks=new Set([0,300,540,660,900,1080,1320,1500]);
const clocks=Object.fromEntries(trial.NAMES.map(name=>[name,-trial.SAMPLE]));
const failed=new Set();
for(const event of trial.replay()){
  if(event.kind==='sample'){
    const {name,doll,frames}=event.state,f=frames.at(-1);
    assert.ok(!failed.has(name),'sample after failed gate');
    assert.equal(f.tick,clocks[name]+trial.SAMPLE);
    clocks[name]=f.tick;
    assert.deepEqual(doll.parts,api.bodyAt(f.tick,trial.RETURN_ARM,trial.BODY));
    assert.deepEqual(f.pose,api.pose(f.tick,trial.RETURN_ARM));
    if(marks.has(f.tick))console.log('MARK '+JSON.stringify({name,...trial.mark(f)}));
  }else if(event.kind==='phase'){
    const {stage}=event;
    if(!stage.pass)failed.add(stage.name);
    console.log('STAGE '+JSON.stringify(stage));
  }else summary=event.summary;
}
assert.ok(summary);
for(const s of summary)assert.equal(s.endTick,clocks[s.name]);
const [old,candidate]=summary;
console.log('RESULT '+JSON.stringify(summary));
// Reproduce the frozen fuller-body failure exactly. Its failure is the
// reference, while the new cut must meet every inherited gate itself.
const referenceReproduced=old.endTick===1080&&old.stages[0].pass&&old.stages[1].pass&&!old.stages[2].pass&&
  old.hemRise===.113208&&old.rightPeak===.156224&&old.peakTilt===.1055083&&old.heldTiltDegrees===20.1248447&&old.maxTickRatio===1.2655029;
console.log('REFERENCE_REPRODUCED='+referenceReproduced);
console.log('CANDIDATE_DISPOSITION='+(candidate.accepted?'PASS':'FAIL'));
if(!referenceReproduced||!candidate.accepted)process.exitCode=1;
