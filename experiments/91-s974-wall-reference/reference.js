// Static, growth-one upper body. The retained source supplies the exact mesh,
// material constants, geometry checks and a separate elastic-force evaluator.
const REL = 1e-6;
const SOLVE_REL = 1e-9;
const FD_REL = 1e-5;
const MAX_ITER = 100;
const MAX_LINES = 24;
const DEADLINE = performance.now() + 300000;
const log = (label, value) => console.log(label, JSON.stringify(value));

// Columns of F and cof(F); W = V/2 [mu (J^(-2/3) I1 - 3) + K (J-1)^2].
// Use the retained evaluator's tiny isochoric cutoff for energy and gradient.
// At the cutoff use the smooth limiting Hessian as the Newton metric.
function response(points, tet) {
  const e = edges(points);
  const f = [0, 1, 2].map(k => mat(e, [tet.g[1][k], tet.g[2][k], tet.g[3][k]]));
  const c = cof(f), j = dot(f[0], c[0]);
  if (!(j > MIN_J) || !Number.isFinite(j)) throw Error('Invalid static J ' + j);
  const i1 = f.reduce((sum, v) => sum + dot(v, v), 0);
  const s = j ** (-2/3), squared = s*i1 - 3, q = i1/(3*j);
  if (!Number.isFinite(squared) || squared < -1e-10) throw Error('Invalid static invariant');
  const mu = SHEAR*tet.volume, bulk = BULK*tet.volume;
  const dev = squared > 1e-12 ? .5*mu*squared : 0;
  const vol = .5*bulk*(j-1)**2;
  const p = f.map((v,k) => add(dev ? mul(sub(v,mul(c[k],q)),mu*s) : zero(), mul(c[k],bulk*(j-1))));
  return {f,c,j,i1,s,q,mu,bulk,dev,vol,p};
}

// Differentiate P = dW/dF in an arbitrary direction dF, including the
// derivative of the determinant and cofactor. No numerical Hessian sweeps.
function tangent(r, df) {
  const {f,c,j,i1,s,q,mu,bulk} = r;
  const dc = [0,1,2].map(k => {
    const a = (k+1)%3, b = (k+2)%3;
    return add(cross(df[a],f[b]),cross(f[a],df[b]));
  });
  const dj = c.reduce((sum,v,k) => sum+dot(v,df[k]),0);
  const di1 = 2*f.reduce((sum,v,k) => sum+dot(v,df[k]),0);
  const ds = -2*s*dj/(3*j), dq = di1/(3*j)-i1*dj/(3*j*j);
  return f.map((v,k) => add(
    mul(add(mul(sub(v,mul(c[k],q)),ds),
      mul(sub(sub(df[k],mul(c[k],dq)),mul(dc[k],q)),s)),mu),
    mul(add(mul(c[k],dj),mul(dc[k],j-1)),bulk)));
}

function preflight(body) {
  let gradientError = 0, tangentError = 0, retainedError = 0;
  const epsilon = 1e-6;
  for (const tet of body.tets) {
    // Nonzero test strain only for differentiation, independent of the solve seed.
    const points = tet.ids.map(i => body.rest[i].map((v,k) => v + .0003*Math.sin(17*i+5*k)));
    const direction = tet.ids.map(i => [0,1,2].map(k => Math.cos(7*i+3*k)));
    const r = response(points,tet);
    const perturbed = sign => response(points.map((v,k) => add(v,mul(direction[k],sign*epsilon))),tet);
    const plus = perturbed(1), minus = perturbed(-1);
    const fd = ((plus.dev+plus.vol)-(minus.dev+minus.vol))/(2*epsilon);
    const analytic = tet.g.reduce((sum,g,k) => sum+dot(mat(r.p,g),direction[k]),0);
    gradientError = Math.max(gradientError,Math.abs(fd-analytic)/Math.max(1,Math.abs(fd),Math.abs(analytic)));
    const de = edges(direction);
    const df = [0,1,2].map(k => mat(de,[tet.g[1][k],tet.g[2][k],tet.g[3][k]]));
    const dp = tangent(r,df);
    for (const g of tet.g) {
      const a = mat(dp,g), b = mul(sub(mat(plus.p,g),mat(minus.p,g)),1/(2*epsilon));
      tangentError = Math.max(tangentError,norm(sub(a,b))/Math.max(1,norm(a),norm(b)));
    }
    const x = body.x.slice();
    tet.ids.forEach((i,k) => { x[i] = points[k]; });
    const oldBody = {...body,x};
    let oldEnergy = 0;
    const oldGradient = tet.ids.map(zero);
    for (const kind of [false,true]) {
      const {value,g,stiffness} = elasticData(oldBody,tet,kind);
      oldEnergy += .5*stiffness*value*value;
      g.forEach((v,k) => { oldGradient[k] = add(oldGradient[k],mul(v,stiffness*value)); });
    }
    retainedError = Math.max(retainedError,Math.abs(oldEnergy-r.dev-r.vol),
      ...tet.g.map((g,k) => norm(sub(mat(r.p,g),oldGradient[k]))));
  }
  log('STATIC_PREFLIGHT',{tets:body.tets.length,epsilon,gradientError,tangentError,retainedError,limit:REL});
  assert.ok(gradientError <= REL && tangentError <= REL && retainedError <= REL,'Derivative preflight failed');
}

