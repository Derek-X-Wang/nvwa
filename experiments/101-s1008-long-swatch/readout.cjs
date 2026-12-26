'use strict';

// Passive measures on recorded cloth points and body frames. Nothing here
// feeds back into a simulation. Axes: x lateral, y up, z out from the wall.
const GRID=21;
const RULE=Object.freeze({clearBelow:.36,halfWindow:3,foldDegrees:10,noiseShare:.5,near:.012,edgeLoad:.25,pointLoad:.25});
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const l=Math.hypot(...a);return a.map(x=>x/l);};
const rms=a=>a.length?Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length):0;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const pointsAt=(values,tick,count)=>Array.from({length:count},(_,v)=>Array.from(values.subarray(3*(tick*count+v),3*(tick*count+v)+3)));

// The section where the lower body sticks out most in side view: the height of
// its surface point farthest from the wall (the lowest one, if several tie).
function section(meta,frames,tick) {
  const ids=[...new Set(meta.bodies[0].faces.flat())],points=pointsAt(frames,tick,meta.count),pts=ids.map(i=>points[i]);
  const out=Math.max(...pts.map(p=>p[2])),up=Math.min(...pts.filter(p=>p[2]>=out-1e-9).map(p=>p[1]));
  return {up,out,bottom:Math.min(...pts.map(p=>p[1])),top:Math.max(...pts.map(p=>p[1]))};
}
// Share of the front-facing body area (seen straight at the wall) with cloth in front.
function frontCover(faces,body,clothFaces,cloth) {
  let volume=0,total=0,covered=0;
  for(const f of faces){const [a,b,c]=f.map(i=>body[i]);volume+=dot(a,cross(b,c));}
  const side=Math.sign(volume),tris=clothFaces.map(f=>f.map(i=>cloth[i]));
  for(const f of faces){
    const [a,b,c]=f.map(i=>body[i]),area=side*cross(sub(b,a),sub(c,a))[2]/2;
    if(area<=1e-12)continue;
    total+=area;
    const [x,y,z]=[0,1,2].map(k=>(a[k]+b[k]+c[k])/3);
    if(tris.some(([p,q,r])=>{
      const d=(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
      if(Math.abs(d)<1e-14)return false;
      const u=((x-p[0])*(r[1]-p[1])-(y-p[1])*(r[0]-p[0]))/d,v=((q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]))/d;
      return u>=-1e-9&&v>=-1e-9&&u+v<=1+1e-9&&p[2]+u*(q[2]-p[2])+v*(r[2]-p[2])>z;
    }))covered+=area;
  }
  return covered/total;
}
function hemReadout(points,rows,s) {
  const hem=points.slice((rows-1)*GRID),ups=hem.map(p=>p[1]);
  return {highest:Math.max(...ups),mean:mean(ups),lowest:Math.min(...ups),outMiddle:hem[(GRID-1)/2][2],outSides:[hem[0][2],hem[GRID-1][2]],
    belowSection:s.up-Math.max(...ups),belowSectionMean:s.up-mean(ups),shareOfLowerHeightBelowSection:(s.up-mean(ups))/(s.up-s.bottom)};
}

