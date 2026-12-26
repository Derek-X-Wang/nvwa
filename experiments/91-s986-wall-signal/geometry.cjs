'use strict';

const assert = require('node:assert/strict');
const {H, createScene, add, sub, mul, norm} = require('../90-s985-wall-lift/physics.js');

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const zero = () => [0, 0, 0];
const edges = ([a, b, c, d]) => [sub(b, a), sub(c, a), sub(d, a)];
const determinant = ([a, b, c]) => dot(a, cross(b, c));
const PERMS = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]];

// The same cube-to-sphere mapping and tetrahedral ordering as S985, restricted
// to the upper half of the cube. z=0 is the entire flat elliptical backing.
function makeDome(side, spec, cells) {
  const {axes, center} = spec;
  assert.ok(Number.isInteger(cells) && cells >= 2);
  assert.ok(axes.length === 3 && axes.every(v => Number.isFinite(v) && v > 0));
  assert.ok(Number.isFinite(center));
  const rest = [], tets = [], faces = new Map();
  const id = (i, j, k) => (i*(cells+1)+j)*(cells+1)+k;
  for (let i = 0; i <= cells; i++) for (let j = 0; j <= cells; j++) for (let k = 0; k <= cells; k++) {
    const x = 2*i/cells-1, y = 2*j/cells-1, z = k/cells;
    rest.push([
      center + axes[0]*x*Math.sqrt(1-y*y/2-z*z/2+y*y*z*z/3),
      axes[1]*y*Math.sqrt(1-x*x/2-z*z/2+x*x*z*z/3),
      axes[2]*z*Math.sqrt(1-x*x/2-y*y/2+x*x*y*y/3),
    ]);
  }
  const mass = rest.map(() => 0);
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) for (let k = 0; k < cells; k++) for (const perm of PERMS) {
    const ijk = [i, j, k], ids = [id(...ijk)];
    for (const axis of perm) { ijk[axis]++; ids.push(id(...ijk)); }
    if (determinant(edges(ids.map(i => rest[i]))) < 0) [ids[2], ids[3]] = [ids[3], ids[2]];
    const e = edges(ids.map(i => rest[i])), d = determinant(e);
    assert.ok(d > 0, 'Degenerate source tet');
    const g = [cross(e[1], e[2]), cross(e[2], e[0]), cross(e[0], e[1])].map(v => mul(v, 1/d));
    const volume = d/6;
    tets.push({ids, volume, g: [mul(add(add(g[0], g[1]), g[2]), -1), ...g]});
    for (const i of ids) mass[i] += volume/4;
    const [a, b, c, f] = ids;
    for (const face of [[b,c,f], [a,f,c], [a,b,f], [a,c,b]]) {
      const key = [...face].sort((a,b) => a-b).join(',');
      if (faces.has(key)) faces.get(key).count++;
      else faces.set(key, {count: 1, face});
    }
  }
  const surface = [...faces.values()].filter(f => f.count === 1).map(f => f.face);
  const volume = tets.reduce((sum, t) => sum + t.volume, 0);
  const backing = rest.map((p, i) => p[2] === 0 ? i : -1).filter(i => i >= 0);
  const backingSet = new Set(backing);
  const anchors = side < 0 ? backing.filter(i => {
    const p = rest[i];
    return Math.hypot((p[0]-center)/axes[0]+.45,p[1]/axes[1]) <= .36;
  }) : [];
  const areaWeights = rest.map(() => 0);
  for (const face of surface) {
    if (!face.every(i => backingSet.has(i))) continue;
    const [a,b,c] = face.map(i => rest[i]);
    const area = norm(cross(sub(b,a),sub(c,a)))/2;
    for (const i of face) areaWeights[i] += area/3;
  }
  const pole = [rest.reduce((a,p,i) => p[0] < rest[a][0] ? i : a, 0), rest.reduce((a,p,i) => p[0] > rest[a][0] ? i : a, 0)];
  const selfPairs = [];
  for (let i = 0; i < surface.length; i++) for (let j = i+1; j < surface.length; j++) {
    if (!surface[i].some(id => surface[j].includes(id))) selfPairs.push([i,j]);
  }
  const fixed = new Set(anchors);
  return {side, rest, tets, surface, selfPairs, mass, inv: mass.map((m,i) => fixed.has(i) ? 0 : 1/m),
    anchors, backing, backingSet, areaWeights, springPerArea: side > 0 ? spec.springPerArea : 0,
    pole, volume, growth: 1, center: [center,0,0], surfaceCount: new Set(surface.flat()).size,
    x: rest.map(p => [...p]), v: rest.map(zero)};
}

