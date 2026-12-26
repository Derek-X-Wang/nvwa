'use strict';
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {Doll,closest,GRAVITY,DT}=require('./doll.js');
const {replay,trianglePair,SAMPLE,PAD}=require('./audit.js');
// A chord/face can penetrate though all vertices are outside the solid.
assert.ok(closest([[-2,0,0],[2,0,0]]).rho<1e-10);
assert.ok(closest([[2,0,0],[-1,2,0],[-1,-2,0]]).rho<1e-10);
assert.ok(closest([[2,0,2],[-1,2,2],[-1,-2,2]]).rho>1.999999);
const flat=[[-1,0,0],[1,0,0],[0,1,0]];
assert.ok(trianglePair(flat,[[0,.3,-1],[0,.3,1],[.7,.3,0]]).transverse);
assert.ok(trianglePair(flat,[[-.1,.1,0],[.1,.1,0],[0,.3,0]]).coplanar);
assert.ok(Math.abs(trianglePair(flat,flat.map(([x,y,z])=>[x,y,z+.03])).gap-.03)<1e-7);
const doll=new Doll();
assert.ok(doll.mass.every(m=>m===1));
assert.equal(doll.gravity,GRAVITY);
// A sewn two-manifold with four actual boundary loops: neck, hem, cuffs.
const boundary=doll.edges.filter(e=>e.opposite.length===1);
assert.ok(doll.edges.every(e=>e.opposite.length===1||e.opposite.length===2));
const openings=[doll.neck,doll.hem,...doll.cuffs];
assert.equal(boundary.length,openings.reduce((s,ids)=>s+ids.length,0));
for(const ids of openings)for(let i=0;i<ids.length;i++)assert.ok(boundary.some(e=>[e.a,e.b].includes(ids[i])&&[e.a,e.b].includes(ids[(i+1)%ids.length])));
assert.equal(doll.mass.length-doll.edges.length+doll.faces.length,-2); // sphere minus four disks
const started=performance.now();
console.log(JSON.stringify({topology:{vertices:doll.mass.length,edges:doll.edges.length,faces:doll.faces.length,boundaries:openings.map(ids=>ids.length),seamEdges:doll.seams.length,allMassesFree:true},gravity:GRAVITY,dt:DT,sampleEveryTicks:SAMPLE,clearanceCap:PAD}));
let lastValid='none',attempted=0,latest;
for(const event of replay()) {
  if(event.frame) {
    // Geometry diagnostics are numeric summaries only. No frame images,
    // vertex arrays, generated meshes or replay data are uploaded.
    if(event.frame.tick%60===0) console.log('MARK '+JSON.stringify(event.frame));
  } else {
    latest=event.summary;attempted++;
    console.log('STAGE '+JSON.stringify(latest));
    if(latest.pass)lastValid=latest.name;
  }
}
console.log('RESULT '+JSON.stringify({lastValid,attempted,allStagesPassed:attempted===3&&latest.pass,elapsedMs:Math.round(performance.now()-started)}));
// A failed physical stage remains a failed check; no later stage is attempted.
if(attempted!==3||!latest.pass)process.exitCode=1;
