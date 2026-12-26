'use strict';
const assert = require('node:assert/strict');
const {isDeepStrictEqual} = require('node:util');
const {paper, targets, immutable, forkSettled, integration} = require('./runtime.js');

const SAMPLE = 6;
const DT = 1 / 120;

function crossing(frame) {
  const body = Object.fromEntries(Object.entries(frame.solid).filter(([, value]) => value.crossings));
  const self = frame.self;
  if (Object.keys(body).length || self.transverse || self.coplanar || self.boundary) {
    return {body, self};
  }
  return null;
}

function sample(doll, view, element, origin) {
  const frame = view.sleeve.measure(doll, origin?.frame ?? null);
  const local = view.metrics.localPositions(doll);
  assert.deepEqual(frame.pose, view.api.pose(doll.tick));
  assert.deepEqual(doll.parts, view.api.bodyAt(doll.tick));
  return {frame, local, shoulders: view.metrics.shoulders(doll, local),
    foldover: view.metrics.adjacentFoldover(doll, element)};
}

function clock(tick, phase, provider) {
  const input=provider.at(tick);
  return {phase: phase.name, tick, phaseTick: tick - phase.start, seconds: tick * DT,
    growthPercent:input.growthPercent, openingDegrees:input.openingDegrees,
    yawDegrees:input.pose.yaw*180/Math.PI, armDegrees:input.pose.arm*180/Math.PI,
    leftArmDegrees:(input.pose.leftArm??32*Math.PI/180)*180/Math.PI};
}

function retention(frame) {
  return frame.neck.rangeY[0] >= -.36 && frame.neck.relative[1] >= -.21 && frame.hem.relative[1] >= -.6;
}

