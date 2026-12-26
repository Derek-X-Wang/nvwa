'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire, wrap} = require('node:module');

const NAMES = ['chest', 'waist', 'hip'];
const SOLID = {chest: 'upper chest', waist: 'torso', hip: 'pelvis'};
const SPEC = {chest: 'chest', waist: 'torso', hip: 'pelvis'};
const TRUNK = Object.values(SOLID);
const SEGMENTS = 4096;

function replaceOnce(source, before, after) {
  assert.equal(source.split(before).length, 2, `pinned source seam changed: ${before}`);
  return source.replace(before, after);
}
function bind(root, name, dependencies, transform = source => source) {
  const filename = path.join(root, 'experiments', name);
  const local = createRequire(filename), module = {exports: {}};
  vm.runInThisContext(wrap(transform(fs.readFileSync(filename, 'utf8'))), {filename})(module.exports,
    key => dependencies[key] ?? local(key), module, filename, path.dirname(filename));
  return module.exports;
}

// The pinned body with the pinned arm inputs, plus the pelvis radii exposed.
// The pinned measurement text is evaluated on that same body.
function create(root, pinned, growth) {
  const raw = bind(root, 's955-doll/doll.js', {}, source => {
    source = replaceOnce(source, 'const {yaw,arm} = pose(tick,returnArm);', 'const {yaw,arm,leftArm=rad(32)} = tick;');
    source = replaceOnce(source, 'const angle=sign===1?arm:rad(32);', 'const angle=sign===1?arm:leftArm;');
    return replaceOnce(source, "ellipsoid('pelvis',[0,-.51,0],[.44,.32,.255]);",
      "ellipsoid('pelvis',[0,-.51,0],bodySpec?.pelvis ?? [.44,.32,.255]);");
  });
  const build = (pose, spec) => raw.bodyAt(pose, true, spec);
  const api = {...pinned.api, bodyAt: (tick, returnArm, spec) => build(pinned.api.pose(tick, returnArm), spec)};
  const {measureBody} = bind(root, 's987-auto-grade/grade.js', {'../s955-doll/doll.js': api});
  const pelvis = pinned.api.bodyAt(0, true, null).find(part => part.name === 'pelvis').radii;
  const neutral = {...pinned.grade.REFERENCE_BODY, pelvis: [...pelvis]};
  assert.deepEqual(Object.keys(neutral).sort(), ['chest', 'pelvis', 'torso']);

  function state(u, cap = 5) {
    const bodySpec = {};
    for (const name of NAMES) {
      const [x, y, z] = neutral[SPEC[name]], factor = 1 + growth.FULL * u[name];
      bodySpec[SPEC[name]] = [x * factor, y, z * factor];
    }
    const opening = cap * Math.max(0, u.waist), angle = growth.rad(32 + opening);
    const pose = {yaw: growth.rad(0), arm: angle, leftArm: angle};
    return {u, opening, pose, bodySpec, parts: build(pose, bodySpec)};
  }
  return {build, api, measureBody, neutral, state};
}

// Same outer-union section as the pinned measureBody, at any height.
function sections(parts, y) {
  return parts.filter(part => TRUNK.includes(part.name)).flatMap(part => {
    const level = (y - part.c[1]) / part.radii[1];
    if (Math.abs(level) >= 1) return [];
    const s = Math.sqrt(1 - level * level);
    return [{name: part.name, x: part.radii[0] * s, z: part.radii[2] * s}];
  });
}
function girth(parts, y) {
  const cuts = sections(parts, y);
  if (!cuts.length) return 0;
  const points = Array.from({length: SEGMENTS}, (_, i) => {
    const angle = 2 * Math.PI * i / SEGMENTS, c = Math.cos(angle), s = Math.sin(angle);
    const r = Math.max(...cuts.map(e => 1 / Math.hypot(c / e.x, s / e.z)));
    return [r * c, r * s];
  });
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + Math.hypot(p[0] - q[0], p[1] - q[1]);
  }, 0);
}
// Closed-form perimeter through the arithmetic-geometric mean. Null when more
// than one ellipse is on the outline.
function ellipseGirth(parts, y) {
  const cuts = sections(parts, y);
  const outer = cuts.find(e => cuts.every(o => o.x <= e.x && o.z <= e.z));
  if (!outer) return null;
  let a = Math.max(outer.x, outer.z), b = Math.min(outer.x, outer.z);
  const first = a;
  let sum = (a * a - b * b) / 2, power = 1;
  for (let i = 0; i < 40 && a - b > 1e-16 * first; i++) {
    const c = (a - b) / 2, next = (a + b) / 2;
    b = Math.sqrt(a * b); a = next; sum += power * c * c; power *= 2;
  }
  return 2 * Math.PI * (first * first - sum) / a;
}

