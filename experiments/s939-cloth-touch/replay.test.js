'use strict';

// Run only through an approved GitHub-hosted path. Nothing here opens a window,
// downloads code, uses a model, or modifies the working tree.
const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const {
  Cloth, Replay, runReplay, compareReplay, projectDistance, stretchAlpha, alphaForRatio,
  GRID, SPACING, DT, CONTACT_RADIUS, TEAR_RATIO, TEAR_TICKS, ALPHA_MIN,
  REPLAY_TICKS, GRAB_TICK, RELEASE_TICK, index, point, distance, edgeKey,
} = require('./cloth.js');

const INITIAL_FACES = 2 * (GRID - 1) ** 2;
const INITIAL_EDGES = 2 * GRID * (GRID - 1) + (GRID - 1) ** 2;
const near = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
};
const finite = cloth => assert.ok(Array.from(cloth.positions).every(Number.isFinite));
const tick = (cloth, count) => {
  for (let i = 0; i < count; i++) cloth.step();
};

function adjacentPinch({ tear = false, elasticity = 0.8 } = {}) {
  const cloth = new Cloth({ gravity: 0, elasticity, tear });
  const a = index(7, 6);
  const b = index(7, 7);
  const left = point(cloth.positions, a);
  const right = point(cloth.positions, b);
  assert.ok(cloth.beginGrab('a', a));
  assert.ok(cloth.beginGrab('b', b));
  return {
    cloth, a, b,
    setRatio(ratio) {
      const extension = (ratio - 1) * SPACING / 2;
      cloth.moveGrab('a', [left[0] - extension, left[1], left[2]]);
      cloth.moveGrab('b', [right[0] + extension, right[1], right[2]]);
    },
  };
}

test('generated relaxed square has intact topology and no motion at zero gravity and zero drag', t => {
  const cloth = new Cloth({ gravity: 0, tear: true });
  assert.equal(cloth.positions.length, 3 * GRID * GRID);
  assert.equal(cloth.faces.length, INITIAL_FACES);
  assert.equal(cloth.edges.size, INITIAL_EDGES);
  assert.equal(Array.from(cloth.baseMass).filter(mass => mass === 0).length, GRID);
  assert.equal(cloth.beginGrab('fixed', index(0, 5)), false);
  tick(cloth, 48);
  finite(cloth);
  for (let i = 0; i < cloth.positions.length; i++) near(cloth.positions[i], cloth.rest[i]);
  const m = cloth.metrics();
  t.diagnostic(JSON.stringify({ relaxedZeroLoad: m }));
  near(m.maxRatio, 1);
  near(m.meanTension, 0);
  near(m.maxStep, 0);
  near(m.minAlpha, alphaForRatio(1));
  assert.equal(m.threadEdges, 0);
  assert.equal(cloth.tearEvent, null);
  assert.equal(cloth.faces.length, INITIAL_FACES);
  // Contact opening at rest has no stored strain and cannot create motion.
  const v = index(7, 7);
  assert.ok(cloth.beginGrab('resting', v));
  cloth.endGrab('resting');
  tick(cloth, 8);
  assert.equal(cloth.releaseContacts.size, 1);
  cloth.step();
  assert.equal(cloth.releaseContacts.size, 0);
  for (let i = 0; i < cloth.positions.length; i++) near(cloth.positions[i], cloth.rest[i]);
  near(cloth.metrics().maxStep, 0);
});

test('one slider makes a directly measured distance constraint more compliant', t => {
  function residual(elasticity) {
    const p = new Float64Array([0, 0, 0, 1.6, 0, 0]);
    const edge = { a: 0, b: 1, rest: 1, lambda: 0 };
    projectDistance(p, new Float64Array([1, 1]), edge, stretchAlpha(elasticity));
    return distance(p, 0, 1) - edge.rest;
  }
  const firm = residual(0);
  const medium = residual(0.5);
  const soft = residual(1);
  assert.ok(firm > 0 && firm < medium && medium < soft && soft < 0.6);
  // Analytic zero-load control: a rest-length pair has zero correction at both ends.
  for (const elasticity of [0, 0.5, 1]) {
    const p = new Float64Array([0, 0, 0, 1, 0, 0]);
    projectDistance(p, new Float64Array([1, 1]), { a: 0, b: 1, rest: 1, lambda: 0 }, stretchAlpha(elasticity));
    near(distance(p, 0, 1), 1);
  }
  t.diagnostic(JSON.stringify({ oneConstraintResidual: { firm, medium, soft }, zeroLoadResidual: 0 }));
});

