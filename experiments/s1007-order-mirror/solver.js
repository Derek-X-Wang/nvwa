'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');

// The pinned integration with only its loop sources injectable. The text
// check below fails if anything but those four sources differs.
function orderedIntegration(pinned,projectDistance,projectSelfContacts) {
  const {DT}=pinned.api;
  function step(parts,order) {
      this.previous.set(this.positions);this.tick++;this.parts=parts;
      this.contact={up:0,total:0,faces:0};
      for(let i=0;i<this.positions.length;i++){
        if(i%3===1)this.velocity[i]-=this.gravity*DT;
        this.positions[i]+=this.velocity[i]*DT;
      }
      for(const e of this.edges)e.lambda=0;
      for(const e of this.bends)e.lambda=0;
      for(let i=0;i<8;i++) {
        for(const e of order.edges)projectDistance(this.positions,this.mass,e,e.compliance??this.material.stretch);
        for(const e of order.bends)projectDistance(this.positions,this.mass,e,this.material.bend);
        if(i>=5)projectSelfContacts(this.positions,this.previous,this.mass,this.faces);
        for(const f of order.faces)for(const part of order.parts) this.project(f,part);
      }
      for(let i=0;i<this.positions.length;i++)this.velocity[i]=(this.positions[i]-this.previous[i])/DT*.965;
  }
  const normalize=source=>source.replace(/\s/g,'');
  let text=step.toString();
  for(const [from,to] of [['function step(parts,order)','step()'],
    ['this.parts=parts;','this.parts=bodyAt(this.tick,this.returnArm,this.bodySpec);'],
    ['order.edges','this.edges'],['order.bends','this.bends'],
    ['order.faces','this.faces'],['order.parts','this.parts']]) {
    assert.equal(text.split(from).length,2,from);
    text=text.replace(from,()=>to);
  }
  assert.equal(normalize(text),normalize(pinned.rib.RibDoll.prototype.step.toString()));
  return (doll,input,next,order)=>{
    assert.equal(next.edges.length,doll.edges.length);
    assert.equal(next.bends.length,doll.bends.length);
    doll.edges.forEach((e,i)=>{e.rest=next.edges[i];});
    doll.bends.forEach((e,i)=>{e.rest=next.bends[i];});
    step.call(doll,input.parts,order);
  };
}
const natural=(doll,parts)=>({edges:doll.edges,bends:doll.bends,faces:doll.faces,parts});
const reversed=(doll,parts)=>({edges:[...doll.edges].reverse(),bends:[...doll.bends].reverse(),
  faces:[...doll.faces].reverse(),parts:[...parts].reverse()});

// Same complete-state digest as the recorded 51993100805 fingerprints.
function digest(doll) {
  const hash=createHash('sha256');
  for(const a of [doll.positions,doll.previous,doll.velocity])
    hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));
  const values=[doll.tick,doll.contact.up,doll.contact.total,doll.contact.faces];
  for(const list of [doll.edges,doll.bends])for(const e of list)values.push(e.rest,e.lambda);
  for(const p of doll.parts)values.push(...p.c,...p.radii,...p.a.flat(),...p.lo,...p.hi,p.minR);
  const packed=Float64Array.from(values);
  hash.update(Buffer.from(packed.buffer,packed.byteOffset,packed.byteLength));
  return hash.digest('hex');
}

const flipName=name=>name.startsWith('-1 ')?name.slice(1):name.startsWith('1 ')?'-'+name:name;

