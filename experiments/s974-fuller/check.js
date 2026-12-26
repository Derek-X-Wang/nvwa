'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const api=require('../s955-doll/doll.js');
const sleeve=require('../s974-sleeve/trial.js');
const study=require('./static.js');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const sourceFiles=['../s939-cloth-touch/cloth.js','../s955-doll/doll.js','../s955-doll/audit.js','../s974-sleeve/trial.js','../s974-sleeve/renderer.js','static.js'];
const sourceHashes=Object.fromEntries(sourceFiles.map(file=>[file,hash(fs.readFileSync(path.join(__dirname,file)))]));
console.log('SHARED_SOURCE_SHA256 '+JSON.stringify(sourceHashes));
// These hashes certify the unchanged public parent garment constructor,
// material presets, distance/contact solver and sampled audit source.
const frozenShirt=hash(api.shirt.toString());
const dollSource=fs.readFileSync(path.join(__dirname,'../s955-doll/doll.js'),'utf8');
const frozenMaterials=hash(dollSource.slice(dollSource.indexOf('const MATERIALS='),dollSource.indexOf('\n  class Doll')));
assert.equal(frozenShirt,'f2a73038136786d809810d8ee1509130f29608217a50e8d9360e2319b3699f57');
assert.equal(frozenMaterials,'f0971d681f49008ae14bce3373d01da0db4744a4a79d1a5cf50c46940837aaa2');
assert.equal(sourceHashes['../s939-cloth-touch/cloth.js'],'9a66ba32c6d86f5bd9885061496a77151dff2118dee237f32accbfe1953a7790');
assert.equal(sourceHashes['../s955-doll/audit.js'],'cd5cad63d96ff29a118dd57a6098c783d05dff8b648216a087ae0897c37c4686');
console.log('FROZEN_SOURCE_MATCH '+JSON.stringify({shirt:frozenShirt,materials:frozenMaterials,parent:'da116abbd0d2c103670b65dc9ef7c9a552bfbf7f'}));
const accepted=new api.Doll({...sleeve.CONDITIONS.combined});
const rest=study.garmentState(accepted),garmentHash=hash(JSON.stringify(rest));
for(const name of Object.keys(study.BODY_SPECS)){
  const doll=study.makeDoll(name),state=study.garmentState(doll);
  assert.deepEqual(state,rest,'accepted garment changed');
  assert.equal(hash(JSON.stringify(state)),garmentHash);
  assert.ok(doll.mass.every(m=>m===1));
  assert.equal(doll.gravity,api.GRAVITY);
  assert.deepEqual(doll.parts,api.bodyAt(0,false,study.BODY_SPECS[name]));
  assert.deepEqual(api.bodyAt(300,false,study.BODY_SPECS[name]),doll.parts,'static body moved');
}
const original=study.makeDoll('original').parts,fuller=study.makeDoll('fuller').parts;
assert.deepEqual(original,accepted.parts);
assert.deepEqual(original.map(p=>p.name),fuller.map(p=>p.name));
for(let i=0;i<original.length;i++){
  const base=original[i],newPart=fuller[i];
  if(!['torso','upper chest'].includes(base.name))assert.deepEqual(newPart,base);
  else{
    assert.deepEqual(newPart.c,base.c);assert.deepEqual(newPart.a,base.a);
    assert.equal(newPart.radii[1],base.radii[1]);
    assert.ok(newPart.radii[0]>base.radii[0]&&newPart.radii[2]>base.radii[2]);
  }
}
assert.deepEqual(accepted.material,api.MATERIALS.knit);
console.log('COMMON_GARMENT '+JSON.stringify({sha256:garmentHash,vertices:accepted.mass.length,faces:accepted.faces.length,seams:accepted.seams.length,boundaries:[accepted.neck.length,accepted.hem.length,...accepted.cuffs.map(c=>c.length)],material:accepted.material,gravity:accepted.gravity,dt:api.DT,skin:api.SKIN,allFree:true}));
console.log('LOCKED_BODY_RADII '+JSON.stringify({original:original.filter(p=>['torso','upper chest'].includes(p.name)).map(p=>({name:p.name,radii:p.radii,c:p.c})),fuller:fuller.filter(p=>['torso','upper chest'].includes(p.name)).map(p=>({name:p.name,radii:p.radii,c:p.c}))}));
const mode=process.argv[2];
if(mode==='motion-control'){
  const frames=[],phases=[];
  for(const e of sleeve.replay('combined')){
    if(e.frame)frames.push(e.frame);else phases.push(e.summary);
  }
  const result=sleeve.judge('combined',frames,phases);
  assert.equal(result.hemRise,.1096671,'frozen original body motion result changed');
  assert.equal(result.accepted,true,'frozen original body candidate no longer accepted');
  console.log('MOTION_CONTROL '+JSON.stringify(result));
}else{
  assert.equal(mode,'static');
  let ok=true;
  for(const name of Object.keys(study.BODY_SPECS)){
    const ticks=[];
    let result;
    for(const e of study.replay(name)){
      if(e.frame){
        ticks.push(e.frame.tick);
        const f=e.frame;
        if(f.tick===0||f.tick===300)console.log('MARK '+JSON.stringify({name,...f}));
        else console.log('SAMPLE '+JSON.stringify({name,tick:f.tick,
          solid:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,{crossings:v.crossings,clearance:v.clearanceLowerBound}])),
          self:{transverse:f.self.transverse,coplanar:f.self.coplanar,boundary:f.self.boundary,clearance:f.self.clearanceCapped},
          maxRatio:f.maxRatio,hemY:f.hem.relative[1],neckY:f.sides.map(s=>s.rootY),neckEdgesNear:f.sides.map(s=>s.rootEdgesNear),tiltDegrees:f.tiltDegrees}));
      }else result=e.result;
    }
    assert.deepEqual(ticks,Array.from({length:51},(_,i)=>i*6));
    console.log('STATIC_RESULT '+JSON.stringify(result));
    ok &&= result.accepted;
  }
  console.log('STATIC_RESULT_DISPOSITION='+ (ok?'PASS':'FAIL'));
  if(!ok)process.exitCode=1;
}
