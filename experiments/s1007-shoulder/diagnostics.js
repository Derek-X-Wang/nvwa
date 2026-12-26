'use strict';
const assert = require('node:assert/strict');

function diagnostics(pinned) {
  const {sub, dot, cross, unit} = pinned.api;
  const {edgeKey} = pinned.cloth;
  const point = (array,id) => Array.from(array.subarray(3*id,3*id+3));
  const norm = p => Math.hypot(...p);
  const rms = values => Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
  const mean = values => values.reduce((sum,v)=>sum+v,0)/values.length;
  const degrees = angle => angle*180/Math.PI;
  const groups = new Map();
  let mesh;

  function topology(doll) {
    const seamKeys = new Set(doll.seams.map(([a,b])=>edgeKey(a,b)));
    const bodiceEnd = Math.max(...doll.neck);
    const hemIds = new Set(doll.hem);
    const seamSide = new Map();
    for (let side=0;side<2;side++) {
      const loop = doll.seams.slice(side*doll.seams.length/2,(side+1)*doll.seams.length/2);
      for (const [a,b] of loop) seamSide.set(edgeKey(a,b),side===0?'right':'left');
    }
    const hinges = doll.edges.filter(e=>e.opposite.length===2).map((e,i)=>{
      assert.deepEqual([doll.bends[i].a,doll.bends[i].b],e.opposite);
      const ids = [e.a,e.b,...e.opposite];
      const side = seamSide.get(edgeKey(e.a,e.b));
      const sleeve = ids.some(id=>id>bodiceEnd);
      const key = side ? side+'Seam' : sleeve ?
        (ids.some(id=>id>=doll.cuffs[1][0])?'leftSleeve':'rightSleeve') : 'bodice';
      const angle = positions => {
        const [a,b,c,d] = ids.map(id=>positions[id]);
        const edge = sub(b,a);
        const n1 = unit(cross(edge,sub(c,a)));
        const n2 = unit(cross(sub(d,a),edge));
        return degrees(Math.acos(Math.max(-1,Math.min(1,dot(n1,n2)))));
      };
      return {i, ids, key, angle, restAngle:angle(Array.from({length:doll.mass.length},(_,id)=>point(doll.rest,id)))};
    });
    assert.equal(hinges.filter(h=>h.key.endsWith('Seam')).length,seamKeys.size);
    const hemPairs = doll.hem.map(id=>{
      const outer=point(doll.rest,id);
      const neighbors=doll.edges.filter(e=>e.a===id||e.b===id).map(e=>e.a===id?e.b:e.a)
        .filter(other=>!hemIds.has(other));
      const angle = p => Math.atan2(p[2],p[0]);
      const diff = other => {
        const delta=angle(point(doll.rest,other))-angle(outer);
        return Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)));
      };
      const inner=neighbors.sort((a,b)=>diff(a)-diff(b))[0];
      assert.ok(Number.isInteger(inner));
      return [id,inner];
    });
    return {hinges,hemPairs};
  }

  function drape(doll,local) {
    const radial = p => Math.hypot(p[0],p[2]);
    const flare=mesh.hemPairs.map(([a,b])=>{
      // Relative to the adjacent upper material ring, positive is outward.
      const hem=local[a],upper=local[b];
      return degrees(Math.atan2(radial(hem)-radial(upper),upper[1]-hem[1]));
    });
    const bending={};
    for(const key of ['rightSeam','leftSeam','rightSleeve','leftSleeve','bodice']){
      const list=mesh.hinges.filter(h=>h.key===key);
      const angles=list.map(h=>h.angle(local));
      bending[key]={count:list.length,rmsAngle: rms(angles),
        rmsChangeFromPaper:rms(angles.map((a,i)=>a-list[i].restAngle)),
        rmsMultiplier:rms(list.map(h=>doll.bends[h.i].lambda)),
        maxMultiplier:Math.max(...list.map(h=>Math.abs(doll.bends[h.i].lambda)))};
    }
    // Constraint multiplier is a within-tick XPBD proxy, not a force or
    // direct attribution of the observed displacement.
    const witnessEdges=doll.edges.filter(e=>e.a===208||e.b===208).map(e=>({
      neighbor:e.a===208?e.b:e.a, lambda:e.lambda,
      ratio:norm(sub(local[e.a],local[e.b]))/e.rest}));
    const witnessBends=doll.bends.filter(e=>e.a===208||e.b===208).map(e=>({
      neighbor:e.a===208?e.b:e.a, lambda:e.lambda,
      ratio:norm(sub(local[e.a],local[e.b]))/e.rest}));
    return {hem:{meanSignedFlareDegrees:mean(flare),rmsFlareDegrees:rms(flare),
      maxOutwardDegrees:Math.max(...flare),outwardCount:flare.filter(x=>x>0).length,
      ringCount:flare.length}, bending, witnessEdges,witnessBends};
  }

  function observe(name,doll,phase,provider,view) {
    mesh ??= topology(doll);
    const key=name+'/'+phase.name;
    if(!groups.has(key))groups.set(key,{case:name,phase:phase.name,count:0,first:null,
      worst:[null,null],holdWorst:[null,null],holdCount:0,marks:[]});
    const group=groups.get(key);
    const local=view.metrics.localPositions(doll);
    const shoulders=view.metrics.shoulders(doll,local);
    const input=provider.at(doll.tick);
    const row={tick:doll.tick,armDegrees:degrees(input.pose.arm),
      yawDegrees:degrees(input.pose.yaw),shoulders};
    group.count++;
    if(shoulders.some(s=>!s.pass))group.first??=row;
    for(let i=0;i<2;i++){
      const margin=shoulders[i].margin;
      if(!group.worst[i]||margin<group.worst[i].shoulders[i].margin)group.worst[i]=row;
    }
    if(name==='gesture-shrink'&&doll.tick>=1440&&doll.tick<=1620){
      group.holdCount++;
      for(let i=0;i<2;i++){
        if(!group.holdWorst[i]||shoulders[i].margin<group.holdWorst[i].shoulders[i].margin)
          group.holdWorst[i]=row;
      }
    }
    const landmark = doll.tick===phase.start||doll.tick===phase.end||
      (name==='gesture-shrink'&&[1290,1326,1332,1337,1338,1344,1440,1530,1560,1620].includes(doll.tick))||
      group.first===row;
    if(landmark)group.marks.push({...row,witness208:local[208],...drape(doll,local)});
  }

  function report(name,phase) {
    const group=groups.get(name+'/'+phase);
    assert.ok(group);
    return group;
  }
  return {observe,report};
}
module.exports={diagnostics};
