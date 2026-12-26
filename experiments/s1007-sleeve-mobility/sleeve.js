'use strict';
const assert=require('node:assert/strict');
const BASE=.075,VALUE=.15;

// Name every stretch constraint by where it lies. The changed ones join two
// different rings of one sleeve panel: 'length' (straight) and 'bias'.
function classify(pinned,doll) {
  const {edgeKey}=pinned.cloth,bodiceEnd=Math.max(...doll.neck),ring=20;
  assert.deepEqual([doll.edges.length,doll.bends.length,doll.faces.length,doll.seams.length],[788,700,496,40]);
  const seam=new Set(doll.seams.map(([a,b])=>edgeKey(a,b)));
  const neck=new Set(doll.neck.map((id,i)=>edgeKey(id,doll.neck[(i+1)%doll.neck.length])));
  const level=new Map(),straight=new Set();
  doll.cuffs.forEach((cuff,side)=>{
    assert.equal(cuff.length,ring);
    for(let j=0;j<ring;j++) {
      const middle=cuff[0]+ring+j,loop=doll.seams[side*ring+j][0];
      assert.equal(cuff[j],cuff[0]+j);
      assert.ok(loop<=bodiceEnd);
      level.set(cuff[j],[side,2]);level.set(middle,[side,1]);
      straight.add(edgeKey(loop,middle));straight.add(edgeKey(middle,cuff[j]));
    }
  });
  assert.equal(level.size,doll.mass.length-bodiceEnd-1);
  const names=['right','left'],groups={},selected=[];
  doll.edges.forEach((e,i)=>{
    const key=edgeKey(e.a,e.b),ends=[level.get(e.a),level.get(e.b)].filter(Boolean);
    let name;
    if(!ends.length)name=seam.has(key)?'seam':neck.has(key)?'neck':'bodice';
    else {
      const side=ends[0][0];
      assert.ok(ends.every(v=>v[0]===side));
      const levels=[e.a,e.b].map(id=>level.get(id)?.[1]??0);
      if(levels[0]===levels[1])name=names[side]+(levels[0]===1?'Middle':'Cuff');
      else {
        assert.equal(Math.abs(levels[0]-levels[1]),1);
        assert.equal(e.opposite.length,2);
        assert.equal(e.compliance,undefined);
        name=names[side]+(straight.has(key)?'Length':'Bias');
        selected.push(i);
      }
    }
    (groups[name]??=[]).push(i);
  });
  const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
  for(const side of names)assert.deepEqual(['Length','Bias','Middle','Cuff'].map(k=>counts[side+k]),[40,40,20,20]);
  assert.equal(counts.seam,40);
  assert.equal(counts.neck,24);
  assert.equal(selected.length,160);
  return {groups,selected,counts};
}
function apply(doll,selected,value) {
  assert.ok(value===BASE||value===VALUE,'only the control value and the one preregistered value');
  for(const i of selected)doll.edges[i].compliance=value;
}
module.exports={BASE,VALUE,classify,apply};
