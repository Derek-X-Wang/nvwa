'use strict';

// One local edging change to the corrected S985 cut. The base constructor
// retains every historical seam, the cuff placement, and all other parameters.
const api = require('../s955-doll/doll.js');
const cloth = require('../s939-cloth-touch/cloth.js');
const old = require('../s985-fuller-size/trial.js');
const sleeve = require('../s974-sleeve/trial.js');
const assert = require('node:assert/strict');

const RIB = Object.freeze({
  originalRadii: [.235, .215],
  openingRadii: [.225, .205],
  edgeRestScale: .98,
  stretchCompliance: .055,
});
const {DT, bodyAt} = api;
const {distance, edgeKey, projectDistance, projectSelfContacts} = cloth;

class RibDoll extends api.Doll {
  constructor() {
    super({...sleeve.CONDITIONS.combined, bodySpec:old.BODY, returnArm:old.RETURN_ARM, fullerGrade:true});
    const neckEdges = new Set(this.neck.map((id,i)=>edgeKey(id,this.neck[(i+1)%this.neck.length])));
    for (const id of this.neck) {
      this.rest[id*3] *= RIB.openingRadii[0]/RIB.originalRadii[0];
      this.rest[id*3+2] *= RIB.openingRadii[1]/RIB.originalRadii[1];
    }
    this.positions.set(this.rest);
    this.previous.set(this.rest);
    for (const edge of this.edges) {
      edge.rest = distance(this.rest,edge.a,edge.b);
      if (neckEdges.has(edgeKey(edge.a,edge.b))) {
        edge.rest *= RIB.edgeRestScale;
        edge.compliance = RIB.stretchCompliance;
      }
    }
    for (const bend of this.bends) bend.rest = distance(this.rest,bend.a,bend.b);
  }

  // Byte-for-byte original integration, except for the boundary edge's
  // explicitly specified compliance. Collider and contact solver are inherited.
  step() {
      this.previous.set(this.positions);this.tick++;this.parts=bodyAt(this.tick,this.returnArm,this.bodySpec);
      this.contact={up:0,total:0,faces:0};
      for(let i=0;i<this.positions.length;i++){
        if(i%3===1)this.velocity[i]-=this.gravity*DT;
        this.positions[i]+=this.velocity[i]*DT;
      }
      for(const e of this.edges)e.lambda=0;
      for(const e of this.bends)e.lambda=0;
      for(let i=0;i<8;i++) {
        for(const e of this.edges)projectDistance(this.positions,this.mass,e,e.compliance??this.material.stretch);
        for(const e of this.bends)projectDistance(this.positions,this.mass,e,this.material.bend);
        if(i>=5)projectSelfContacts(this.positions,this.previous,this.mass,this.faces);
        for(const f of this.faces)for(const part of this.parts) this.project(f,part);
      }
      for(let i=0;i<this.positions.length;i++)this.velocity[i]=(this.positions[i]-this.previous[i])/DT*.965;
  }
}

function dimensions(doll) {
  const ids = doll.neck;
  const edgeLengths = new Map(doll.edges.map(e=>[edgeKey(e.a,e.b),e.rest]));
  const perimeter = ids.reduce((sum,id,i)=>sum+distance(doll.rest,id,ids[(i+1)%ids.length]),0);
  const restLength = ids.reduce((sum,id,i)=>sum+edgeLengths.get(edgeKey(id,ids[(i+1)%ids.length])),0);
  return {width:2*Math.max(...ids.map(id=>Math.abs(doll.rest[3*id]))),
    depth:2*Math.max(...ids.map(id=>Math.abs(doll.rest[3*id+2]))),
    geometricPerimeter:perimeter,edgeTargetLength:restLength,
    edgeStretchCompliance:doll.edges.find(e=>e.compliance!==undefined)?.compliance??doll.material.stretch,
    bodyStretchCompliance:doll.material.stretch,bendCompliance:doll.material.bend,
    chestAndArmholes:old.gradeMeasurements(doll)};
}

function verifyIsolation(original,rib) {
  const normalize = source=>source.replace(/\s/g,'');
  assert.equal(normalize(RibDoll.prototype.step.toString().replace('e.compliance??','')),
    normalize(api.Doll.prototype.step.toString()),'prototype integration changed outside edging compliance');
  const same = (a,b)=>assert.deepEqual(a,b);
  for (const key of ['faces','seams','neck','hem','cuffs','mass','material','gravity','bodySpec','returnArm','parts','velocity'])
    same(rib[key],original[key]);
  same(old.gradeMeasurements(rib),old.gradeMeasurements(original));
  const neck = new Set(original.neck);
  const edges = new Set(original.neck.map((id,i)=>edgeKey(id,original.neck[(i+1)%original.neck.length])));
  for(let id=0;id<original.mass.length;id++) {
    const before = Array.from(original.rest.slice(3*id,3*id+3));
    const after = Array.from(rib.rest.slice(3*id,3*id+3));
    const expected = neck.has(id)?[
      before[0]*(RIB.openingRadii[0]/RIB.originalRadii[0]),before[1],
      before[2]*(RIB.openingRadii[1]/RIB.originalRadii[1])]:before;
    same(after,expected);
  }
  same(rib.positions,rib.rest);
  same(rib.previous,rib.rest);
  assert.equal(rib.edges.length,original.edges.length);
  assert.equal(rib.bends.length,original.bends.length);
  for(let i=0;i<rib.edges.length;i++){
    const edge=rib.edges[i],before=original.edges[i],isRim=edges.has(edgeKey(edge.a,edge.b));
    same([edge.a,edge.b,edge.opposite],[before.a,before.b,before.opposite]);
    assert.equal(edge.rest,distance(rib.rest,edge.a,edge.b)*(isRim?RIB.edgeRestScale:1));
    assert.equal(edge.compliance,isRim?RIB.stretchCompliance:undefined);
    if(!neck.has(edge.a)&&!neck.has(edge.b))same(edge,before);
  }
  for(let i=0;i<rib.bends.length;i++){
    const bend=rib.bends[i],before=original.bends[i];
    same([bend.a,bend.b],[before.a,before.b]);
    assert.equal(bend.rest,distance(rib.rest,bend.a,bend.b));
    if(!neck.has(bend.a)&&!neck.has(bend.b))same(bend,before);
  }
  const before=dimensions(original),after=dimensions(rib);
  assert.ok(after.geometricPerimeter<before.geometricPerimeter);
  assert.ok(after.edgeTargetLength<after.geometricPerimeter);
  assert.ok(after.edgeStretchCompliance<before.edgeStretchCompliance);
  return {before,after,changedVertices:neck.size,edgingConstraints:edges.size};
}

module.exports = {RibDoll,RIB,dimensions,verifyIsolation};
