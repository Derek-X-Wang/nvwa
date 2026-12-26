'use strict';

const assert=require('node:assert/strict');
const {H,MIN_J,envelopes,validate,norm,sub}=require('../../90-s985-wall-lift/physics.js');
const {LIMIT}=require('../../90-s985-wall-lift/check.cjs');
const {newScene,domeAdmission,edges,determinant}=require('../../91-s986-wall-signal/geometry.cjs');
const {stepAttached,measureAttached}=require('../attached-step.cjs');
const {bodyGeometry}=require('../../91-s986-wall-signal/metrics.cjs');
const {reconstruct,checksum}=require('../../91-s986-wall-signal/interactive/reconstruct.js');

const {PHYSICS_REF,SLIDER_REF,GEOMETRY,GROWTH_EXPONENTS,SHEAR,CONTROL}=require('../candidate.cjs');
const {balanceSurfaces,lowerBalance}=require('../balance-metrics.cjs');
const INITIAL_TARGETS=Array.from({length:9},(_,i)=>1+i/4);
const RAMP=60,HOLD=180,WINDOW=30,RECOVERY=360,MAX_STATES=17;
const FRACTIONS=128,MAX_PADDING=.002,DISPLAY_GUARD=2e-6;
const log=(label,object)=>console.log(label,JSON.stringify(object));
const smooth=t=>t*t*(3-2*t);
const points=scene=>scene.bodies.map(b=>b.x.map(p=>[...p]));

function takeStep(scene,target,coverage,phase) {
  let report;
  try { report=stepAttached(scene,target); }
  catch(error) { throw Error(JSON.stringify({phase,tick:scene.tick+1,target,reason:String(error)})); }
  validate(report,true);
  coverage.states++;
  coverage.minGap=Math.min(coverage.minGap,report.minimum);
  coverage.minJ=Math.min(coverage.minJ,...report.bodies.map(b=>b.minJ));
  coverage.volumeErrors=coverage.volumeErrors.map((v,i)=>Math.max(v,Math.abs(report.bodies[i].volumeError)));
  assert.equal(scene.bodies[0].growth,target);
  assert.equal(scene.bodies[1].growth,1);
  return report;
}

function transition(scene,target,ticks,coverage,phase) {
  const from=scene.growth;
  for (let i=1;i<=ticks;i++) takeStep(scene,i===ticks?target:from+(target-from)*smooth(i/ticks),coverage,phase);
}

function settle(scene,target,coverage) {
  let drift=0,speed=0,previous,report;
  for (let i=1;i<=HOLD;i++) {
    report=takeStep(scene,target,coverage,'hold');
    if (i===HOLD-WINDOW) previous=points(scene);
    if (i>HOLD-WINDOW) {
      speed=Math.max(speed,...report.bodies.map(b=>b.speed));
      for (let j=0;j<scene.bodies.length;j++) for (let k=0;k<scene.bodies[j].x.length;k++) {
        drift=Math.max(drift,norm(sub(scene.bodies[j].x[k],previous[j][k])));
      }
    }
  }
  assert.ok(drift<=LIMIT.drift&&speed<=LIMIT.speed,JSON.stringify({gate:'quiet',target,drift,speed}));
  return {drift,speed,report};
}

function state(scene,target,quiet) {
  const geometry=scene.bodies.map(bodyGeometry), report=quiet.report;
  const row={target,quiet:{drift:quiet.drift,speed:quiet.speed},gap:report.minimum,
    minJ:Math.min(...report.bodies.map(b=>b.minJ)),volumeErrors:report.bodies.map(b=>b.volumeError),
    lowerActual:geometry[0].volumeRatio,upperMassRise:geometry[1].massLiftFraction,
    upperDepthGain:geometry[1].depthGainFraction,upperCrownRise:geometry[1].crownRiseFraction,lowerBalance:target===1?null:lowerBalance(scene.bodies[0])};
  log('STORED_SIZE',row);
  return {target,row,x:points(scene),v:scene.bodies.map(b=>b.v.map(p=>[...p])),padding:0};
}

function fromState(stored) {
  const scene=newScene('pair',GEOMETRY);
  scene.growth=stored.target;
  for (let j=0;j<scene.bodies.length;j++) {
    const body=scene.bodies[j];
    body.x=stored.x[j].map(p=>[...p]);
    body.v=stored.v[j].map(p=>[...p]);
    body.growth=j===0?stored.target:1;
  }
  return scene;
}

