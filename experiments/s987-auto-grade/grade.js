'use strict';
// Measurement-driven grading of the frozen Stage 1 rib-neck pattern.
// All lengths are model units, with no anthropometric calibration.
const assert=require('node:assert/strict');
const api=require('../s955-doll/doll.js');
const cloth=require('../s939-cloth-touch/cloth.js');
const {RibDoll,RIB,dimensions:ribDimensions}=require('../s987-rib-neck/rib.js');
const old=require('../s987-rib-neck/trial.js');

const PLANES=Object.freeze({hip:-.51,waist:.16,chest:.64});
const BODY_FACTOR=1.30;
const SEGMENTS=4096;
const PATTERN_STATIONS=[
  [-.53,.515,.295,0],[-.34,.56,.32,.25],[-.15,.585,.33,.65],
  [.05,.59,.335,1],[.25,.635,.345,1],[.44,.685,.345,1],
  [.64,.71,.335,1],[.83,.63,.305,1],[.94,.43,.245,.35],
  [1.005,RIB.openingRadii[0],RIB.openingRadii[1],0],
].map(([y,x,z,weight])=>[y,x+.025*weight,z+.025*weight]);
const REFERENCE_BODY=old.BODY;
const BODY=Object.freeze(Object.fromEntries(Object.entries(REFERENCE_BODY).map(([name,[x,y,z]])=>
  [name,Object.freeze([x*BODY_FACTOR,y,z*BODY_FACTOR])])));
const {point,distance,edgeKey}=cloth;
const round=n=>Number(n.toFixed(7));
const smooth=t=>t*t*(3-2*t);

function polygonPerimeter(points){
  return points.reduce((sum,p,i)=>sum+Math.hypot(p[0]-points[(i+1)%points.length][0],p[1]-points[(i+1)%points.length][1]),0);
}
function measureBody(body,segments=SEGMENTS){
  // The horizontal section of each centered, vertical torso/chest/pelvis
  // ellipsoid is an ellipse. Their union is star-shaped in this plane.
  // Select the outermost radial point along every direction, excluding arms.
  const solids=api.bodyAt(0,true,body).filter(part=>['torso','upper chest','pelvis'].includes(part.name));
  return Object.fromEntries(Object.entries(PLANES).map(([name,y])=>{
    const sections=solids.flatMap(part=>{
      const level=(y-part.c[1])/part.radii[1];
      if(Math.abs(level)>=1)return [];
      const s=Math.sqrt(1-level*level);
      return [{name:part.name,x:part.radii[0]*s,z:part.radii[2]*s}];
    });
    const points=Array.from({length:segments},(_,i)=>{
      const angle=2*Math.PI*i/segments,c=Math.cos(angle),s=Math.sin(angle);
      const r=Math.max(...sections.map(e=>1/Math.hypot(c/e.x,s/e.z)));
      return [r*c,r*s];
    });
    return [name,{y,circumference:polygonPerimeter(points),width:2*Math.max(...sections.map(e=>e.x)),
      depth:2*Math.max(...sections.map(e=>e.z)),sections:sections.map(e=>e.name),segments}];
  }));
}

function gradeFunction(reference,target,neckY){
  const stations=Object.entries(PLANES).map(([name,y])=>({
    name,y,scale:target[name].circumference/reference[name].circumference,
  }));
  stations.push({name:'fixed rib opening',y:neckY,scale:1});
  assert.ok(stations.every(s=>Number.isFinite(s.scale)&&s.scale>0));
  assert.ok(stations.every((s,i)=>i===0||s.y>stations[i-1].y));
  function at(y){
    if(y<=stations[0].y)return stations[0].scale;
    if(y>=neckY)return 1;
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i];
      if(y<=b.y)return a.scale+(b.scale-a.scale)*smooth((y-a.y)/(b.y-a.y));
    }
    return 1;
  }
  return {stations,at};
}
const REFERENCE_MEASUREMENTS=measureBody(REFERENCE_BODY);
const MEASUREMENTS=measureBody(BODY);
const GRADE=gradeFunction(REFERENCE_MEASUREMENTS,MEASUREMENTS,PATTERN_STATIONS.at(-1)[0]);

