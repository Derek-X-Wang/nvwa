'use strict';

// One hanging swatch against recorded wall-body surfaces. The pinned S949
// Cloth.step() runs unmodified: body surface points are appended to its
// arrays with zero inverse mass and body faces to its face list, so its own
// triangle contact treats them as a moving obstacle. Its existing traceStep
// hook supplies the next body position and the wall half-space.
// Cloth axes: x lateral, y up, z outward from the wall at z=0.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

const SETUP=Object.freeze({top:1.95,standoff:.10,tiltDegrees:30,wallSkin:.009,substeps:2,settle:360,
  material:'cotton',near:.012});
const SCHEDULE=Object.freeze({rampEnd:300,holdEnd:480,releaseEnd:780,end:1140,window:30});
const KEYS=[0,120,240,300,480,630,780,900,1140];
const CONTACT_FROM=4; // the pinned step runs contact in its last 3 of 7 iterations
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

function makeSwatch(api,collider,body) {
  const cloth=new api.Cloth({mode:'flat',material:SETUP.material}),n=cloth.baseMass.length,size=3*n;
  const tilt=SETUP.tiltDegrees*Math.PI/180;
  // A rigid placement of the flat rest square: no initial strain.
  for(let v=0;v<n;v++){
    const s=api.SIDE/2-cloth.rest[3*v+1];
    cloth.positions[3*v+1]=SETUP.top-s*Math.cos(tilt);
    cloth.positions[3*v+2]=SETUP.standoff+s*Math.sin(tilt);
  }
  const faces=cloth.faces;
  if(collider){
    const grow=(old,tail)=>{const out=new Float64Array(old.length+tail.length);out.set(old);out.set(tail,old.length);return out;};
    const none=new Float64Array(collider.count);
    cloth.positions=grow(cloth.positions,body);
    cloth.velocities=grow(cloth.velocities,new Float64Array(body.length));
    cloth.baseMass=grow(cloth.baseMass,none);
    cloth.inverseMass=grow(cloth.inverseMass,none);
    cloth.faces=faces.concat(collider.faces.map(f=>f.map(v=>v+n)));
  }
  cloth.previous=cloth.positions.slice();
  const before=new Float64Array(size),push=[0,0,0];
  let next=null,wallHits=0;
  cloth.traceStep=(stage,iteration,p)=>{
    if(stage==='predicted'&&collider)p.set(next,size);
    if(stage==='release'&&iteration>=CONTACT_FROM)before.set(p.subarray(0,size));
    if(stage==='contact'){
      // Cloth-to-cloth corrections cancel in this sum except at held vertices.
      if(iteration>=CONTACT_FROM)for(let i=0;i<size;i++)push[i%3]+=p[i]-before[i];
      for(let v=0;v<n;v++)if(cloth.baseMass[v]&&p[3*v+2]<SETUP.wallSkin){p[3*v+2]=SETUP.wallSkin;wallHits++;}
    }
  };
  return {cloth,n,faces,push,get wallHits(){return wallHits;},
    advance(target){
      next=target;push.fill(0);wallHits=0;
      cloth.step();
      // One way: the cloth never moves a body point, not even by rounding.
      if(collider)for(let i=0;i<target.length;i++)if(cloth.positions[size+i]!==target[i])throw Error('Cloth moved a body point');
    },
    copyFrom(other){
      cloth.positions.set(other.cloth.positions.subarray(0,size));
      cloth.velocities.set(other.cloth.velocities.subarray(0,size));
      cloth.tick=other.cloth.tick;
    }};
}

