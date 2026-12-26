'use strict';
const api = require('../s955-doll/doll.js');
const audit = require('../s955-doll/audit.js');
const cloth = require('../s939-cloth-touch/cloth.js');
const {add,sub,scale,dot,cross,yawPoint} = api;
const norm = p=>Math.hypot(...p);
const round = n=>Number(n.toFixed(7));
const point = (positions,id)=>Array.from(positions.subarray(3*id,3*id+3));
const localPositions = doll=>Array.from({length:doll.mass.length},(_,id)=>yawPoint(point(doll.positions,id),-api.pose(doll.tick,doll.returnArm).yaw));
const mean = points=>scale(points.reduce(add,[0,0,0]),1/points.length);
const vector = p=>p.map(round);

// Fixed landmarks, declared before solving. The neck-root surface, chest
// crown, and shoulder pivot are from the exact analytic body.
const SHOULDER = Object.freeze({
  neckRoot:[.165,.94,0], shoulderPivot:[.48,.65,0],
  chestCrownY:.95, neckHalfDepth:.155, shoulderRadius:.183,
  lateralArcDegrees:30,
  // An anatomical collar-support belt: neck-root to shoulder pivot, with
  // .025 side allowance, .05 below shoulder crown, and .12 above neck root.
  bounds:{lateral:[.140,.505],height:[.783,1.060],depth:[-.205,.205]},
  maxSupportGap:.09,
});

// Euclidean point-to-ellipsoid nearest point for an outside point, by the
// monotone Lagrange multiplier equation. A body penetration is already a
// hard crossing; an interior point uses its radial witness and negative gap.
function closestBodyPoint(p,part){
  const q = part.a.map(axis=>dot(sub(p,part.c),axis));
  const rr = part.radii.map(r=>r*r);
  const rho = norm(q.map((x,i)=>x/part.radii[i]));
  if(rho<1){
    const u = rho>1e-12?q.map((x,i)=>x/part.radii[i]/rho):[1,0,0];
    const closest=api.fromLocal(u,part);
    return {point:closest,gap:-norm(sub(p,closest)),interior:true};
  }
  const equation = lambda=>q.reduce((sum,x,i)=>sum+rr[i]*x*x/(rr[i]+lambda)**2,0)-1;
  let lo=0,hi=Math.max(...rr);
  while(equation(hi)>0)hi*=2;
  for(let i=0;i<48;i++){
    const mid=(lo+hi)/2;
    if(equation(mid)>0)lo=mid;else hi=mid;
  }
  const surface=q.map((x,i)=>rr[i]*x/(rr[i]+(lo+hi)/2)/part.radii[i]);
  const closest=api.fromLocal(surface,part);
  return {point:closest,gap:norm(sub(p,closest)),interior:false};
}

// Signed Euclidean distance to the rectangular envelope. A point within
// the box has positive distance to its nearest face. Outside, use the
// negative distance to its clamped nearest point on the envelope.
function boxWitness(p,bounds){
  const q=p.map((x,i)=>api.clamp(x,bounds[i][0],bounds[i][1]));
  const outside=norm(sub(p,q));
  if(outside>0)return {margin:-outside,point:q};
  let margin=Infinity,axis,face;
  for(let i=0;i<3;i++)for(const value of bounds[i]){
    if(Math.abs(p[i]-value)<margin){margin=Math.abs(p[i]-value);axis=i;face=value;}
  }
  q[axis]=face;
  return {margin,point:q};
}