// Material reflection x -> -x: vertex id goes to partner sigma[id].
function mirrorMap(pinned,doll) {
  const {edgeKey}=pinned.cloth,n=doll.mass.length,sigma=[],TOL=1e-12;
  let restError=0;
  for(let id=0;id<n;id++) {
    let best=-1,gap=Infinity;
    for(let to=0;to<n;to++) {
      const d=Math.hypot(doll.rest[3*to]+doll.rest[3*id],doll.rest[3*to+1]-doll.rest[3*id+1],
        doll.rest[3*to+2]-doll.rest[3*id+2]);
      if(d<gap){gap=d;best=to;}
    }
    assert.ok(gap<=TOL,`rest vertex ${id} has no mirror partner (${gap})`);
    restError=Math.max(restError,gap);
    sigma.push(best);
  }
  sigma.forEach((to,from)=>assert.equal(sigma[to],from));
  const image=ids=>ids.map(id=>sigma[id]);
  const sorted=ids=>[...ids].sort((a,b)=>a-b);
  const keyed=(a,b)=>edgeKey(sigma[a],sigma[b]);
  const edgeAt=new Map(doll.edges.map((e,i)=>[edgeKey(e.a,e.b),i]));
  assert.equal(edgeAt.size,doll.edges.length);
  const edges=doll.edges.map(e=>edgeAt.get(keyed(e.a,e.b)));
  assert.equal(new Set(edges).size,doll.edges.length);
  assert.ok(edges.every(Number.isInteger));
  edges.forEach((j,i)=>assert.equal(doll.edges[j].compliance,doll.edges[i].compliance));
  // Bends were created from the interior edges, in edge order.
  const interior=doll.edges.flatMap((e,i)=>e.opposite.length===2?[i]:[]);
  assert.equal(interior.length,doll.bends.length);
  const bendAt=new Map(interior.map((edge,i)=>[edge,i]));
  const bends=interior.map(edge=>bendAt.get(edges[edge]));
  assert.equal(new Set(bends).size,doll.bends.length);
  bends.forEach((j,i)=>assert.equal(edgeKey(doll.bends[j].a,doll.bends[j].b),keyed(doll.bends[i].a,doll.bends[i].b)));
  const faceKey=ids=>sorted(ids).join(':'),faces=new Set(doll.faces.map(faceKey));
  assert.equal(faces.size,doll.faces.length);
  assert.ok(doll.faces.every(f=>faces.has(faceKey(image(f)))));
  const seams=new Set(doll.seams.map(([a,b])=>edgeKey(a,b)));
  assert.ok(doll.seams.every(([a,b])=>seams.has(keyed(a,b))));
  assert.deepEqual(sorted(image(doll.neck)),sorted(doll.neck));
  assert.deepEqual(sorted(image(doll.hem)),sorted(doll.hem));
  assert.deepEqual(sorted(image(doll.cuffs[0])),sorted(doll.cuffs[1]));
  sigma.forEach((to,from)=>assert.equal(doll.mass[to],doll.mass[from]));
  function targetError(next) {
    let worst=0;
    edges.forEach((j,i)=>{worst=Math.max(worst,Math.abs(next.edges[j]-next.edges[i]));});
    bends.forEach((j,i)=>{worst=Math.max(worst,Math.abs(next.bends[j]-next.bends[i]));});
    assert.ok(worst<=TOL,'rest targets are not mirror symmetric');
    return worst;
  }
  function reflect(source) {
    const out=new Float64Array(source.length);
    for(let id=0;id<n;id++) {
      const to=3*sigma[id];
      out[to]=-source[3*id];out[to+1]=source[3*id+1];out[to+2]=source[3*id+2];
    }
    return out;
  }
  // The mirrored image of the natural sequence, on the unchanged mesh.
  const relabelled=(live,parts)=>({edges:edges.map(j=>live.edges[j]),bends:bends.map(j=>live.bends[j]),
    faces:live.faces.map(image),parts:parts.map(p=>parts.find(q=>q.name===flipName(p.name)))});
  const relabelledSelf=(p,previous,mass,meshFaces)=>{
    const q=reflect(p);
    pinned.cloth.projectSelfContacts(q,reflect(previous),mass,meshFaces);
    p.set(reflect(q));
  };
  return {sigma,restError,targetError,reflect,relabelled,relabelledSelf,
    counts:{vertices:n,edges:edges.length,bends:bends.length,faces:faces.size,seams:seams.size}};
}

function bodyMirrorError(original,mirrored) {
  let worst=0;
  const close=(a,b)=>{worst=Math.max(worst,Math.abs(a-b));};
  const shape=(p,i,j)=>p.a.reduce((sum,axis,k)=>sum+p.radii[k]**2*axis[i]*axis[j],0);
  assert.equal(original.length,mirrored.length);
  for(const p of original) {
    const q=mirrored.find(other=>other.name===flipName(p.name));
    assert.ok(q);
    assert.deepEqual(q.radii,p.radii);
    for(let i=0;i<3;i++) {
      close(q.c[i],(i===0?-1:1)*p.c[i]);
      for(let j=0;j<3;j++)close(shape(q,i,j),((i===0)!==(j===0)?-1:1)*shape(p,i,j));
    }
    close(q.lo[0],-p.hi[0]);close(q.hi[0],-p.lo[0]);
    for(const i of [1,2]){close(q.lo[i],p.lo[i]);close(q.hi[i],p.hi[i]);}
  }
  assert.ok(worst<=1e-12,'body parts are not an exact reflection');
  return worst;
}
module.exports={orderedIntegration,natural,reversed,digest,mirrorMap,bodyMirrorError};
