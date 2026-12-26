'use strict';

const assert=require('node:assert/strict');
const {H,norm,sub}=require('../90-s985-wall-lift/physics.js');
const {newScene,cross}=require('../91-s986-wall-signal/geometry.cjs');
const {GEOMETRY,PROFILE,prepareGrowthField}=require('../94-s992-graded-growth/candidate.cjs');

const COARSE=6;
// The one growth adjustment of step 2, fixed before any run of this task.
const BALANCE=Object.freeze({shift:.20,depthStart:.125,depthEnd:.50});
const smoothstep=t=>{const u=Math.max(0,Math.min(1,t));return u*u*(3-2*u);};
const geometryFor=cells=>({...GEOMETRY,cells});

// The pinned six-cell lower attachment is the backing lattice i=1..2, j=2..4.
// On a nested mesh fix every backing node in that same lattice rectangle, so
// that the immobile wall region is the same and its corners are the same
// material points.
function nestedAnchors(cells) {
  assert.equal(cells%COARSE,0,'Mesh is not nested');
  const f=cells/COARSE, n=cells+1, ids=[];
  for(let i=f;i<=2*f;i++)for(let j=2*f;j<=4*f;j++)ids.push((i*n+j)*n);
  return ids;
}
function clampedRegion(body) {
  const fixed=new Set(body.anchors);
  let area=0,moment=0,tributary=0;
  for(const ids of body.surface)if(ids.every(i=>fixed.has(i))){
    const [a,b,c]=ids.map(i=>body.rest[i]), s=norm(cross(sub(b,a),sub(c,a)))/2;
    area+=s;moment+=s*(a[0]+b[0]+c[0])/3;
  }
  for(const i of body.anchors)tributary+=body.areaWeights[i];
  return {nodes:body.anchors.length,clampedArea:area,clampedCenterX:moment/area,tributaryArea:tributary};
}

function applyBalance(scene) {
  // Extra vertical-to-front redirection on top of the pinned graded field.
  // The crown factor is exactly the pinned one (zero for any tet with a
  // vertex at normalized height >= .65); the depth taper is zero in the
  // attachment layer. Exponents still sum to one, so target volume is equal.
  const lower=scene.bodies[0],{axes,center}=GEOMETRY.lower,anchors=new Set(lower.anchors);
  let changed=0,weighted=0,maxWeight=0,maxDetError=0,min=[9,9,9],max=[-9,-9,-9];
  for(const tet of lower.tets){
    const rest=tet.ids.map(i=>lower.rest[i]), x=rest.map(p=>(p[0]-center)/axes[0]);
    const z=rest.reduce((s,p)=>s+p[2]/axes[2],0)/4;
    const crown=x.reduce((w,v)=>w*smoothstep((PROFILE.crownEnd-v)/(PROFILE.crownEnd-PROFILE.crownStart)),1);
    const weight=crown*smoothstep((z-BALANCE.depthStart)/(BALANCE.depthEnd-BALANCE.depthStart));
    const shift=BALANCE.shift*weight, [a,b,c]=tet.growthExponents;
    tet.growthExponents=Object.freeze([a-shift,b,c+shift]);
    if(x.some(v=>v>=PROFILE.crownEnd)||tet.ids.some(i=>anchors.has(i))) {
      assert.equal(shift,0,'Protected growth changed');
      assert.deepEqual([...tet.growthExponents],[.44,.28,.28]);
    }
    if(weight>0)changed++;
    maxWeight=Math.max(maxWeight,weight);weighted+=weight*tet.volume;
    maxDetError=Math.max(maxDetError,Math.abs(tet.growthExponents.reduce((p,e)=>p*3**e,1)/3-1));
    tet.growthExponents.forEach((e,k)=>{min[k]=Math.min(min[k],e);max[k]=Math.max(max[k],e);});
  }
  assert.ok(maxDetError<1e-12);
  return {...BALANCE,changed,maxWeight,meanWeight:weighted/lower.volume,maxDetError,minExponents:min,maxExponents:max};
}

function buildScene(config,mode) {
  const scene=newScene(mode,geometryFor(config.cells)),[lower,upper]=scene.bodies;
  const anchors=nestedAnchors(config.cells);
  if(config.cells===COARSE)assert.deepEqual(anchors,lower.anchors,'Coarse attachment differs from pinned');
  const fixed=new Set(anchors);
  assert.ok(anchors.every(i=>lower.backingSet.has(i)));
  lower.anchors=anchors;
  lower.inv=lower.mass.map((m,i)=>fixed.has(i)?0:1/m);
  upper.shear=config.shear;
  scene.h=H/config.substeps;
  let field=null;
  if(config.field!=='none'){
    const base=prepareGrowthField(scene);
    field={changed:base.changed,crownTets:base.crownTets,anchorTets:base.anchorTets,meanWeight:base.volumeWeightedWeight};
    if(config.field==='balanced')field.balance=applyBalance(scene);
    else assert.equal(config.field,'graded');
  }
  return {scene,field,attachment:clampedRegion(lower)};
}

module.exports={COARSE,BALANCE,geometryFor,buildScene};