// The lattice ordering gives a narrow symmetric band even with all mount and
// contact coordinates retained. Store only the lower triangle of that band.
function layout(body) {
  const n = 3*body.x.length;
  const band = Math.max(...body.tets.map(t => 3*(Math.max(...t.ids)-Math.min(...t.ids))+2));
  const mounts = new Uint8Array(n);
  for (const i of body.anchors) mounts.fill(1,3*i,3*i+3);
  return {n,band,stride:band+1,mounts};
}

function evaluate(body, model, withHessian = false) {
  const {n,stride} = model;
  const gradient = new Float64Array(n);
  const hessian = withHessian ? new Float64Array(n*stride) : null;
  let dev = 0, vol = 0, minJ = Infinity;
  for (const tet of body.tets) {
    const r = response(tet.ids.map(i => body.x[i]),tet);
    dev += r.dev; vol += r.vol; minJ = Math.min(minJ,r.j);
    for (let a=0;a<4;a++) {
      const g = mat(r.p,tet.g[a]);
      for (let k=0;k<3;k++) gradient[3*tet.ids[a]+k] += g[k];
    }
    if (!withHessian) continue;
    for (let b=0;b<4;b++) for (let k=0;k<3;k++) {
      const col = 3*tet.ids[b]+k;
      const df = tet.g[b].map(v => { const column=zero(); column[k]=v; return column; });
      const dp = tangent(r,df);
      for (let a=0;a<4;a++) {
        const dg = mat(dp,tet.g[a]);
        for (let l=0;l<3;l++) {
          const row = 3*tet.ids[a]+l;
          if (row>=col) hessian[row*stride+row-col] += dg[l];
        }
      }
    }
  }
  if (!gradient.every(Number.isFinite) || !Number.isFinite(dev+vol)) throw Error('Nonfinite elastic state');
  return {energy:dev+vol,dev,vol,minJ,gradient,hessian};
}

// Banded Cholesky on the free subspace. Active coordinates become identity
// rows/columns. A failed positive pivot is handled by diagonal regularization.
function factor(hessian, model, fixed, shift) {
  const {n,band,stride} = model;
  const l = hessian.slice();
  let minPivot = Infinity;
  for (let i=0;i<n;i++) {
    const row = i*stride, start = Math.max(0,i-band);
    if (!fixed[i]) l[row] += shift;
    for (let j=start;j<=i;j++) {
      const index = row+i-j;
      if (fixed[i] || fixed[j]) { l[index] = i===j ? 1 : 0; continue; }
      let value = l[index];
      const other = j*stride;
      for (let k=start;k<j;k++) value -= l[row+i-k]*l[other+j-k];
      if (j===i) {
        if (!(value>0) || !Number.isFinite(value)) return null;
        minPivot = Math.min(minPivot,value);
        l[index] = Math.sqrt(value);
      } else {
        l[index] = value/l[other];
      }
    }
  }
  return {l,minPivot};
}

function backsolve(factorization, model, fixed, gradient) {
  const {n,band,stride} = model, {l} = factorization;
  const p = new Float64Array(n);
  for (let i=0;i<n;i++) {
    if (fixed[i]) continue;
    let v = -gradient[i];
    for (let j=Math.max(0,i-band);j<i;j++) v -= l[i*stride+i-j]*p[j];
    p[i] = v/l[i*stride];
  }
  for (let i=n-1;i>=0;i--) {
    if (fixed[i]) continue;
    for (let j=i+1;j<=Math.min(n-1,i+band);j++) p[i] -= l[j*stride+j-i]*p[j];
    p[i] /= l[i*stride];
  }
  return p;
}

