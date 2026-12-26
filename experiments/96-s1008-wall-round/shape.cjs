'use strict';

// Shape measures of the actual boundary triangles. World X is vertical, Y is
// lateral and Z is the distance from the wall. Views match the pinned player:
// side camera along Y, 45-degree camera with horizontal axis (y-z)/sqrt(2).
const assert=require('node:assert/strict');
const {norm,sub,add,mul}=require('../90-s985-wall-lift/physics.js');
const {patchShape,surfacePatch}=require('../91-s986-wall-signal/metrics.cjs');
const {cross,dot}=require('../91-s986-wall-signal/geometry.cjs');

const S=Math.SQRT1_2, DEG=180/Math.PI;
const VIEWS={side:[0,1],diagonalFront:[-S,S],diagonalFar:[S,-S]};
const LEVELS=4000, DS=.005, SHORT=.05, LONG=.15;

// Largest view coordinate of the surface at each height: the visible outline.
function envelope(body,points,[cy,cz]) {
  let lo=Infinity,hi=-Infinity;
  for(const p of points){lo=Math.min(lo,p[0]);hi=Math.max(hi,p[0]);}
  const d=(hi-lo)/LEVELS,out=new Float64Array(LEVELS).fill(-Infinity),level=i=>lo+(i+.5)*d;
  for(const ids of body.surface)for(let k=0;k<3;k++){
    let p=points[ids[k]],q=points[ids[(k+1)%3]];
    if(p[0]>q[0])[p,q]=[q,p];
    if(q[0]===p[0])continue;
    const up=cy*p[1]+cz*p[2],uq=cy*q[1]+cz*q[2];
    const first=Math.max(0,Math.ceil((p[0]-lo)/d-.5)),last=Math.min(LEVELS-1,Math.floor((q[0]-lo)/d-.5));
    for(let i=first;i<=last;i++)out[i]=Math.max(out[i],up+(uq-up)*(level(i)-p[0])/(q[0]-p[0]));
  }
  assert.ok(out.every(Number.isFinite),'Open outline');
  return {lo,hi,points:Array.from(out,(u,i)=>[level(i),u])};
}

function resample(line) {
  const out=[line[0]];
  let need=DS;
  for(let i=1;i<line.length;i++){
    let a=line[i-1];const b=line[i];
    let length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    while(length>=need){
      const t=need/length;
      a=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
      out.push(a);length-=need;need=DS;
    }
    need-=length;
  }
  return out;
}
function turning(points,i,w) {
  if(i<w||i+w>=points.length)return null;
  const a=points[i-w],b=points[i],c=points[i+w];
  const u=[b[0]-a[0],b[1]-a[1]],v=[c[0]-b[0],c[1]-b[1]];
  // Positive is convex for an outline traversed upward with outward +u.
  return Math.atan2(u[1]*v[0]-u[0]*v[1],u[0]*v[0]+u[1]*v[1]);
}

