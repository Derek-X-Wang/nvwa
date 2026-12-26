
'use strict';
// Source port of the S939 d4b1efb decoupled Neo-Hookean XPBD constraints,
// lumped tet masses, projected face/edge events and strict crossing predicate.
const H = 1/60, SWEEPS = 8, N = 6, START = 1, END = 3, RATE = .85;
const SHEAR = 15, BULK = 6400, GUARD = 1e-7, MIN_J = 1e-6;
const zero = () => [0,0,0];
const add = (a,b) => [a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul = (a,s) => [a[0]*s,a[1]*s,a[2]*s];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm = a => Math.sqrt(dot(a,a));
const cof = ([a,b,c]) => [cross(b,c),cross(c,a),cross(a,b)];
const determinant = ([a,b,c]) => dot(a,cross(b,c));
const edges = ([a,b,c,d]) => [sub(b,a),sub(c,a),sub(d,a)];
const mat = (m,g) => add(add(mul(m[0],g[0]),mul(m[1],g[1])),mul(m[2],g[2]));
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
const PERMS = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const EDGES = [[0,1],[1,2],[2,0]];
function makeBody(side) {
  const size=side<0?[1,1.05,.50]:[.65,.75,.35], center=[side<0?-1.03:.65,0,0];
  const rest=[], tets=[], faces=new Map();
  const id = (i,j,k) => (i*(N+1)+j)*(N+1)+k;
  // Continuous cube-to-sphere mapping, including the interior lattice.
  for(let i=0;i<=N;i++) for(let j=0;j<=N;j++) for(let k=0;k<=N;k++) {
    const [x,y,z]=[i,j,k].map(v=>2*v/N-1);
    const p=[x*Math.sqrt(1-y*y/2-z*z/2+y*y*z*z/3),y*Math.sqrt(1-x*x/2-z*z/2+x*x*z*z/3),z*Math.sqrt(1-x*x/2-y*y/2+x*x*y*y/3)];
    p[2]=Math.max(-.72,p[2])+.72;
    rest.push(p.map((v,k)=>v*size[k]+center[k]));
  }
  const mass=rest.map(()=>0);
  for(let i=0;i<N;i++) for(let j=0;j<N;j++) for(let k=0;k<N;k++) for(const perm of PERMS) {
    const ijk=[i,j,k], ids=[id(...ijk)];
    for(const axis of perm){ijk[axis]++;ids.push(id(...ijk));}
    if(determinant(edges(ids.map(i=>rest[i])))<0) [ids[2],ids[3]]=[ids[3],ids[2]];
    const e=edges(ids.map(i=>rest[i])), d=determinant(e);
    if(!(d>0)) throw Error('Degenerate source tet');
    const g=cof(e).map(v=>mul(v,1/d)), volume=d/6;
    tets.push({ids,volume,g:[mul(add(add(g[0],g[1]),g[2]),-1),...g]});
    for(const i of ids) mass[i]+=volume/4;
    const [a,b,c,f]=ids;
    for(const face of [[b,c,f],[a,f,c],[a,b,f],[a,c,b]]) {
      const key=[...face].sort((a,b)=>a-b).join(',');
      if(faces.has(key)) faces.get(key).count++; else faces.set(key,{count:1,face});
    }
  }
  const surface=[...faces.values()].filter(f=>f.count===1).map(f=>f.face);
  const volume=tets.reduce((s,t)=>s+t.volume,0);
  const anchors=rest.map((p,i)=>p[2]===0?i:-1).filter(i=>i>=0);
  const pole=[rest.reduce((a,p,i)=>p[0]<rest[a][0]?i:a,0),rest.reduce((a,p,i)=>p[0]>rest[a][0]?i:a,0)];
  const selfPairs=[];
  for(let i=0;i<surface.length;i++)for(let j=i+1;j<surface.length;j++)
    if(!surface[i].some(id=>surface[j].includes(id)))selfPairs.push([i,j]);
  return {side,rest,tets,surface,selfPairs,mass,inv:mass.map((m,i)=>anchors.includes(i)?0:1/m),anchors,pole,volume,growth:1,center,surfaceCount:new Set(surface.flat()).size,x:rest.map(p=>[...p]),v:rest.map(zero)};
}
function deformation(body,tet) {
  const e=edges(tet.ids.map(i=>body.x[i]));
  return [0,1,2].map(k=>mat(e,[tet.g[1][k],tet.g[2][k],tet.g[3][k]]));
}
function elasticData(body,tet,dev) {
  // Lower's evolving stress-free metric is axial-biased; its determinant
  // equals the current target volume ratio. Upper growth remains exactly 1.
  const scale=[body.growth**.44,body.growth**.28,body.growth**.28];
  const f=deformation(body,tet).map((v,k)=>mul(v,1/scale[k])), j=determinant(f);
  if(!Number.isFinite(j)||j<=MIN_J) throw Error('Invalid elastic determinant '+j);
  const c=cof(f); let value=j-1, gradient=c;
  if(dev){
    const i1=f.reduce((s,v)=>s+dot(v,v),0), factor=Math.pow(j,-2/3), squared=factor*i1-3;
    if(!Number.isFinite(squared)||squared < -1e-10) throw Error('Invalid isochoric invariant');
    if(squared<=1e-12) return {value:0,g:tet.ids.map(zero),stiffness:(body.side<0?200:SHEAR)*tet.volume};
    value=Math.sqrt(squared);
    gradient=f.map((v,k)=>mul(sub(v,mul(c[k],i1/(3*j))),factor/value));
  }
  gradient=gradient.map((v,k)=>mul(v,1/scale[k]));
  const g=tet.g.map(v=>mat(gradient,v));
  return {value,g,stiffness:(dev?(body.side<0?200:SHEAR):BULK)*tet.volume};
}
function elastic(body,tet,dev,lambda,h) {
  const {value,g,stiffness}=elasticData(body,tet,dev);
  if(dev&&value===0)return 0;
  const alpha=1/(stiffness*h*h);
  const denominator=alpha+g.reduce((s,v,k)=>s+body.inv[tet.ids[k]]*dot(v,v),0);
  const dl=(-value-alpha*lambda)/denominator;
  for(let k=0;k<4;k++) {const i=tet.ids[k];body.x[i]=add(body.x[i],mul(g[k],body.inv[i]*dl));}
  return lambda+dl;
}
function centroid(body){return mul(body.x.reduce((s,p,i)=>add(s,mul(p,body.mass[i])),zero()),1/body.volume);}
function bounds(points){return [0,1,2].map(k=>[Math.min(...points.map(p=>p[k])),Math.max(...points.map(p=>p[k]))]);}
const yz = (a,b) => a[1]*b[2]-a[2]*b[1];
function projected(body,direction){
  const faces=[];
  for(const ids of body.surface){
    const p=ids.map(i=>body.x[i]), area=yz(sub(p[1],p[0]),sub(p[2],p[0]));
    if(area*direction>1e-14) faces.push({ids,p,area,box:bounds(p)});
  }
  return faces;
}
function bary(p,f){
  const [a,b,c]=f.p, v=yz(sub(p,a),sub(c,a))/f.area, w=yz(sub(b,a),sub(p,a))/f.area;
  const weights=[1-v-w,v,w];
  if(weights.some(x=>x< -1e-10)) return null;
  const positive=weights.map(x=>Math.max(x,0)), s=positive.reduce((a,b)=>a+b,0);
  return positive.map(x=>x/s);
}
function edgeWeights([i,j],t){const w=[0,0,0];w[i]=1-t;w[j]=t;return w;}
function intersection(p,q,a,b){
  const r=sub(q,p),s=sub(b,a),d=yz(r,s);
  if(Math.abs(d)<=1e-14)return null;
  const t=yz(sub(a,p),s)/d,u=yz(sub(a,p),r)/d;
  return t < -1e-10 || t > 1+1e-10 || u < -1e-10 || u > 1+1e-10 ? null : [clamp(t,0,1),clamp(u,0,1)];
}
function axisOverlap(a,b,k){return a[k][1]>=b[k][0]-1e-10&&b[k][1]>=a[k][0]-1e-10;}
function boxOverlap(a,b,axes){for(const k of axes)if(!axisOverlap(a,b,k))return false;return true;}
function envelopes(left,right,project,loads,scale=1){
  // S939 projected event candidates: vertex-in-face and edge-edge.
  // yz remains frozen for this pass; nonnegative weights make gaps monotone.
  let minimum=Infinity, contacts=0, events=0;
  const nearMin=[Infinity,Infinity,Infinity],nearMax=[-Infinity,-Infinity,-Infinity];
  if(project&&Math.max(...left.x.map(p=>p[0]))+GUARD<Math.min(...right.x.map(p=>p[0])))return;
  const lf=projected(left,1),rf=projected(right,-1);
  function event(a,b,lw,rw){
    events++;
    let gap=0,denom=0;
    for(let i=0;i<3;i++){
      gap+=right.x[b.ids[i]][0]*rw[i]-left.x[a.ids[i]][0]*lw[i];
      denom+=left.inv[a.ids[i]]*lw[i]**2+right.inv[b.ids[i]]*rw[i]**2;
    }
    minimum=Math.min(minimum,gap);
    if(gap<0.002){
      contacts++;
      if(!project){
        const p=lw.reduce((sum,w,i)=>add(sum,mul(left.x[a.ids[i]],w)),zero());
        for(let k=0;k<3;k++){nearMin[k]=Math.min(nearMin[k],p[k]);nearMax[k]=Math.max(nearMax[k],p[k]);}
      }
    }
    if(project&&gap<GUARD){
      if(denom<1e-18)throw Error("Fixed contact conflict");
      const correction=(GUARD-gap)/denom;
      for(let i=0;i<3;i++){
        left.x[a.ids[i]][0]-=left.inv[a.ids[i]]*lw[i]*correction;
        right.x[b.ids[i]][0]+=right.inv[b.ids[i]]*rw[i]*correction;
        if(loads){
          loads[0].contact[a.ids[i]][0]-=lw[i]*correction/scale;
          loads[1].contact[b.ids[i]][0]+=rw[i]*correction/scale;
        }
      }
    }
  }
  for(const a of lf) for(const b of rf){
    if(!boxOverlap(a.box,b.box,[1,2]))continue;
    for(let i=0;i<3;i++){
      const unit=[0,0,0];unit[i]=1;
      const v=bary(a.p[i],b),w=bary(b.p[i],a);
      if(v)event(a,b,unit,v);if(w)event(a,b,w,unit);
    }
    for(const e of EDGES)for(const f of EDGES){
      const hit=intersection(a.p[e[0]],a.p[e[1]],b.p[f[0]],b.p[f[1]]);
      if(hit)event(a,b,edgeWeights(e,hit[0]),edgeWeights(f,hit[1]));
    }
  }
  return {minimum,contacts,events,nearSpan:contacts?nearMax.map((v,k)=>v-nearMin[k]):[0,0,0]};
}
function strictCross(p,q,[a,b,c]){
  const ab=sub(b,a),ac=sub(c,a),n=cross(ab,ac),len=norm(n);
  if(!len)return false;
  const dp=dot(sub(p,a),n)/len,dq=dot(sub(q,a),n)/len;
  if(!((dp>1e-9&&dq< -1e-9)||(dp< -1e-9&&dq>1e-9)))return false;
  const r=sub(add(p,mul(sub(q,p),dp/(dp-dq))),a);
  const v=dot(cross(r,ac),n)/dot(n,n),w=dot(cross(ab,r),n)/dot(n,n);
  return v>=-1e-10&&w>=-1e-10&&v+w<=1+1e-10;
}
function crossingReport(bodies){
  const faces=bodies.map(body=>body.surface.map(ids=>{const p=ids.map(i=>body.x[i]);return {ids,p,box:bounds(p)};}));
  let crossBody=0,self=0,crossCandidates=0,selfCandidates=0;
  function witness(a,b){
    if(!axisOverlap(a.box,b.box,0)||!axisOverlap(a.box,b.box,1)||!axisOverlap(a.box,b.box,2))return false;
    return EDGES.some(([i,j])=>strictCross(a.p[i],a.p[j],b.p)||strictCross(b.p[i],b.p[j],a.p));
  }
  for(const a of faces[0])for(const b of (faces[1]||[])){crossCandidates++;if(witness(a,b))crossBody++;}
  for(let k=0;k<faces.length;k++){
    const group=faces[k];
    if(bodies[k].selfPairs){
      for(const [i,j] of bodies[k].selfPairs){selfCandidates++;if(witness(group[i],group[j]))self++;}
    }else{
      for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
        const a=group[i],b=group[j];if(a.ids.some(id=>b.ids.includes(id)))continue;
        selfCandidates++;if(witness(a,b))self++;
      }
    }
  }
  return {crossBody,self,crossCandidates,selfCandidates};
}
function tetReport(body){
  let volume=0,minJ=Infinity,inverted=0;
  for(const tet of body.tets){const j=determinant(deformation(body,tet));if(!Number.isFinite(j))throw Error('Nonfinite tet');minJ=Math.min(minJ,j);if(j<=0)inverted++;volume+=j*tet.volume;}
  return {volumeError:volume/(body.volume*body.growth)-1,minJ,inverted};
}
function measure(scene){
  const {bodies}=scene;
  return {...(bodies.length===2?envelopes(...bodies,false):{minimum:null,contacts:0,events:0,nearSpan:[0,0,0]}),...crossingReport(bodies),bodies:bodies.map(body=>{
    const c=centroid(body), free=centroid({...body,x:body.rest});
    const extent=bounds(body.x).map(([lo,hi],k)=>(hi-lo)/(bounds(body.rest)[k][1]-bounds(body.rest)[k][0])-1);
    const residual=Math.max(...body.x.map((p,i)=>norm(sub(p,body.rest[i]))));
    const anchorError=Math.max(...body.anchors.map(i=>norm(sub(body.x[i],body.rest[i]))));
    const [lo,hi]=body.pole,freeSpan=body.rest[hi][0]-body.rest[lo][0];
    return {...tetReport(body),extent,residual,anchorError,center:c,lift:c[0]-free[0],
      poleCompression:1-(body.x[hi][0]-body.x[lo][0])/freeSpan,
      contactLift:body.x[lo][0]-body.rest[lo][0],topLift:body.x[hi][0]-body.rest[hi][0],
      wallGap:Math.min(...body.x.map(p=>p[2])),growth:body.growth};
  })};
}
function newLoads(bodies){return bodies.map(b=>({contact:b.x.map(zero),wall:b.x.map(zero)}));}
function projectWall(body,loads,scale){
  for(let i=0;i<body.x.length;i++)if(body.x[i][2]<0){
    if(!body.inv[i])throw Error('Fixed wall conflict');
    loads.wall[i][2]-=body.x[i][2]/(body.inv[i]*scale);
    body.x[i][2]=0;
  }
}
function snapshot(scene){return {growth:scene.growth,tick:scene.tick,checkedMinJ:scene.checkedMinJ,lastLoads:scene.lastLoads,
  bodies:scene.bodies.map(body=>({x:body.x.map(p=>[...p]),v:body.v.map(p=>[...p]),growth:body.growth}))};}
