import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS, TriangleBody, projectDistance, simulate } from './solver.mjs';

// Public-safe, generated proxy. This is deliberately not the archived garment.
function rings(radii, heights, sectors, closed) {
  const points = [];
  for (let i = 0; i < heights.length; i++) {
    for (let j = 0; j < sectors; j++) {
      const angle = 2 * Math.PI * j / sectors;
      points.push(radii[i] * Math.cos(angle), heights[i], radii[i] * Math.sin(angle));
    }
  }
  const faces = [];
  for (let i = 0; i < heights.length - 1; i++) {
    for (let j = 0; j < sectors; j++) {
      const k = (j + 1) % sectors;
      const a = i * sectors + j, b = i * sectors + k;
      const c = a + sectors, d = b + sectors;
      faces.push([a,c,d], [a,d,b]);
    }
  }
  if (closed) {
    const low = points.length / 3, high = low + 1;
    points.push(0, heights[0], 0, 0, heights.at(-1), 0);
    const top = (heights.length - 1) * sectors;
    for (let j = 0; j < sectors; j++) {
      const k = (j + 1) % sectors;
      faces.push([low,j,k], [high,top+k,top+j]);
    }
  }
  return { points: new Float64Array(points), faces };
}

function proxy() {
  const n = 12;
  const rest = rings([.21,.21,.21,.21], [.1,.25,.4,.55], n, false);
  const initial = rings([.20,.20,.20,.20], [.1,.25,.4,.55], n, false);
  const full = rings([.19,.20,.19], [0,.3,.6], n, true);
  const lean = rings([.16,.16,.16], [0,.3,.6], n, true);
  const belly = rings([.16,.22,.16], [0,.3,.6], n, true);
  const edges = new Map();
  for (const [a,b,c] of rest.faces) {
    for (const [i,j] of [[a,b],[b,c],[c,a]]) {
      const d = Math.hypot(...[0,1,2].map(k => rest.points[3*i+k]-rest.points[3*j+k]));
      edges.set([i,j].sort((x,y)=>x-y).join(':'), {a:i,b:j,length:d});
    }
  }
  const pins = new Set([36,37,38,42,43,44]);
  const targets = initial.points.slice();
  const fullTargets = targets.slice(), bellyTargets = targets.slice();
  for (const i of pins) {
    for (const k of [0,2]) fullTargets[3*i+k] *= 1.05;
  }
  const keys = [
    [0,lean,targets], [300,lean,targets], [750,full,fullTargets],
    [1050,full,fullTargets], [1500,belly,bellyTargets], [1800,belly,bellyTargets],
  ].map(([tick,body,targets]) => ({tick,body:body.points,targets}));
  return {rest:rest.points, initial:initial.points, triangles:rest.faces, edges:[...edges.values()],
    pins, bodyTriangles:lean.faces, keys, samples:[0,300,525,750,1050,1275,1500,1800],
    holdSamples:[270,280,290,300,1020,1030,1040,1050,1770,1780,1790,1800]};
}

test('XPBD compliance, pinned endpoint and accumulated multiplier', () => {
  const p = new Float64Array([0,0,0,2,0,0]);
  const inv = [0,1];
  const c = {a:0,b:3,wa:0,wb:1,length:1,alpha:1,lambda:0};
  projectDistance(p,inv,c);
  assert.equal(p[0],0);
  assert.equal(p[3],1.5);
  assert.equal(c.lambda,-.5);
  projectDistance(p,inv,c);
  assert.equal(p[3],1.5);
  const rigid = new Float64Array([0,0,0,2,0,0]);
  projectDistance(rigid,inv,{...c,alpha:.25,lambda:0});
  assert.ok(rigid[3] < p[3]);
});

test('indexed triangle contact matches polygon, body frame moves continuously', () => {
  const n = 12;
  const a = rings([.2,.2], [0,1], n, true);
  const b = rings([.3,.3], [0,1], n, true);
  const body = new TriangleBody(a.points,a.faces);
  const angle = Math.PI/n, dx = Math.cos(angle), dz = Math.sin(angle);
  const expected = .2 * Math.cos(angle);
  assert.ok(Math.abs(body.radius(.5,dx,dz)-expected) < 1e-10);
  const p = new Float64Array([dx*.1,.5,dz*.1]);
  assert.ok(body.gap(p,0)<0);
  body.project(p,0);
  assert.ok(Math.abs(body.gap(p,0)-SETTINGS.bodyGap)<1e-10);
  body.setFrame(a.points,b.points,.5);
  assert.ok(Math.abs(body.radius(.5,dx,dz)-.25*Math.cos(angle))<1e-10);
});

test('six second paired proxy: same rest and start, moving pins, free hem and finite frames', () => {
  const scene = proxy();
  const initial = scene.initial.slice(), rest = scene.rest.slice();
  const base = simulate(scene,1), stiff = simulate(scene,4);
  assert.deepEqual(scene.initial,initial);
  assert.deepEqual(scene.rest,rest);
  assert.deepEqual(base.frames.get(0),initial);
  assert.deepEqual(stiff.frames.get(0),initial);
  for (const arm of [base,stiff]) {
    assert.deepEqual([...arm.frames.keys()],scene.samples);
    assert.deepEqual([...arm.settle.keys()],scene.holdSamples);
    for (const [tick,key] of [[300,scene.keys[1]], [750,scene.keys[2]], [1500,scene.keys[4]]]) {
      const points = arm.frames.get(tick);
      for (const i of scene.pins) {
        for (let k=0;k<3;k++) assert.ok(Math.abs(points[3*i+k]-key.targets[3*i+k]) < 1e-12);
      }
      assert.ok(Array.from(points).every(Number.isFinite));
    }
    assert.notEqual(arm.frames.get(300)[1],initial[1]);
    assert.notDeepEqual(arm.frames.get(750),arm.frames.get(1500));
  }
  assert.notDeepEqual(base.frames.get(1500),stiff.frames.get(1500));
  console.log('Generated proxy only; archived garment and visual remain outside hosted CI.');
});
