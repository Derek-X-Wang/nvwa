'use strict';

const {add, sub, mul, norm} = require('../90-s985-wall-lift/physics.js');
const {determinant, edges, cross, dot} = require('./geometry.cjs');

const NEAR_GAP = .002; // Same near-contact band as the S985 envelope.
const yz = (a,b) => a[1]*b[2]-a[2]*b[1];
const zero = () => [0,0,0];
const meanPoint = points => mul(points.reduce(add, zero()), 1/points.length);

function volumeGeometry(body, points = body.x) {
  let volume = 0, moment = zero();
  for (const tet of body.tets) {
    const p = tet.ids.map(i => points[i]);
    const v = determinant(edges(p))/6;
    volume += v;
    moment = add(moment, mul(meanPoint(p), v));
  }
  return {volume, centroid: mul(moment, 1/volume)};
}

function bodyGeometry(body) {
  const rest = volumeGeometry(body, body.rest), current = volumeGeometry(body);
  const restBottom = Math.min(...body.rest.map(p=>p[0])), restCrown = Math.max(...body.rest.map(p=>p[0]));
  const bottom = Math.min(...body.x.map(p=>p[0])), crown = Math.max(...body.x.map(p=>p[0]));
  const depth = Math.max(...body.x.map(p=>p[2])), restDepth = Math.max(...body.rest.map(p=>p[2]));
  const height = restCrown-restBottom;
  const massLift = body.x.reduce((sum,p,i)=>sum+body.mass[i]*(p[0]-body.rest[i][0]),0)/body.volume;
  return {restVolume: rest.volume, actualVolume: current.volume, volumeRatio: current.volume/rest.volume,
    restHeight: height, restCentroid: rest.centroid, volumeCentroid: current.centroid,
    centroidRise: current.centroid[0]-rest.centroid[0], centroidRiseFraction: (current.centroid[0]-rest.centroid[0])/height,
    massLift, massLiftFraction: massLift/height, bottomRise:bottom-restBottom,
    bottomMinusCentroid:bottom-restBottom-massLift, crownRise:crown-restCrown, crownRiseFraction:(crown-restCrown)/height,
    depth, restDepth, depthGainFraction:depth/restDepth-1, heightRetained:(crown-bottom)/height};
}

function faceData(body, points) {
  return body.surface.map(ids => {
    const p = ids.map(i => points[i]);
    const n = cross(sub(p[1],p[0]),sub(p[2],p[0])), length = norm(n);
    if (!(length > 0)) throw Error('Degenerate surface face');
    return {ids, p, area: length/2, normal: mul(n,1/length), center: meanPoint(p)};
  });
}

function clipPolygon(poly, field) {
  if (!poly.length) return poly;
  const output = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i+1)%poly.length], va = field(a), vb = field(b);
    if (va >= 0) output.push(a);
    if ((va >= 0) !== (vb >= 0)) output.push(add(a,mul(sub(b,a),va/(va-vb))));
  }
  return output;
}

function heightAt(face, p) {
  const [a,b,c] = face.p, area = yz(sub(b,a),sub(c,a));
  const v = yz(sub(p,a),sub(c,a))/area, w = yz(sub(b,a),sub(p,a))/area;
  return a[0]+v*(b[0]-a[0])+w*(c[0]-a[0]);
}

function projectedArea(poly) {
  return Math.abs(poly.reduce((sum,p,i) => sum+yz(p,poly[(i+1)%poly.length]),0))/2;
}

// Intersection of the same directional surface projections used by the solver.
// On each overlapping triangle pair, the gap is affine. Clip the overlap to
// the near-contact band and integrate area, instead of counting touch events.
function surfacePatch(lower, upper) {
  const lf = faceData(lower,lower.x).filter(f => f.normal[0] > 1e-10);
  const rf = faceData(upper,upper.x);
  const fractions = new Map();
  let area = 0, projected = 0, upperProjected = 0;
  for (let j = 0; j < rf.length; j++) {
    const b = rf[j];
    if (b.normal[0] >= -1e-10) continue;
    let near = 0;
    for (const a of lf) {
      const p = a.p.map(v => [0,v[1],v[2]]);
      const q = b.p.map(v => [0,v[1],v[2]]);
      let overlap = p;
      for (let k = 0; k < 3; k++) {
        const start = q[k], direction = sub(q[(k+1)%3],start);
        overlap = clipPolygon(overlap, v => -yz(direction,sub(v,start)));
      }
      overlap = clipPolygon(overlap,p => NEAR_GAP-(heightAt(b,p)-heightAt(a,p)));
      if (overlap.length >= 3) near += projectedArea(overlap);
    }
    const whole = b.area*Math.abs(b.normal[0]);
    upperProjected += whole;
    // Cap union area at the face area in case a folded directional envelope
    // contributes multiple lower faces at the same projection.
    const fraction = Math.min(1,near/whole);
    if (fraction > 1e-8) {
      fractions.set(j,fraction);
      projected += fraction*whole;
      area += fraction*b.area;
    }
  }
  return {fractions, area, projected, upperProjected};
}