function restore(scene,prior){
  for(let i=0;i<scene.bodies.length;i++)Object.assign(scene.bodies[i],prior.bodies[i]);
  Object.assign(scene,{growth:prior.growth,tick:prior.tick,checkedMinJ:prior.checkedMinJ,lastLoads:prior.lastLoads});
}
function validate(report,contact){
  // Only the interbody constraint is disabled in the counterfactual. Its
  // crossings and signed gaps remain measured and are expected to be invalid.
  if(report.self||contact&&(report.crossBody||report.minimum!==null&&report.minimum< -1e-9)||
      report.bodies.some(b=>b.inverted||b.minJ<=MIN_J||b.anchorError!==0||b.wallGap<0||Math.abs(b.volumeError)>=.05))
    throw Error('Invalid output geometry '+JSON.stringify({gap:report.minimum,cross:report.crossBody,self:report.self,bodies:report.bodies.map(b=>({minJ:b.minJ,inverted:b.inverted,wallGap:b.wallGap,anchorError:b.anchorError,volumeError:b.volumeError}))}));
}
function createScene(mode='pair',h=H){
  const bodies=[makeBody(-1),makeBody(1)];
  return {bodies,mode,h,growth:START,tick:0,solverMs:0,metricsMs:0,checkedMinJ:1,lastLoads:newLoads(bodies)};
}
function step(scene,target){
  const begin=performance.now(),prior=snapshot(scene),h=scene.h,contact=scene.mode!=='off';
  const next=scene.growth+clamp(target-scene.growth,-RATE*h,RATE*h),loads=newLoads(scene.bodies);
  let checkedMinJ=Infinity;
  try {
    for(const body of scene.bodies){
      body.growth=body.side<0?next:1;
      body.x=body.x.map((p,i)=>body.inv[i]?add(p,mul(body.v[i],h)):[...body.rest[i]]);
      const t=tetReport(body);checkedMinJ=Math.min(checkedMinJ,t.minJ);if(t.minJ<=MIN_J)throw Error('Invalid prediction');
    }
    const multipliers=scene.bodies.map(body=>body.tets.map(()=>[0,0]));
    for(let sweep=0;sweep<SWEEPS;sweep++){
      for(let j=0;j<scene.bodies.length;j++){
        const body=scene.bodies[j];
        for(let k=0;k<body.tets.length;k++){
          const i=(sweep+scene.tick)%2?body.tets.length-1-k:k;
          const tet=body.tets[i], l=multipliers[j][i];
          l[0]=elastic(body,tet,false,l[0],h);l[1]=elastic(body,tet,true,l[1],h);
        }
        // Fixed rear patches and unilateral wall contact.
        projectWall(body,loads[j],h*h);
      }
      if(contact)envelopes(...scene.bodies,true,loads,h*h);
      for(const body of scene.bodies){const t=tetReport(body);checkedMinJ=Math.min(checkedMinJ,t.minJ);if(t.minJ<=MIN_J)throw Error('Invalid corrected tet');}
    }
    for(let j=0;j<scene.bodies.length;j++){
      const body=scene.bodies[j];body.v=body.x.map((p,i)=>mul(sub(p,prior.bodies[j].x[i]),Math.exp(-8*h)/h));
    }
    const solverElapsed=performance.now()-begin;
    const measured=performance.now(),report=measure(scene);
    validate(report,contact);
    scene.growth=next;scene.tick++;scene.checkedMinJ=Math.min(scene.checkedMinJ,checkedMinJ);scene.lastLoads=loads;
    scene.solverMs+=solverElapsed;scene.metricsMs+=performance.now()-measured;
    return report;
  }catch(error){restore(scene,prior);throw error;}
}

