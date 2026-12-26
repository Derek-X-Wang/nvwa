'use strict';

// S985's dynamic elastic constraints and fixed scan order with the additional
// bilateral wall-normal backing constraint and passive disk spring. Contact,
// signed volume, surface crossing, and output validation use S985 directly.
const {SWEEPS,MIN_J,envelopes,tetReport,measure,validate,add,sub,mul} = require('../90-s985-wall-lift/physics.js');
const {dot,cross,edges,determinant} = require('../91-s986-wall-signal/geometry.cjs');
const zero = () => [0,0,0];
const cof = ([a,b,c]) => [cross(b,c),cross(c,a),cross(a,b)];
const mat = (m,g) => add(add(mul(m[0],g[0]),mul(m[1],g[1])),mul(m[2],g[2]));

function elastic(body,tet,dev,lambda,h) {
  const e = edges(tet.ids.map(i=>body.x[i]));
  const exponent=tet.growthExponents;
  const scale = exponent ? exponent.map(value=>body.growth**value) :
    [body.growth**.44,body.growth**.28,body.growth**.28];
  const f = [0,1,2].map(k=>mul(mat(e,[tet.g[1][k],tet.g[2][k],tet.g[3][k]]),1/scale[k]));
  const j = determinant(f);
  if (!Number.isFinite(j) || j<=MIN_J) throw Error('Invalid elastic determinant '+j);
  const c = cof(f);
  let value = j-1, gradient = c;
  if (dev) {
    const i1 = f.reduce((s,v)=>s+dot(v,v),0), factor = Math.pow(j,-2/3), squared = factor*i1-3;
    if (!Number.isFinite(squared) || squared < -1e-10) throw Error('Invalid isochoric invariant');
    if (squared<=1e-12) return 0;
    value = Math.sqrt(squared);
    gradient = f.map((v,k)=>mul(sub(v,mul(c[k],i1/(3*j))),factor/value));
  }
  gradient = gradient.map((v,k)=>mul(v,1/scale[k]));
  const g = tet.g.map((v,k)=>{
    const free = mat(gradient,v);
    // Remove the constrained normal DOF from both the correction and its
    // denominator. Wall tangent motion remains a genuine elastic DOF.
    if (body.backingSet.has(tet.ids[k])) free[2]=0;
    return free;
  });
  const stiffness = (dev?(body.side<0?200:body.shear):6400)*tet.volume;
  const alpha = 1/(stiffness*h*h);
  const denominator = alpha+g.reduce((s,v,k)=>s+body.inv[tet.ids[k]]*dot(v,v),0);
  const dl = (-value-alpha*lambda)/denominator;
  for (let k=0;k<4;k++) {
    const i=tet.ids[k];
    body.x[i]=add(body.x[i],mul(g[k],body.inv[i]*dl));
  }
  return lambda+dl;
}

function diskSprings(body, multipliers, h) {
  if (!body.springPerArea) return;
  for (const i of body.backing) {
    const alpha = 1/(body.springPerArea*body.areaWeights[i]*h*h);
    for (let k=0;k<2;k++) {
      const value = body.x[i][k]-body.rest[i][k];
      const dl = (-value-alpha*multipliers[i][k])/(body.inv[i]+alpha);
      body.x[i][k] += body.inv[i]*dl;
      multipliers[i][k] += dl;
    }
  }
}

function attachment(body) {
  let area = 0, dx = 0, dy = 0, backingError = 0, maxTangential = 0;
  for (const i of body.backing) {
    const w = body.areaWeights[i], d = sub(body.x[i],body.rest[i]);
    area += w;
    dx += w*d[0]; dy += w*d[1];
    backingError = Math.max(backingError,Math.abs(d[2]));
    maxTangential = Math.max(maxTangential,Math.hypot(d[0],d[1]));
  }
  return {backingError, meanTangential:[dx/area,dy/area],maxTangential,
    springForce:[-body.springPerArea*dx,-body.springPerArea*dy]};
}

function measureAttached(scene) {
  const report = measure(scene);
  for (let j=0;j<scene.bodies.length;j++) {
    const body=scene.bodies[j], metrics=attachment(body);
    if (!body.anchors.length) report.bodies[j].anchorError=0;
    Object.assign(report.bodies[j],metrics);
    if (metrics.backingError!==0) throw Error('Backing left wall '+JSON.stringify(metrics));
  }
  return report;
}

function stepAttached(scene,target) {
  const begin=performance.now(),h=scene.h,contact=scene.mode!=='off';
  const prior=scene.bodies.map(body=>({x:body.x.map(p=>[...p]),v:body.v.map(p=>[...p]),growth:body.growth}));
  const loads=scene.bodies.map(body=>({contact:body.x.map(zero),wall:body.x.map(zero)}));
  let checkedMinJ=Infinity;
  function check(body,label) {
    const t=tetReport(body);
    checkedMinJ=Math.min(checkedMinJ,t.minJ);
    if (t.minJ<=MIN_J) throw Error(label+' J='+t.minJ);
    if (body.backing.some(i=>body.x[i][2]!==0)) throw Error(label+' backing detached');
  }
  try {
    for (const body of scene.bodies) {
      body.growth=body.side<0?target:1;
      body.x=body.x.map((p,i)=>{
        if (!body.inv[i]) return [...body.rest[i]];
        const next=add(p,mul(body.v[i],h));
        if (body.backingSet.has(i)) next[2]=0;
        return next;
      });
      check(body,'Invalid prediction');
    }
    const multipliers=scene.bodies.map(body=>body.tets.map(()=>[0,0]));
    const springMultipliers=scene.bodies.map(body=>body.x.map(zero));
    for (let sweep=0;sweep<SWEEPS;sweep++) {
      for (let j=0;j<scene.bodies.length;j++) {
        const body=scene.bodies[j];
        for (let k=0;k<body.tets.length;k++) {
          const tet=body.tets[k], l=multipliers[j][k];
          l[0]=elastic(body,tet,false,l[0],h);
          l[1]=elastic(body,tet,true,l[1],h);
        }
        diskSprings(body,springMultipliers[j],h);
        for (let i=0;i<body.x.length;i++) if (body.x[i][2]<0) {
          if (!body.inv[i]) throw Error('Fixed wall conflict');
          loads[j].wall[i][2]-=body.x[i][2]/(body.inv[i]*h*h);
          body.x[i][2]=0;
        }
      }
      if (contact) envelopes(...scene.bodies,true,loads,h*h);
      for (const body of scene.bodies) check(body,'Invalid corrected tet sweep='+sweep);
    }
    for (let j=0;j<scene.bodies.length;j++) {
      const body=scene.bodies[j];
      body.v=body.x.map((p,i)=>mul(sub(p,prior[j].x[i]),Math.exp(-8*h)/h));
    }
    const solverElapsed=performance.now()-begin, measured=performance.now(), report=measureAttached(scene);
    validate(report,contact);
    scene.growth=target; scene.tick++; scene.checkedMinJ=Math.min(scene.checkedMinJ,checkedMinJ); scene.lastLoads=loads;
    scene.solverMs+=solverElapsed; scene.metricsMs+=performance.now()-measured;
    return report;
  } catch (error) {
    for (let i=0;i<scene.bodies.length;i++) Object.assign(scene.bodies[i],prior[i]);
    throw error;
  }
}

module.exports={stepAttached,measureAttached};