function virtualRing(stations,y){
  if(y<=stations[0][0])return stations[0].slice(1);
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1],b=stations[i];
    if(y<=b[0]){
      const t=(y-a[0])/(b[0]-a[0]);
      return [a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])];
    }
  }
  return stations.at(-1).slice(1);
}
function ringSize([x,z]){
  const points=Array.from({length:24},(_,i)=>[x*Math.cos(2*Math.PI*i/24),z*Math.sin(2*Math.PI*i/24)]);
  return {width:2*x,depth:2*z,circumference:polygonPerimeter(points)};
}
function gradedStations(grade){
  return PATTERN_STATIONS.map(([y,x,z])=>[y,x*grade.at(y),z*grade.at(y)]);
}
function patternMeasurements(grade){
  const stations=grade?gradedStations(grade):PATTERN_STATIONS;
  return Object.fromEntries(Object.entries(PLANES).map(([name,y])=>[name,{y,...ringSize(virtualRing(stations,y))}]));
}
function reportMeasurements(){
  const section=(name)=>{
    const before=REFERENCE_MEASUREMENTS[name],after=MEASUREMENTS[name];
    return {...after,referenceCircumference:before.circumference,ratio:after.circumference/before.circumference,
      percentIncrease:100*(after.circumference/before.circumference-1)};
  };
  const before=patternMeasurements(null),after=patternMeasurements(GRADE);
  return {body:{reference:REFERENCE_MEASUREMENTS,auto:Object.fromEntries(Object.keys(PLANES).map(name=>[name,section(name)]))},
    gradingStations:GRADE.stations,virtualPattern:{before,after},
    baseBodySpec:REFERENCE_BODY,newBodySpec:BODY,measurementPlanes:PLANES,
    note:'Central ellipsoid-union cross-section, 4096 radial polygon segments; virtual uncut 24-sided pattern planes, not sewn/draped circumferences or centimeters.'};
}

