'use strict';

const {bodyGeometry,compareSurfaces,patchShape}=require('../91-s986-wall-signal/metrics.cjs');
const {cross}=require('../91-s986-wall-signal/geometry.cjs');
const {norm,sub}=require('../90-s985-wall-lift/physics.js');
const {CONTROL}=require('./candidate.cjs');

function lowerBalance(body) {
  const g=bodyGeometry(body);
  const front=g.depth-g.restDepth, up=g.crownRise;
  const normalizedFront=front/g.restDepth, normalizedUp=up/g.restHeight;
  const heightGain=(g.heightRetained-1)*g.restHeight;
  const normalizedRatio=normalizedFront/normalizedUp, absoluteRatio=front/up;
  return {front,up,restDepth:g.restDepth,restHeight:g.restHeight,
    normalizedFront,normalizedUp,normalizedRatio,absoluteRatio,
    heightGain,normalizedHeightGain:heightGain/g.restHeight,
    // Both gains must be positive. Crown movement is the upward measure;
    // whole-height growth is separately reported because the foot can move.
    comparable:front>0&&up>0&&normalizedRatio>=2/3&&normalizedRatio<=1.75&&
      absoluteRatio>=.5&&absoluteRatio<=2};
}

function fixedUnderside(upper,free) {
  // Preselect the same material faces at rest, independently of contact.
  // Their rest outward normal points down by at least 30 degrees from
  // horizontal. Plane and angle dispersion are invariant to translation.
  const faces=new Map();
  upper.surface.forEach((ids,i)=>{
    const [a,b,c]=ids.map(id=>upper.rest[id]);
    const n=cross(sub(b,a),sub(c,a));
    if (n[0]/norm(n)<=-.5) faces.set(i,1);
  });
  const contact=patchShape(upper,upper.x,faces);
  const off=patchShape(upper,free.x,faces);
  return {contact,off,sagReduction:1-contact.planeRms/off.planeRms,
    normalReduction:1-contact.normalRmsRadians/off.normalRmsRadians,
    dihedralReduction:1-contact.dihedralRmsRadians/off.dihedralRmsRadians};
}

function balanceSurfaces(on,off) {
  const surfaces=compareSurfaces(on,off);
  const lower=lowerBalance(on.bodies[0]);
  const underside=fixedUnderside(on.bodies[1],off.bodies[1]);
  return {...surfaces,lower,underside,control:CONTROL,
    gates:{...surfaces.gates,frontUp:lower.comparable,
      largerPatch:surfaces.projectedFraction>=.06,
      greaterSagReduction:surfaces.sagReduction>=.60,
      fixedUndersideFlattening:underside.sagReduction>0&&underside.normalReduction>0}};
}
module.exports={lowerBalance,balanceSurfaces};
