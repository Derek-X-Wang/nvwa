'use strict';
const assert=require('node:assert/strict');

// Pure arithmetic on copied body-frame points. Nothing here sees a live state.
const LIMIT=.0054;
const COMPARISONS=[['hold-end',1200,1620],['after-lowering',1200,2040],['full-return',300,2940]];
const COLLAR=[186,187,188,196,197,198,199,200,208,209];

// Interior bodice vertices, from connectivity alone. A bodice vertex is
// interior when it lies on no open boundary loop and on no armhole seam.
function mask(doll) {
  const bodiceEnd=Math.max(...doll.neck),seam=new Set(doll.seams.flat());
  const hem=new Set(doll.hem),neck=new Set(doll.neck);
  const open=new Set(doll.edges.filter(e=>e.opposite.length===1).flatMap(e=>[e.a,e.b]));
  const ids=[];
  for(let id=0;id<=bodiceEnd;id++)if(!open.has(id)&&!seam.has(id))ids.push(id);
  // The open bodice boundary is exactly the neckline and hem; every face
  // that touches a mask vertex is a bodice face.
  assert.deepEqual([...open].filter(id=>id<=bodiceEnd).sort((a,b)=>a-b),[...hem,...neck].sort((a,b)=>a-b));
  const inside=new Set(ids);
  assert.ok(doll.faces.filter(f=>f.some(id=>inside.has(id))).every(f=>f.every(id=>id<=bodiceEnd)));
  assert.deepEqual([bodiceEnd,hem.size,neck.size,seam.size,ids.length],[209,24,24,40,122]);
  return ids;
}
function witnesses(doll) {
  const maxX=Math.max(...doll.neck.map(id=>Math.abs(doll.rest[3*id])));
  const ids=doll.neck.filter(id=>Math.abs(doll.rest[3*id])>=maxX*Math.cos(Math.PI/6)-1e-12).sort((a,b)=>a-b);
  assert.deepEqual(ids,COLLAR);
  return ids.map(id=>({id,side:doll.rest[3*id]>0?'right':'left'}));
}
const mean=values=>values.reduce((s,v)=>s+v,0)/values.length;
const rms=values=>Math.sqrt(mean(values.map(v=>v*v)));

// Unweighted least-squares rotation and translation in the frontal X/Y plane.
function fit(before,after,ids) {
  const a=[0,1].map(k=>mean(ids.map(id=>before[id][k])));
  const b=[0,1].map(k=>mean(ids.map(id=>after[id][k])));
  let along=0,across=0;
  for(const id of ids) {
    const p=[before[id][0]-a[0],before[id][1]-a[1]],q=[after[id][0]-b[0],after[id][1]-b[1]];
    along+=p[0]*q[0]+p[1]*q[1];
    across+=p[0]*q[1]-p[1]*q[0];
  }
  const angle=Math.atan2(across,along),c=Math.cos(angle),s=Math.sin(angle);
  const rigid=p=>[b[0]+c*(p[0]-a[0])-s*(p[1]-a[1]),b[1]+s*(p[0]-a[0])+c*(p[1]-a[1])];
  const slide=p=>[p[0]+b[0]-a[0],p[1]+b[1]-a[1]];
  const residual=map=>{
    const d=ids.map(id=>{const q=map(before[id]);return [after[id][0]-q[0],after[id][1]-q[1]];});
    const size=d.map(v=>Math.hypot(...v)),worst=size.indexOf(Math.max(...size));
    return {rmsXY:rms(size),rmsX:rms(d.map(v=>v[0])),rmsY:rms(d.map(v=>v[1])),maxXY:size[worst],maxVertex:ids[worst]};
  };
  return {angle,center:a,translation:[b[0]-a[0],b[1]-a[1]],rigid,slide,
    training:{rigid:residual(rigid),translation:residual(slide)}};
}
function compare(before,after,ids,collar,hem) {
  const f=fit(before,after,ids);
  const row=id=>({actual:after[id][0]-before[id][0],
    rigid:f.rigid(before[id])[0]-before[id][0],translation:f.slide(before[id])[0]-before[id][0]});
  const group=list=>{
    const rows=list.map(row),m=Object.fromEntries(['actual','rigid','translation'].map(k=>[k,mean(rows.map(r=>r[k]))]));
    return {...m,rigidError:m.rigid-m.actual,translationError:m.translation-m.actual,
      miss:Math.abs(m.rigid-m.actual)>LIMIT};
  };
  return {angleDegrees:f.angle*180/Math.PI,maskCenter:f.center,maskTranslation:f.translation,training:f.training,
    heldOut:{collar:group(collar.map(w=>w.id)),hem:group(hem)},
    collarWitnesses:collar.map(w=>{const r=row(w.id);
      return {...w,...r,rigidError:r.rigid-r.actual,translationError:r.translation-r.actual};})};
}
function decide(comparisons) {
  const means=comparisons.flatMap(c=>['collar','hem'].map(k=>c.heldOut[k]));
  assert.equal(means.length,6);
  assert.ok(means.every(m=>Number.isFinite(m.rigidError)));
  const misses=means.filter(m=>m.miss).length;
  return {misses,of:6,verdict:misses?'REJECTED':'CONSISTENT KINEMATICS ONLY'};
}

// Arithmetic controls on made-up motion, before any physics.
function controls(doll,ids,collar) {
  const rest=Array.from({length:doll.mass.length},(_,id)=>Array.from(doll.rest.slice(3*id,3*id+3)));
  const angle=.05,shift=[.01,-.02],c=Math.cos(angle),s=Math.sin(angle);
  const moved=rest.map(([x,y,z],id)=>[c*x-s*y+shift[0],s*x+c*y+shift[1],z+.01*Math.sin(id)]);
  const exact=compare(rest,moved,ids,collar,doll.hem);
  assert.ok(Math.abs(exact.angleDegrees*Math.PI/180-angle)<1e-12);
  assert.ok(exact.training.rigid.rmsXY<1e-12);
  assert.ok(exact.collarWitnesses.every(w=>Math.abs(w.rigidError)<1e-12));
  // Sign: a positive angle moves the collar toward -X relative to the hem.
  assert.ok(exact.heldOut.collar.actual<exact.heldOut.hem.actual);
  assert.equal(decide([exact,exact,exact]).misses,0);
  // Held-out motion never enters the fit, and the limit is applied as stated.
  const offset=(list,dx)=>moved.map((p,id)=>list.includes(id)?[p[0]+dx,p[1],p[2]]:p);
  for(const [list,name] of [[COLLAR,'collar'],[doll.hem,'hem']]) for(const sign of [-1,1]) {
    const under=compare(rest,offset(list,sign*.0053),ids,collar,doll.hem);
    const over=compare(rest,offset(list,sign*.0055),ids,collar,doll.hem);
    assert.equal(over.angleDegrees,exact.angleDegrees);
    assert.equal(under.heldOut[name].miss,false);
    assert.equal(over.heldOut[name].miss,true);
    assert.equal(decide([exact,over,exact]).verdict,'REJECTED');
  }
  return {rigidRecovered:true,heldOutIndependent:true,limitChecked:LIMIT};
}
module.exports={LIMIT,COMPARISONS,mask,witnesses,compare,decide,controls};
