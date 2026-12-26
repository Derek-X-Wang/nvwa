'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire, wrap} = require('node:module');

// Load the historical source from a separate verified checkout. The only
// adaptation of the analytic body is exposing its existing angle inputs.
function loadPinned(root) {
  const file = name => path.join(root, 'experiments', name);
  const requirePinned = name => require(file(name));
  function bind(name, dependencies, transform = source => source) {
    const filename = file(name);
    const localRequire = createRequire(filename);
    const module = {exports: {}};
    const source = transform(fs.readFileSync(filename, 'utf8'));
    vm.runInThisContext(wrap(source), {filename})(module.exports,
      name => dependencies[name] ?? localRequire(name), module, filename, path.dirname(filename));
    return module.exports;
  }
  const api = requirePinned('s955-doll/doll.js');
  const cloth = requirePinned('s939-cloth-touch/cloth.js');
  const rib = requirePinned('s987-rib-neck/rib.js');
  const grade = requirePinned('s987-auto-grade/grade.js');
  const stage1 = requirePinned('s987-rib-neck/trial.js');
  const stage2 = requirePinned('s987-auto-grade/trial.js');
  const body = bind('s955-doll/doll.js', {}, source => {
    const seam = 'const {yaw,arm} = pose(tick,returnArm);';
    assert.equal(source.split(seam).length, 2);
    const armSeam = 'const angle=sign===1?arm:rad(32);';
    assert.equal(source.split(armSeam).length, 2);
    return source.replace(seam, 'const {yaw,arm,leftArm=rad(32)} = tick;')
      .replace(armSeam, 'const angle=sign===1?arm:leftArm;');
  });
  const buildParts = (pose, bodySpec) => body.bodyAt(pose, true, bodySpec);

  function view(provider) {
    const shared = {...api,
      pose: tick => provider.at(tick).pose,
      bodyAt: tick => provider.at(tick).parts};
    const audit = bind('s955-doll/audit.js', {'./doll.js': shared});
    const sleeve = bind('s974-sleeve/trial.js', {
      '../s955-doll/doll.js': shared, '../s955-doll/audit.js': audit}, source => {
      const seam = 'angle=sign===1?f.pose.arm:32*Math.PI/180';
      assert.equal(source.split(seam).length, 2);
      return source.replace(seam, 'angle=sign===1?f.pose.arm:(f.pose.leftArm??32*Math.PI/180)');
    });
    const metrics = bind('s987-rib-neck/metrics.js', {
      '../s955-doll/doll.js': shared, '../s955-doll/audit.js': audit});
    return {api: shared, audit, sleeve, metrics};
  }
  return {api, cloth, rib, grade, stage1, stage2, buildParts, view,
    rendererSource: () => fs.readFileSync(file('s974-sleeve/renderer.js'), 'utf8')};
}

function immutable(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

// The joint brief supplies a deterministic sampling function. Physics,
// measurements and the renderer-facing API use this same tick-indexed data.
function poseProvider(sample, buildParts) {
  const cache = new Map();
  return {at(tick) {
    assert.ok(Number.isFinite(tick) && tick >= 0);
    if (!cache.has(tick)) {
      const input = structuredClone(sample(tick));
      assert.ok(Number.isFinite(input.pose.yaw) && Number.isFinite(input.pose.arm));
      const parts = buildParts(input.pose, input.bodySpec);
      assert.ok(parts.length > 0);
      assert.ok(parts.every(part => part.radii.every(r => Number.isFinite(r) && r > 0)));
      cache.set(tick, immutable({...input, parts}));
    }
    return cache.get(tick);
  }};
}

function targets(doll) {
  return {edges: doll.edges.map(edge => edge.rest), bends: doll.bends.map(bend => bend.rest)};
}

// Keep the original sewn paper geometry available to the eventual policy.
// Rest coordinates remain the paper datum; live target lengths are separate.
function paper(doll) {
  const constraint = ({rest, lambda, ...structure}) => structure;
  return structuredClone({rest: Array.from(doll.rest), faces: doll.faces,
    seams: doll.seams, neck: doll.neck, hem: doll.hem, cuffs: doll.cuffs,
    patternChestCircumference: doll.patternChestCircumference,
    mass: Array.from(doll.mass), material: doll.material, gravity: doll.gravity,
    edges: doll.edges.map(constraint), bends: doll.bends.map(constraint)});
}

function forkSettled(doll) {
  // Includes previous positions, velocities, contact accounting, and every
  // constraint multiplier, plus any other own state of the pinned solver.
  const fork = Object.assign(Object.create(Object.getPrototypeOf(doll)), structuredClone(doll));
  assert.deepEqual(fork, doll);
  return fork;
}

function setTargets(doll, next) {
  for (const [name, constraints] of [['edges', doll.edges], ['bends', doll.bends]]) {
    assert.equal(next[name].length, constraints.length);
    assert.ok(Array.from(next[name]).every(length => Number.isFinite(length) && length > 0));
  }
  for (const name of ['edges', 'bends']) {
    doll[name].forEach((constraint, i) => { constraint.rest = next[name][i]; });
  }
}

function integration(pinned) {
  const {DT} = pinned.api;
  const {projectDistance, projectSelfContacts} = pinned.cloth;
  // Exact Stage 1 integration with the one collider-input seam. Target
  // updates happen immediately before this normal tick, outside the solver.
  function step(parts) {
      this.previous.set(this.positions);this.tick++;this.parts=parts;
      this.contact={up:0,total:0,faces:0};
      for(let i=0;i<this.positions.length;i++){
        if(i%3===1)this.velocity[i]-=this.gravity*DT;
        this.positions[i]+=this.velocity[i]*DT;
      }
      for(const e of this.edges)e.lambda=0;
      for(const e of this.bends)e.lambda=0;
      for(let i=0;i<8;i++) {
        for(const e of this.edges)projectDistance(this.positions,this.mass,e,e.compliance??this.material.stretch);
        for(const e of this.bends)projectDistance(this.positions,this.mass,e,this.material.bend);
        if(i>=5)projectSelfContacts(this.positions,this.previous,this.mass,this.faces);
        for(const f of this.faces)for(const part of this.parts) this.project(f,part);
      }
      for(let i=0;i<this.positions.length;i++)this.velocity[i]=(this.positions[i]-this.previous[i])/DT*.965;
  }
  const normalize = source => source.replace(/\s/g, '');
  assert.equal(normalize(step.toString().replace('function step(parts)', 'step()')
    .replace('this.parts=parts;', 'this.parts=bodyAt(this.tick,this.returnArm,this.bodySpec);')),
    normalize(pinned.rib.RibDoll.prototype.step.toString()));
  return (doll, input, next) => {
    setTargets(doll, next);
    step.call(doll, input.parts);
  };
}

module.exports = {loadPinned, poseProvider, immutable, paper, targets, forkSettled, integration};