function buildPhysical() {
  const scene=newScene('pair',GEOMETRY), initial=measureAttached(scene);
  validate(initial,true);
  const admission=scene.bodies.map((b,i)=>domeAdmission(b,i===0?GEOMETRY.lower:GEOMETRY.upper,GEOMETRY.cells));
  const coverage={states:1,minGap:initial.minimum,minJ:1,volumeErrors:[0,0]};
  const states=[state(scene,1,{drift:0,speed:0,report:initial})];
  for (const target of INITIAL_TARGETS.slice(1)) {
    transition(scene,target,RAMP,coverage,'growth');
    states.push(state(scene,target,settle(scene,target,coverage)));
  }
  const endpoint=states.at(-1), surfaces=balanceSurfaces(scene,newScene('off',GEOMETRY));
  assert.ok(endpoint.row.upperMassRise>=.25&&Object.values(surfaces.gates).every(Boolean),JSON.stringify({gate:'peak signal',endpoint:endpoint.row,surfaces}));
  log('SETTLED_PEAK_SURFACES',{projectedFraction:surfaces.projectedFraction,sagReduction:surfaces.sagReduction,shape:surfaces.shape,lower:surfaces.lower,underside:surfaces.underside,gates:surfaces.gates});
  transition(scene,1,300,coverage,'reverse');
  let last;
  for (let i=0;i<RECOVERY;i++) last=takeStep(scene,1,coverage,'recovery');
  assert.ok(last.minimum>.02&&last.contacts===0&&last.bodies.every(b=>b.residual<LIMIT.residual&&b.speed<=LIMIT.speed),JSON.stringify({gate:'recovery',last}));
  const recovery={gap:last.minimum,residual:last.bodies.map(b=>b.residual),speed:last.bodies.map(b=>b.speed),checkedMinJ:scene.checkedMinJ};
  log('PHYSICAL_CONTINUATION',{admission,coverage,recovery});
  return {states,coverage,recovery,surfaces};
}

function pack(states,scene) {
  const stride=scene.bodies.reduce((sum,b)=>sum+b.x.length*3,0), samples=new Float32Array(stride*states.length);
  let offset=0;
  for (const stored of states) for (let j=0;j<scene.bodies.length;j++) for (let i=0;i<stored.x[j].length;i++) {
    const p=stored.x[j][i], freeLower=j===0&&scene.bodies[j].inv[i]>0;
    samples[offset++]=p[0]-(freeLower?stored.padding:0);
    samples[offset++]=p[1]; samples[offset++]=p[2];
  }
  return {samples,stride,targets:states.map(s=>s.target)};
}

function unpack(scene,positions,target) {
  let offset=0;
  for (let j=0;j<scene.bodies.length;j++) {
    const b=scene.bodies[j];
    b.growth=j===0?target:1;
    for (let i=0;i<b.x.length;i++) b.x[i]=[positions[offset++],positions[offset++],positions[offset++]];
  }
}

function targetAt(track,interval,k) {
  return track.targets[interval]+(track.targets[interval+1]-track.targets[interval])*(k/FRACTIONS);
}

// The physical states are immutable. A bounded display-only lower X clearance
// is baked into the stored Float32 nodes when exact contact is too narrow for
// rounding or interpolation. The upper is never corrected. Because the
// projected YZ coordinates do not change, the lower correction increases
// directional gap monotonically at any fixed slider fraction.
function planClearance(states,scene) {
  for (let pass=0;pass<5;pass++) {
    const track=pack(states,scene), needs=states.map(()=>0);
    let worst=null;
    for (let i=0;i<states.length-1;i++) for (let k=0;k<=FRACTIONS;k++) {
      const target=targetAt(track,i,k), fraction=k/FRACTIONS;
      unpack(scene,reconstruct(track.samples,track.targets,track.stride,target),target);
      const gap=envelopes(...scene.bodies,false).minimum;
      if (gap>=DISPLAY_GUARD) continue;
      const delta=(DISPLAY_GUARD-gap)/(i===0?fraction:1)+1e-7;
      if (!worst||delta>worst.delta) worst={interval:i,target,gap,delta};
      if (i>0) needs[i]=Math.max(needs[i],delta);
      needs[i+1]=Math.max(needs[i+1],delta);
    }
    if (!worst) return {track};
    log('CLEARANCE_PLAN',{pass,worst,maxRequired:Math.max(...needs),currentMax:Math.max(...states.map(s=>s.padding))});
    if (states.some((s,i)=>s.padding+needs[i]>MAX_PADDING)) return {refine:worst};
    states.forEach((s,i)=>s.padding+=needs[i]);
  }
  throw Error('Display clearance did not converge within five passes');
}

function refine(states,interval,coverage) {
  assert.ok(states.length<MAX_STATES,JSON.stringify({gate:'interpolation budget',interval,targets:states.map(s=>s.target)}));
  const left=states[interval], right=states[interval+1], midpoint=(left.target+right.target)/2;
  const scene=fromState(left);
  transition(scene,midpoint,RAMP,coverage,'refine');
  states.splice(interval+1,0,state(scene,midpoint,settle(scene,midpoint,coverage)));
  states.forEach(s=>s.padding=0);
  log('REFINED',{midpoint,stored:states.length});
}