function xInterval(part, y, z) {
  let a = 0, b = 0, c = -1;
  for (let i = 0; i < 3; i++) {
    const axis = part.a[i], r = part.radii[i], u = axis[0] / r;
    const v = (axis[1] * (y - part.c[1]) + axis[2] * (z - part.c[2])) / r;
    a += u * u; b += u * v; c += v * v;
  }
  const d = b * b - a * c;
  if (d < 0) return null;
  const center = part.c[0] - b / a, width = Math.sqrt(d) / a;
  return [center - width, center + width];
}
// Smallest medial horizontal gap at shared Y/Z sections, both sides.
function limbGap(parts, limbs, others, limitTop, steps = 64) {
  let best = null;
  for (const sign of [-1, 1]) for (const limb of limbs) {
    const arm = parts.find(part => part.name === `${sign} ${limb}`);
    const top = Math.min(arm.hi[1], limitTop?.(sign) ?? Infinity), bottom = arm.lo[1];
    assert.ok(top > bottom);
    for (let j = 0; j <= steps; j++) for (let k = 0; k <= steps; k++) {
      const y = bottom + (top - bottom) * j / steps, z = arm.lo[2] + (arm.hi[2] - arm.lo[2]) * k / steps;
      const a = xInterval(arm, y, z);
      if (!a) continue;
      for (const name of others(sign)) {
        const t = xInterval(parts.find(part => part.name === name), y, z);
        if (!t) continue;
        const gap = (sign === 1 ? a[0] : -a[1]) - (sign === 1 ? t[1] : -t[0]);
        if (!best || gap < best.gap) best = {gap, side: sign, limb, body: name, y, z};
      }
    }
  }
  return best;
}
// First height above the arm's low point where arm and trunk overlap at Z=0.
function connectorOnset(parts) {
  const arm = parts.find(part => part.name === '1 upper arm');
  for (let i = 0; i <= 600; i++) {
    const y = .05 + i * .001, a = xInterval(arm, y, 0);
    if (!a) continue;
    if (sections(parts, y).some(cut => cut.x > a[0])) return y;
  }
  return null;
}
// Smallest radial distance from the trunk outline inward to a thigh section.
function thighMargin(parts, y) {
  const cuts = sections(parts, y);
  let margin = Infinity;
  for (const sign of [-1, 1]) {
    const thigh = parts.find(part => part.name === `${sign} thigh`);
    const level = (y - thigh.c[1]) / thigh.radii[1];
    if (Math.abs(level) >= 1) continue;
    const s = Math.sqrt(1 - level * level);
    for (let i = 0; i < 360; i++) {
      const angle = i * Math.PI / 180;
      const x = thigh.c[0] + thigh.radii[0] * s * Math.cos(angle), z = thigh.c[2] + thigh.radii[2] * s * Math.sin(angle);
      const r = Math.hypot(x, z);
      margin = Math.min(margin, Math.max(...cuts.map(e => 1 / Math.hypot(x / r / e.x, z / r / e.z))) - r);
    }
  }
  return margin;
}

module.exports = {NAMES, SOLID, SPEC, TRUNK, create, sections, girth, ellipseGirth, limbGap, connectorOnset, thighMargin};