// Cross-axis envelope of the actual bodice at the unchanged cuff's axial
// plane, computed directly from triangle/plane intersections. This carries
// the corrected S985 clearance forward even if the larger waist and chest
// move the lower bodice farther outward than the seam midpoint alone.
function cuffPlaneExtent(positions,faces,bodiceEnd,pivot,along,across,axial){
  let max=-Infinity;
  const consider=p=>{max=Math.max(max,api.dot(api.sub(p,pivot),across));};
  for(const ids of faces){
    if(ids.some(id=>id>bodiceEnd))continue;
    const pts=ids.map(id=>point(positions,id));
    const d=pts.map(p=>api.dot(api.sub(p,pivot),along)-axial);
    for(let i=0;i<3;i++){
      const j=(i+1)%3;
      if(Math.abs(d[i])<=1e-12)consider(pts[i]);
      if(d[i]*d[j]<0)consider(api.mix(pts[i],pts[j],d[i]/(d[i]-d[j])));
    }
  }
  assert.ok(Number.isFinite(max),'cuff axial plane does not intersect bodice');
  return max;
}
function sleevePlacement(original,doll,side){
  const sign=side===0?1:-1,angle=api.pose(0,true).arm;
  const across=[sign*Math.cos(angle),Math.sin(angle),0];
  const along=[sign*Math.sin(angle),-Math.cos(angle),0],pivot=[sign*.48,.65,0];
  const seamCount=doll.seams.length/2;
  const loop=doll.seams.slice(side*seamCount,(side+1)*seamCount).map(e=>e[0]);
  const cuff=doll.cuffs[side],midStart=cuff.at(-1)+1;
  const shift=api.sub(point(doll.rest,loop[3]),point(original,loop[3]));
  const projectedGrade=api.dot(shift,across);
  const axial=cuff.map(id=>api.dot(api.sub(point(original,id),pivot),along)).reduce((a,b)=>a+b,0)/cuff.length;
  const bodiceEnd=Math.max(...doll.neck);
  const oldExtent=cuffPlaneExtent(original,doll.faces,bodiceEnd,pivot,along,across,axial);
  const newExtent=cuffPlaneExtent(doll.rest,doll.faces,bodiceEnd,pivot,along,across,axial);
  const planeGrade=newExtent-oldExtent;
  const crossGrade=Math.max(projectedGrade,planeGrade);
  const displacement=api.scale(across,crossGrade);
  const oldCuffMin=Math.min(...cuff.map(id=>api.dot(api.sub(point(original,id),pivot),across)));
  return {loop,cuff,midStart,displacement,underarmShift:shift,axialShift:api.dot(displacement,along),
    axialPlane:axial,projectedGrade,planeGrade,oldBodiceExtent:oldExtent,newBodiceExtent:newExtent,
    oldPlaneMargin:oldCuffMin-oldExtent,newPlaneMargin:oldCuffMin+crossGrade-newExtent};
}
class AutoGradeDoll extends RibDoll {
  constructor(){
    super();
    const original=this.rest.slice(), bodiceEnd=Math.max(...this.neck);
    // The frozen mesh uses consecutive live bodice vertices followed by
    // each sewn sleeve's cuff/middle loops. The grade changes the horizontal
    // positions only, evaluated at the actual shaped rest vertex's height.
    for(let id=0;id<=bodiceEnd;id++){
      const factor=GRADE.at(original[3*id+1]);
      this.rest[3*id]=original[3*id]*factor;
      this.rest[3*id+2]=original[3*id+2]*factor;
    }
    // Inherit the corrected Stage 1 sleeve construction: shift the cuff
    // rigidly by the larger of the underarm projection and the measured
    // cuff-plane bodice extent change; retain at least the old plane margin.
    // Regenerate the middle loop at the original .52 seam-to-cuff mix.
    this.placement=[];
    for(let side=0;side<2;side++){
      const p=sleevePlacement(original,this,side);
      for(let i=0;i<p.cuff.length;i++){
        const c=p.cuff[i],m=p.midStart+i;
        this.rest.set(api.add(point(original,c),p.displacement),3*c);
        this.rest.set(api.mix(point(this.rest,p.loop[i]),point(this.rest,c),.52),3*m);
      }
      this.placement.push({side:side===0?'right':'left',underarmShift:p.underarmShift,
        cuffCrosswiseDisplacement:p.displacement,axialShift:p.axialShift,axialPlane:p.axialPlane,
        projectedGrade:p.projectedGrade,planeGrade:p.planeGrade,oldBodiceExtent:p.oldBodiceExtent,newBodiceExtent:p.newBodiceExtent,
        oldPlaneMargin:p.oldPlaneMargin,newPlaneMargin:p.newPlaneMargin});
    }
    this.patternChestCircumference=patternMeasurements(GRADE).chest.circumference;
    this.positions.set(this.rest);
    this.previous.set(this.rest);
    // Retain the rib rule, including intentional two-percent perimeter
    // pre-tension, and rebuild rest lengths from the new pattern.
    const neckEdges=new Set(this.neck.map((id,i)=>edgeKey(id,this.neck[(i+1)%this.neck.length])));
    for(const edge of this.edges){
      const isRim=neckEdges.has(edgeKey(edge.a,edge.b));
      edge.rest=distance(this.rest,edge.a,edge.b)*(isRim?RIB.edgeRestScale:1);
    }
    for(const bend of this.bends)bend.rest=distance(this.rest,bend.a,bend.b);
    this.bodySpec=BODY;
    this.parts=api.bodyAt(0,this.returnArm,this.bodySpec);
  }
}
function dimensions(doll){
  const auto=doll instanceof AutoGradeDoll;
  return {...ribDimensions(doll),virtualPattern:patternMeasurements(auto?GRADE:null),
    ...(auto?{sleevePlacement:doll.placement}:{}),
    cuffPerimeters:doll.cuffs.map(ids=>ids.reduce((sum,v,i)=>sum+distance(doll.rest,v,ids[(i+1)%ids.length]),0))};
}
function verifyGrade(reference,auto){
  const same=(a,b)=>assert.deepEqual(a,b);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,`${a} != ${b}`);
  // Three independent measurement perturbations demonstrate that each
  // ratio drives its own station, independent of the other two.
  for(const [name,y] of Object.entries(PLANES)){
    const perturbed=Object.fromEntries(Object.entries(MEASUREMENTS).map(([k,v])=>[k,
      {...v,circumference:v.circumference*(k===name?1.01:1)}]));
    const g=gradeFunction(REFERENCE_MEASUREMENTS,perturbed,1.005);
    close(g.at(y),GRADE.at(y)*1.01);
    for(const [other,height] of Object.entries(PLANES))if(other!==name)close(g.at(height),GRADE.at(height));
    close(g.at(1.005),1);
  }
  for(const body of [REFERENCE_BODY,BODY]){
    const coarse=measureBody(body),fine=measureBody(body,SEGMENTS*2);
    for(const name of Object.keys(PLANES))assert.ok(Math.abs(coarse[name].circumference-fine[name].circumference)<1e-5);
  }
  for(const name of ['chest','waist']){
    const ratio=MEASUREMENTS[name].circumference/REFERENCE_MEASUREMENTS[name].circumference;
    assert.ok(ratio>=1.295&&ratio<=1.305);
  }
  close(patternMeasurements(null).chest.circumference,reference.patternChestCircumference);
  assert.equal(Object.getPrototypeOf(AutoGradeDoll.prototype),RibDoll.prototype);
  assert.equal(auto.step,reference.step);
  assert.equal(auto.project,reference.project);
  for(const key of ['faces','seams','neck','hem','cuffs','mass','material','gravity','returnArm','velocity'])same(auto[key],reference[key]);
  same(auto.positions,auto.rest);same(auto.previous,auto.rest);
  const bodiceEnd=Math.max(...reference.neck),changed=new Set();
  for(let id=0;id<=bodiceEnd;id++){
    const before=point(reference.rest,id),after=point(auto.rest,id),factor=GRADE.at(before[1]);
    same(after,[before[0]*factor,before[1],before[2]*factor]);
    if(!before.every((x,i)=>x===after[i]))changed.add(id);
  }
  for(const id of reference.neck)same(point(auto.rest,id),point(reference.rest,id));
  const sleeveIds=new Set();
  for(let side=0;side<2;side++){
    const p=sleevePlacement(reference.rest,auto,side);
    close(p.axialShift,0);
    assert.ok(p.newPlaneMargin>=p.oldPlaneMargin-1e-12);
    for(let i=0;i<p.cuff.length;i++){
      const id=p.cuff[i],mid=p.midStart+i;
      same(point(auto.rest,id),api.add(point(reference.rest,id),p.displacement));
      same(point(auto.rest,mid),api.mix(point(auto.rest,p.loop[i]),point(auto.rest,id),.52));
      sleeveIds.add(id);sleeveIds.add(mid);
    }
  }
  assert.equal(sleeveIds.size+bodiceEnd+1,auto.mass.length);
  const rim=new Set(reference.neck.map((id,i)=>edgeKey(id,reference.neck[(i+1)%reference.neck.length])));
  for(let i=0;i<auto.edges.length;i++){
    const a=auto.edges[i],b=reference.edges[i],isRim=rim.has(edgeKey(a.a,a.b));
    same([a.a,a.b,a.opposite,a.compliance],[b.a,b.b,b.opposite,b.compliance]);
    close(a.rest,distance(auto.rest,a.a,a.b)*(isRim?RIB.edgeRestScale:1));
    if(isRim){assert.equal(a.compliance,RIB.stretchCompliance);close(a.rest,b.rest);}
  }
  for(let i=0;i<auto.bends.length;i++){
    const a=auto.bends[i],b=reference.bends[i];
    same([a.a,a.b],[b.a,b.b]);close(a.rest,distance(auto.rest,a.a,a.b));
  }
  const before=dimensions(reference),after=dimensions(auto);
  for(let i=0;i<2;i++)close(before.cuffPerimeters[i],after.cuffPerimeters[i]);
  for(const key of ['width','depth','geometricPerimeter','edgeTargetLength','edgeStretchCompliance','bodyStretchCompliance','bendCompliance'])close(before[key],after[key]);
  assert.ok(after.chestAndArmholes.chestCircumference>before.chestAndArmholes.chestCircumference);
  assert.ok(after.chestAndArmholes.armholes.every((n,i)=>n>before.chestAndArmholes.armholes[i]));
  for(const tick of [0,300,540,660,900,1080,1200,1320,1500]){
    const a=api.bodyAt(tick,true,REFERENCE_BODY),b=api.bodyAt(tick,true,BODY);
    assert.equal(a.length,b.length);
    for(let i=0;i<a.length;i++){
      if(['torso','upper chest'].includes(a[i].name)){
        same(a[i].c,b[i].c);same(a[i].a,b[i].a);close(a[i].radii[1],b[i].radii[1]);
      }else same(a[i],b[i]);
    }
  }
  return {before,after,gradedBodiceVertices:changed.size,sleeveVertices:sleeveIds.size,neckVertices:reference.neck.length};
}
module.exports={BODY,REFERENCE_BODY,PLANES,SEGMENTS,GRADE,MEASUREMENTS,REFERENCE_MEASUREMENTS,
  AutoGradeDoll,dimensions,measureBody,gradeFunction,patternMeasurements,reportMeasurements,verifyGrade,round};