function linearResidual(hessian, model, fixed, gradient, shift, direction) {
  const {n,band,stride} = model;
  let residual = 0, rhs = 0;
  for (let i=0;i<n;i++) {
    if (fixed[i]) continue;
    let v = gradient[i]+(hessian[i*stride]+shift)*direction[i];
    for (let j=Math.max(0,i-band);j<i;j++) v += hessian[i*stride+i-j]*direction[j];
    for (let j=i+1;j<=Math.min(n-1,i+band);j++) v += hessian[j*stride+j-i]*direction[j];
    residual = Math.max(residual,Math.abs(v));
    rhs = Math.max(rhs,Math.abs(gradient[i]));
  }
  return residual/(rhs || 1);
}

function linearPreflight() {
  // A=[[4,2],[2,10]], b=[6,12]; store A in the solver's lower band.
  const model = {n:2,band:1,stride:2}, fixed = new Uint8Array(2);
  const hessian = Float64Array.of(4,0,10,2), gradient = Float64Array.of(-6,-12);
  const f = factor(hessian,model,fixed,0);
  assert.ok(f,'Linear preflight factorization failed');
  const x = backsolve(f,model,fixed,gradient), old = [1.5,3];
  const relativeResidual = linearResidual(hessian,model,fixed,gradient,0,x);
  const oldRelativeResidual = linearResidual(hessian,model,fixed,gradient,0,old);
  const limit = 1e-12;
  log('STATIC_LINEAR_PREFLIGHT',{x:[...x],expected:[1,1],old,relativeResidual,oldRelativeResidual,limit});
  assert.ok(relativeResidual<=limit && oldRelativeResidual>limit,'Linear preflight failed');
}

function supports(body, model, position, state) {
  const {gradient} = state;
  const fixed = model.mounts.slice();
  const contact = body.x.map(zero), wall = body.x.map(zero), mount = body.x.map(zero);
  const residual = body.x.map(zero), force = body.x.map(zero);
  for (let i=0;i<body.x.length;i++) {
    const g = [gradient[3*i],gradient[3*i+1],gradient[3*i+2]];
    force[i] = mul(g,-1);
    if (!body.inv[i]) { mount[i] = g; continue; }
    const z = body.x[i][2];
    if (z === 0 && g[2]>0) { wall[i][2] = g[2]; fixed[3*i+2]=1; }
    if (z === position && g[2]<0) { contact[i][2] = g[2]; fixed[3*i+2]=1; }
    residual[i] = add(force[i],add(contact[i],wall[i]));
  }
  const plate = loadSum(body.x,contact), rear = loadSum(body.x,wall), anchor = loadSum(body.x,mount);
  const internal = loadSum(body.x,force), free = loadSum(body.x,residual);
  const load = -plate.force[2], scale = Math.max(1,load);
  const net = add(add(plate.force,rear.force),anchor.force);
  const torque = add(add(plate.torque,rear.torque),anchor.torque);
  const mountWallLoad = rear.force[2]+anchor.force[2];
  const torqueScale = Math.max(1,plate.torqueL1+rear.torqueL1+anchor.torqueL1);
  const complementarity = Math.max(...body.x.map((p,i) => Math.max(Math.abs(contact[i][2]*(position-p[2])),Math.abs(wall[i][2]*p[2]))));
  return {fixed,report:{plate,rear,anchor,internal,free,load,mountWallLoad,scale,net,torque,
    kktRatio:free.forceL1/scale,forceRatio:norm(net)/scale,torqueRatio:norm(torque)/torqueScale,
    reactionRatio:Math.abs(load-mountWallLoad)/scale,complementarity,
    plateNodes:contact.filter(v=>v[2]<0).length,wallNodes:wall.filter(v=>v[2]>0).length,
    minPlateMultiplier:Math.min(...contact.map(v=>-v[2])),minWallMultiplier:Math.min(...wall.map(v=>v[2]))}};
}

function geometry(body, position) {
  const report = measure({bodies:[body]});
  validate(report,false);
  const box = bounds(body.x), gap = position-box[2][1];
  if (gap<0 || box[2][0]<0) throw Error('Infeasible plane or wall');
  return {...report.bodies[0],box,gap,height:box[2][1]-box[2][0],self:report.self,cross:report.crossBody,
    volume:body.volume*(1+report.bodies[0].volumeError),restVolume:body.volume};
}