test('grab responds on the next fixed tick, with speed limiting and distinct simultaneous grips', t => {
  const cloth = new Cloth({ gravity: 0 });
  const a = index(8, 7);
  const b = index(8, 8);
  const start = point(cloth.positions, a);
  assert.ok(cloth.beginGrab(1, a));
  assert.equal(cloth.beginGrab(2, a), false);
  assert.ok(cloth.beginGrab(2, b));
  cloth.moveGrab(1, [start[0] + 1, start[1], start[2]]);
  cloth.step();
  t.diagnostic(JSON.stringify({ firstGrabTick: cloth.metrics(), movedX: point(cloth.positions, a)[0] - start[0] }));
  assert.ok(point(cloth.positions, a)[0] > start[0]);
  near(point(cloth.positions, a)[0] - start[0], 5 * DT);
  near(cloth.gripError, 0);
  assert.ok(cloth.targetLag > 0);
  assert.ok(cloth.maxStep < SPACING);
  const releasedAt = point(cloth.positions, a);
  const releasedVelocity = point(cloth.velocities, a);
  cloth.endGrab(1);
  assert.deepEqual(cloth.releaseContacts.get(a).target, releasedAt);
  assert.deepEqual(point(cloth.velocities, a), releasedVelocity);
  cloth.endGrab(2);
  tick(cloth, 30);
  finite(cloth);
  assert.equal(cloth.grabs.size, 0);
  assert.equal(cloth.releaseContacts.size, 0);
  assert.equal(cloth.faces.length, INITIAL_FACES);
});

test('thinning and thread cues retain all mesh topology, even beyond tear strain when disarmed', t => {
  const { cloth, a, b, setRatio } = adjacentPinch();
  setRatio(2.0);
  tick(cloth, 20);
  t.diagnostic(JSON.stringify({ disarmedHighStrain: cloth.metrics() }));
  near(cloth.edgeRatio(cloth.edges.get(edgeKey(a, b))), 2.0);
  assert.ok(cloth.metrics().threadEdges > 0);
  near(cloth.metrics().minAlpha, ALPHA_MIN);
  assert.ok(alphaForRatio(1.4) > alphaForRatio(1.8));
  assert.ok(alphaForRatio(10) > 0);
  assert.equal(cloth.faces.length, INITIAL_FACES);
  assert.equal(cloth.edges.size, INITIAL_EDGES);
  assert.equal(cloth.tearEvent, null);
});

test('one hole requires sustained measured strain and removes exactly two faces and their shared edge', t => {
  const { cloth, a, b, setRatio } = adjacentPinch({ tear: true });
  const originalFaces = cloth.faces.slice();
  const originalEdges = new Set(cloth.edges.keys());
  setRatio(TEAR_RATIO - 0.03);
  tick(cloth, 20);
  t.diagnostic(JSON.stringify({ belowThreshold: cloth.metrics(), grippedRatio: cloth.edgeRatio(cloth.edges.get(edgeKey(a, b))) }));
  near(cloth.edgeRatio(cloth.edges.get(edgeKey(a, b))), TEAR_RATIO - 0.03);
  assert.equal(cloth.tearEvent, null);
  assert.equal(cloth.faces.length, INITIAL_FACES);

  // The two prescribed grip targets are within one tick's speed limit of their
  // preceding targets. Their shared live edge must be over threshold now.
  setRatio(TEAR_RATIO + 0.03);
  tick(cloth, TEAR_TICKS - 1);
  t.diagnostic(JSON.stringify({ beforeDwell: cloth.metrics(), tearEvent: cloth.tearEvent }));
  assert.ok(cloth.edgeRatio(cloth.edges.get(edgeKey(a, b))) >= TEAR_RATIO);
  assert.equal(cloth.tearEvent, null);
  assert.equal(cloth.faces.length, INITIAL_FACES);

  // Disarming resets dwell. Re-arming must start a new full sequence.
  cloth.setTearEnabled(false);
  cloth.step();
  cloth.setTearEnabled(true);
  tick(cloth, TEAR_TICKS - 1);
  assert.equal(cloth.tearEvent, null);
  cloth.step();
  const event = cloth.tearEvent;
  t.diagnostic(JSON.stringify({ afterDwell: cloth.metrics(), tearEvent: event }));
  assert.ok(event);
  assert.equal(event.tick, cloth.tick);
  assert.ok(event.ratio >= TEAR_RATIO);
  assert.equal(event.overTicks, TEAR_TICKS);
  assert.equal(event.facesRemoved, 2);
  assert.equal(cloth.faces.length, INITIAL_FACES - 2);
  assert.equal(cloth.edges.size, INITIAL_EDGES - 1);
  assert.equal(event.edgesRemoved.length, 1);
  assert.equal(event.boundary.length, 4);
  const cell = cloth.cells.find(cell => cell.row === event.row && cell.col === event.col);
  assert.equal(cell.alive, false);
  for (const face of cell.faces) {
    assert.ok(originalFaces.includes(face));
    assert.ok(!cloth.faces.includes(face));
  }
  for (const key of event.edgesRemoved) {
    assert.ok(originalEdges.has(key));
    assert.ok(!cloth.edges.has(key));
  }
  for (const key of event.boundary) assert.equal(cloth.edges.get(key).faces, 1);
  // Every remaining visible face is fully connected by live edges.
  for (const face of cloth.faces) {
    for (let i = 0; i < 3; i++) assert.ok(cloth.edges.has(edgeKey(face[i], face[(i + 1) % 3])));
  }
  tick(cloth, 24);
  finite(cloth);
  assert.deepEqual(cloth.tearEvent, event);
  assert.equal(cloth.faces.length, INITIAL_FACES - 2);
  t.diagnostic(JSON.stringify({ threshold: TEAR_RATIO, dwellTicks: TEAR_TICKS, event }));
});