// Differentiate the actual held-state elastic energy, independently of the
// projection history. The force is -dE/dx on every node, including mounts.
function elasticState(body){
  const force=body.x.map(zero);
  let energy=0;
  for(const tet of body.tets)for(const dev of [false,true]){
    const {value,g,stiffness}=elasticData(body,tet,dev);
    energy+=.5*stiffness*value*value;
    for(let k=0;k<4;k++){
      const i=tet.ids[k];
      force[i]=add(force[i],mul(g[k],-stiffness*value));
    }
  }
  return {force,energy};
}
function loadSum(positions,forces){
  const force=zero(),torque=zero();
  let forceL1=0,torqueL1=0,maxNode=0;
  for(let i=0;i<forces.length;i++){
    const f=forces[i],m=cross(positions[i],f);
    forceL1+=norm(f);torqueL1+=norm(m);maxNode=Math.max(maxNode,norm(f));
    for(let k=0;k<3;k++){force[k]+=f[k];torque[k]+=m[k];}
  }
  return {force,torque,forceL1,torqueL1,maxNode};
}
function reactions(scene,loads=scene.lastLoads){
  return scene.bodies.map((body,b)=>{
    const elastic=elasticState(body),{contact,wall}=loads[b];
    // Fixed nodes have zero acceleration and receive the virtual contact
    // force too. Their support is the negative total other load at the node.
    const anchor=body.x.map((p,i)=>body.inv[i]?zero():mul(add(add(elastic.force[i],contact[i]),wall[i]),-1));
    const external=body.x.map((p,i)=>add(add(contact[i],wall[i]),anchor[i]));
    const residual=body.x.map((p,i)=>add(elastic.force[i],external[i]));
    const internal=loadSum(body.x,elastic.force),net=loadSum(body.x,external),free=loadSum(body.x,residual);
    const contactLoad=loadSum(body.x,contact),wallLoad=loadSum(body.x,wall),anchorLoad=loadSum(body.x,anchor);
    // Torque is reported about the same fixed world origin for both bodies.
    const forceScale=Math.max(1,contactLoad.forceL1+wallLoad.forceL1+anchorLoad.forceL1);
    const torqueScale=Math.max(1,contactLoad.torqueL1+wallLoad.torqueL1+anchorLoad.torqueL1);
    return {energy:elastic.energy,elastic:internal,contact:contactLoad,wall:wallLoad,anchor:anchorLoad,
      external:net,freeResidual:free,forceRatio:norm(net.force)/forceScale,torqueRatio:norm(net.torque)/torqueScale,
      nodalRatio:free.forceL1/Math.max(1,internal.forceL1+forceScale),
      maxSpeed:Math.max(...body.v.map(norm)),
      maxWallLiftOffForce:Math.max(...wall.map((f,i)=>body.x[i][2]>1e-8?norm(f):0)),
      minCompressiveNodeForce:Math.min(...contact.map(f=>body.side*f[0])),
      wallLoadedNodes:wall.filter(f=>f[2]>0).length,anchors:body.anchors.length};
  });
}

