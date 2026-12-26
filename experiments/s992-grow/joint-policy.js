'use strict';
const assert = require('node:assert/strict');
const {poseProvider, targets} = require('./runtime.js');
const {FULL, GROW_TICKS, smooth, growthInput, inspect} = require('./preflight.js');

// Predeclared from the only admitted body-only run, not a cloth fit search.
const PREFLIGHT = {sha:'b2b97a0e6d7e164c42ea1b000e6bc204a96f2087',run:51977282616,
  fraction:0.5208264756388762,cap:5,percent:15.624794269166285,opening:2.604132378194381,
  lastUsefulTick:184,firstCongestionTick:185,firstOverlapTick:219,fullGap:-0.03188728506612559};
const phase = (name,start,end,quiet=false,recovery=false) => ({name,start,end,quiet,recovery});
const growEnd=300+GROW_TICKS, grownTick=growEnd+180;
const growthPhases=[phase('grow',300,growEnd),phase('grown-settle',growEnd,grownTick,true)];
const plainPhases=[phase('shrink',grownTick,grownTick+360),phase('return-settle',grownTick+360,grownTick+540,true,true)];
const motionPhases=[phase('turn',grownTick,grownTick+360,true),phase('raise',grownTick+360,grownTick+780,true),
  phase('lower',grownTick+780,grownTick+1200,true),phase('turn-return',grownTick+1200,grownTick+1560,true),
  phase('shrink',grownTick+1560,grownTick+1920),phase('return-settle',grownTick+1920,grownTick+2100,true,true)];

function inputAt(pinned,tick,motion) {
  const fraction=PREFLIGHT.fraction*smooth((tick-300)/GROW_TICKS);
  let size=fraction, yaw=0, right=null;
  if(motion) {
    yaw=30*smooth((tick-grownTick)/240)*(1-smooth((tick-grownTick-1200)/240));
    const base=32+PREFLIGHT.cap*fraction;
    if(tick>=grownTick+360&&tick<=grownTick+1200) {
      right=base+(75-base)*smooth((tick-grownTick-360)/240)*(1-smooth((tick-grownTick-780)/240));
    }
    if(tick>=grownTick+1560)size=fraction*(1-smooth((tick-grownTick-1560)/360));
  } else if(tick>=grownTick)size=fraction*(1-smooth((tick-grownTick)/360));
  const input=growthInput(pinned,size,PREFLIGHT.cap,yaw,right);
  return {...input,growthPercent:100*FULL*size,openingDegrees:PREFLIGHT.cap*size};
}

