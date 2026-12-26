'use strict';
// Hosted-only localization of the frozen rejected release, followed by
// proof that the one placement correction preserves the graded design.
// This does not step either cloth or alter any intersection predicate.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const {runInNewContext}=require('node:vm');
const crypto=require('node:crypto');
const api=require('../s955-doll/doll.js');
const audit=require('../s955-doll/audit.js');
const trial=require('./trial.js');
const RED='9af7262b91f2b78521d87f49a035c53676ed7315';
const RED_GARMENT='f23bb284dc9e3be2b3c3aae90a0384b14cf6219b885251fa5e5f307d976f4b29';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const point=(rest,id)=>Array.from(rest.slice(3*id,3*id+3));
const close=(a,b)=>a.every((n,i)=>Math.abs(n-b[i])<=1e-12);
const round=n=>Number(n.toFixed(7));

function frozenRelease(){
  const source=execFileSync('git',['show',`${RED}:experiments/s955-doll/doll.js`],{encoding:'utf8'});
  const module={exports:{}};
  runInNewContext(source,{module,require:createRequire(require.resolve('../s955-doll/doll.js'))},{filename:'frozen-s985-doll.js'});
  const red=new module.exports.Doll({ease:true,material:'knit',returnArm:trial.RETURN_ARM,bodySpec:trial.BODY,fullerGrade:true});
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(trial.garmentState(red))).digest('hex'),RED_GARMENT,'frozen rejected garment changed');
  return red;
}
function crossingPairs(doll){
  const world=Array.from({length:doll.mass.length},(_,id)=>point(doll.positions,id));
  const faces=doll.faces.map((ids,i)=>{const pts=ids.map(v=>world[v]);return {i,ids,pts,...api.box(pts)};}).sort((a,b)=>a.lo[0]-b.lo[0]);
  const pairs=[];
  for(let i=0;i<faces.length;i++)for(let j=i+1;j<faces.length;j++){
    const a=faces[i],b=faces[j];
    if(b.lo[0]>a.hi[0]+audit.PAD)break;
    if(!api.overlap(a,b,audit.PAD)||a.ids.some(v=>b.ids.includes(v)))continue;
    const hit=audit.trianglePair(a.pts,b.pts);
    if(hit.transverse)pairs.push([a.i,b.i].sort((x,y)=>x-y));
  }
  const disposition=audit.selfAudit(doll,world);
  assert.equal(pairs.length,disposition.transverse,'pair localization differs from unchanged audit');
  return {pairs,disposition};
}
function describePair(pair){
  // 9 bodice row bands of 24 quads, with 4 bands missing two 6-quad
  // armholes. Each sleeve then contributes 20 sectors of 4 triangles.
  const [bodice,sleeve]=pair;
  return {faces:pair,bodiceRow:bodice>=96&&bodice<144?2:null,bodiceSector:bodice>=96&&bodice<144?Math.floor((bodice-96)/2):null,
    sleeveSide:sleeve>=336&&sleeve<416?'right':sleeve>=416&&sleeve<496?'left':null,
    sleeveSector:sleeve>=336&&sleeve<496?Math.floor(((sleeve-336)%80)/4):null,
    sleeveBand:sleeve>=336&&sleeve<496?((sleeve-336)%4<2?'armhole-middle':'middle-cuff'):null};
}
function verifyPlacement(reference,graded){
  const red=frozenRelease(),rejection=crossingPairs(red),pairs=rejection.pairs.map(describePair);
  console.log('FROZEN_RELEASE_LOCALIZATION '+JSON.stringify({source:RED,garment:RED_GARMENT,transverse:rejection.disposition.transverse,coplanar:rejection.disposition.coplanar,boundary:rejection.disposition.boundary,pairs}));
  assert.equal(rejection.disposition.transverse,8);
  assert.equal(rejection.disposition.coplanar,0);
  assert.equal(rejection.disposition.boundary,0);
  // Verify the source-based diagnosis before running the corrected solve.
  assert.ok(pairs.every(p=>p.bodiceRow===2&&p.sleeveSide&&p.sleeveSector<6&&
    (p.sleeveSide==='right'?[21,22,23,0,1,2]:[9,10,11,12,13,14]).includes(p.bodiceSector)),
    'frozen release has a crossing outside the underarm construction defect');
  assert.equal(pairs.filter(p=>p.sleeveSide==='right').length,4);
  assert.equal(pairs.filter(p=>p.sleeveSide==='left').length,4);
  for(const key of ['faces','seams','neck','hem','cuffs','mass','material','gravity','bodySpec','returnArm','parts'])assert.ok(same(graded[key],red[key]),key);
  assert.ok(same(trial.gradeMeasurements(red),trial.gradeMeasurements(graded)),'graded chest/seam measurements changed');
  const changed=new Set(),placement=[];
  const angle=api.pose(0,true).arm;
  for(let side=0;side<2;side++){
    const sign=side===0?1:-1,cuff=graded.cuffs[side];
    const along=[sign*Math.sin(angle),-Math.cos(angle),0],across=[sign*Math.cos(angle),Math.sin(angle),0];
    const seam=graded.seams[side*(graded.seams.length/2)+3][0];
    const gradeShift=api.sub(point(red.rest,seam),point(reference.rest,seam));
    const displacement=api.scale(across,api.dot(gradeShift,across));
    assert.ok(Math.abs(api.dot(displacement,along))<=1e-12,'sleeve axial length changed');
    const middleStart=cuff.at(-1)+1;
    for(let j=0;j<cuff.length;j++){
      const c=cuff[j],m=middleStart+j;
      assert.ok(close(api.sub(point(graded.rest,c),point(red.rest,c)),displacement),'cuff placement is not rigid');
      assert.ok(close(api.sub(point(graded.rest,m),point(red.rest,m)),api.scale(displacement,.52)),'sleeve mapping changed');
      changed.add(c);changed.add(m);
    }
    placement.push({side:sign,underarmGradeShift:gradeShift.map(round),cuffCrosswiseDisplacement:displacement.map(round),axialChange:round(api.dot(displacement,along))});
  }
  for(let id=0;id<graded.mass.length;id++)if(!changed.has(id))assert.ok(same(point(graded.rest,id),point(red.rest,id)),'bodice or seam rest point changed');
  assert.ok(same(trial.gradeMeasurements(graded),{chestCircumference:3.5315651,armholes:[2.5729996,2.5729996]}),'grade increment drift');
  console.log('PLACEMENT_CORRECTION '+JSON.stringify({frozenGrade:trial.gradeMeasurements(red),correctedGrade:trial.gradeMeasurements(graded),placement}));
}
module.exports={verifyPlacement};