// A single bounded quasi-static alternative: mass-metric projected elastic
// energy descent, zero inertia, monotone line search. It uses the same hard
// wall and interbody projections and the same growth-dependent energy.
function staticIteration(scene,target,initialAlpha){
  const prior=snapshot(scene);
  scene.bodies[0].growth=target;
  const states=scene.bodies.map(elasticState),energy=states.reduce((sum,s)=>sum+s.energy,0);
  let failure='energy did not decrease';
  for(let k=0;k<20;k++){
    const alpha=initialAlpha/2**k,loads=newLoads(scene.bodies);
    try{
      for(let b=0;b<scene.bodies.length;b++){
        const body=scene.bodies[b];
        body.x=prior.bodies[b].x.map((p,i)=>body.inv[i]?add(p,mul(states[b].force[i],body.inv[i]*alpha)):[...body.rest[i]]);
        body.v=body.x.map(zero);
        projectWall(body,loads[b],alpha);
      }
      envelopes(...scene.bodies,true,loads,alpha);
      const report=measure(scene);validate(report,true);
      const nextEnergy=scene.bodies.map(elasticState).reduce((sum,s)=>sum+s.energy,0);
      if(nextEnergy>energy+1e-12*Math.max(1,energy))throw Error('Energy increased');
      scene.growth=target;scene.tick++;scene.lastLoads=loads;
      scene.checkedMinJ=Math.min(scene.checkedMinJ,...report.bodies.map(b=>b.minJ));
      return {report,alpha,energy:nextEnergy,move:Math.max(...scene.bodies.flatMap((b,j)=>b.x.map((p,i)=>norm(sub(p,prior.bodies[j].x[i])))))};
    }catch(error){failure=String(error);}
  }
  restore(scene,prior);
  throw Error('Static line search exhausted: '+failure);
}
