'use strict';

const assert = require('node:assert/strict');
const {H, SWEEPS, N, makeBody, step, measure, validate, tetReport, strictCross, crossingReport, norm, sub, mul, add} = require('../90-s985-wall-lift/physics.js');
const {STEPS, LIMIT, TOTAL} = require('../90-s985-wall-lift/check.cjs');
const {newScene, domeAdmission} = require('./geometry.cjs');
const {bodyGeometry, compareSurfaces, patchShape} = require('./metrics.cjs');
const {stepAttached,measureAttached} = require('./attached-step.cjs');

const HOLD_END = STEPS.ramp+STEPS.hold;
const NEW_LIMIT = {peak: 3, centroidRiseFraction: .25};
const smooth = t => t*t*(3-2*t);
const log = (label,data) => console.log(label,JSON.stringify(data));
const CANDIDATE_STEPS={ramp:300,hold:180,release:300,settle:360,window:30};
const KNOTS=[[0,1],[120,1.8],[180,2.2],[240,2.6],[300,3]];
const GEOMETRY={cells:6,lower:{axes:[1,1.05,.85],center:-1.03},upper:{axes:[.65,.75,.60],center:.65,springPerArea:5}};

function growthAt(tick,peak) {
  if (tick <= STEPS.ramp) return 1+(peak-1)*smooth(tick/STEPS.ramp);
  if (tick <= HOLD_END) return peak;
  if (tick <= HOLD_END+STEPS.release) return 1+(peak-1)*(1-smooth((tick-HOLD_END)/STEPS.release));
  return 1;
}

function continuation(tick) {
  const {ramp,hold,release}=CANDIDATE_STEPS;
  if (tick>ramp+hold+release) return 1;
  if (tick>ramp+hold) tick=release-(tick-ramp-hold);
  else if (tick>ramp) return 3;
  for (let i=1;i<KNOTS.length;i++) {
    const [a,lo]=KNOTS[i-1], [b,hi]=KNOTS[i];
    if (tick<=b) return lo+(hi-lo)*smooth((tick-a)/(b-a));
  }
  throw Error('Invalid continuation tick '+tick);
}