function newtonDirection(body, model, position, state, active) {
  const fixed = active.slice();
  let maxDiagonal = 1, factorizations = 0;
  for (let i=0;i<model.n;i++) maxDiagonal = Math.max(maxDiagonal,Math.abs(state.hessian[i*model.stride]));
  // Also block outward directions at a current bound, then solve again. All
  // constraints are released or reconsidered from the actual gradient at the
  // next iterate. Projection in the line search handles newly hit bounds.
  for (let trial=0;trial<8;trial++) {
    let f = null, shift = 0;
    for (let attempt=0;attempt<9;attempt++) {
      factorizations++;
      f = factor(state.hessian,model,fixed,shift);
      if (f) break;
      shift = maxDiagonal*10**(attempt-8);
    }
    if (!f) return {direction:null,factorizations};
    const direction = backsolve(f,model,fixed,state.gradient);
    let blocked = false;
    for (let i=0;i<body.x.length;i++) {
      const k = 3*i+2, z = body.x[i][2];
      if (!fixed[k] && ((z===0 && direction[k]<0) || (z===position && direction[k]>0))) {
        fixed[k]=1; blocked=true;
      }
    }
    if (!blocked) return {direction,factorizations,shift,
      relativeLinearResidual:linearResidual(state.hessian,model,fixed,state.gradient,shift,direction)};
  }
  return {direction:null,factorizations};
}

function lineSearch(body, model, position, state, direction) {
  const prior = body.x;
  for (let k=0;k<MAX_LINES && performance.now()<DEADLINE;k++) {
    const alpha = 2**(-k);
    body.x = prior.map((p,i) => !body.inv[i] ? p : [p[0]+alpha*direction[3*i],
      p[1]+alpha*direction[3*i+1],clamp(p[2]+alpha*direction[3*i+2],0,position)]);
    let slope = 0;
    for (let i=0;i<prior.length;i++) for (let j=0;j<3;j++) slope += state.gradient[3*i+j]*(body.x[i][j]-prior[i][j]);
    if (slope<0) {
      try {
        const next = evaluate(body,model);
        const rounding = 8*Number.EPSILON*Math.max(1,state.energy);
        if (next.energy <= state.energy+1e-4*slope+rounding) {
          const g = geometry(body,position);
          return {alpha,minJ:g.minJ,energy:next.energy};
        }
      } catch (error) {
        // Inverted or crossing trial configurations are rejected, never accepted.
      }
    }
    body.x = prior;
  }
  body.x = prior;
  return null;
}

function solve(body, model, position, seed, label) {
  // Only project the initial guess to the imposed halfspaces. No prescribed
  // nodal displacement path; all free coordinates are optimized thereafter.
  body.x = seed.map((p,i) => body.inv[i] ? [p[0],p[1],clamp(p[2],0,position)] : [...body.rest[i]]);
  const initial = geometry(body,position);
  let minAcceptedJ = initial.minJ, factorizations = 0, fallbacks = 0, iterations = 0, reason = 'iteration budget';
  for (;iterations<MAX_ITER && performance.now()<DEADLINE;iterations++) {
    const state = evaluate(body,model,true);
    const {fixed,report} = supports(body,model,position,state);
    if (iterations===0 || iterations%10===0) log('STATIC_ITER',{label,iterations,energy:state.energy,kktRatio:report.kktRatio,load:report.load,minJ:state.minJ});
    if (report.kktRatio<=SOLVE_REL) { reason='target'; break; }
    const step = newtonDirection(body,model,position,state,fixed);
    factorizations += step.factorizations;
    let accepted = step.direction && lineSearch(body,model,position,state,step.direction);
    const newtonAccepted = !!accepted;
    if (!accepted) {
      // A diagonal preconditioned feasible descent safeguard for a blocked or
      // non-descending Newton step. It uses the same energy and constraints.
      fallbacks++;
      const p = state.gradient.map((g,k) => fixed[k] ? 0 : -g/Math.max(1,Math.abs(state.hessian[k*model.stride])));
      accepted = lineSearch(body,model,position,state,p);
    }
    if (!accepted) { reason='line search exhausted'; break; }
    log('STATIC_STEP',{label,iterations,alpha:accepted.alpha,newtonAccepted,
      relativeLinearResidual:step.relativeLinearResidual??null,shift:step.shift??null});
    minAcceptedJ = Math.min(minAcceptedJ,accepted.minJ);
  }
  if (performance.now()>=DEADLINE) reason='time budget';
  const state = evaluate(body,model,true), g = geometry(body,position);
  const {report} = supports(body,model,position,state);
  const prior = elasticState(body);
  const retainedEnergyError = Math.abs(state.energy-prior.energy)/Math.max(1,state.energy);
  const retainedForceError = prior.force.reduce((sum,f,i) => sum+norm(add(f,[state.gradient[3*i],state.gradient[3*i+1],state.gradient[3*i+2]])),0)/report.scale;
  // Curvature on a superset of the critical cone: exclude mounts and bound
  // directions with strictly nonzero multipliers above the force tolerance.
  const critical = model.mounts.slice();
  for (let i=0;i<body.x.length;i++) {
    const z = body.x[i][2], k = 3*i+2, tol = REL*report.scale;
    if (body.inv[i] && ((z===0 && state.gradient[k]>tol) || (z===position && state.gradient[k]<-tol))) critical[k]=1;
  }
  const curvature = factor(state.hessian,model,critical,0);
  const passed = report.kktRatio<=REL && report.forceRatio<=REL && report.torqueRatio<=REL && report.reactionRatio<=REL &&
    report.complementarity===0 && report.minPlateMultiplier>=0 && report.minWallMultiplier>=0 && report.load>0 &&
    Math.abs(g.gap)<=1e-8 && Math.abs(g.height-position)<=1e-8 && retainedEnergyError<=REL && retainedForceError<=REL && !!curvature;
  const row = {label,position,iterations,reason,factorizations,fallbacks,minAcceptedJ,geometry:g,
    energy:state.energy,isochoricEnergy:state.dev,volumetricEnergy:state.vol,retainedEnergy:prior.energy,
    retainedEnergyError,retainedForceError,positiveCriticalCurvature:!!curvature,minPivot:curvature?.minPivot??null,...report,passed};
  log('STATIC_STATE',row);
  return {row,positions:body.x.map(p=>[...p])};
}