function patchShape(body, points, fractions) {
  const faces = faceData(body,points);
  let area = 0, normalSum = zero(), centerSum = zero();
  for (const [i,fraction] of fractions) {
    const f = faces[i], weight = f.area*fraction;
    area += weight;
    normalSum = add(normalSum,mul(f.normal,weight));
    centerSum = add(centerSum,mul(f.center,weight));
  }
  if (!area || !norm(normalSum)) return null;
  const n = mul(normalSum,1/norm(normalSum)), center = mul(centerSum,1/area);
  let dispersion = 0, planeVariance = 0;
  const edgeOwners = new Map();
  let bending = 0, edgeWeight = 0, sharedEdges = 0;
  for (const [i,fraction] of fractions) {
    const f = faces[i], weight = f.area*fraction;
    const angle = Math.acos(Math.max(-1,Math.min(1,dot(n,f.normal))));
    dispersion += weight*angle**2;
    // Exact triangle average of squared signed distance to the mean plane.
    const d = f.p.map(p => dot(n,sub(p,center)));
    planeVariance += weight*(d.reduce((s,v) => s+v*v,0)+d[0]*d[1]+d[1]*d[2]+d[2]*d[0])/6;
    for (let j = 0; j < 3; j++) {
      const a = f.ids[j], b = f.ids[(j+1)%3], key = [a,b].sort((a,b) => a-b).join(',');
      const previous = edgeOwners.get(key);
      if (previous === undefined) edgeOwners.set(key,i);
      else {
        const weight = norm(sub(points[a],points[b]))*Math.min(fraction,fractions.get(previous));
        const angle = Math.acos(Math.max(-1,Math.min(1,dot(f.normal,faces[previous].normal))));
        bending += weight*angle**2;
        edgeWeight += weight;
        sharedEdges++;
      }
    }
  }
  return {faces: fractions.size, sharedEdges, area, meanNormal: n,
    normalRmsRadians: Math.sqrt(dispersion/area), planeRms: Math.sqrt(Math.max(0,planeVariance/area)),
    dihedralRmsRadians: edgeWeight ? Math.sqrt(bending/edgeWeight) : null};
}

function bulge(upper, off, fractions) {
  const rest = faceData(upper,upper.rest), on = faceData(upper,upper.x), free = faceData(upper,off.x);
  const center = volumeGeometry(upper,upper.rest).centroid;
  const depth = Math.max(...upper.rest.map(p => p[2]));
  const height = Math.max(...upper.rest.map(p => p[0]))-Math.min(...upper.rest.map(p => p[0]));
  let area = 0, bothArea = 0, outward = 0, upward = 0, maxOutward = -Infinity, maxUpward = -Infinity;
  for (let i = 0; i < rest.length; i++) {
    const f = rest[i];
    // Prespecified free upper-front cap, using rest coordinates to avoid
    // choosing a region after seeing the shape. Exclude the contacting patch.
    if (fractions.has(i) || f.center[0] < center[0] || f.center[2] < depth/2) continue;
    const d = sub(on[i].center,free[i].center);
    area += f.area;
    outward += f.area*d[2];
    upward += f.area*d[0];
    maxOutward = Math.max(maxOutward,d[2]);
    maxUpward = Math.max(maxUpward,d[0]);
    if (d[0] > 1e-4*height && d[2] > 1e-4*depth) bothArea += f.area;
  }
  return area ? {restArea: area, bothAreaFraction: bothArea/area, meanOutward: outward/area,
    meanUpward: upward/area, maxOutward, maxUpward, height, depth} : null;
}

function compareSurfaces(on, off) {
  const [lower, upper] = on.bodies;
  const free = off.bodies[1];
  const patch = surfacePatch(lower,upper);
  const contact = patchShape(upper,upper.x,patch.fractions);
  const uncontacted = patchShape(upper,free.x,patch.fractions);
  const rest = patchShape(upper,upper.rest,patch.fractions);
  const cap = bulge(upper,free,patch.fractions);
  const geometry = bodyGeometry(upper), offGeometry = bodyGeometry(free);
  const projectedFraction = patch.upperProjected ? patch.projected/patch.upperProjected : 0;
  const sagReduction = contact&&rest&&rest.planeRms>0 ? 1-contact.planeRms/rest.planeRms : null;
  // At least two shared edges to measure actual curvature. Compare the same
  // material region to the matched contact-off sample; require measurable
  // reductions in both local bending and normal dispersion.
  const flatten = !!(contact && uncontacted && contact.sharedEdges >= 2 &&
    uncontacted.normalRmsRadians > 1e-4 && uncontacted.dihedralRmsRadians > 1e-4 &&
    contact.normalRmsRadians < .99*uncontacted.normalRmsRadians &&
    contact.dihedralRmsRadians < .99*uncontacted.dihedralRmsRadians);
  const outwardUpward = upper.backing ? geometry.depth-offGeometry.depth>1e-4*geometry.restDepth &&
    geometry.crownRise-offGeometry.crownRise>1e-4*geometry.restHeight :
    !!(cap && cap.meanOutward > 1e-4*cap.depth && cap.meanUpward > 1e-4*cap.height && cap.bothAreaFraction > 0);
  return {nearGap: NEAR_GAP, patchArea: patch.area, projectedArea: patch.projected,
    upperProjectedArea:patch.upperProjected, projectedFraction, sagReduction, contact, uncontacted, rest, cap,
    shape:{depthGainFraction:geometry.depthGainFraction,crownRiseFraction:geometry.crownRiseFraction,
      heightRetained:geometry.heightRetained,bottomMinusCentroid:geometry.bottomMinusCentroid},
    visualGuides:{patch:projectedFraction>=.1,sag:sagReduction!==null&&sagReduction>=.5,
      depth:geometry.depthGainFraction>=.05,crown:geometry.crownRiseFraction>=.15,height:geometry.heightRetained>=.75},
    gates: {flatten, outwardUpward}};
}

module.exports = {bodyGeometry, volumeGeometry, compareSurfaces, patchShape, surfacePatch};
