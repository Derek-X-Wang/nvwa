/* Endpoint and sampled-frame geometry tests. No raster or stored assets. */
(function(root,factory){
  if(typeof module==='object' && module.exports)module.exports=factory(require('./doll.js'));
  else root.DollAudit=factory(root.DollCloth);
})(globalThis,function(api){
  'use strict';
  const {Doll,pose,closest,box,overlap,toLocal,yawPoint,add,sub,scale,dot,cross,clamp,DT,STAGES}=api;
  const EPS=1e-7, PAD=.025, SAMPLE=6;
  const norm=v=>Math.hypot(...v);
  const point=(p,v)=>Array.from(p.subarray(3*v,3*v+3));
  const mean=points=>scale(points.reduce(add,[0,0,0]),1/points.length);
  const bounds=values=>[Math.min(...values),Math.max(...values)];
  const round=n=>Number(n.toFixed(7));
  function solidAudit(doll,world) {
    const groups={vertices:world.map(p=>[p]),edges:doll.edges.map(e=>[world[e.a],world[e.b]]),faces:doll.faces.map(f=>f.map(v=>world[v]))};
    const result={};
    for(const [kind,items] of Object.entries(groups)) {
      let crossings=0,clearance=PAD,near=0,minRho=Infinity,worst=null;
      for(let i=0;i<items.length;i++) {
        const points=items[i], bounds=box(points);
        let hit=false,min=PAD;
        for(const part of doll.parts) {
          if(!overlap(bounds,part,PAD))continue;
          const {rho}=closest(points.map(p=>toLocal(p,part)));
          // For outside points the affine transform's smallest singular
          // value gives a rigorous lower bound on Euclidean clearance.
          // Negative values are scaled normalized penetration, not an exact
          // Euclidean penetration depth. rho < 1 detects true intersection.
          const gap=(rho-1)*part.minR;
          if(gap<clearance){clearance=gap;worst={index:i,body:part.name,rho:round(rho)};}
          min=Math.min(min,gap);minRho=Math.min(minRho,rho);
          hit ||= rho<1-EPS;
        }
        if(hit)crossings++;
        if(min<.012)near++;
      }
      result[kind]={crossings,clearanceLowerBound:round(clearance),near,minimumTestedRho:Number.isFinite(minRho)?round(minRho):null,worst};
    }
    return result;
  }
  // Strict transverse segment/triangle crossing, plus inclusive intersection
  // for edge/vertex touches. Coplanar positive-area intersections are
  // handled below by clipping in a dominant-axis projection.
  function segmentTriangle(a,b,tri) {
    const [p,q,r]=tri,d=sub(b,a),e=sub(q,p),f=sub(r,p),h=cross(d,f),det=dot(e,h);
    if(Math.abs(det)<1e-12)return 0;
    const s=sub(a,p),u=dot(s,h)/det,v=dot(d,cross(s,e))/det,t=dot(f,cross(s,e))/det;
    if(u<-EPS || v<-EPS || u+v>1+EPS || t<-EPS || t>1+EPS)return 0;
    return u>EPS && v>EPS && u+v<1-EPS && t>EPS && t<1-EPS?2:1;
  }
  function coplanarArea(a,b) {
    const normal=cross(sub(a[1],a[0]),sub(a[2],a[0])),length=norm(normal);
    if(length<1e-12 || b.some(p=>Math.abs(dot(sub(p,a[0]),normal))/length>EPS))return 0;
    const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
    const project=p=>p.filter((_,k)=>k!==axis);
    const side=(p,q,r)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    const clip=b.map(project), orientation=Math.sign(side(...clip));
    let polygon=a.map(project);
    for(let i=0;i<3;i++) {
      const p=clip[i],q=clip[(i+1)%3],out=[];
      for(let j=0;j<polygon.length;j++) {
        const x=polygon[j],y=polygon[(j+1)%polygon.length],dx=orientation*side(p,q,x),dy=orientation*side(p,q,y);
        if(dx>=0)out.push(x);
        if((dx>=0)!==(dy>=0))out.push(x.map((v,k)=>v+(y[k]-v)*dx/(dx-dy)));
      }
      polygon=out;
    }
    return Math.abs(polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%polygon.length];return sum+p[0]*q[1]-p[1]*q[0];},0))/2;
  }
  function segmentGap(a,b,c,d) {
    const u=sub(b,a),v=sub(d,c),w=sub(a,c),aa=dot(u,u),bb=dot(u,v),cc=dot(v,v),dd=dot(u,w),ee=dot(v,w);
    const denom=aa*cc-bb*bb;
    let s=denom>1e-18?clamp((bb*ee-cc*dd)/denom,0,1):0;
    let t=cc>1e-18?clamp((bb*s+ee)/cc,0,1):0;
    s=aa>1e-18?clamp((bb*t-dd)/aa,0,1):0;
    t=cc>1e-18?clamp((bb*s+ee)/cc,0,1):0;
    return norm(add(w,sub(scale(u,s),scale(v,t))));
  }
  function trianglePair(a,b) {
    let hit=0;
    for(const [x,y] of [[a,b],[b,a]]) for(let i=0;i<3;i++)hit=Math.max(hit,segmentTriangle(x[i],x[(i+1)%3],y));
    const coplanar=coplanarArea(a,b)>1e-10;
    if(hit || coplanar)return {gap:0,transverse:hit===2,coplanar,boundary:hit===1&&!coplanar};
    let gap=Infinity;
    for(const [x,y] of [[a,b],[b,a]])for(const p of x)gap=Math.min(gap,closest(y.map(q=>sub(q,p))).rho);
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)gap=Math.min(gap,segmentGap(a[i],a[(i+1)%3],b[j],b[(j+1)%3]));
    return {gap,transverse:false,coplanar:false,boundary:gap<EPS};
  }
  function selfAudit(doll,world) {
    const faces=doll.faces.map((ids,i)=>{const pts=ids.map(v=>world[v]);return {i,ids,pts,...box(pts)};}).sort((a,b)=>a.lo[0]-b.lo[0]);
    let transverse=0,coplanar=0,boundary=0,gap=PAD,near=0,pairsTested=0,worst=null;
    for(let i=0;i<faces.length;i++)for(let j=i+1;j<faces.length;j++) {
      const a=faces[i],b=faces[j];
      if(b.lo[0]>a.hi[0]+PAD)break;
      if(!overlap(a,b,PAD) || a.ids.some(v=>b.ids.includes(v)))continue;
      pairsTested++;
      const hit=trianglePair(a.pts,b.pts);
      if(hit.transverse)transverse++;
      if(hit.coplanar)coplanar++;
      if(hit.boundary)boundary++;
      if(hit.gap<.009)near++;
      if(hit.gap<gap){gap=hit.gap;worst=[a.i,b.i];}
    }
    return {transverse,coplanar,boundary,clearanceCapped:round(gap),near,pairsTested,worst};
  }
  // Every opening is tracked in the turning body frame. Marks: neck base
  // at .94 and pelvis/hem datum at -.51. For each material ring we track
  // centroid, full vertical extents, and signed displacement from tick zero.
  function frame(doll,initial) {
    const world=Array.from({length:doll.mass.length},(_,i)=>point(doll.positions,i));
    const yaw=pose(doll.tick,doll.returnArm).yaw,local=world.map(p=>yawPoint(p,-yaw));
    function mark(ids,bodyY,initialMark) {
      const pts=ids.map(v=>local[v]),c=mean(pts),yr=bounds(pts.map(p=>p[1]));
      const relative=[c[0],c[1]-bodyY,c[2]];
      return {relative:relative.map(round),rangeY:yr.map(y=>round(y-bodyY)),delta:initialMark?sub(relative,initialMark.relative).map(round):[0,0,0]};
    }
    const speed=Array.from({length:doll.mass.length},(_,i)=>norm(point(doll.velocity,i)));
    return {tick:doll.tick,seconds:round(doll.tick*DT),pose:pose(doll.tick,doll.returnArm),solid:solidAudit(doll,world),self:selfAudit(doll,world),
      neck:mark(doll.neck,.94,initial?.neck),hem:mark(doll.hem,-.51,initial?.hem),
      com:mean(local).map(round),meanSpeed:round(speed.reduce((s,x)=>s+x,0)/speed.length),maxSpeed:round(Math.max(...speed)),
      contact:{up:round(doll.contact.up),total:round(doll.contact.total),faces:doll.contact.faces},
      maxRatio:round(Math.max(...doll.edges.map(e=>norm(sub(world[e.a],world[e.b]))/e.rest)))};
  }
  function violation(f) {
    if(Object.values(f.solid).some(x=>x.crossings))return 'body intersection';
    if(f.self.transverse||f.self.coplanar)return 'nonincident cloth crossing';
    if(f.neck.rangeY[0]<-.36 || f.neck.relative[1]<-.21 || f.hem.relative[1]<-.6)return 'neckline/hem below retention marks';
    if(f.maxRatio>1.35)return 'edge extension exceeds 35%';
    return null;
  }
  function stageSummary(name,samples) {
    const first=samples[0],last=samples.at(-1),quiet=samples.filter(f=>f.tick>=last.tick-60);
    const failure=samples.find(f=>violation(f));
    const support=quiet.reduce((s,f)=>s+f.contact.up,0)/quiet.length;
    const drift=norm(sub(last.com,quiet[0].com));
    const settled=quiet.every(f=>f.meanSpeed<.16)&&drift<.05&&support>0;
    const firstFailure=failure?{tick:failure.tick,seconds:failure.seconds,reason:violation(failure),frame:failure}:null;
    return {name,start:first.tick,end:last.tick,samples:samples.length,pass:!firstFailure&&settled,firstFailure,settled,
      quiet:{meanUpwardContactCorrection:round(support),comDrift:round(drift),peakMeanSpeed:round(Math.max(...quiet.map(f=>f.meanSpeed)))},
      maxima:{solid:Object.fromEntries(['vertices','edges','faces'].map(k=>[k,{crossings:Math.max(...samples.map(f=>f.solid[k].crossings)),clearance:Math.min(...samples.map(f=>f.solid[k].clearanceLowerBound))}])),
        self:{transverse:Math.max(...samples.map(f=>f.self.transverse)),coplanar:Math.max(...samples.map(f=>f.self.coplanar)),boundary:Math.max(...samples.map(f=>f.self.boundary)),clearance:Math.min(...samples.map(f=>f.self.clearanceCapped))},
        ratio:Math.max(...samples.map(f=>f.maxRatio))},startFrame:first,endFrame:last};
  }
  function* replay({gravity}={}) {
    const doll=new Doll({gravity});
    const initial=frame(doll,null),all=[initial];
    let stageStart=0;
    yield {doll,frame:initial};
    for(const stage of STAGES) {
      const samples=[all.at(-1)],end=stageStart+stage.ticks;
      while(doll.tick<end){
        doll.step();
        if(doll.tick%SAMPLE===0 || doll.tick===end) {
          const f=frame(doll,initial);samples.push(f);all.push(f);yield {doll,frame:f};
        }
      }
      const summary=stageSummary(stage.name,samples);
      yield {doll,summary};
      if(!summary.pass)return;
      stageStart=end;
    }
  }
  return {solidAudit,selfAudit,segmentTriangle,trianglePair,frame,stageSummary,replay,SAMPLE,PAD};
});