function main() {
  const body = makeBody(1), model = layout(body), height = bounds(body.rest)[2][1], position = .95*height;
  const delta = FD_REL*height;
  assert.equal(body.x.length,343); assert.equal(body.tets.length,1296);
  assert.equal(body.surface.length,432); assert.equal(body.anchors.length,25);
  assert.equal(body.inv.filter(v=>v===0).length,25);
  assert.ok(body.anchors.every(i=>body.rest[i][2]===0 && body.inv[i]===0));
  assert.equal(body.growth,1);
  log('STATIC_PROTOCOL',{height,position,delta,nodes:body.x.length,tets:body.tets.length,triangles:body.surface.length,
    mounts:body.anchors.length,shear:SHEAR,bulk:BULK,minJ:MIN_J,band:model.band,relativeLimit:REL,solveTarget:SOLVE_REL,
    maxIterationsPerPosition:MAX_ITER,maxLineTrials:MAX_LINES,totalSolveSeconds:300,loadSign:'compression positive; -dE/d(plate Z)'});
  preflight(body);
  linearPreflight();
  const rest = evaluate(body,model);
  assert.ok(Math.abs(rest.energy)<1e-12 && rest.gradient.every(g=>Math.abs(g)<1e-8));
  const center = solve(body,model,position,body.rest,'5%');
  if (!center.row.passed) { log('STATIC_RESULT',{status:'INCOMPLETE',reason:'central state did not qualify'}); process.exitCode=1; return; }
  const minus = solve(body,model,position-delta,center.positions,'offset -');
  const plus = solve(body,model,position+delta,center.positions,'offset +');
  const load = center.row.load;
  const derivativeLoad = (minus.row.energy-plus.row.energy)/(2*delta);
  const leftLoad = (minus.row.energy-center.row.energy)/delta;
  const rightLoad = (center.row.energy-plus.row.energy)/delta;
  const derivativeRatio = Math.abs(derivativeLoad-load)/center.row.scale;
  const accepted = minus.row.passed && plus.row.passed && derivativeRatio<=REL && leftLoad>0 && rightLoad>0;
  const old = [{load:1.0155849772209733,energy:.125746969790872},{load:1.4008175950854749,energy:.0496300089359599}];
  log('STATIC_RESULT',{status:accepted?'LOCAL_STATIC_REFERENCE':'INCOMPLETE',load,mountWallLoad:center.row.mountWallLoad,
    energy:center.row.energy,delta,minusEnergy:minus.row.energy,plusEnergy:plus.row.energy,derivativeLoad,leftLoad,rightLoad,
    derivativeRatio,offsetsPassed:minus.row.passed&&plus.row.passed,old:old.map(v=>({...v,loadDifference:load-v.load,energyDifference:center.row.energy-v.energy})),
    localOnly:true});
  if (!accepted) process.exitCode=1;
}

try { main(); }
catch (error) { log('STATIC_RESULT',{status:'INCOMPLETE',reason:String(error)}); process.exitCode=1; }