// Bending out of the cloth plane at every inner point of every line along the
// length (down) and across the width. turn = gross + local, in degrees:
// gross is the mean turn over up to 7 neighbouring points of that line (.72
// long), local is what this one point has beyond it. A smooth bend is all
// gross; a one-point crease is mostly local. Plus = bulging away from the wall.
function bending(points,faces,rows) {
  const normals=points.map(()=>[0,0,0]);
  for(const f of faces){const [a,b,c]=f.map(i=>points[i]),n=cross(sub(b,a),sub(c,a));for(const i of f)for(let k=0;k<3;k++)normals[i][k]+=n[k];}
  const lines=[];
  for(let c=0;c<GRID;c++)lines.push(['down',Array.from({length:rows},(_,r)=>r*GRID+c)]);
  for(let r=0;r<rows;r++)lines.push(['across',Array.from({length:GRID},(_,c)=>r*GRID+c)]);
  const out=[];
  for(const [line,ids] of lines){
    const turn=ids.slice(1,-1).map((v,i)=>{
      const bend=sub(unit(sub(points[ids[i+2]],points[v])),unit(sub(points[v],points[ids[i]])));
      return -360/Math.PI*Math.asin(Math.max(-1,Math.min(1,dot(bend,unit(normals[v]))/2)));
    });
    turn.forEach((t,i)=>{
      const gross=mean(turn.slice(Math.max(0,i-RULE.halfWindow),i+RULE.halfWindow+1));
      const beside=[turn[i-1],turn[i+1]].filter(x=>x!==undefined);
      out.push({line,v:ids[i+1],row:Math.floor(ids[i+1]/GRID),col:ids[i+1]%GRID,turn:t,gross,local:t-gross,
        zigzag:beside.some(x=>x*t<0&&Math.abs(x)>=RULE.noiseShare*Math.abs(t))});
    });
  }
  return out;
}
function nearPoints(audit,clothFaces,cloth,bodyFaces,body) {
  const pad=RULE.near,ids=new Set(),box=t=>[0,1,2].map(k=>[Math.min(t[0][k],t[1][k],t[2][k]),Math.max(t[0][k],t[1][k],t[2][k])]);
  const solid=bodyFaces.map(f=>{const t=f.map(i=>body[i]);return {t,b:box(t)};});
  for(const f of clothFaces){
    const t=f.map(i=>cloth[i]),b=box(t);
    if(solid.some(s=>s.b.every((r,k)=>r[0]<=b[k][1]+pad&&b[k][0]<=r[1]+pad)&&audit.trianglePair(t,s.t).gap<pad))for(const i of f)ids.add(i);
  }
  return ids;
}
// First matching label: shaking or alternating = noise; next to a free edge or
// the fixed row = edge; touching a body = onBody; anything left = free.
function creases(history,tick,windowTicks,faces,rows,near,s) {
  const n=rows*GRID,now=bending(pointsAt(history,tick,n),faces,rows),points=pointsAt(history,tick,n);
  const lo=now.map(b=>b.local),hi=now.map(b=>b.local);
  for(let t=tick-windowTicks;t<tick;t++)bending(pointsAt(history,t,n),faces,rows).forEach((b,i)=>{lo[i]=Math.min(lo[i],b.local);hi[i]=Math.max(hi[i],b.local);});
  now.forEach((b,i)=>{
    b.range=hi[i]-lo[i];b.up=points[b.v][1];b.out=points[b.v][2];
    b.kind=b.zigzag||b.range>RULE.noiseShare*Math.abs(b.local)?'noise':b.col<=1||b.col>=GRID-2||b.row<=1||b.row>=rows-2?'edge':near.has(b.v)?'onBody':'free';
  });
  const sum=list=>({turnRms:rms(list.map(b=>b.turn)),grossRms:rms(list.map(b=>b.gross)),localRms:rms(list.map(b=>b.local)),
    maxGross:Math.max(0,...list.map(b=>Math.abs(b.gross))),maxLocal:Math.max(0,...list.map(b=>Math.abs(b.local)))});
  const folds=now.filter(b=>Math.abs(b.local)>=RULE.foldDegrees),count={free:0,onBody:0,edge:0,noise:0};
  for(const b of folds)count[b.kind]++;
  const brief=b=>({line:b.line,row:b.row,col:b.col,up:b.up,out:b.out,turn:b.turn,gross:b.gross,local:b.local,range:b.range,kind:b.kind});
  const top=list=>[...list].sort((a,b)=>Math.abs(b.local)-Math.abs(a.local));
  return {down:sum(now.filter(b=>b.line==='down')),across:sum(now.filter(b=>b.line==='across')),
    hangingPart:sum(now.filter(b=>b.up<s.up)),maxWindowRange:Math.max(...now.map(b=>b.range)),folds:count,
    strongest:top(now).slice(0,3).map(brief),strongestInside:top(now.filter(b=>b.kind==='free'||b.kind==='onBody')).slice(0,2).map(brief)};
}
function drift(history,from,to,n,near) {
  let best={drift:-1};
  const start=pointsAt(history,from,n);
  for(let t=from+1;t<=to;t++)pointsAt(history,t,n).forEach((p,v)=>{const d=Math.hypot(...sub(p,start[v]));if(d>best.drift)best={drift:d,row:Math.floor(v/GRID),col:v%GRID,tick:t,touching:near.has(v)};});
  return best;
}
function difference(a,ta,na,b,tb,nb) {
  const n=Math.min(na,nb),p=pointsAt(a,ta,na),q=pointsAt(b,tb,nb);
  let max=-1,at=null,sum=0;
  for(let v=0;v<n;v++){const d=Math.hypot(...sub(p[v],q[v]));sum+=d/n;if(d>max){max=d;at={row:Math.floor(v/GRID),col:v%GRID};}}
  return {max,at,mean:sum};
}
// Where the contact push lands, averaged over the hold window.
function loading(load,rows) {
  const n=rows*GRID,size=Array.from({length:n},(_,v)=>Math.hypot(load[3*v],load[3*v+1],load[3*v+2])),total=size.reduce((s,x)=>s+x,0);
  const order=size.map((x,v)=>[x,v]).sort((a,b)=>b[0]-a[0]),share=keep=>total?size.reduce((s,x,v)=>s+(keep(Math.floor(v/GRID),v%GRID)?x:0),0)/total:0;
  const sides=share((r,c)=>c===0||c===GRID-1),hem=share(r=>r===rows-1),top5=total?order.slice(0,5).reduce((s,[x])=>s+x,0)/total:0;
  return {loadedPoints:size.filter(x=>x>.01*order[0][0]).length,sides,sidesIfEven:2/GRID,hem,top5,
    strongest:order.slice(0,3).map(([x,v])=>({row:Math.floor(v/GRID),col:v%GRID,share:total?x/total:0})),
    edgeLoading:sides>=RULE.edgeLoad||hem>=RULE.edgeLoad,pointLoading:top5>=RULE.pointLoad};
}

module.exports={RULE,GRID,pointsAt,section,frontCover,hemReadout,bending,nearPoints,creases,drift,difference,loading};
