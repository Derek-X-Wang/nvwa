'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const api=require('../s955-doll/doll.js');
const audit=require('../s955-doll/audit.js');
const trial=require('./motion.js');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8');

// Exact static-PASS inputs. Freeze the complete solver, body generator,
// rest-space garment constructor, material, measurement and body specs.
const expected={
  '../s939-cloth-touch/cloth.js':'9a66ba32c6d86f5bd9885061496a77151dff2118dee237f32accbfe1953a7790',
  '../s955-doll/doll.js':'6be4a5b96c77a4b45459bd36fdd30122bc552ff4a2ffcba84cc7135fa67c36eb',
  '../s955-doll/audit.js':'cd5cad63d96ff29a118dd57a6098c783d05dff8b648216a087ae0897c37c4686',
  '../s974-sleeve/trial.js':'68f4bd2daf986122b28bcda0d6299bc8b181d3285a2db4fa698b5c31d090072e',
  '../s974-fuller/static.js':'9c14aac5e78bad1f4df455f5dc6b5dffd6a89407032aadae1081b4496d55371e',
};
for(const [file,sha] of Object.entries(expected))assert.equal(hash(source(file)),sha,file);
const renderer=source('../s974-sleeve/renderer.js');
assert.ok(renderer.includes('bodyAt(tick,returnArm,bodySpec)'));
assert.ok(renderer.includes('bodySpec=null,returnArm=true)'));
assert.equal(hash(renderer.replace('bodySpec=null,returnArm=true)','bodySpec=null)').replace('bodyAt(tick,returnArm,bodySpec)','bodyAt(tick,true,bodySpec)')),
  'bce0f9eada88a98eb01a243c7e5c6b5a9d7e93abe121fb8d7e9157ba8e434f05','camera or renderer changed beyond explicit return flag');
console.log('FROZEN_SOURCE_SHA256 '+JSON.stringify({...expected,renderer:hash(renderer),staticParent:'178a0e9d2214ad5d61c92ecd2cdd3c1cc1d2072b',sleeveParent:'da116abbd0d2c103670b65dc9ef7c9a552bfbf7f'}));
assert.equal(trial.RETURN_ARM,true);
assert.deepEqual(trial.BODY_SPECS,{original:null,fuller:{torso:[.54,.76,.29],chest:[.60,.39,.285]}});
assert.deepEqual(trial.PHASES.map(s=>s.ticks),[300,360,420,420]);
assert.equal(audit.SAMPLE,6);
assert.equal(api.DT,1/120);
const expectedGarment='34a6ef84ff9cf8add15b7e30fbd0d786c80cb52fc042186283d29e094915e59e';
for(const name of trial.NAMES){
  const doll=trial.makeDoll(name);
  const garmentHash=hash(JSON.stringify(trial.garmentState(doll)));
  assert.equal(garmentHash,expectedGarment,`${name} garment changed`);
  assert.ok(doll.mass.every(m=>m===1));
  assert.equal(doll.returnArm,trial.RETURN_ARM);
  assert.deepEqual(doll.parts,api.bodyAt(0,trial.RETURN_ARM,trial.BODY_SPECS[name]));
  console.log('LOCKED_GARMENT '+JSON.stringify({name,sha256:garmentHash,material:doll.material,gravity:doll.gravity,dt:api.DT,skin:api.SKIN,vertices:doll.mass.length,faces:doll.faces.length,seams:doll.seams.length}));
}
console.log('MOTION_CONTRACT '+JSON.stringify({bodySpecs:trial.BODY_SPECS,returnArm:trial.RETURN_ARM,marks:[0,300,540,660,900,1080,1320,1500].map(tick=>({tick,pose:api.pose(tick,trial.RETURN_ARM)})),nearRoot:'neck or upper chest; edge midpoint Y within .12 of .94 and conservative clearance <= .025; each fixed side mean Y within .10 and >=1 edge at ticks 300,660,1080'}));
assert.equal(api.pose(1320,trial.RETURN_ARM).arm,api.pose(0,trial.RETURN_ARM).arm);

const marks=new Set([0,300,540,660,900,1080,1320,1500]);
let previous=-audit.SAMPLE,summary=null,phaseCount=0,failed=false;
for(const event of trial.replay()){
  if(event.kind==='sample'){
    assert.equal(failed,false,'sample after failed phase');
    assert.equal(event.tick,previous+audit.SAMPLE,'missing matched sample');
    previous=event.tick;
    for(const s of event.states){
      const f=s.frames.at(-1);
      assert.equal(s.doll.tick,event.tick);
      assert.equal(f.tick,event.tick);
      assert.equal(s.doll.returnArm,trial.RETURN_ARM);
      assert.deepEqual(s.doll.parts,api.bodyAt(f.tick,trial.RETURN_ARM,trial.BODY_SPECS[s.name]),'collider pose differs from drawing generator');
      assert.deepEqual(f.pose,api.pose(f.tick,trial.RETURN_ARM));
      if(marks.has(f.tick))console.log('MARK '+JSON.stringify({name:s.name,...f}));
      else console.log('SAMPLE '+JSON.stringify({name:s.name,tick:f.tick,solid:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,{crossings:v.crossings,clearance:v.clearanceLowerBound}])),
        self:{transverse:f.self.transverse,coplanar:f.self.coplanar,boundary:f.self.boundary,clearance:f.self.clearanceCapped},maxRatio:f.maxRatio,
        hemY:f.hem.relative[1],neckY:f.sides.map(n=>n.rootY),neckEdgesNear:f.sides.map(n=>n.rootEdgesNear),tiltY:f.tiltY,tiltDegrees:f.tiltDegrees}));
    }
  }else if(event.kind==='phase'){
    assert.equal(failed,false,'phase after failed phase');
    phaseCount++;
    for(const result of event.results){
      assert.equal(result.phase,phaseCount);
      assert.equal(result.end,event.tick);
      assert.equal(result.geometry.samples,(result.end-result.start)/audit.SAMPLE+1);
      console.log('STAGE '+JSON.stringify(result));
    }
    failed=event.results.some(r=>!r.pass);
  }else summary=event.summary;
}
assert.ok(summary,'missing final disposition');
assert.equal(summary.endTick,previous);
assert.equal(summary.accepted,phaseCount===4&&!failed);
console.log('MOTION_RESULT '+JSON.stringify(summary));
console.log('MOTION_DISPOSITION='+ (summary.accepted?'PASS':'FAIL'));
if(!summary.accepted)process.exitCode=1;