const pointsOf=(p,count)=>Array.from({length:count},(_,v)=>[p[3*v],p[3*v+1],p[3*v+2]]);
function boxed(faces,points) {
  return faces.map(ids=>{
    const pts=ids.map(v=>points[v]);
    return {pts,lo:[0,1,2].map(k=>Math.min(pts[0][k],pts[1][k],pts[2][k])),hi:[0,1,2].map(k=>Math.max(pts[0][k],pts[1][k],pts[2][k]))};
  });
}
function pairs(audit,cloth,body) {
  let transverse=0,coplanar=0,gap=audit.PAD;
  const near=new Set(),pad=audit.PAD;
  for(let i=0;i<cloth.length;i++){
    const a=cloth[i];
    for(const b of body){
      if(a.lo[0]>b.hi[0]+pad||b.lo[0]>a.hi[0]+pad||a.lo[1]>b.hi[1]+pad||b.lo[1]>a.hi[1]+pad||a.lo[2]>b.hi[2]+pad||b.lo[2]>a.hi[2]+pad)continue;
      const hit=audit.trianglePair(a.pts,b.pts);
      if(hit.transverse)transverse++;
      if(hit.coplanar)coplanar++;
      if(hit.gap<SETUP.near)near.add(i);
      gap=Math.min(gap,hit.gap);
    }
  }
  return {crossings:transverse+coplanar,gap,near:near.size};
}
// Closed-surface winding number, for cloth points fully inside a body.
function inside(point,body) {
  let sum=0;
  for(const {pts} of body){
    const [a,b,c]=pts.map(p=>sub(p,point)),la=Math.hypot(...a),lb=Math.hypot(...b),lc=Math.hypot(...c);
    sum+=2*Math.atan2(dot(a,cross(b,c)),la*lb*lc+dot(a,b)*lc+dot(b,c)*la+dot(c,a)*lb);
  }
  return Math.abs(sum)>2*Math.PI;
}
function insideCount(points,body) {
  const lo=[0,1,2].map(k=>Math.min(...body.map(f=>f.lo[k]))),hi=[0,1,2].map(k=>Math.max(...body.map(f=>f.hi[k])));
  return points.filter(p=>p.every((x,k)=>x>=lo[k]&&x<=hi[k])&&inside(p,body)).length;
}

