'use strict';

// Made-up inputs only; no wall body and no result of the experiment. Checks
// the lengthened cloth and the readouts before anything is computed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {BEND,seam,load,baseApi,lengthen,variantApi}=require('./long.cjs');
const R=require('./readout.cjs');
const {SEAMS,LONG_SEAMS,measure,between}=require('./check.cjs');
const [proof,cloth,auditRoot]=process.argv.slice(2).map(p=>path.resolve(p));
const base=baseApi(cloth,1),make=(api,options)=>new api.Cloth({mode:'flat',material:'cotton',...options});
const text=fs.readFileSync(path.join(proof,'experiments/97-s1008-wall-cloth/check.cjs'),'utf8');
for(const list of [SEAMS,LONG_SEAMS])list.reduce((s,[a,b])=>seam(s,a,b),text);

// No added rows: the same cloth, and the same bits after steps with contact on.
const plainStep=(c,steps)=>{for(let i=0;i<steps;i++){c.traceStep=()=>{};c.velocities[3*300+2]+=.3;c.step();}return c;};
const pinned=make(base),zero=make(lengthen(base,0));
for(const k of ['rest','positions','baseMass','inverseMass','faces','bends','cells'])assert.deepEqual(zero[k],pinned[k],k);
assert.deepEqual([...zero.edges],[...pinned.edges]);
plainStep(pinned,60);plainStep(zero,60);
assert.deepEqual(zero.positions,pinned.positions);assert.deepEqual(zero.velocities,pinned.velocities);
// The bend seam itself changes nothing at factor 1, and does act at factor 2.
const file=path.join(cloth,'experiments/s939-cloth-touch/cloth.js');
const one=plainStep(make(load(file,[[BEND,`(${BEND}) * 1`]])),60),two=plainStep(make(baseApi(cloth,2)),60);
assert.deepEqual(one.positions,pinned.positions);assert.notDeepEqual(two.positions,pinned.positions);

const longApi=variantApi(cloth,'long'),long=make(longApi),n=33*21;
assert.equal(long.positions.length,3*n);assert.equal(long.faces.length,2*32*20);
assert.deepEqual(long.faces.slice(0,800),make(base).faces);
assert.deepEqual([...long.edges.keys()].slice(0,pinned.edges.size),[...pinned.edges.keys()]);
assert.deepEqual(long.rest.slice(0,3*441),make(base).rest);
assert.ok([...long.edges.values()].every(e=>Math.abs(base.distance(long.rest,e.a,e.b)/e.rest-1)<1e-12));
assert.ok(Math.abs(long.rest[3*(n-1)+1]-(1.2-3.84))<1e-12);
assert.equal(long.bends.length,33*19+31*21);
assert.equal([...long.baseMass].filter(x=>x===0).length,21);assert.equal(longApi.index(20,3),32*21+3);assert.equal(longApi.index(19,3),19*21+3);
plainStep(long,60);assert.ok(long.positions.every(Number.isFinite));
// The contact recorder only reads.
const loadOut=new Float64Array(3*n),watched=plainStep(make(variantApi(cloth,'long',{loadOut,window:[0,60]})),60);
assert.deepEqual(watched.positions,long.positions);

// A round bend is all gross; one crease is mostly local.
const flat=make(longApi),grid=f=>Array.from({length:n},(_,v)=>f(flat.rest[3*v],Math.floor(v/21)*.12));
const round=R.bending(grid((x,s)=>[x,Math.cos(s/2)*2,Math.sin(s/2)*2]),flat.faces,33).filter(b=>b.line==='down');
assert.ok(round.every(b=>Math.abs(b.turn-.06*180/Math.PI)<.03&&Math.abs(b.local)<.03),'round bend');
const bent=R.bending(grid((x,s)=>s<=1.2?[x,-s,0]:[x,-1.2-(s-1.2)*Math.cos(.7),-(s-1.2)*Math.sin(.7)]),flat.faces,33);
const peak=bent.filter(b=>b.line==='down').sort((a,b)=>Math.abs(b.local)-Math.abs(a.local))[0];
assert.equal(peak.row,10);assert.ok(Math.abs(Math.abs(peak.turn)-.7*180/Math.PI)<.5&&Math.abs(peak.local/peak.turn-6/7)<1e-6,'crease');
assert.ok(Math.max(...bent.filter(b=>b.line==='across').map(b=>Math.abs(b.turn)))<1e-9);

// Two made-up balls behind a sheet: the whole reporting path.
const points=[],bodies=[['lower',-.8,1],['upper',.9,.5]].map(([name,up,r])=>{
  const at=points.length,faces=[],m=12;
  for(let i=0;i<=m;i++)for(let j=0;j<m;j++){const a=Math.PI*i/m,b=2*Math.PI*j/m;points.push([r*Math.sin(a)*Math.sin(b),up+r*Math.cos(a),r+r*Math.sin(a)*Math.cos(b)]);}
  for(let i=0;i<m;i++)for(let j=0;j<m;j++){const p=at+i*m+j,q=at+i*m+(j+1)%m;if(i<m-1)faces.push([p,p+m,q+m]);if(i>0)faces.push([p,q+m,q]);}
  return {name,faces};
});
const meta={count:points.length,bodies},frames=new Float64Array(1141*3*points.length);
for(let t=0;t<=1140;t++)frames.set(points.flat(),t*3*points.length);
const s=R.section(meta,frames,480);
assert.ok(Math.abs(s.up+.8)<1e-9&&Math.abs(s.out-2)<1e-9&&Math.abs(s.bottom+1.8)<1e-9);
const synthetic=(api,rows,shift)=>{
  const count=rows*21,history=new Float64Array(1141*3*count);
  for(let t=0;t<=1140;t++)for(let v=0;v<count;v++)history.set([(v%21)*.12-1.2,1.95-Math.floor(v/21)*.12,2.01+shift],3*(t*count+v));
  const arm={history,vertices:count};
  return {frames,meta,api,arms:{moving:arm,static:arm},loads:rows>21?{moving:new Float64Array(3*count).fill(1),static:new Float64Array(3*count)}:null};
};
const auditApi=require(path.join(auditRoot,'experiments/s955-doll/audit.js')),print=console.log,lines=[];
console.log=(...a)=>lines.push(a.join(' '));
let a,b;
try{const x=synthetic(base,21,0),y=synthetic(longApi,33,.1);a=measure('made-up short',x,auditApi);b=measure('made-up long',y,auditApi);between('made-up',y,x);}finally{console.log=print;}
assert.ok(Math.abs(b.held.hem.belowSection-(-.8-(1.95-3.84)))<1e-9);assert.ok(a.held.hem.belowSection<0);
assert.ok(a.held.touchingPoints>0&&b.held.touchingPoints===0);assert.equal(b.held.bends.folds.free,0);
const front=JSON.parse(lines.find(l=>/^COVER.*made-up long/.test(l)).slice(6)).front;assert.ok(front.lower===1&&front.upper===1);
assert.ok(lines.every(l=>!/null,|NaN/.test(l)),lines.find(l=>/null,|NaN/.test(l)));
console.log('SELFTEST pass, made-up inputs only',lines.length,'report lines');
