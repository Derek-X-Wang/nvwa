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

function clock(tick, phase) {
  return {phase: phase.name, tick, phaseTick: tick - phase.start, seconds: tick * DT};
}

function retention(frame) {
  return frame.neck.rangeY[0] >= -.36 && frame.neck.relative[1] >= -.21 && frame.hem.relative[1] >= -.6;
}

// All finite phases run forward. Keep the first failure of each class even
// when another class fails earlier. Sampled crossings are not continuous CCD.
function runPhase(doll, phase, context) {
  const {view, provider, advance, targetAt, original, origin, element, measureBody} = context;
  assert.equal(doll.tick, phase.start);
  assert.ok(Number.isInteger(phase.end) && phase.end > phase.start);
  const startTargets = targets(doll);
  const startInput = provider.at(doll.tick);
  const first = {crossing: null, rankLoss: null, foldover: null, stretch: null,
    nonfinite: null, shoulder: null, retention: null};
  const frames = [];
  let lastSamplePositions = doll.positions.slice();
  let maxEdgeRatio = 0;
  let minArea = null;
  const maximumTargetStep = {edges: 0, bends: 0};
  let maximumBodyCenterStep = 0;
  let maximumBodyRadiusStep = 0;
  const checkPath = (before, after, kind) => {
    const path = view.metrics.pathAudit(doll, before, after, element);
    const record = {...clock(doll.tick, phase), interval: kind, ...path.minimum};
    if (!minArea || record.ratio < minArea.ratio) minArea = record;
    if (path.rankLoss) first.rankLoss ??= {...record, count: path.rankLoss};
  };
  const takeSample = () => {
    const value = sample(doll, view, element, origin);
    const {frame, shoulders, foldover} = value;
    const stamp = clock(doll.tick, phase);
    const hit = crossing(frame);
    if (hit) first.crossing ??= {...stamp, ...hit};
    if (foldover.count) first.foldover ??= {...stamp, ...foldover};
    if (shoulders.some(side => !side.pass)) first.shoulder ??= {...stamp, shoulders};
    if (!retention(frame)) first.retention ??= {...stamp, neck: frame.neck, hem: frame.hem};
    checkPath(lastSamplePositions, doll.positions, 'sample endpoints');
    lastSamplePositions = doll.positions.slice();
    frames.push(value);
  };
  const checkStretch = () => {
    const ratio = view.sleeve.ratio(doll);
    maxEdgeRatio = Math.max(maxEdgeRatio, ratio);
    if (ratio > 1.35) first.stretch ??= {...clock(doll.tick, phase), ratio};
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
      first.nonfinite = clock(tick, phase);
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
    first, geometry: summary.maxima, maxEdgeRatio, minArea, quiet, settled, recovery,
    bodyInputStart: startInput.bodySpec, bodyInputEnd: provider.at(doll.tick).bodySpec,
    bodyMeasuresStart: measureBody(startInput.bodySpec), bodyMeasuresEnd: measureBody(provider.at(doll.tick).bodySpec),
    targetChange, maximumTargetStep, maximumBodyCenterStep, maximumBodyRadiusStep,
    start: mark(frames[0]), end: mark(last),
    worstShoulder: [-1, 1].map((_, i) => frames.reduce((worst, value) =>
      value.shoulders[i].margin < worst.margin ? {...value.shoulders[i], tick: value.frame.tick} : worst,
      {...frames[0].shoulders[i], tick: frames[0].frame.tick}))};
  return {report, last};
}

// A policy is deliberately absent until joint direction. Its callbacks see
// only the tick and immutable original paper/targets, never the live cloth.
function runExperiment(pinned, policy, emit) {
  assert.ok(policy.brief && typeof policy.brief === 'string');
  const doll = policy.makeDoll(pinned);
  assert.equal(doll.tick, 0);
  const original = immutable(paper(doll));
  const initialTargets = immutable(targets(doll));
  const advance = integration(pinned);
  const settleProvider = policy.settle.provider;
  const settleView = pinned.view(settleProvider);
  const element = settleView.metrics.elementData(doll);
  assert.deepEqual(doll.parts, settleProvider.at(0).parts);
  const settled = runPhase(doll, policy.settle.phase, {view: settleView, provider: settleProvider,
    advance, targetAt: () => initialTargets, original, element, origin: null, measureBody: pinned.grade.measureBody});
  emit({case: 'shared-settle', ...settled.report});
  if (!settled.report.geometryPass || !settled.report.settled) return {complete: false, blocker: 'shared settlement failed'};
  const origin = settled.last;
  const settledTick = doll.tick;
  const conditions = policy.cases({paper: original, targets: initialTargets, settledTick});
  assert.deepEqual(conditions.map(condition => condition.name).sort(), ['frozen', 'growth']);
  const growth = conditions.find(condition => condition.name === 'growth');
  const frozen = conditions.find(condition => condition.name === 'frozen');
  assert.deepEqual(frozen.phases, growth.phases, 'matched phase clocks required');
  const lastTick = growth.phases.at(-1).end;
  assert.ok(Number.isInteger(lastTick) && lastTick > settledTick);
  for (let tick = settledTick; tick <= lastTick; tick++) {
    assert.deepEqual(frozen.provider.at(tick).pose, growth.provider.at(tick).pose, 'pose mismatch');
    assert.deepEqual(frozen.provider.at(tick).bodySpec, settleProvider.at(settledTick).bodySpec, 'frozen body changed');
    assert.deepEqual(frozen.targetAt(tick), initialTargets, 'frozen targets changed');
  }
  const cases = [];
  for (const condition of conditions) {
    const live = forkSettled(doll);
    const {name, provider, phases} = condition;
    const view = pinned.view(provider);
    const targetAt = tick => {
      const value = condition.targetAt(tick);
      if (name === 'frozen') assert.deepEqual(value, initialTargets);
      return value;
    };
    assert.deepEqual(provider.at(settledTick).parts, live.parts);
    assert.deepEqual(targetAt(settledTick), targets(live));
    const reports = [];
    const startInput = provider.at(settledTick);
    const startTargets = targets(live);
    for (const phase of phases) {
      const result = runPhase(live, phase, {view, provider, advance, targetAt, original, element, origin, measureBody: pinned.grade.measureBody});
      reports.push(result.report);
      emit({case: name, ...result.report});
      if (!result.report.complete) break;
    }
    const complete = reports.length === phases.length && reports.every(report => report.complete);
    const exactTargetReturn = complete &&
      isDeepStrictEqual(provider.at(live.tick).pose, startInput.pose) &&
      isDeepStrictEqual(provider.at(live.tick).parts, startInput.parts) &&
      isDeepStrictEqual(targets(live), startTargets);
    cases.push({name, complete, endTick: live.tick, geometryPass: complete && reports.every(r => r.geometryPass),
      fitPass: complete && reports.every(r => r.fitPass), exactTargetReturn,
      phases: reports.map(({phase, first, geometryPass, fitPass, recovery}) => ({phase, first, geometryPass, fitPass, recovery}))});
  }
  return {complete: cases.length > 0 && cases.every(c => c.complete), settledTick, cases};
}

module.exports = {SAMPLE, DT, crossing, runPhase, runExperiment};