function runArm(kind,{api,audit,frames,meta}) {
  const {count,bodies,faces}=meta,size=3*count,total=SCHEDULE.end,DT=api.DT;
  assert.ok(['moving','static','off'].includes(kind));
  assert.ok(Math.abs(DT*SETUP.substeps-1/60)<1e-15,'Time steps do not nest');
  const collider=kind==='off'?null:{count,faces},body=new Float64Array(size);
  function bodyAt(tick) {
    const t=kind==='static'?0:Math.max(0,tick),i=Math.floor(t),u=t-i,at=i*size;
    for(let k=0;k<size;k++)body[k]=u?frames[at+k]+u*(frames[at+size+k]-frames[at+k]):frames[at+k];
    return body;
  }
  const swatch=makeSwatch(api,collider,bodyAt(0)),{cloth,n,faces:own}=swatch;
  const edges=[...cloth.edges.values()],hem=Array.from({length:api.GRID},(_,c)=>api.index(api.GRID-1,c));
  const history=new Float64Array((total+1)*3*n),rows=[];
  const cover={states:0,crossings:[0,0],inside:[0,0],self:0,gap:[Infinity,Infinity],selfGap:Infinity,wall:Infinity,
    maxRatio:0,minRatio:Infinity,wallHits:0,peakSpeed:0,first:{}};
  const hold={samples:0,near:[Infinity,Infinity],crossings:[Infinity,Infinity],pushOut:0,pushUp:0,meanSpeed:0,maxSpeed:0,maxDrift:0,centerDrift:0};
  let state0=null,holdStart=null,detached=null,failed=null;
  const mean=(ids,k)=>ids.reduce((s,v)=>s+cloth.positions[3*v+k],0)/ids.length,all=Array.from({length:n},(_,v)=>v);

  function observe(tick) {
    const p=cloth.positions,points=pointsOf(p,n);
    if(!points.every(q=>q.every(Number.isFinite)))throw Error('Non-finite cloth');
    const bodyPoints=pointsOf(body,count),clothFaces=boxed(own,points);
    const bodyFaces=bodies.map(b=>boxed(b.faces,bodyPoints));
    const contact=bodyFaces.map(f=>pairs(audit,clothFaces,f)),within=bodyFaces.map(f=>insideCount(points,f));
    const self=audit.selfAudit({faces:own},points),selfCross=self.transverse+self.coplanar;
    let maxRatio=0,minRatio=Infinity,ratios=0,wall=Infinity,speed=0,meanSpeed=0;
    for(const e of edges){const r=api.distance(p,e.a,e.b)/e.rest;maxRatio=Math.max(maxRatio,r);minRatio=Math.min(minRatio,r);ratios+=r;}
    for(let v=0;v<n;v++){
      wall=Math.min(wall,p[3*v+2]);
      const s=Math.hypot(p[3*v]-cloth.previous[3*v],p[3*v+1]-cloth.previous[3*v+1],p[3*v+2]-cloth.previous[3*v+2])/DT;
      speed=Math.max(speed,s);meanSpeed+=s/n;
    }
    cover.states++;
    const note=(name,bad)=>{if(bad)cover.first[name]??={tick,seconds:(tick+SETUP.settle)/60};};
    contact.forEach((c,j)=>{
      const name=bodies[j].name;
      cover.crossings[j]=Math.max(cover.crossings[j],c.crossings);cover.inside[j]=Math.max(cover.inside[j],within[j]);
      cover.gap[j]=Math.min(cover.gap[j],c.gap);
      note(name+' crossing',c.crossings||within[j]);
      if(c.near)cover.first[name+' contact']??={tick,seconds:(tick+SETUP.settle)/60};
    });
    cover.self=Math.max(cover.self,selfCross);cover.selfGap=Math.min(cover.selfGap,self.clearanceCapped);note('self crossing',selfCross);
    cover.wall=Math.min(cover.wall,wall);note('wall crossing',wall<0);
    cover.maxRatio=Math.max(cover.maxRatio,maxRatio);cover.minRatio=Math.min(cover.minRatio,minRatio);note('stretch over 1.35',maxRatio>1.35);
    cover.peakSpeed=Math.max(cover.peakSpeed,speed);cover.wallHits+=swatch.wallHits;
    if(tick>=0&&Number.isInteger(tick))history.set(p.subarray(0,3*n),tick*3*n);
    if(tick===SCHEDULE.holdEnd-SCHEDULE.window)holdStart={p:p.slice(0,3*n),center:[0,1,2].map(k=>mean(all,k))};
    if(holdStart&&tick>SCHEDULE.holdEnd-SCHEDULE.window&&tick<=SCHEDULE.holdEnd){
      hold.samples++;
      contact.forEach((c,j)=>{hold.near[j]=Math.min(hold.near[j],c.near);hold.crossings[j]=Math.min(hold.crossings[j],c.crossings);});
      hold.pushUp+=swatch.push[1];hold.pushOut+=swatch.push[2];
      hold.meanSpeed=Math.max(hold.meanSpeed,meanSpeed);hold.maxSpeed=Math.max(hold.maxSpeed,speed);
      for(let v=0;v<n;v++)hold.maxDrift=Math.max(hold.maxDrift,Math.hypot(...[0,1,2].map(k=>p[3*v+k]-holdStart.p[3*v+k])));
      hold.centerDrift=Math.max(hold.centerDrift,Math.hypot(...[0,1,2].map(k=>mean(all,k)-holdStart.center[k])));
    }
    if(tick===-SETUP.settle||KEYS.includes(tick))rows.push({tick,near:contact.map(c=>c.near),gap:contact.map(c=>c.gap),crossings:contact.map(c=>c.crossings),
      inside:within,self:selfCross,selfGap:self.clearanceCapped,wall,ratio:[minRatio,ratios/edges.length,maxRatio],
      hem:{up:mean(hem,1),out:mean(hem,2)},center:{up:mean(all,1),out:mean(all,2)},push:[...swatch.push],meanSpeed,maxSpeed:speed});
  }
  // No adhesion: move the bodies far away in one step. From then on the cloth
  // must equal, bit for bit, the same cloth with no colliders at all.
  function detach() {
    const far=body.map((x,i)=>i%3===0?x+100:x);
    const gone=makeSwatch(api,collider,far),free=makeSwatch(api,null,null);
    gone.copyFrom(swatch);free.copyFrom(swatch);
    const start=mean(all,2);
    for(let i=0;i<60;i++){gone.advance(far);free.advance(null);}
    let same=true,out=0;
    for(let i=0;i<3*n;i++){same&&=gone.cloth.positions[i]===free.cloth.positions[i];if(i%3===2)out+=free.cloth.positions[i]/n;}
    return {steps:60,identicalToNoCollider:same,meanOutwardChange:out-start};
  }
  const begin=performance.now();
  try {
    observe(-SETUP.settle);
    assert.ok(Math.abs(cover.maxRatio-1)<1e-9&&Math.abs(cover.minRatio-1)<1e-9,'Initial strain');
    for(let step=1;step<=(SETUP.settle+total)*SETUP.substeps;step++){
      const tick=step/SETUP.substeps-SETUP.settle;
      swatch.advance(bodyAt(tick));
      observe(tick);
      if(tick===0){
        const hash=crypto.createHash('sha256');
        for(const a of [cloth.positions,cloth.velocities])hash.update(Buffer.from(Float64Array.from(a.subarray(0,3*n)).buffer));
        state0=hash.digest('hex');
      }
      if(kind==='moving'&&tick===SCHEDULE.holdEnd)detached=detach();
    }
  } catch(error) {failed={tick:cloth.tick/SETUP.substeps-SETUP.settle,reason:String(error.stack||error).slice(0,900)};}
  if(hold.samples){hold.pushUp/=hold.samples;hold.pushOut/=hold.samples;}
  return {kind,failed,cover,hold,rows,state0,detached,history,vertices:n,ms:performance.now()-begin};
}

module.exports={SETUP,SCHEDULE,runArm,inside,boxed};