// All finite phases run forward. Keep the first failure of each class even
// when another class fails earlier. Sampled crossings are not continuous CCD.
function runPhase(doll, phase, context) {
  const {view, provider, advance, targetAt, original, origin, element, measureBody, gradeAt, interpolate} = context;
  assert.equal(doll.tick, phase.start);
  assert.ok(Number.isInteger(phase.end) && phase.end > phase.start);
  const startTargets = targets(doll);
  const startInput = provider.at(doll.tick);
  const first = {crossing: null, rankLoss: null, foldover: null, stretch: null,
    nonfinite: null, shoulder: null, retention: null};
  const frames = [];
  let lastSamplePositions = doll.positions.slice();
  const playback = interpolate ? {samples:0,firstCrossing:null,firstFoldover:null,
    bodyClearance:null,selfClearance:null,maximumCrossings:0} : null;
  function auditPlayback(beforeTick, afterTick) {
    for(const fraction of [.25,.5,.75]) {
      const tick=beforeTick+(afterTick-beforeTick)*fraction;
      const positions=Float64Array.from(lastSamplePositions,(v,i)=>v+fraction*(doll.positions[i]-v));
      const world=Array.from({length:doll.mass.length},(_,id)=>Array.from(positions.subarray(3*id,3*id+3)));
      // Only an isolated read view is changed. The physical state never
      // passes through the interpolation, including on the return tracks.
      const shadow=Object.assign(Object.create(doll),{tick,positions,parts:provider.at(tick).parts});
      const solid=view.audit.solidAudit(shadow,world),self=view.audit.selfAudit(shadow,world);
      const foldover=view.metrics.adjacentFoldover(shadow,element);
      const hit=crossing({solid,self}), stamp={...clock(tick,phase,provider),beforeTick,afterTick,fraction};
      if(hit)playback.firstCrossing??={...stamp,...hit};
      if(foldover.count)playback.firstFoldover??={...stamp,...foldover};
      playback.samples++;
      playback.maximumCrossings=Math.max(playback.maximumCrossings,
        ...Object.values(solid).map(s=>s.crossings),self.transverse,self.coplanar,self.boundary,foldover.count);
      const gap=Math.min(...Object.values(solid).map(s=>s.clearanceLowerBound));
      playback.bodyClearance=playback.bodyClearance===null?gap:Math.min(playback.bodyClearance,gap);
      playback.selfClearance=playback.selfClearance===null?self.clearanceCapped:Math.min(playback.selfClearance,self.clearanceCapped);
    }
  }
  let maxEdgeRatio = 0;
  let minArea = null;
  const maximumTargetStep = {edges: 0, bends: 0};
  let maximumBodyCenterStep = 0;
  let maximumBodyRadiusStep = 0;
  const checkPath = (before, after, kind) => {
    const path = view.metrics.pathAudit(doll, before, after, element);
    const record = {...clock(doll.tick, phase, provider), interval: kind, ...path.minimum};
    if (!minArea || record.ratio < minArea.ratio) minArea = record;
    if (path.rankLoss) first.rankLoss ??= {...record, count: path.rankLoss};
  };
  const takeSample = () => {
    const value = sample(doll, view, element, origin);
    const {frame, shoulders, foldover} = value;
    const stamp = clock(doll.tick, phase, provider);
    const hit = crossing(frame);
    if (hit) first.crossing ??= {...stamp,
      previousSample:frames.length?clock(frames.at(-1).frame.tick,phase,provider):null,
      ...hit};
    if (foldover.count) first.foldover ??= {...stamp, ...foldover};
    if (shoulders.some(side => !side.pass)) first.shoulder ??= {...stamp, shoulders};
    if (!retention(frame)) first.retention ??= {...stamp, neck: frame.neck, hem: frame.hem};
    if(playback&&frames.length)auditPlayback(frames.at(-1).frame.tick,doll.tick);
    checkPath(lastSamplePositions, doll.positions, 'sample endpoints');
    lastSamplePositions = doll.positions.slice();
    frames.push(value);
  };
  const checkStretch = () => {
    const ratio = view.sleeve.ratio(doll);
    maxEdgeRatio = Math.max(maxEdgeRatio, ratio);
    if (ratio > 1.35) first.stretch ??= {...clock(doll.tick, phase, provider), ratio};
  };

  takeSample();
  checkStretch();
  const releaseBlocked = doll.tick === 0 && Boolean(first.crossing || first.foldover || first.rankLoss);
  while (!releaseBlocked && doll.tick < phase.end) {
    const tick = doll.tick + 1;
    const input = provider.at(tick);
    const nextTargets = targetAt(tick);
    for (const name of ['edges', 'bends']) {
      maximumTargetStep[name] = Math.max(maximumTargetStep[name], ...doll[name].map((constraint, i) =>
        Math.abs(nextTargets[name][i] - constraint.rest)));
    }
    assert.deepEqual(input.parts.map(part => part.name), doll.parts.map(part => part.name));
    for (let i = 0; i < input.parts.length; i++) {
      const previous = doll.parts[i], next = input.parts[i];
      maximumBodyCenterStep = Math.max(maximumBodyCenterStep, Math.hypot(...next.c.map((coordinate, axis) => coordinate - previous.c[axis])));
      maximumBodyRadiusStep = Math.max(maximumBodyRadiusStep, ...next.radii.map((radius, axis) => Math.abs(radius - previous.radii[axis])));
    }
    advance(doll, input, nextTargets);
    assert.equal(doll.tick, tick);
    if (![doll.positions, doll.previous, doll.velocity].every(a => a.every(Number.isFinite))) {
      first.nonfinite = clock(tick, phase, provider);
      break;
    }
    checkPath(doll.previous, doll.positions, 'consecutive solver ticks');
    checkStretch();
    if (tick % SAMPLE === 0 || tick === phase.end) takeSample();
  }
  assert.deepEqual(paper(doll), original, 'paper, topology or material changed');
  const last = frames.at(-1);
  const complete = last.frame.tick === phase.end && !first.nonfinite;
  const summary = view.audit.stageSummary(phase.name, frames.map(value => value.frame));
  const quietFrames = frames.filter(value => value.frame.tick >= last.frame.tick - 60);
  const quiet = {...summary.quiet,
    peakVertexSpeed: Math.max(...quietFrames.map(value => value.frame.maxSpeed)),
    vertexRmsDrift: Math.max(...quietFrames.map(value => view.metrics.displacement(value.local, quietFrames[0].local).vertexRms))};
  const settled = complete && phase.end - phase.start >= 60 && summary.settled &&
    quiet.peakVertexSpeed < .5 && quiet.vertexRmsDrift < .05;
  const recovery = phase.recovery && complete && origin ?
    view.metrics.recovery({...last.frame, local: last.local}, origin) : null;
  const geometryPass = complete && !['crossing', 'rankLoss', 'foldover', 'stretch', 'nonfinite'].some(key => first[key]);
  const fitPass = complete && !first.shoulder && !first.retention &&
    (!phase.quiet || settled) && (!phase.recovery || recovery?.pass === true);
  const endTargets = targets(doll);
  const targetChange = Object.fromEntries(['edges', 'bends'].map(name => {
    const ratios = endTargets[name].map((length, i) => length / startTargets[name][i]);
    return [name, {changed: ratios.filter(ratio => ratio !== 1).length,
      minRatio: Math.min(...ratios), maxRatio: Math.max(...ratios)}];
  }));
  const mark = value => ({tick: value.frame.tick, pose: value.frame.pose, neck: value.frame.sides,
    tiltY: value.frame.tiltY, tiltDegrees: value.frame.tiltDegrees, hem: value.frame.hem,
    cuffs: value.frame.cuffs, com: value.frame.com, shoulders: value.shoulders});
  const report = {phase: phase.name, startTick: phase.start, expectedEndTick: phase.end,
    lastSolvedTick: doll.tick, lastSampleTick: last.frame.tick, sampleInterval: SAMPLE,
    sampleCount: frames.length, complete, releaseBlocked, geometryPass, fitPass,
    first, geometry: summary.maxima, maxEdgeRatio, minArea, quiet, settled, recovery, playback,
    bodyInputStart: startInput.bodySpec, bodyInputEnd: provider.at(doll.tick).bodySpec,
    bodyMeasuresStart: measureBody(startInput.bodySpec), bodyMeasuresEnd: measureBody(provider.at(doll.tick).bodySpec),
    targetChange, maximumTargetStep, maximumBodyCenterStep, maximumBodyRadiusStep,
    garmentGradeStart:gradeAt(startInput).report, garmentGradeEnd:gradeAt(provider.at(doll.tick)).report,
    marks:frames.filter((value,i)=>i===0||i===frames.length-1||value.frame.tick%60===0).map(value=>({
      ...clock(value.frame.tick,phase,provider),edgeRatio:value.frame.maxRatio,
      bodyCrossings:Object.fromEntries(Object.entries(value.frame.solid).map(([k,v])=>[k,v.crossings])),
      self:[value.frame.self.transverse,value.frame.self.coplanar,value.frame.self.boundary]})),
    liftAdvisory:phase.name==='raise'?{leftPeak:Math.max(...frames.map(f=>Math.hypot(...f.frame.sides[0].center.map((v,i)=>v-frames[0].frame.sides[0].center[i])))),
      rightPeak:Math.max(...frames.map(f=>Math.hypot(...f.frame.sides[1].center.map((v,i)=>v-frames[0].frame.sides[1].center[i])))),
      peakTilt:Math.max(...frames.map(f=>Math.abs(f.frame.tiltY-frames[0].frame.tiltY))),
      rightTravelAdvisory:.12,tiltAdvisory:.08}:null,
    start: mark(frames[0]), end: mark(last),
    worstShoulder: [-1, 1].map((_, i) => frames.reduce((worst, value) =>
      value.shoulders[i].margin < worst.margin ? {...value.shoulders[i], tick: value.frame.tick} : worst,
      {...frames[0].shoulders[i], tick: frames[0].frame.tick}))};
  return {report, last};
}