function shoulders(doll,local){
  const yaw=api.pose(doll.tick,doll.returnArm).yaw;
  const maxX=Math.max(...doll.neck.map(id=>Math.abs(doll.rest[3*id])));
  const bounds=Object.values(SHOULDER.bounds);
  return [-1,1].map(sign=>{
    // Fixed material side at rest. Include the five vertices within 30°
    // of each lateral extreme, even if the neckline migrates across midline.
    const ids=doll.neck.filter(id=>sign*doll.rest[id*3]>=maxX*Math.cos(Math.PI/6)-1e-12);
    const supports=doll.parts.filter(p=>['neck','upper chest',`${sign} shoulder`].includes(p.name));
    let worst=null,closest=null;
    for(const id of ids){
      const p=local[id],q=[sign*p[0],p[1],p[2]],w=boxWitness(q,bounds);
      if(!worst||w.margin<worst.margin)worst={vertex:id,margin:w.margin,
        garmentPoint:p,envelopePoint:[sign*w.point[0],w.point[1],w.point[2]]};
      for(const part of supports){
        const body=closestBodyPoint(point(doll.positions,id),part);
        if(!closest||body.gap<closest.gap)closest={vertex:id,body:part.name,gap:body.gap,
          garmentPoint:p,bodyPoint:yawPoint(body.point,-yaw),interior:body.interior};
      }
    }
    const supportMargin=SHOULDER.maxSupportGap-closest.gap;
    const margin=Math.min(worst.margin,supportMargin);
    return {side:sign===-1?'left':'right',materialVertices:ids,pass:margin>=0&&!closest.interior,
      margin:round(margin),envelopeMargin:round(worst.margin),supportMargin:round(supportMargin),
      worstEnvelope:{...worst,margin:round(worst.margin),garmentPoint:vector(worst.garmentPoint),envelopePoint:vector(worst.envelopePoint)},
      closestSupport:{...closest,gap:round(closest.gap),garmentPoint:vector(closest.garmentPoint),bodyPoint:vector(closest.bodyPoint)}};
  });
}

// A free 3D triangle has no global signed area. Its material map loses
// rank only if its two image edges become collinear. Measure the minimum
// intrinsic area ratio along the actual linear segment between states.
// This is invariant under a common rigid translation/rotation of both
// endpoints. A normal pointing away from the rest normal is not a flip.
const AREA_FLOOR=1e-4;
function crossAt(coeff,t){
  const [a,b,c]=coeff;
  return a.map((x,i)=>x+t*(b[i]+t*c[i]));
}
function quadraticRoots(a,b,c){
  if(Math.abs(a)<1e-30)return Math.abs(b)<1e-30?[]:[-c/b];
  const d=b*b-4*a*c;
  if(d<0)return [];
  const q=-.5*(b+(b<0?-1:1)*Math.sqrt(d));
  return q===0?[-b/(2*a)]:[q/a,c/q];
}
function areaAlong(start,end,face,restArea){
  const [i,j,k]=face;
  const a=sub(point(start,j),point(start,i)), b=sub(point(start,k),point(start,i));
  const da=sub(sub(point(end,j),point(end,i)),a), db=sub(sub(point(end,k),point(end,i)),b);
  const coeff=[cross(a,b),add(cross(a,db),cross(da,b)),cross(da,db)];
  const [u,v,w]=coeff;
  // derivative of squared norm, divided by two
  const d=[dot(u,v),dot(v,v)+2*dot(u,w),3*dot(v,w),2*dot(w,w)];
  const deriv=t=>d[0]+t*(d[1]+t*(d[2]+t*d[3]));
  const intervals=[0,...quadraticRoots(3*d[3],2*d[2],d[1]).filter(t=>t>0&&t<1).sort((x,y)=>x-y),1];
  let minimum={ratio:Infinity,t:0};
  const consider=t=>{
    const ratio=norm(crossAt(coeff,t))/restArea;
    if(ratio<minimum.ratio)minimum={ratio,t};
  };
  for(const t of intervals)consider(t);
  for(let i=1;i<intervals.length;i++){
    let lo=intervals[i-1],hi=intervals[i],left=deriv(lo);
    if(left*deriv(hi)>=0)continue;
    // Derivative is monotone on each interval, so bisection finds every
    // interior extremum with a sign change, including an area minimum.
    for(let j=0;j<44;j++){
      const mid=(lo+hi)/2,value=deriv(mid);
      if(value===0){lo=hi=mid;break;}
      if(Math.sign(value)===Math.sign(left)){lo=mid;left=value;}else hi=mid;
    }
    consider((lo+hi)/2);
  }
  return minimum;
}