function close(a,b,tolerance=1e-8) {
  assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`);
}

function controls() {
  const scene = newScene('pair'), initial = measure(scene);
  validate(initial,true);
  assert.ok(initial.minimum>.02);
  for (const b of scene.bodies) {
    assert.equal(b.x.length,343);
    assert.equal(b.tets.length,1296);
    assert.equal(b.surface.length,432);
    assert.equal(b.anchors.length,25);
    assert.equal(b.inv.filter(i=>i===0).length,25);
    assert.ok(b.anchors.every(i=>b.rest[i][2]===0));
    assert.equal(new Set(b.surface.map(ids=>[...ids].sort((a,b)=>a-b).join(','))).size,b.surface.length);
    close(b.mass.reduce((s,m)=>s+m,0),b.volume);
    assert.ok(b.tets.every(t=>t.volume>0));
  }
  const inverted = makeBody(-1), [a,b] = inverted.tets[0].ids;
  [inverted.x[a],inverted.x[b]] = [inverted.x[b],inverted.x[a]];
  assert.ok(tetReport(inverted).inverted>0);
  const grown = makeBody(-1);
  grown.growth = 1.1**3;
  grown.x = grown.rest.map(p=>mul(p,1.1));
  close(tetReport(grown).volumeError,0);
  close(bodyGeometry(grown).volumeRatio,grown.growth);
  const wall = newScene('pair');
  wall.bodies[0].x[wall.bodies[0].anchors[0]][2] = -.01;
  assert.throws(()=>validate(measure(wall),true),/Invalid output geometry/);
  const overlapping = newScene('off');
  overlapping.bodies[1].x = overlapping.bodies[1].x.map(p=>add(p,[-.12,0,0]));
  const overlap = measure(overlapping);
  assert.ok(overlap.minimum<0 && overlap.crossBody>0);
  assert.throws(()=>validate(overlap,true),/Invalid output geometry/);
  const triangle = [[0,0,0],[0,2,0],[0,0,2]], line = [[-1,.5,.5],[1,.5,.5],[1,.5,1.5]];
  assert.ok(strictCross(line[0],line[1],triangle));
  assert.equal(strictCross([0,.5,.5],[1,.5,.5],triangle),false);
  assert.equal(strictCross([0,.5,.5],[0,.5,1.5],triangle),false);
  const self = crossingReport([{surface:[[0,1,2],[3,4,5]],x:[...triangle,...line]},{surface:[],x:[]}]);
  assert.equal(self.self,1);
  const folded = {surface:[[0,1,2],[0,2,3]],x:[[0,0,0],[0,1,0],[0,1,1],[.5,0,1]]};
  const flat = folded.x.map(p=>[0,p[1],p[2]]), patch = new Map([[0,1],[1,1]]);
  const curved = patchShape(folded,folded.x,patch), planar = patchShape(folded,flat,patch);
  assert.ok(curved.normalRmsRadians>0 && curved.dihedralRmsRadians>0 && curved.planeRms>0);
  close(planar.normalRmsRadians,0); close(planar.dihedralRmsRadians,0); close(planar.planeRms,0);
  log('CONTROLS',{initialGap:initial.minimum,overlapGap:overlap.minimum,overlapCross:overlap.crossBody,
    inverted:tetReport(inverted).inverted,thresholds:{...LIMIT,...NEW_LIMIT},steps:STEPS,h:H,sweeps:SWEEPS,N});
}

function captureHold(scene) {
  return {bodies: scene.bodies.map(b=>({...b,x:b.x.map(p=>[...p])}))};
}

function run(peak,mode,geometry) {
  const scene = newScene(mode,geometry), contact = mode==='pair';
  const steps=geometry?CANDIDATE_STEPS:STEPS;
  const holdEndTick=steps.ramp+steps.hold, total=geometry?steps.ramp+steps.hold+steps.release+steps.settle:TOTAL;
  const targetAt=geometry?continuation:tick=>growthAt(tick,peak);
  const initial = geometry?measureAttached(scene):measure(scene);
  validate(initial,true);
  assert.ok(initial.minimum>.02,'Insufficient initial body gap '+initial.minimum);
  const admission = geometry ? scene.bodies.map((b,i)=>domeAdmission(b,i===0?geometry.lower:geometry.upper,geometry.cells)) : null;
  const coverage = {states:0,minGap:Infinity,cross:0,self:0,minJ:Infinity,volume:[0,0],wall:Infinity,anchor:0,
    peakLift:0,peakVolumeCentroidRiseFraction:0,peakMassLiftFraction:0,peakMassLiftAt:null,
    maxUpperOffResidual:0,contactStates:0,actualVolumeRatio:[1,1],backingError:0};
  let drift = 0, holdSpeed = 0, holdStart, holdEnd, holdMinLift = Infinity, held = null, heldScene = null, failed = null;
  let holdMinRiseFraction = Infinity, holdMinMassLiftFraction=Infinity, holdMinVolumeRatio = Infinity, holdMaxVolumeRatio = -Infinity;
  let lastSafe=null;

  function save(r,tick) {
    validate(r,contact);
    assert.equal(r.bodies[0].growth,targetAt(tick));
    assert.equal(r.bodies[1].growth,1);
    const actual = scene.bodies.map(bodyGeometry);
    actual.forEach((v,i)=>close(v.volumeRatio/(r.bodies[i].growth)-1,r.bodies[i].volumeError,1e-10));
    coverage.states++;
    coverage.minGap = Math.min(coverage.minGap,r.minimum);
    coverage.cross = Math.max(coverage.cross,r.crossBody);
    coverage.self = Math.max(coverage.self,r.self);
    coverage.minJ = Math.min(coverage.minJ,...r.bodies.map(b=>b.minJ));
    coverage.volume = coverage.volume.map((v,i)=>Math.max(v,Math.abs(r.bodies[i].volumeError)));
    coverage.actualVolumeRatio = coverage.actualVolumeRatio.map((v,i)=>Math.max(v,actual[i].volumeRatio));
    coverage.wall = Math.min(coverage.wall,...r.bodies.map(b=>b.wallGap));
    coverage.anchor = Math.max(coverage.anchor,...r.bodies.map(b=>b.anchorError));
    coverage.peakLift = Math.max(coverage.peakLift,r.bodies[1].lift);
    if (actual[1].massLiftFraction>coverage.peakMassLiftFraction) {
      coverage.peakMassLiftFraction=actual[1].massLiftFraction;
      coverage.peakMassLiftAt={tick,target:targetAt(tick),actualVolumeRatio:actual[0].volumeRatio};
    }
    coverage.backingError=Math.max(coverage.backingError,...r.bodies.map(b=>b.backingError||0));
    coverage.peakVolumeCentroidRiseFraction = Math.max(coverage.peakVolumeCentroidRiseFraction,actual[1].centroidRiseFraction);
    coverage.maxUpperOffResidual = Math.max(coverage.maxUpperOffResidual,r.bodies[1].residual);
    if (r.contacts>0) coverage.contactStates++;
    const contactLoads = scene.lastLoads.map(l=>l.contact.reduce((s,f)=>s+f[0],0));
    assert.ok(scene.lastLoads.every((l,j)=>l.contact.every(f=>scene.bodies[j].side*f[0]>=-1e-12)&&l.wall.every(f=>f[2]>=0)));
    assert.ok(Math.abs(contactLoads[0]+contactLoads[1])<1e-8*Math.max(1,Math.abs(contactLoads[1])));
    if (!contact) assert.equal(contactLoads[1],0);
    lastSafe={tick,target:targetAt(tick),gap:r.minimum,bodies:r.bodies.map((b,i)=>({...b,...actual[i]}))};
    if (geometry&&(KNOTS.some(([t])=>t===tick)||KNOTS.some(([t])=>holdEndTick+steps.release-t===tick))) {
      log('CHECKPOINT',{mode,...lastSafe});
    }
    if (tick===holdEndTick-steps.window) holdStart=scene.bodies.map(b=>b.x.map(p=>[...p]));
    if (tick>holdEndTick-steps.window && tick<=holdEndTick) {
      for (let j=0;j<2;j++) for (let i=0;i<scene.bodies[j].x.length;i++) drift=Math.max(drift,norm(sub(scene.bodies[j].x[i],holdStart[j][i])));
      holdSpeed=Math.max(holdSpeed,...r.bodies.map(b=>b.speed));
      holdMinLift=Math.min(holdMinLift,r.bodies[1].lift);
      holdMinRiseFraction=Math.min(holdMinRiseFraction,actual[1].centroidRiseFraction);
      holdMinMassLiftFraction=Math.min(holdMinMassLiftFraction,actual[1].massLiftFraction);
      holdMinVolumeRatio=Math.min(holdMinVolumeRatio,actual[0].volumeRatio);
      holdMaxVolumeRatio=Math.max(holdMaxVolumeRatio,actual[0].volumeRatio);
    }
    if (tick===holdEndTick) {
      held={...r,bodies:r.bodies.map((b,i)=>({...b,...actual[i]}))};
      heldScene=captureHold(scene);
      holdEnd={drift,maxSpeed:holdSpeed,minLift:holdMinLift,minCentroidRiseFraction:holdMinRiseFraction,minMassLiftFraction:holdMinMassLiftFraction,
        minActualVolumeRatio:holdMinVolumeRatio,maxActualVolumeRatio:holdMaxVolumeRatio,upperContactLoad:contactLoads[1]};
      // Emit immediately so a failed release or runner budget still retains the signal.
      log('HELD',{peak,mode,hold:holdEnd,bodies:held.bodies,contacts:r.contacts,nearSpan:r.nearSpan});
    }
  }

  let last=initial, lastActual=scene.bodies.map(bodyGeometry);
  try {
    save(last,0);
    for (let tick=1;tick<=total;tick++) {
      const target=targetAt(tick);
      try { last=geometry?stepAttached(scene,target):step(scene,target); save(last,tick); }
      catch (error) { failed={tick,seconds:tick*H,target,reason:String(error)}; break; }
    }
    lastActual=scene.bodies.map(bodyGeometry);
  } catch (error) { failed={tick:0,reason:String(error)}; }
  const gates={complete:!failed&&coverage.states===total+1,
    settled:!!holdEnd&&holdEnd.drift<=LIMIT.drift&&holdEnd.maxSpeed<=LIMIT.speed,
    recovery:!failed&&last.bodies.every(b=>b.residual<LIMIT.residual&&b.speed<=LIMIT.speed),
    lift:!!held&&(contact?holdEnd.minLift>=LIMIT.lift&&held.contacts>0&&holdEnd.upperContactLoad>0:coverage.maxUpperOffResidual<=LIMIT.offLift),
    separated:!failed&&last.minimum>.02&&last.contacts===0&&last.bodies[0].growth===1};
  if (geometry) {
    gates.actualGrowth=!!holdEnd&&peak===NEW_LIMIT.peak&&holdMinVolumeRatio>peak*(1-LIMIT.volume)&&holdMaxVolumeRatio<peak*(1+LIMIT.volume);
    gates.centroidRise=!!holdEnd&&(contact?holdMinMassLiftFraction>=NEW_LIMIT.centroidRiseFraction:coverage.maxUpperOffResidual<=LIMIT.offLift);
    gates.backing=coverage.backingError===0;
  }
  const report={peak,mode,admission,initialGap:initial.minimum,gates,failed,firstUnmet:Object.keys(gates).find(gate=>!gates[gate])||null,lastSafe,coverage,checkedMinJ:scene.checkedMinJ,
    hold:holdEnd,held:held?.bodies,release:last.bodies.map((b,i)=>({...b,...lastActual[i]})),solverMs:scene.solverMs,metricsMs:scene.metricsMs};
  log('TRAJECTORY',report);
  return {report,heldScene};
}

function passed(report) { return Object.values(report.gates).every(Boolean); }

function pair(peak,geometry) {
  const on=run(peak,'pair',geometry), off=run(peak,'off',geometry);
  const delta=on.report.held&&off.report.held?on.report.held[1].lift-off.report.held[1].lift:null;
  const surfaces=on.heldScene&&off.heldScene?compareSurfaces(on.heldScene,off.heldScene):null;
  const matched=delta!==null&&delta>=LIMIT.lift&&off.report.coverage.minGap<0&&off.report.coverage.cross>0;
  const shape=!!surfaces&&Object.values(surfaces.gates).every(Boolean);
  const pass=passed(on.report)&&passed(off.report)&&matched&&(!geometry||shape);
  log('MATCHED_CONTACT',{peak,delta,offCross:off.report.coverage.cross,offGap:off.report.coverage.minGap,matched,surfaces,pass});
  return {on:on.report,off:off.report,surfaces,matched,pass};
}

function reference() {
  const result=pair(1.8);
  // The original S985 material-centroid and pole values are retained as a
  // distinct comparison. New volume-centroid and surface gates are reported.
  if (result.on.held) {
    close(result.on.held[1].lift,.04504177,1e-5);
    close(result.on.held[1].topLift,.03786711,1e-5);
  }
  log('REFERENCE',{expectedLift:.04504177,expectedTopLift:.03786711,pass:result.pass});
  return result.pass;
}

function candidate() {
  const scene=newScene('pair',GEOMETRY), initial=measureAttached(scene);
  const admission=scene.bodies.map((b,i)=>domeAdmission(b,i===0?GEOMETRY.lower:GEOMETRY.upper,GEOMETRY.cells));
  close(initial.minimum,.03,1e-10);
  validate(initial,true);
  const upper=scene.bodies[1], index=upper.backing[0];
  upper.x[index][2]=.01;
  assert.throws(()=>measureAttached(scene),/Backing left wall/);
  log('CANDIDATE',{geometry:GEOMETRY,admission,steps:CANDIDATE_STEPS,knots:KNOTS,initialGap:initial.minimum});
  const result=pair(3,GEOMETRY);
  const firstUnmet=result.on.failed||result.on.firstUnmet||result.off.failed||result.off.firstUnmet||
    (!result.matched?'matchedContact':null)||Object.keys(result.surfaces?.gates||{}).find(g=>!result.surfaces.gates[g])||null;
  log('RESULT',{pass:result.pass,firstUnmet,source:'Astra minimal candidate',visualGuides:result.surfaces?.visualGuides});
  return result.pass;
}

if (require.main===module) {
  controls();
  const [mode]=process.argv.slice(2);
  if (process.argv.length!==3 || !['reference','candidate'].includes(mode)) throw Error('Usage: node check.cjs reference|candidate');
  if (!(mode==='reference'?reference():candidate())) process.exitCode=1;
}

module.exports={controls,pair,reference,NEW_LIMIT};