test('drape uses generated contact geometry and permits both sides to fall', t => {
  const cloth = new Cloth({ mode: 'cylinder' });
  const ridge = (GRID - 1) / 2;
  const anchors = [index(ridge, 0), index(ridge, GRID - 1)];
  assert.equal(Array.from(cloth.baseMass).filter(mass => mass === 0).length, anchors.length);
  tick(cloth, REPLAY_TICKS);
  finite(cloth);
  for (const anchor of anchors) assert.deepEqual(point(cloth.positions, anchor), point(cloth.rest, anchor));
  assert.ok(cloth.metrics().minRadius >= CONTACT_RADIUS - 1e-9);
  const ends = [index(0, ridge), index(GRID - 1, ridge)];
  const drops = ends.map(v => point(cloth.rest, v)[1] - point(cloth.positions, v)[1]);
  assert.ok(drops.every(drop => drop > 0.15));
  assert.equal(cloth.faces.length, INITIAL_FACES);
  t.diagnostic(JSON.stringify({ endDrops: drops, minimumVertexRadius: cloth.metrics().minRadius, requiredRadius: CONTACT_RADIUS }));
});

test('cylinder grab target and free vertices respect collision projection', () => {
  const cloth = new Cloth({ mode: 'cylinder', gravity: 0 });
  const center = (GRID - 1) / 2;
  const v = index(center, center);
  assert.ok(cloth.beginGrab('grab', v));
  cloth.moveGrab('grab', [0, 0, 0]);
  tick(cloth, 12);
  finite(cloth);
  near(Math.hypot(...point(cloth.positions, v).slice(1)), CONTACT_RADIUS);
  near(cloth.gripError, 0);
  assert.ok(cloth.metrics().minRadius >= CONTACT_RADIUS - 1e-9);
});

function checkMatched(report, { hole = false } = {}) {
  const { control, loaded } = report;
  assert.equal(report.ticks, REPLAY_TICKS);
  assert.equal(report.firstResponseTicksAfterFirstNonzeroCommand, 1);
  assert.ok(loaded.heldSpan > control.heldSpan + 0.20);
  assert.ok(loaded.peakRatio > control.peakRatio);
  assert.ok(loaded.lowestAlpha < control.lowestAlpha);
  assert.equal(control.finalFaces, INITIAL_FACES);
  assert.equal(control.tearEvent, null);
  assert.equal(loaded.finalFaces, INITIAL_FACES - (hole ? 2 : 0));
  assert.equal(Boolean(loaded.tearEvent), hole);
  if (!hole) {
    assert.ok(Math.abs(report.loadedMinusControl.releasedSpan) < Math.abs(report.loadedMinusControl.heldSpan), 'release should reduce excess pinch span');
  }
  // One spacing per 120 Hz tick is the bounded continuity screen. The actual
  // complete replay is rejected if a free vertex or grip jumps farther.
  assert.ok(control.maxVertexStep < SPACING, `zero-drag step ${control.maxVertexStep}`);
  assert.ok(loaded.maxVertexStep < SPACING, `loaded step ${loaded.maxVertexStep}`);
  near(loaded.maxGripError, 0);
  near(control.maxGripError, 0);
  if (report.options.mode === 'cylinder') {
    assert.ok(control.minRadius >= CONTACT_RADIUS - 1e-9);
    assert.ok(loaded.minRadius >= CONTACT_RADIUS - 1e-9);
  }
  for (const arm of [control, loaded]) {
    for (const value of Object.values(arm)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value));
    }
  }
}

