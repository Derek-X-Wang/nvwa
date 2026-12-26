/* Procedural, asset-free garment experiment. All lengths are unitless. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../s939-cloth-touch/cloth.js'));
  else root.DollCloth = factory(root.ClothTouch);
})(globalThis, function (cloth) {
  'use strict';
  const { DT, projectDistance, projectSelfContacts, edgeKey, distance, point } = cloth;
  const add = (a,b) => a.map((x,i)=>x+b[i]);
  const sub = (a,b) => a.map((x,i)=>x-b[i]);
  const scale = (a,s) => a.map(x=>x*s);
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit = a => scale(a,1/Math.max(1e-15,Math.hypot(...a)));
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const mix = (a,b,t) => add(a,scale(sub(b,a),t));
  const yawPoint = (p,yaw) => [p[0]*Math.cos(yaw)+p[2]*Math.sin(yaw),p[1],-p[0]*Math.sin(yaw)+p[2]*Math.cos(yaw)];
  const smooth = t => (t=clamp(t,0,1), t*t*(3-2*t));
  const rad = deg => deg*Math.PI/180;
  const GRAVITY = 6;
  const SKIN = .009;
  const STAGES = [
    {name:'Static gravity + settling', ticks:300},
    {name:'Slow 30° turn + settling', ticks:360},
    {name:'Right arm raise 32° to 75° + settling', ticks:420},
  ];
  const TICKS = STAGES.reduce((sum,s)=>sum+s.ticks,0);
  function pose(tick, returnArm=false) {
    return {yaw:rad(30)*smooth((tick-300)/240), arm:rad(32+43*smooth((tick-660)/240)-(returnArm?43*smooth((tick-1080)/240):0))};
  }
  function bodyAt(tick, returnArm=false, bodySpec=null) {
    const {yaw,arm} = pose(tick,returnArm);
    const parts=[];
    function ellipsoid(name,center,radii,axes=[[1,0,0],[0,1,0],[0,0,1]]) {
      const c=yawPoint(center,yaw), a=axes.map(v=>yawPoint(v,yaw));
      const extent=c.map((_,i)=>Math.hypot(...a.map((v,j)=>v[i]*radii[j])));
      parts.push({name,c,radii,a,lo:sub(c,extent),hi:add(c,extent),minR:Math.min(...radii)});
    }
    ellipsoid('torso',[0,.16,0],bodySpec?.torso ?? [.51,.76,.265]);
    ellipsoid('upper chest',[0,.56,0],bodySpec?.chest ?? [.58,.39,.27]);
    ellipsoid('pelvis',[0,-.51,0],[.44,.32,.255]);
    ellipsoid('neck',[0,.94,0],[.165,.29,.155]);
    ellipsoid('head',[0,1.34,0],[.245,.32,.225]);
    for (const sign of [-1,1]) {
      const angle=sign===1?arm:rad(32);
      const along=[sign*Math.sin(angle),-Math.cos(angle),0];
      const across=[Math.cos(angle),sign*Math.sin(angle),0];
      const axes=[across,along,[0,0,1]], pivot=[sign*.48,.65,0];
      ellipsoid(`${sign} shoulder`,pivot,[.183,.202,.184],axes);
      ellipsoid(`${sign} upper arm`,add(pivot,scale(along,.29)),[.15,.412,.15],axes);
      ellipsoid(`${sign} forearm`,add(pivot,scale(along,.82)),[.115,.34,.115],axes);
      ellipsoid(`${sign} hand`,add(pivot,scale(along,1.115)),[.105,.15,.10],axes);
    }
    for (const sign of [-1,1]) {
      ellipsoid(`${sign} thigh`,[sign*.215,-.92,0],[.19,.49,.205]);
      ellipsoid(`${sign} shin`,[sign*.215,-1.65,0],[.135,.44,.15]);
      ellipsoid(`${sign} foot`,[sign*.215,-2.012,.075],[.145,.12,.245]);
    }
    return parts;
  }
  const toLocal=(p,b)=>b.a.map((v,i)=>dot(sub(p,b.c),v)/b.radii[i]);
  const fromLocal=(p,b)=>p.reduce((q,x,i)=>add(q,scale(b.a[i],x*b.radii[i])),b.c.slice());

  // Closest point to the origin on an entire segment or triangle, including
  // its interior. Transforming by an ellipsoid's inverse affine map makes
  // every body test an exact unit-sphere intersection test.
  function closest(points) {
    let w=[1], best=dot(points[0],points[0]);
    if(points.length===1) return {w,q:points[0],rho:Math.sqrt(best)};
    const n=points.length;
    for(let i=0;i<n;i++) {
      const j=(i+1)%n, a=points[i], e=sub(points[j],a), den=dot(e,e);
      const t=den>1e-20?clamp(-dot(a,e)/den,0,1):0;
      const q=add(a,scale(e,t)), d=dot(q,q);
      if(d<=best) {best=d;w=Array(n).fill(0);w[i]=1-t;w[j]+=t;}
    }
    if(n===3) {
      const [a,b,c]=points,e=sub(b,a),f=sub(c,a),ee=dot(e,e),ff=dot(f,f),ef=dot(e,f),d=ee*ff-ef*ef;
      if(d>1e-20) {
        const ae=dot(a,e),af=dot(a,f),u=(ef*af-ff*ae)/d,v=(ef*ae-ee*af)/d;
        if(u>=0 && v>=0 && u+v<=1) {
          const q=add(a,add(scale(e,u),scale(f,v))), dd=dot(q,q);
          if(dd<best){best=dd;w=[1-u-v,u,v];}
        }
      }
    }
    if(w.length!==n) w=[1,...Array(n-1).fill(0)];
    const q=points.reduce((sum,p,i)=>add(sum,scale(p,w[i])),[0,0,0]);
    return {w,q,rho:Math.sqrt(Math.max(0,best))};
  }
  function box(points) {return {lo:[0,1,2].map(i=>Math.min(...points.map(p=>p[i]))),hi:[0,1,2].map(i=>Math.max(...points.map(p=>p[i])))};}
  function overlap(a,b,pad=0) {return a.lo.every((x,k)=>x<=b.hi[k]+pad && b.lo[k]<=a.hi[k]+pad);}

  // Sewn topology: a circumferential body panel with two cut armholes,
  // shoulder panels tapering to the open neck, and two annular sleeve panels.
  // Shared boundary edges represent cloth-to-cloth seams, never body ties.
  // Single S985 size step, in rest-pattern units. Taper to the original hem
  // and neckline, leaving the eased underarm height and sleeve cuff intact.
  const FULLER_GRADE=.025;
  function shirt(ease=false,fullerGrade=false) {
    const N=24, positions=[],faces=[],seams=[],neck=[],hem=[],cuffs=[];
    const put=p=>(positions.push(...p),positions.length/3-1);
    const rings=[[-.53,.515,.295],[-.34,.56,.32],[-.15,.585,.33],[.05,.59,.335],
      [.25,.635,.345],[.44,.685,.345],[.64,.71,.335],[.83,.63,.305],
      [.94,.43,.245],[1.005,.235,.215]];
    const gradeWeights=[0,.25,.65,1,1,1,1,1,.35,0];
    const grid=rings.map(([y,rx,rz],row)=>{
      const increment=fullerGrade?FULLER_GRADE*gradeWeights[row]:0;
      return Array.from({length:N},(_,i)=>put([(rx+increment)*Math.cos(2*Math.PI*i/N),y,(rz+increment)*Math.sin(2*Math.PI*i/N)]));
    });
    // The virtual full chest ring precedes the two armhole cutouts. Measure
    // its polygon perimeter as the circumference datum for the size step.
    const patternChestCircumference=grid[6].reduce((sum,v,i)=>{
      const w=grid[6][(i+1)%N];
      return sum+Math.hypot(...positions.slice(3*v,3*v+3).map((x,k)=>x-positions[3*w+k]));
    },0);
    const at=(row,i)=>grid[row][(i+N)%N];
    const quad=(a,b,c,d,flip)=>{if(flip)faces.push([a,b,d],[b,c,d]);else faces.push([a,b,c],[a,c,d]);};
    const holes=[{i:-3,sign:1},{i:9,sign:-1}];
    const holeBottom=3,holeTop=7,holeWidth=6;
    if(ease) {
      // A higher underarm seam reduces the length of bodice pulled by the
      // lifting sleeve. Preserve the neck, hem, rest vertex IDs and topology.
      for(const {i} of holes) {
        for(let j=0;j<=holeWidth;j++) {
          const v=3*at(holeBottom,i+j),curve=Math.sin(Math.PI*j/holeWidth);
          positions[v+1]+=.13+.018*curve;
          positions[v]*=1-.068*curve;
        }
        for(const j of [0,holeWidth]) positions[3*at(holeBottom+1,i+j)+1]+=.07;
      }
    }
    const inHole=(row,i)=>row>=holeBottom && row<holeTop && holes.some(h=>((i-h.i+N)%N)<holeWidth);
    for(let row=0;row<rings.length-1;row++) for(let i=0;i<N;i++) {
      if(!inHole(row,i)) quad(at(row,i),at(row,i+1),at(row+1,i+1),at(row+1,i),(row+i)%2);
    }
    hem.push(...grid[0]);neck.push(...grid.at(-1));
    for(const {i,sign} of holes) {
      // Traverse the cutout perimeter, in the same order as a cuff ring.
      const loop=[], angles=[];
      function corner(r,j) {
        loop.push(at(r,i+j));
        const v=2*(r-holeBottom)/(holeTop-holeBottom)-1;
        const u=sign*(2*j/holeWidth-1);
        angles.push(Math.atan2(u,v));
      }
      for(let j=0;j<holeWidth;j++)corner(holeBottom,j);
      for(let r=holeBottom;r<holeTop;r++)corner(r,holeWidth);
      for(let j=holeWidth;j>0;j--)corner(holeTop,j);
      for(let r=holeTop;r>holeBottom;r--)corner(r,0);
      const angle=rad(32), along=[sign*Math.sin(angle),-Math.cos(angle),0], across=[sign*Math.cos(angle),Math.sin(angle),0];
      const pivot=[sign*.48,.65,0];
      let center=add(pivot,scale(along,ease ? .58 : .60));
      if(fullerGrade){
        // The enlarged bodice can overlap the inner cuff if its center stays
        // at the old cut's placement. Carry the actual lower armhole's grade
        // displacement across the sleeve axis, preserving axial length, cuff
        // radii, orientation, the sewn opening and the existing mapping.
        const underarm=at(holeBottom,i+holeWidth/2);
        const originalX=sign*rings[holeBottom][1]*(ease?1-.068:1);
        const gradeShift=[positions[3*underarm]-originalX,0,0];
        center=add(center,scale(across,dot(gradeShift,across)));
      }
      const cuff=angles.map(a=>put(add(center,add(scale(across,(ease ? .24 : .22)*Math.cos(a)),[0,0,(ease ? .26 : .21)*Math.sin(a)]))));
      const middle=loop.map((id,j)=>put(mix(point(Float64Array.from(positions),id),point(Float64Array.from(positions),cuff[j]),.52)));
      for(let j=0;j<loop.length;j++) {
        const k=(j+1)%loop.length;
        quad(loop[j],loop[k],middle[k],middle[j],j%2);
        quad(middle[j],middle[k],cuff[k],cuff[j],j%2);
        seams.push([loop[j],loop[k]]);
      }
      cuffs.push(cuff);
    }
    // Drop unused cutout interior vertices. No loose particles can affect the
    // audit or the physical result.
    const live=[...new Set(faces.flat())].sort((a,b)=>a-b), map=new Map(live.map((v,i)=>[v,i]));
    const remap=ids=>ids.map(i=>map.get(i));
    return {positions:Float64Array.from(live.flatMap(i=>positions.slice(3*i,3*i+3))),faces:faces.map(remap),seams:seams.map(remap),neck:remap(neck),hem:remap(hem),cuffs:cuffs.map(remap),patternChestCircumference};
  }

  // Compliance / dt², as in the original cloth distance solver. The knit
  // preset is more extensible and easier to bend; no change in mass or drag.
  const MATERIALS=Object.freeze({
    original:Object.freeze({stretch:.015,bend:5}),
    knit:Object.freeze({stretch:.075,bend:12}),
  });
  class Doll {
    constructor({gravity=GRAVITY,ease=false,material='original',returnArm=false,bodySpec=null,fullerGrade=false}={}) {
      Object.assign(this,shirt(ease,fullerGrade));
      if(!Object.hasOwn(MATERIALS,material))throw new Error('unknown doll material');
      this.material=MATERIALS[material];this.returnArm=returnArm;this.bodySpec=bodySpec;
      this.gravity=gravity;this.tick=0;this.parts=bodyAt(0,returnArm,bodySpec);
      this.previous=this.positions.slice();this.rest=this.positions.slice();
      this.velocity=new Float64Array(this.positions.length);
      this.mass=new Float64Array(this.positions.length/3).fill(1);
      const edges=new Map();
      for(const face of this.faces) for(let i=0;i<3;i++) {
        const a=face[i],b=face[(i+1)%3],key=edgeKey(a,b),opposite=face[(i+2)%3];
        if(edges.has(key)) edges.get(key).opposite.push(opposite);
        else edges.set(key,{a,b,rest:distance(this.rest,a,b),lambda:0,opposite:[opposite]});
      }
      this.edges=[...edges.values()];
      this.bends=this.edges.filter(e=>e.opposite.length===2).map(e=>({a:e.opposite[0],b:e.opposite[1],rest:distance(this.rest,...e.opposite),lambda:0}));
      this.contact={up:0,total:0,faces:0};
    }
    project(ids,part) {
      const p=this.positions, a=3*ids[0], b=3*ids[1], c=3*ids[2];
      for(let k=0;k<3;k++) if(Math.min(p[a+k],p[b+k],p[c+k])>part.hi[k]+SKIN*4 ||
        Math.max(p[a+k],p[b+k],p[c+k])<part.lo[k]-SKIN*4)return;
      const world=ids.map(v=>point(p,v));
      const {w,q,rho}=closest(world.map(p=>toLocal(p,part)));
      const target=1+SKIN/part.minR;
      if(rho>=target || rho<1e-10) return;
      const grad=q.reduce((sum,x,i)=>add(sum,scale(part.a[i],x/(rho*part.radii[i]))),[0,0,0]);
      const norm=dot(grad,grad), weight=w.reduce((s,x)=>s+x*x,0);
      const correction=scale(grad,(target-rho)/(weight*norm));
      for(let j=0;j<ids.length;j++) for(let k=0;k<3;k++) this.positions[ids[j]*3+k]+=w[j]*correction[k];
      this.contact.up+=correction[1];this.contact.total+=Math.hypot(...correction);this.contact.faces++;
    }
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
        for(const e of this.edges)projectDistance(this.positions,this.mass,e,this.material.stretch);
        for(const e of this.bends)projectDistance(this.positions,this.mass,e,this.material.bend);
        if(i>=5)projectSelfContacts(this.positions,this.previous,this.mass,this.faces);
        for(const f of this.faces)for(const part of this.parts) this.project(f,part);
      }
      for(let i=0;i<this.positions.length;i++)this.velocity[i]=(this.positions[i]-this.previous[i])/DT*.965;
    }
  }
  return {Doll,shirt,bodyAt,pose,closest,box,overlap,toLocal,fromLocal,yawPoint,add,sub,scale,dot,cross,unit,clamp,mix,DT,GRAVITY,SKIN,STAGES,TICKS,MATERIALS};
});