// SHORT is below a facet length, so it reads the visible polygon corner.
// LONG averages over a fixed physical length. The front band excludes the
// real outline corners at the wall and crown.
function outline(body,points,view) {
  const e=envelope(body,points,VIEWS[view]),line=resample(e.points),short=Math.round(SHORT/DS),long=Math.round(LONG/DS);
  const top=Math.max(...e.points.map(p=>p[1])),base=view==='diagonalFar'?Math.min(...points.map(p=>-S*p[2]+S*p[1])):0;
  const cut=view==='side'?.5*top:base+.75*(top-base);
  const rows=[];
  for(let i=0;i<line.length;i++){
    if(line[i][1]<cut)continue;
    const a=turning(line,i,short),b=turning(line,i,long);
    if(a!==null&&b!==null)rows.push({x:line[i][0],level:(line[i][0]-e.lo)/(e.hi-e.lo),short:a*DEG,long:b*DEG});
  }
  const peak=key=>rows.reduce((a,b)=>b[key]>a[key]?b:a);
  const corners=[];
  for(let i=1;i+1<rows.length;i++)if(rows[i].short>=4&&rows[i].short>=rows[i-1].short&&rows[i].short>rows[i+1].short&&
    (!corners.length||rows[i].x-corners.at(-1).x>SHORT))corners.push({x:rows[i].x,level:rows[i].level,deg:rows[i].short});
  return {view,lo:e.lo,hi:e.hi,extent:top,peakCorner:peak('short'),peakLong:peak('long'),
    concaveMax:Math.max(0,-Math.min(...rows.map(r=>r.long))),corners,rows,envelope:e.points};
}
function brief(o) {
  const at=f=>o.envelope[Math.min(LEVELS-1,Math.floor(f*LEVELS))];
  const pick=r=>({x:r.x,level:r.level,cornerDeg:r.short,longDeg:r.long});
  return {view:o.view,lo:o.lo,hi:o.hi,extent:o.extent,peakCorner:pick(o.peakCorner),peakLong:pick(o.peakLong),concaveMaxDeg:o.concaveMax,
    corners:o.corners.map(c=>[+c.x.toFixed(4),+c.level.toFixed(3),+c.deg.toFixed(2)]),
    profile:[.05,.15,.25,.35,.45,.55,.65,.75,.85,.95].map(f=>[f,+at(f)[1].toFixed(5)])};
}

// Same-place comparison of a finer outline with the coarse one.
function compareOutlines(coarse,fine) {
  const near=(o,x,key)=>Math.max(...o.rows.filter(r=>Math.abs(r.x-x)<=.12).map(r=>r[key]),-Infinity);
  const x=coarse.peakCorner.x,ratio=near(fine,x,'short')/coarse.peakCorner.short;
  const longX=coarse.peakLong.x;
  let max=0,sum=0,n=0;
  const read=(o,level)=>{const i=(level-o.lo)/(o.hi-o.lo)*LEVELS-.5;return i<0||i>LEVELS-1?null:
    o.envelope[Math.round(i)][1];};
  for(const [level,u] of coarse.envelope){
    // Skip the near-horizontal crown and foot, where a height-indexed
    // difference is dominated by the slope.
    if(u<.5*coarse.extent)continue;
    const v=read(fine,level);if(v===null)continue;max=Math.max(max,Math.abs(v-u));sum+=(v-u)**2;n++;}
  return {view:coarse.view,atX:x,coarseCornerDeg:coarse.peakCorner.short,fineCornerDegSamePlace:near(fine,x,'short'),ratio,
    verdict:ratio<=.65?'facet corner removed':ratio>=.80?'kink survives':'partly reduced',
    peakRatioAnywhere:fine.peakCorner.short/coarse.peakCorner.short,
    longWindow:{atX:longX,coarseDeg:coarse.peakLong.long,fineDegSamePlace:near(fine,longX,'long')},
    outlineDifference:{max,rms:Math.sqrt(sum/n)}};
}

// Front middle line (y index at center): identical material points on all
// nested meshes. Turning uses the coarse stencil on every mesh, and the
// mesh's own adjacent nodes as the visible local corner.
function meridian(body,cells) {
  const f=cells/6,n=cells+1,id=(i,k)=>(i*n+cells/2)*n+k,path=[];
  for(let k=1;k<=cells;k++)path.push(id(0,k));
  for(let i=1;i<cells;i++)path.push(id(i,cells));
  for(let k=cells;k>=1;k--)path.push(id(cells,k));
  const turn=(points,i,w)=>{
    if(i<w||i+w>=path.length)return null;
    const [a,b,c]=[path[i-w],path[i],path[i+w]].map(j=>[points[j][0],points[j][2]]);
    const u=[b[0]-a[0],b[1]-a[1]],v=[c[0]-b[0],c[1]-b[1]],angle=Math.atan2(u[1]*v[0]-u[0]*v[1],dot(u,v));
    return {deg:angle*DEG,curvature:2*angle/(Math.hypot(...u)+Math.hypot(...v))};
  };
  const rows=[];
  for(let m=1;m<17;m++){
    const i=m*f-1;
    const held=turn(body.x,i,f),rest=turn(body.rest,i,f),local=turn(body.x,i,1),localRest=turn(body.rest,i,1);
    if(!held)continue;
    const p=body.rest[path[i]],q=body.x[path[i]];
    rows.push({m,restXZ:[p[0],p[2]].map(v=>+v.toFixed(4)),heldXZ:[q[0],q[2]].map(v=>+v.toFixed(4)),
      sameStencilDeg:+held.deg.toFixed(3),restStencilDeg:+rest.deg.toFixed(3),curvature:+held.curvature.toFixed(4),restCurvature:+rest.curvature.toFixed(4),
      localDeg:+local.deg.toFixed(3),localRestDeg:+localRest.deg.toFixed(3)});
  }
  return rows;
}