function elementData(doll){
  const restAreas=doll.faces.map(([a,b,c])=>norm(cross(sub(point(doll.rest,b),point(doll.rest,a)),sub(point(doll.rest,c),point(doll.rest,a)))));
  const seen = new Map(), neighbors=[];
  doll.faces.forEach((ids,i)=>{
    for(let k=0;k<3;k++){
      const key=cloth.edgeKey(ids[k],ids[(k+1)%3]);
      if(seen.has(key))neighbors.push([seen.get(key),i]);else seen.set(key,i);
    }
  });
  if(restAreas.some(a=>!Number.isFinite(a)||a<=1e-12))throw new Error('invalid rest element');
  return {restAreas,neighbors};
}
function pathAudit(doll,start,end,element){
  let minimum={ratio:Infinity,face:null,fraction:null},rankLoss=0;
  for(let face=0;face<doll.faces.length;face++){
    const m=areaAlong(start,end,doll.faces[face],element.restAreas[face]);
    if(m.ratio<=AREA_FLOOR)rankLoss++;
    if(m.ratio<minimum.ratio)minimum={ratio:m.ratio,face,fraction:m.t};
  }
  return {rankLoss,minimum:{...minimum,ratio:round(minimum.ratio),fraction:round(minimum.fraction)}};
}
function adjacentFoldover(doll,element){
  // Incident faces are excluded by the historical self audit. Here check
  // their positive-area coplanar overlap separately (a local foldover),
  // ignoring their shared edge contact and ordinary changes of dihedral.
  const world=Array.from({length:doll.mass.length},(_,id)=>point(doll.positions,id));
  const tris=doll.faces.map(ids=>ids.map(id=>world[id]));
  let count=0,firstPair=null;
  for(const [i,j] of element.neighbors){
    if(audit.trianglePair(tris[i],tris[j]).coplanar){count++;firstPair??=[i,j];}
  }
  return {count,firstPair};
}

const RECOVERY = Object.freeze({com:.05,hem:.05,neck:.05,cuff:.08,vertexRms:.05,vertexMax:.12,shapeRms:.04,shapeMax:.10});
function displacement(current,start){
  const offsets=current.map((p,i)=>sub(p,start[i]));
  const center=mean(offsets);
  const sizes=offsets.map(norm),shape=offsets.map(d=>norm(sub(d,center)));
  const rms=values=>Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
  const worst=sizes.indexOf(Math.max(...sizes));
  return {vertexRms:round(rms(sizes)),vertexMax:round(sizes[worst]),
    shapeRms:round(rms(shape)),shapeMax:round(Math.max(...shape)),worstVertex:worst,centroidShift:vector(center)};
}
function recovery(frame,settled){
  const distance=(a,b)=>round(norm(sub(a,b)));
  const d={referenceTick:settled.frame.tick,com:distance(frame.com,settled.frame.com),
    hem:distance(frame.hem.relative,settled.frame.hem.relative),
    neck:frame.sides.map((s,i)=>distance(s.center,settled.frame.sides[i].center)),
    cuff:frame.cuffs.map((c,i)=>distance(c.center,settled.frame.cuffs[i].center)),
    ...displacement(frame.local,settled.local)};
  const pass=Object.entries(RECOVERY).every(([key,max])=>[].concat(d[key]).every(value=>value<=max));
  return {...d,pass};
}

module.exports={SHOULDER,AREA_FLOOR,RECOVERY,point,localPositions,norm,round,elementData,pathAudit,adjacentFoldover,shoulders,displacement,recovery,areaAlong,boxWitness};