function domeAdmission(body, spec, cells) {
  const {axes, center} = spec;
  const fixed = new Set(body.anchors), backing = body.backingSet, rim = new Set(), edgeCounts = new Map();
  let backingArea = 0, curvedArea = 0;
  for (const face of body.surface) {
    const [a,b,c] = face.map(i => body.rest[i]);
    const area = norm(cross(sub(b,a), sub(c,a)))/2;
    assert.ok(area > 0);
    if (face.every(i => backing.has(i))) backingArea += area;
    else {
      curvedArea += area;
      for (const i of face) rim.add(i);
    }
    for (let i = 0; i < 3; i++) {
      const key = [face[i], face[(i+1)%3]].sort((a,b) => a-b).join(',');
      edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
    }
  }
  const radiusSquared = p => ((p[0]-center)/axes[0])**2 + (p[1]/axes[1])**2 + (p[2]/axes[2])**2;
  const maxCurvedRadiusError = Math.max(...[...rim].map(i => Math.abs(radiusSquared(body.rest[i])-1)));
  assert.equal(backing.size, (cells+1)**2);
  assert.ok(body.rest.every((p,i) => p[2] >= 0 && (backing.has(i) === (p[2] === 0)) && (body.inv[i] === 0) === fixed.has(i)));
  assert.ok([...backing].every(i => radiusSquared(body.rest[i]) <= 1+1e-12 && body.areaWeights[i]>0));
  const fixedArea = [...fixed].reduce((sum,i) => sum+body.areaWeights[i],0);
  if (body.side < 0) assert.ok(fixed.size>=3 && fixed.size<backing.size && [...fixed].every(i=>body.rest[i][0]<center));
  else assert.ok(fixed.size===0 && Number.isFinite(body.springPerArea) && body.springPerArea>0);
  assert.ok(Math.abs(body.areaWeights.reduce((sum,a)=>sum+a,0)-backingArea)<1e-10*backingArea);
  assert.ok(backingArea > 0 && curvedArea > 0 && maxCurvedRadiusError < 1e-12);
  assert.ok([...edgeCounts.values()].every(n => n === 2), 'Open surface');
  assert.ok(body.tets.every(t => t.volume > 0));
  assert.ok(Math.abs(body.mass.reduce((sum,m) => sum+m,0)-body.volume) < 1e-10*body.volume);
  return {nodes: body.rest.length, tetrahedra: body.tets.length, faces: body.surface.length,
    fixed: fixed.size, backingNodes: backing.size, fixedArea, backingArea, springPerArea: body.springPerArea,
    curvedArea, maxCurvedRadiusError, restVolume: body.volume,
    analyticVolume: 2*Math.PI*axes[0]*axes[1]*axes[2]/3};
}

function newScene(mode, geometry) {
  if (!geometry) return createScene(mode);
  const bodies = [makeDome(-1, geometry.lower, geometry.cells), makeDome(1, geometry.upper, geometry.cells)];
  return {bodies, mode, h: H, growth: 1, tick: 0, solverMs: 0, metricsMs: 0, checkedMinJ: 1,
    lastLoads: bodies.map(b => ({contact: b.x.map(zero), wall: b.x.map(zero)}))};
}

module.exports = {newScene, domeAdmission, determinant, edges, cross, dot};