// Lowest visible point of the upper body along the horizontal view axis.
function bottomOutline(body,points,view) {
  const [cy,cz]=VIEWS[view],us=points.map(p=>cy*p[1]+cz*p[2]),lo=Math.min(...us),hi=Math.max(...us),n=2000,d=(hi-lo)/n;
  const out=new Float64Array(n).fill(Infinity);
  for(const ids of body.surface)for(let k=0;k<3;k++){
    let a=ids[k],b=ids[(k+1)%3];
    if(us[a]>us[b])[a,b]=[b,a];
    if(us[a]===us[b])continue;
    const first=Math.max(0,Math.ceil((us[a]-lo)/d-.5)),last=Math.min(n-1,Math.floor((us[b]-lo)/d-.5));
    for(let i=first;i<=last;i++)out[i]=Math.min(out[i],points[a][0]+(points[b][0]-points[a][0])*(lo+(i+.5)*d-us[a])/(us[b]-us[a]));
  }
  const bottom=Math.min(...out);
  const width=h=>{const hit=[...out.keys()].filter(i=>out[i]<=bottom+h);return (hit.at(-1)-hit[0]+1)*d;};
  return {view,bottom,flatWidth02:width(.02),flatWidth05:width(.05),flatWidth10:width(.10)};
}

function solve(m,v) {
  const n=v.length,a=m.map((r,i)=>[...r,v[i]]);
  for(let k=0;k<n;k++){
    let p=k;for(let i=k+1;i<n;i++)if(Math.abs(a[i][k])>Math.abs(a[p][k]))p=i;
    [a[k],a[p]]=[a[p],a[k]];
    if(Math.abs(a[k][k])<1e-14)return null;
    for(let i=0;i<n;i++)if(i!==k){const s=a[i][k]/a[k][k];for(let j=k;j<=n;j++)a[i][j]-=s*a[k][j];}
  }
  return a.map((r,i)=>r[n]/r[i]);
}
// Area-weighted quadratic fit over a fixed set of material faces. Mean
// curvature is positive for a bulging (convex) underside, zero when flat.
function region(body,points,fractions) {
  const shape=patchShape(body,points,fractions);
  if(!shape)return null;
  const n=shape.meanNormal,e1=(()=>{const v=sub([0,1,0],mul(n,n[1]));return mul(v,1/norm(v));})(),e2=cross(n,e1);
  let total=0,center=[0,0,0];const weights=new Map();
  for(const [i,fraction] of fractions){
    const ids=body.surface[i],[a,b,c]=ids.map(j=>points[j]),w=norm(cross(sub(b,a),sub(c,a)))/2*fraction;
    total+=w;for(const j of ids){weights.set(j,(weights.get(j)||0)+w/3);center=add(center,mul(points[j],w/3));}
  }
  center=mul(center,1/total);
  const m=Array.from({length:6},()=>Array(6).fill(0)),v=Array(6).fill(0);
  let min=Infinity,max=-Infinity;const lo=[Infinity,Infinity],hi=[-Infinity,-Infinity];
  for(const [j,w] of weights){
    const d=sub(points[j],center),p=dot(d,e1),q=dot(d,e2),h=dot(d,n),f=[1,p,q,p*p/2,p*q,q*q/2];
    min=Math.min(min,h);max=Math.max(max,h);[p,q].forEach((s,k)=>{lo[k]=Math.min(lo[k],s);hi[k]=Math.max(hi[k],s);});
    for(let r=0;r<6;r++){v[r]+=w*f[r]*h;for(let s=0;s<6;s++)m[r][s]+=w*f[r]*f[s];}
  }
  const fit=weights.size>=6?solve(m,v):null;
  return {...shape,depthRange:max-min,extent:[hi[0]-lo[0],hi[1]-lo[1]],
    meanCurvature:fit?-(fit[3]+fit[5])/2:null,curvatures:fit?{lateral:-fit[3],outward:-fit[5],twist:-fit[4]}:null};
}
const faceSet=(body,test)=>{
  const out=new Map();
  body.surface.forEach((ids,i)=>{
    const [a,b,c]=ids.map(j=>body.rest[j]),n=cross(sub(b,a),sub(c,a));
    if(test(mul(n,1/norm(n)),mul(add(add(a,b),c),1/3)))out.set(i,1);
  });
  return out;
};
// Material regions chosen from the rest shape only: the pinned underside rule
// and a smaller bottom cap (face center below 60% of the lower radius).
function registered(upper) {
  return {underside:faceSet(upper,n=>n[0]<=-.5),bottomCap:faceSet(upper,(n,c)=>(c[0]-.65)/.65<=-.6&&n[0]<0)};
}
function nearBands(lower,upper) {
  const read=band=>{
    const shifted={...upper,x:upper.x.map(p=>[p[0]-(band-.002),p[1],p[2]])},patch=surfacePatch(lower,shifted);
    return {band,projectedArea:patch.projected,projectedFraction:patch.projected/patch.upperProjected,fractions:patch.fractions};
  };
  return [.002,.01,.02,.05].map(read);
}