function inspectDisplay(scene,positions,target) {
  unpack(scene,positions,target);
  const report=measureAttached(scene);
  let quantizationAnchorError=0;
  for (let j=0;j<scene.bodies.length;j++) {
    const b=scene.bodies[j];
    quantizationAnchorError=Math.max(quantizationAnchorError,report.bodies[j].anchorError);
    for (const i of b.anchors) for (let k=0;k<3;k++) assert.equal(b.x[i][k],Math.fround(b.rest[i][k]),'Displayed fixed anchor changed');
    report.bodies[j].anchorError=0;
  }
  validate(report,true);
  return {report,quantizationAnchorError};
}

function evaluate(coeff,t) { return ((coeff[3]*t+coeff[2])*t+coeff[1])*t+coeff[0]; }
function extrema(coeff) {
  const [,,c,d]=coeff,b=coeff[1],p=[0,1];
  if (Math.abs(d)<1e-25) {
    if (Math.abs(c)>1e-25) p.push(-b/(2*c));
  } else {
    const disc=4*c*c-12*d*b;
    if (disc>=0) p.push((-2*c-Math.sqrt(disc))/(6*d),(-2*c+Math.sqrt(disc))/(6*d));
  }
  const values=p.filter(t=>t>=0&&t<=1).map(t=>evaluate(coeff,t));
  return [Math.min(...values),Math.max(...values)];
}

function cubic(a,b) {
  const d=a.map((v,i)=>sub(b[i],v));
  return [determinant(a),
    determinant([d[0],a[1],a[2]])+determinant([a[0],d[1],a[2]])+determinant([a[0],a[1],d[2]]),
    determinant([d[0],d[1],a[2]])+determinant([d[0],a[1],d[2]])+determinant([a[0],d[1],d[2]]),determinant(d)];
}

// Linear node interpolation makes each signed tet determinant cubic. Bound
// the additional Float32 rounding error using multilinearity and maximum edge
// lengths. This certifies determinant and relative volume over all fractions,
// including between the discrete triangle/gap samples.
function continuousVolume(scene,track) {
  let minJ=Infinity,maxBound=0,volumeMargin=Infinity,tets=0;
  for (let i=0;i<track.targets.length-1;i++) {
    const a=track.samples.subarray(i*track.stride,(i+1)*track.stride),b=track.samples.subarray((i+1)*track.stride,(i+2)*track.stride);
    let offset=0;
    for (let j=0;j<scene.bodies.length;j++) {
      const body=scene.bodies[j],total=[0,0,0,0];
      let perturbation=0;
      for (const tet of body.tets) {
        const pa=tet.ids.map(id=>Array.from(a.subarray(offset+id*3,offset+id*3+3)));
        const pb=tet.ids.map(id=>Array.from(b.subarray(offset+id*3,offset+id*3+3)));
        const ea=edges(pa),eb=edges(pb),coeff=cubic(ea,eb);
        const lengths=ea.map((v,k)=>Math.max(norm(v),norm(eb[k])));
        const maxAbs=Math.max(1,...pa.flat().map(Math.abs),...pb.flat().map(Math.abs));
        const delta=2*Math.sqrt(3)*maxAbs*2**-23;
        const bound=lengths.reduce((p,l)=>p*(l+delta),1)-lengths.reduce((p,l)=>p*l,1);
        const [minimum]=extrema(coeff), resting=6*tet.volume;
        minJ=Math.min(minJ,(minimum-bound)/resting);
        maxBound=Math.max(maxBound,bound/resting);
        assert.ok(minimum-bound>MIN_J*resting,JSON.stringify({gate:'continuous determinant',interval:i,body:j,minimum,bound,resting}));
        coeff.forEach((v,k)=>total[k]+=v/6);
        perturbation+=bound/6; tets++;
      }
      const start=j===0?track.targets[i]:1,end=j===0?track.targets[i+1]:1;
      const lower=[...total],upper=total.map(v=>-v);
      lower[0]-=body.volume*start*(1-LIMIT.volume);lower[1]-=body.volume*(end-start)*(1-LIMIT.volume);
      upper[0]+=body.volume*start*(1+LIMIT.volume);upper[1]+=body.volume*(end-start)*(1+LIMIT.volume);
      const margin=Math.min(extrema(lower)[0],extrema(upper)[0])-perturbation;
      volumeMargin=Math.min(volumeMargin,margin/body.volume);
      assert.ok(margin>0,JSON.stringify({gate:'continuous volume',interval:i,body:j,margin}));
      offset+=body.x.length*3;
    }
  }
  return {tets,minJ,maxRelativeRoundingBound:maxBound,minVolumeMarginFraction:volumeMargin};
}