// The original paper, sewn opening coordinates and all original seam edge
// targets are immutable. Only temporary target geometry outside the seam
// is graded, using a two-edge-length C2 feather in original rest distance.
function patternGrade(pinned,doll) {
  const base=doll.rest.slice(), original=targets(doll), {distance,edgeKey}=pinned.cloth;
  const seamIds=new Set(doll.seams.flat()), seamKeys=new Set(doll.seams.map(([a,b])=>edgeKey(a,b)));
  const bodiceEnd=Math.max(...doll.neck), n=doll.mass.length;
  const seamLengths=doll.seams.map(([a,b])=>distance(base,a,b)).sort((a,b)=>a-b);
  const feather=2*seamLengths[Math.floor(seamLengths.length/2)];
  const distances=new Array(n).fill(Infinity), used=new Set();
  for(const id of seamIds)distances[id]=0;
  const neighbor=Array.from({length:n},()=>[]);
  for(const {a,b} of doll.edges)if(a<=bodiceEnd&&b<=bodiceEnd) {
    const length=distance(base,a,b);neighbor[a].push([b,length]);neighbor[b].push([a,length]);
  }
  for(let count=0;count<=bodiceEnd;count++) {
    let id=-1;
    for(let i=0;i<=bodiceEnd;i++)if(!used.has(i)&&(id===-1||distances[i]<distances[id]))id=i;
    if(id===-1||!Number.isFinite(distances[id]))break;
    used.add(id);
    for(const [other,length] of neighbor[id])distances[other]=Math.min(distances[other],distances[id]+length);
  }
  const weights=distances.map((length,i)=>i<=bodiceEnd?smooth(length/feather):0);
  assert.ok([...seamIds].every(id=>weights[id]===0));
  const topology={edges:doll.edges.map(({a,b})=>({a,b})),bends:doll.bends.map(({a,b})=>({a,b}))};
  const reference=pinned.grade.REFERENCE_MEASUREMENTS, cache=new Map();
  function at(input) {
    const key=input.growthPercent;
    if(cache.has(key))return cache.get(key);
    const measurements=pinned.grade.measureBody(input.bodySpec);
    const grade=pinned.grade.gradeFunction(reference,measurements,1.005);
    const positions=base.slice();
    for(let i=0;i<=bodiceEnd;i++) {
      const factor=1+(grade.at(base[3*i+1])-1)*weights[i];
      positions[3*i]*=factor;positions[3*i+2]*=factor;
    }
    for(const id of seamIds)assert.deepEqual(positions.slice(3*id,3*id+3),base.slice(3*id,3*id+3));
    const result={};
    for(const name of ['edges','bends'])result[name]=topology[name].map(({a,b},i)=>{
      const before=distance(base,a,b),after=distance(positions,a,b);
      return before===after?original[name][i]:original[name][i]*after/before;
    });
    for(let i=0;i<topology.edges.length;i++) {
      const {a,b}=topology.edges[i];
      if(seamKeys.has(edgeKey(a,b)))assert.equal(result.edges[i],original.edges[i]);
    }
    if(key===0)assert.deepEqual(result,original);
    const section=Object.fromEntries(Object.entries(pinned.grade.PLANES).map(([name,y])=>{
      // Sum actual bodice triangle cut segments at this Y. The cut can be
      // open at an armhole, so the reported total is section length.
      function lengthAt(coords) {
        let total=0;
        const seen=new Set();
        for(const ids of doll.faces) {
          if(ids.some(id=>id>bodiceEnd))continue;
          const pts=[];
          for(let i=0;i<3;i++) {
            const a=ids[i],b=ids[(i+1)%3],ay=coords[3*a+1]-y,by=coords[3*b+1]-y;
            if(ay===0)pts.push([coords[3*a],coords[3*a+2]]);
            if(ay*by<0) {
              const t=ay/(ay-by);
              pts.push([coords[3*a]+t*(coords[3*b]-coords[3*a]),coords[3*a+2]+t*(coords[3*b+2]-coords[3*a+2])]);
            }
          }
          if(pts.length!==2)continue;
          const key=pts.map(p=>p.map(v=>v.toFixed(10)).join(',')).sort().join('|');
          if(!seen.has(key)){seen.add(key);total+=Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]);}
        }
        return total;
      }
      const before=lengthAt(base),after=lengthAt(positions);
      return [name,{before,after,ratio:after/before}];
    }));
    const report={growthPercent:key,bodyStations:grade.stations,sectionLengths:section,feather,
      seamLengths:doll.seams.map(([a,b])=>distance(positions,a,b)).reduce((sum,v)=>sum+v,0),
      originalSeamLength:seamLengths.reduce((sum,v)=>sum+v,0),seamVertices:seamIds.size};
    const entry={targets:result,report}; cache.set(key,entry);return entry;
  }
  return {at};
}

function build(pinned,doll) {
  const plain=poseProvider(tick=>inputAt(pinned,tick,false),pinned.buildParts);
  const motion=poseProvider(tick=>inputAt(pinned,tick,true),pinned.buildParts);
  const grade=patternGrade(pinned,doll);
  const start=plain.at(300),end=plain.at(growEnd);
  assert.equal(start.growthPercent,0);
  assert.ok(Math.abs(end.growthPercent-PREFLIGHT.percent)<1e-12);
  assert.ok(Math.abs(end.openingDegrees-PREFLIGHT.opening)<1e-12);
  const seamY=Math.min(...doll.seams.flat().map(id=>doll.rest[3*id+1]));
  const clearance=inspect(end.parts,seamY,2*pinned.api.SKIN,128);
  assert.ok(clearance.useful,'selected partial refinement failed; no dynamics');
  for(const [provider,phases] of [[plain,plainPhases],[motion,motionPhases]]) {
    assert.deepEqual(provider.at(phases.at(-1).end).parts,start.parts);
    assert.deepEqual(grade.at(provider.at(phases.at(-1).end)).targets,targets(doll));
  }
  return {plain,motion,grade,clearance,growthPhases,plainPhases,motionPhases};
}
module.exports={PREFLIGHT,build};