function controls() {
  // A 30-degree corner keeps its angle in both windows; a circle does not.
  const corner=resample([[0,1],[1,1],[1+Math.cos(Math.PI/6),1-Math.sin(Math.PI/6)]]),mid=Math.round(1/DS);
  for(const w of [10,30])assert.ok(Math.abs(turning(corner,mid,w)*DEG-30)<1);
  const arc=resample(Array.from({length:4001},(_,i)=>{const t=Math.PI*(1-i/4000);return [2*Math.cos(t),2*Math.sin(t)];})),c=Math.round(arc.length/2);
  assert.ok(Math.abs(turning(arc,c,10)-SHORT/2)<2e-4&&Math.abs(turning(arc,c,30)-LONG/2)<2e-4);
  // Curvature of a sampled downward-facing sphere cap of radius 2, and zero
  // for the same patch after flattening.
  const rest=[],surface=[],n=8;
  for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){const y=(i/n-.5)*.4,z=(j/n-.5)*.4;rest.push([-Math.sqrt(4-y*y-z*z),y,z]);}
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){const a=i*(n+1)+j;surface.push([a,a+1,a+n+1],[a+1,a+n+2,a+n+1]);}
  const body={surface:surface.map(ids=>{const [a,b,c]=ids.map(i=>rest[i]);return cross(sub(b,a),sub(c,a))[0]<0?ids:[ids[0],ids[2],ids[1]];})};
  const all=new Map(surface.map((_,i)=>[i,1])),cap=region(body,rest,all),flat=region(body,rest.map(p=>[0,p[1],p[2]]),all);
  assert.ok(Math.abs(cap.meanCurvature-.5)<.01,'Curvature control '+cap.meanCurvature);
  assert.ok(Math.abs(flat.meanCurvature)<1e-9&&flat.planeRms<1e-9);
  console.log('SHAPE_CONTROLS',JSON.stringify({corner:30,cap:cap.meanCurvature,flat:flat.meanCurvature}));
}

module.exports={VIEWS,outline,brief,compareOutlines,meridian,bottomOutline,region,registered,nearBands,controls};