// Exact unmodified pinned no-growth source control. Carry the complete
// actual tick-300 state into the new trajectory only after verification.
function runExperiment(pinned, policy, emit, verifyRenderer, interpolate=false) {
  const control=pinned.stage2.runCut('reference',pinned.stage2.makeDoll('reference'));
  let entry,settledDoll,origin,settledReport;
  do {
    entry=control.next();
    if(entry.done)break;
    const event=entry.value;
    if(event.kind==='sample'&&event.frame.tick===300) {
      settledDoll=forkSettled(event.state.doll);
      origin={frame:event.frame,local:event.frame.local};
    }
    if(event.kind==='phase') {
      emit({case:'frozen-exact',...event.stage});
      if(event.stage.phase===1)settledReport=event.stage;
    }
  } while(!entry.done);
  pinned.stage2.verifyReference(entry.value);
  emit({case:'frozen-exact',historicalReferenceReproduced:true,summary:entry.value});
  assert.ok(settledDoll&&origin&&settledReport?.physicallySafe&&settledReport?.settled);
  assert.equal(settledDoll.tick,300);
  const original=immutable(paper(settledDoll)), initialTargets=immutable(targets(settledDoll));
  const advance=integration(pinned);
  const prepared=policy.build(pinned,settledDoll);
  const element=pinned.view(prepared.plain).metrics.elementData(settledDoll);
  assert.deepEqual(settledDoll.parts,prepared.plain.at(300).parts);
  assert.deepEqual(prepared.grade.at(prepared.plain.at(300)).targets,initialTargets);
  emit({case:'selected-partial',selection:policy.PREFLIGHT,refinedClearance:prepared.clearance});
  verifyRenderer(prepared.plain,settledDoll,[300,480.5,660,840,1020.5,1200,1380]);
  verifyRenderer(prepared.motion,settledDoll,[840,1080.5,1200,1440,1620,1860.5,2040,2280,2400,2580.5,2760,2940]);
  const run=(doll,name,provider,phases)=>{
    const reports=[];
    const view=pinned.view(provider),gradeAt=input=>prepared.grade.at(input);
    for(const phase of phases) {
      const result=runPhase(doll,phase,{view,provider,advance,
        targetAt:tick=>gradeAt(provider.at(tick)).targets,original,origin,element,
        measureBody:pinned.grade.measureBody,gradeAt,interpolate});
      reports.push(result.report);emit({case:name,...result.report});
      if(!result.report.complete)break;
    }
    return reports;
  };
  const growth=run(settledDoll,'growth',prepared.plain,prepared.growthPhases);
  const cases=[{name:'frozen-exact',complete:true,endTick:entry.value.endTick,
    geometryPass:entry.value.physicallySafe,fitPass:entry.value.showPass,exactTargetReturn:null,
    historical:entry.value}];
  const grownSafe=growth.length===prepared.growthPhases.length&&growth.every(r=>r.geometryPass)&&growth.at(-1).settled;
  cases.push({name:'growth',complete:growth.length===prepared.growthPhases.length&&growth.every(r=>r.complete),
    endTick:settledDoll.tick,geometryPass:growth.every(r=>r.geometryPass),fitPass:growth.every(r=>r.fitPass),
    exactTargetReturn:null,phases:growth.map(({phase,first,geometryPass,fitPass,settled,playback})=>({phase,first,geometryPass,fitPass,settled,playback}))});
  if(!grownSafe)return {complete:false,blocker:'partial growth did not reach geometrically safe settled state; no shrink or gesture admitted',cases};
  for(const [name,provider,phases] of [['shrink',prepared.plain,prepared.plainPhases],['gesture-shrink',prepared.motion,prepared.motionPhases]]) {
    const live=forkSettled(settledDoll);
    assert.deepEqual(live.parts,provider.at(live.tick).parts);
    assert.deepEqual(targets(live),prepared.grade.at(provider.at(live.tick)).targets);
    const reports=run(live,name,provider,phases);
    const complete=reports.length===phases.length&&reports.every(r=>r.complete);
    const exactTargetReturn=complete&&isDeepStrictEqual(provider.at(live.tick).parts,provider.at(300).parts)&&
      isDeepStrictEqual(targets(live),initialTargets);
    cases.push({name,complete,endTick:live.tick,geometryPass:complete&&reports.every(r=>r.geometryPass),
      fitPass:complete&&reports.every(r=>r.fitPass),exactTargetReturn,
      phases:reports.map(({phase,first,geometryPass,fitPass,recovery,playback})=>({phase,first,geometryPass,fitPass,recovery,playback}))});
  }
  return {complete:cases.every(c=>c.complete),selected:policy.PREFLIGHT,fullThirtyPhysicallyTested:false,cases};
}
module.exports = {SAMPLE, DT, crossing, runPhase, runExperiment};
