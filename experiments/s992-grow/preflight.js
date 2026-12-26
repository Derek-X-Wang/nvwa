'use strict';
const assert = require('node:assert/strict');
const {poseProvider} = require('./runtime.js');
const GROW_TICKS = 360;
const FULL = .30;
const rad = degrees => degrees * Math.PI / 180;
const smooth = t => {t = Math.min(1, Math.max(0, t)); return t*t*t*(10+t*(-15+6*t));};
function specAt(reference, growth) {
  return Object.fromEntries(Object.entries(reference).map(([name, [x,y,z]]) => [name,[x*(1+growth),y,z*(1+growth)]]));
}
function growthInput(pinned, fraction, cap, yaw=0, absoluteRight=null) {
  const angle = 32 + cap*fraction;
  return {pose:{yaw:rad(yaw),arm:rad(absoluteRight??angle),leftArm:rad(angle)},
    bodySpec:specAt(pinned.grade.REFERENCE_BODY,FULL*fraction)};
}

// Intersection of an ellipsoid with a horizontal X-directed line through
// (y,z). The two roots give actual medial/lateral section boundaries.
function xInterval(part,y,z) {
  let a=0,b=0,c=-1;
  for(let i=0;i<3;i++) {
    const axis=part.a[i], r=part.radii[i];
    const u=axis[0]/r, v=(axis[1]*(y-part.c[1])+axis[2]*(z-part.c[2]))/r;
    a+=u*u; b+=u*v; c+=v*v;
  }
  const d=b*b-a*c;
  if(d < 0)return null;
  const center=part.c[0]-b/a, width=Math.sqrt(d)/a;
  return [center-width,center+width];
}
function inspect(parts,seamY,useful,steps=64) {
  const torso=parts.filter(p=>['torso','upper chest','pelvis'].includes(p.name));
  let minimum=null;
  for(const sign of [-1,1]) {
    const arm=parts.find(p=>p.name===`${sign} upper arm`);
    const shoulder=parts.find(p=>p.name===`${sign} shoulder`);
    // Below both the lower edge of the original sewn seam and the shoulder
    // connector's lowest extent. Shoulder/upper-arm connector overlap is
    // normal and deliberately outside this congestion diagnostic.
    const top=Math.min(seamY,shoulder.lo[1]);
    const bottom=arm.lo[1];
    assert.ok(top>bottom,'no exposed upper-arm section below seam');
    for(let j=0;j<=steps;j++) {
      const y=bottom+(top-bottom)*j/steps;
      for(let k=0;k<=steps;k++) {
        const z=arm.lo[2]+(arm.hi[2]-arm.lo[2])*k/steps;
        const ai=xInterval(arm,y,z);
        if(!ai)continue;
        const inner=sign===1?ai[0]:-ai[1];
        for(const part of torso) {
          const ti=xInterval(part,y,z);
          if(!ti)continue;
          const outer=sign===1?ti[1]:-ti[0], gap=inner-outer;
          if(!minimum||gap<minimum.gap)minimum={gap,side:sign,body:part.name,arm:arm.name,
            y,z,torsoX:sign*outer,innerArmX:sign*inner,top,bottom};
        }
      }
    }
  }
  assert.ok(minimum);
  return {...minimum,useful:minimum.gap>=useful,overlap:minimum.gap<0};
}
function runPreflight(pinned, emit=()=>{}) {
  const shirt=new pinned.rib.RibDoll();
  const seamY=Math.min(...shirt.seams.flat().map(id=>shirt.rest[3*id+1]));
  const useful=2*pinned.api.SKIN;
  const cases=[];
  for(const cap of [0,5]) {
    const provider=poseProvider(tick=>growthInput(pinned,smooth(tick/GROW_TICKS),cap),pinned.buildParts);
    let firstCongestion=null,firstOverlap=null,minimum=null,lastUseful=null;
    const marks=[];
    for(let tick=0;tick<=GROW_TICKS;tick++) {
      const fraction=smooth(tick/GROW_TICKS), input=provider.at(tick);
      const result=inspect(input.parts,seamY,useful);
      const record={tick,seconds:tick/120,percent:100*FULL*fraction,openingDegrees:cap*fraction,...result};
      if(!result.useful)firstCongestion??=record;
      if(result.overlap)firstOverlap??=record;
      if(!minimum||record.gap<minimum.gap)minimum=record;
      if(!firstCongestion)lastUseful=record;
      if(tick%60===0)marks.push(record);
    }
    const refine=inspect(provider.at(GROW_TICKS).parts,seamY,useful,128);
    const measured=pinned.grade.measureBody(provider.at(GROW_TICKS).bodySpec);
    cases.push({cap,firstCongestion,firstOverlap,minimum,lastUseful,marks,refine,measured});
    emit('BODY_CLEARANCE '+JSON.stringify(cases.at(-1)));
    if(!firstCongestion)break;
  }
  const chosen=cases.at(-1);
  const fullUseful=!chosen.firstCongestion&&chosen.refine.useful;
  const result={seamY,usefulGap:useful,grid:64,refinementGrid:128,fullUseful,
    selectedCap:chosen.cap,selectedFraction:fullUseful?1:(chosen.lastUseful?.percent??0)/(100*FULL),
    firstCongestion:chosen.firstCongestion,firstOverlap:chosen.firstOverlap,
    note:'Sampled same-y/z medial horizontal gap below original seam, excluding connector extent. Congestion is an anatomy indicator; not a cloth crossing or physical validation.'};
  emit('PREFLIGHT '+JSON.stringify(result));
  return result;
}
module.exports={GROW_TICKS,FULL,rad,smooth,specAt,growthInput,inspect,runPreflight};
