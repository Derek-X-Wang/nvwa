'use strict';
const assert=require('node:assert/strict');
const MU=.30;
const EPS=1e-12;

function contactModel(pinned) {
  const {add,sub,scale,dot,unit,fromLocal,closest,toLocal,SKIN,yawPoint}=pinned.api;
  const {point}=pinned.cloth;
  const norm=v=>Math.hypot(...v);
  const zero=()=>[0,0,0];
  const original=pinned.api.Doll.prototype.project;
  const source=original.toString();
  const seam='this.contact.up+=correction[1];this.contact.total+=Math.hypot(...correction);this.contact.faces++;';
  assert.equal(source.split(seam).length,2);
  const observed=source.replace(seam,seam+' respond(this,ids,part,w,q,rho,grad,weight,correction);');
  const dependencies={point,closest,toLocal,SKIN,add,scale,dot};
  // The normal projection body is exactly the pinned method, including
  // every early return, skin, barycentric normal correction, and accounting.
  function makeProject(respond) {
    const names=Object.keys(dependencies);
    return Function(...names,'respond','return ({'+observed+'}).project;')(
      ...names.map(name=>dependencies[name]),respond);
  }
  function barycentric(positions,ids,weights) {
    return ids.reduce((sum,id,i)=>add(sum,scale(point(positions,id),weights[i])),zero());
  }
  function tangent(previous,current,previousPart,currentPart,surface,gradient) {
    const oldSurface=fromLocal(surface,previousPart),newSurface=fromLocal(surface,currentPart);
    const offset=sub(previous,oldSurface);
    // Preserve the old skin offset under the support's rigid rotation, and
    // transport the underlying material surface with both pose and radii.
    const transportedOffset=previousPart.a.reduce((sum,axis,i)=>
      add(sum,scale(currentPart.a[i],dot(offset,axis))),zero());
    const relative=sub(current,add(newSurface,transportedOffset));
    const normal=unit(gradient);
    return sub(relative,scale(normal,dot(relative,normal)));
  }
  function freshStats(size) {
    return {active:0,responses:0,capped:0,normalMagnitude:0,tangentMagnitude:0,
      maximumRatio:0,maximumNormalLeak:0,maximumOppositionDot:0,
      maximumCorrection:0,vertices:new Uint8Array(size)};
  }
  function responder(mu,previousParts,stats) {
    return (doll,ids,part,w,q,rho,grad,weight,correction)=>{
      const normalMagnitude=weight*norm(correction);
      assert.ok(normalMagnitude>0&&Number.isFinite(normalMagnitude));
      stats.active++;
      stats.normalMagnitude+=normalMagnitude;
      for(let j=0;j<ids.length;j++)if(w[j]>0)stats.vertices[ids[j]]=1;
      if(mu===0)return;
      const previousPart=previousParts.get(part.name);
      assert.ok(previousPart);
      const previous=barycentric(doll.previous,ids,w);
      const current=barycentric(doll.positions,ids,w);
      const slip=tangent(previous,current,previousPart,part,scale(q,1/rho),grad);
      const length=norm(slip);
      if(length<=EPS)return;
      const cap=mu*normalMagnitude;
      const amount=Math.min(length,cap);
      const response=scale(slip,-amount/length);
      const magnitude=norm(response);
      const leak=Math.abs(dot(response,unit(grad)));
      const opposition=dot(response,slip);
      assert.ok(magnitude<=cap+EPS);
      assert.ok(leak<=EPS);
      assert.ok(opposition<=EPS);
      stats.responses++;
      if(length>cap)stats.capped++;
      stats.tangentMagnitude+=magnitude;
      stats.maximumRatio=Math.max(stats.maximumRatio,magnitude/normalMagnitude);
      stats.maximumCorrection=Math.max(stats.maximumCorrection,magnitude);
      stats.maximumNormalLeak=Math.max(stats.maximumNormalLeak,leak);
      stats.maximumOppositionDot=Math.max(stats.maximumOppositionDot,opposition);
      // Barycentric contact displacement is exactly response. Recompute
      // contact next sweep via the unmodified normal projector. No persistent
      // anchor, attraction, or correction after its early separation return.
      for(let j=0;j<ids.length;j++)for(let k=0;k<3;k++)
        doll.positions[3*ids[j]+k]+=w[j]*response[k]/weight;
    };
  }
  function projectFor(mu,previousParts,stats) {
    assert.ok(mu===0||mu===MU,'only matched zero and preregistered coefficient admitted');
    return makeProject(responder(mu,new Map(previousParts.map(p=>[p.name,p])),stats));
  }
  function syntheticControls() {
    const axes=[[1,0,0],[0,1,0],[0,0,1]],c=[0,0,0],radii=[1,1,1];
    const part={name:'synthetic',a:axes,c,radii,minR:1,lo:[-1,-1,-1],hi:[1,1,1]};
    const yaw=.48,translation=[.2,-.3,.4];
    const transform=p=>add(yawPoint(p,yaw),translation);
    const moved={...part,a:axes.map(a=>yawPoint(a,yaw)),c:translation,
      lo:translation.map(v=>v-1),hi:translation.map(v=>v+1)};
    const tri=[[-.12,.99,-.10],[.12,.99,-.10],[0,.99,.16]];
    const ids=[0,1,2];
    const fake=(current,previous)=>({positions:Float64Array.from(current.flat()),
      previous:Float64Array.from(previous.flat()),contact:{up:0,total:0,faces:0}});
    const run=(mu,current,previous,oldPart,currentPart)=>{
      const doll=fake(current,previous),stats=freshStats(3);
      projectFor(mu,[oldPart],stats).call(doll,ids,currentPart);
      return {doll,stats};
    };
    const rigid=run(MU,tri.map(transform),tri,part,moved);
    const rigidZero=run(0,tri.map(transform),tri,part,moved);
    assert.equal(rigid.stats.active,1);
    assert.equal(rigid.stats.responses,0);
    assert.deepEqual(rigid.doll,rigidZero.doll);
    const slidingPrevious=tri.map(p=>sub(p,[.08,0,0]));
    const slide=run(MU,tri,slidingPrevious,part,part);
    const slideZero=run(0,tri,slidingPrevious,part,part);
    const raw=fake(tri,slidingPrevious);
    original.call(raw,ids,part);
    assert.deepEqual(slideZero.doll,raw);
    assert.equal(slide.stats.active,1);
    assert.equal(slide.stats.responses,1);
    assert.equal(slide.stats.capped,1);
    assert.ok(slide.stats.maximumRatio<=MU+EPS);
    assert.deepEqual(slide.doll.contact,slideZero.doll.contact);
    // After actual contact, a subsequent separated face does not enter the
    // response hook, even when its previous positions were in contact.
    const separated=tri.map(p=>add(p,[0,.20,0]));
    const release=run(MU,separated,tri,part,part);
    const releaseZero=run(0,separated,tri,part,part);
    assert.equal(release.stats.active,0);
    assert.equal(release.stats.responses,0);
    assert.deepEqual(release.doll,releaseZero.doll);
    assert.deepEqual(release.doll.positions,Float64Array.from(separated.flat()));
    return {coefficient:MU,rigidNormalEvents:rigid.stats.active,rigidTangentialEvents:rigid.stats.responses,
      separatedNormalEvents:release.stats.active,separatedTangentialEvents:release.stats.responses,
      zeroMatchesOriginal:true,slidingMaximumRatio:slide.stats.maximumRatio};
  }
  return {projectFor,freshStats,syntheticControls};
}
module.exports={MU,contactModel};