function measuredReplay(t, options) {
  const started = performance.now();
  const report = compareReplay(options);
  // Hosted CPU time is diagnostic only; deterministic values exclude clock data.
  const { control, loaded } = report;
  const responseTicks = report.firstResponseTicksAfterFirstNonzeroCommand;
  t.diagnostic(JSON.stringify({
    measurements: {
      options, responseTicks, simulatedResponseMs: responseTicks === null ? null : responseTicks * report.dt * 1000,
      stretchAndThinning: {
        controlPeakRatio: control.peakRatio, loadedPeakRatio: loaded.peakRatio,
        controlMinAlpha: control.lowestAlpha, loadedMinAlpha: loaded.lowestAlpha,
        heldMeanTensionDelta: report.loadedMinusControl.heldMeanTension,
      },
      topology: { controlFaces: control.finalFaces, loadedFaces: loaded.finalFaces, event: loaded.tearEvent },
      continuity: {
        criterion: SPACING,
        controlMaxStep: control.maxVertexStep, loadedMaxStep: loaded.maxVertexStep,
        controlReleaseMaxStep: control.releaseMaxVertexStep, controlReleaseMaxStepTick: control.releaseMaxVertexStepTick,
        loadedReleaseMaxStep: loaded.releaseMaxVertexStep, loadedReleaseMaxStepTick: loaded.releaseMaxVertexStepTick,
      },
    },
    comparisonMs: performance.now() - started, ...report,
  }));
  return report;
}

test('tiny fixed-step replay has identical samples on repetition and compares firm/soft drag against zero drag', t => {
  const firmOptions = { mode: 'flat', elasticity: 0 };
  const softOptions = { mode: 'flat', elasticity: 1 };
  const firm = measuredReplay(t, firmOptions);
  const soft = measuredReplay(t, softOptions);
  for (const report of [firm, soft]) checkMatched(report);
  assert.deepEqual(soft, compareReplay(softOptions));
  // The same input displacement is prescribed; actual free mesh strain must
  // differ. Report its direction/magnitude, without promising material fidelity.
  assert.ok(Math.abs(firm.loaded.heldMeanTension - soft.loaded.heldMeanTension) > 1e-5);
});

test('matched cylinder replay records the same drag and release schedule', t => {
  const report = measuredReplay(t, { mode: 'cylinder', elasticity: 0.45 });
  checkMatched(report);
});

test('optional tear replay cuts only the loaded arm and repeats the same event', t => {
  const options = { mode: 'flat', elasticity: 0.45, tear: true };
  const report = measuredReplay(t, options);
  checkMatched(report, { hole: true });
  assert.ok(report.loaded.tearEvent.ratio >= TEAR_RATIO);
  assert.ok(report.loaded.tearEvent.tick > GRAB_TICK && report.loaded.tearEvent.tick <= RELEASE_TICK);
  assert.deepEqual(report, compareReplay(options));
});

test('viewer replay driver has the same tick boundary and ends with both pinches released', () => {
  const options = { mode: 'flat', elasticity: 0.45 };
  const cloth = new Cloth(options);
  const replay = new Replay(cloth);
  const raw = runReplay(options);
  for (let i = 0; i < REPLAY_TICKS; i++) {
    assert.ok(replay.next());
    assert.deepEqual(cloth.metrics(), Object.fromEntries(Object.entries(raw.frames[i]).filter(([key]) => key !== 'pinchSpan')));
  }
  assert.equal(replay.next(), false);
  assert.equal(cloth.grabs.size, 0);
  assert.equal(cloth.releaseContacts.size, 0);
  finite(cloth);
});