function auditDisplay(track,states,scene) {
  const audit={states:0,minGap:Infinity,minJ:Infinity,volumeErrors:[0,0],maxAnchorQuantization:0,maximumLowerPadding:Math.max(...states.map(s=>s.padding)),maxTargetSpacing:0};
  for (let i=0;i<states.length-1;i++) {
    audit.maxTargetSpacing=Math.max(audit.maxTargetSpacing,(track.targets[i+1]-track.targets[i])/FRACTIONS);
    for (let k=0;k<=FRACTIONS;k++) {
      const target=targetAt(track,i,k),positions=reconstruct(track.samples,track.targets,track.stride,target);
      let inspected;
      try { inspected=inspectDisplay(scene,positions,target); }
      catch(error) { return {failed:{interval:i,fraction:k/FRACTIONS,target,reason:String(error)},audit}; }
      const {report,quantizationAnchorError}=inspected;
      audit.states++;audit.minGap=Math.min(audit.minGap,report.minimum);
      audit.minJ=Math.min(audit.minJ,...report.bodies.map(b=>b.minJ));
      audit.volumeErrors=audit.volumeErrors.map((v,j)=>Math.max(v,Math.abs(report.bodies[j].volumeError)));
      audit.maxAnchorQuantization=Math.max(audit.maxAnchorQuantization,quantizationAnchorError);
    }
  }
  for(const target of [1.13729,2.333]) {
    const positions=reconstruct(track.samples,track.targets,track.stride,target);
    const {report,quantizationAnchorError}=inspectDisplay(scene,positions,target);
    audit.states++;audit.minGap=Math.min(audit.minGap,report.minimum);
    audit.minJ=Math.min(audit.minJ,...report.bodies.map(b=>b.minJ));
    audit.volumeErrors=audit.volumeErrors.map((v,j)=>Math.max(v,Math.abs(report.bodies[j].volumeError)));
    audit.maxAnchorQuantization=Math.max(audit.maxAnchorQuantization,quantizationAnchorError);
  }
  const continuous=continuousVolume(scene,track);
  const reverseTargets=[1,1.137,2.333,3,2.333,1.137,1];
  const checks=reverseTargets.map(t=>checksum(reconstruct(track.samples,track.targets,track.stride,t)));
  assert.equal(checks[0],checks[6]);assert.equal(checks[1],checks[5]);assert.equal(checks[2],checks[4]);
  return {audit,continuous,reversal:true};
}

function browserPreflightTrack() {
  const scene=newScene('pair',GEOMETRY), x=points(scene);
  const track=pack([{target:1,x,padding:0},{target:3,x,padding:0}],scene);
  return {samples:track.samples,metadata:{physics:PHYSICS_REF,slider:SLIDER_REF,targets:track.targets,stride:track.stride,
    mesh:scene.bodies.map(b=>({count:b.x.length,triangles:b.surface.flat()}))}};
}

function buildTrack() {
  const physical=buildPhysical(),states=physical.states,scene=newScene('pair',GEOMETRY);
  for (;;) {
    const plan=planClearance(states,scene);
    if (plan.refine) { refine(states,plan.refine.interval,physical.coverage); continue; }
    const track=plan.track,result=auditDisplay(track,states,scene);
    if (result.failed) {
      log('DISPLAY_BLOCKER',result.failed);
      refine(states,result.failed.interval,physical.coverage); continue;
    }
    // Audit the actual displayed endpoint, including its Float32 conversion
    // and any baked X clearance, with the exact mesh sent to WebGL.
    unpack(scene,reconstruct(track.samples,track.targets,track.stride,3),3);
    const renderedPeak=balanceSurfaces(scene,newScene('off',GEOMETRY));
    const mesh=scene.bodies.map(b=>({count:b.x.length,triangles:b.surface.flat()}));
    assert.ok(Object.values(renderedPeak.gates).every(Boolean),JSON.stringify({gate:'displayed peak signal',renderedPeak}));
    log('RENDERED_PEAK',renderedPeak);
    const metadata={physics:PHYSICS_REF,slider:SLIDER_REF,candidate:{geometry:GEOMETRY,growthExponents:GROWTH_EXPONENTS,shear:SHEAR},
      targets:track.targets,stride:track.stride,rows:states.map(s=>({...s.row,padding:s.padding})),
      mesh,control:CONTROL,renderedPeak,audit:result.audit,continuous:result.continuous};
    log('DISPLAY_PASS',{targets:track.targets,bytes:track.samples.byteLength,metadataBytes:Buffer.byteLength(JSON.stringify(metadata)),
      ...result,physicalCoverage:physical.coverage,padding:states.map(s=>s.padding),renderedFaces:mesh.map(m=>m.triangles.length/3)});
    return {metadata,samples:track.samples};
  }
}

module.exports={buildTrack,browserPreflightTrack,PHYSICS_REF,FRACTIONS};
