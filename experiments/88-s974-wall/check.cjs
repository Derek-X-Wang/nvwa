'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
// Both the offline page and this CLI load this exact synthetic physics source.
const source=fs.readFileSync(path.join(__dirname,'physics.js'),'utf8');
const check=`
const close=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<=e, a+' != '+b);
const initial=createScene();
const free=measure(initial);
assert.ok(free.minimum>.02);
assert.equal(free.crossBody,0);assert.equal(free.self,0);
for(const b of initial.bodies){
  assert.equal(b.x.length,343);assert.equal(b.surfaceCount,218);
  assert.equal(b.tets.length,1296);assert.equal(b.surface.length,432);
  assert.ok(b.anchors.length>=4);
  assert.ok(b.anchors.every(i=>b.inv[i]===0&&b.rest[i][2]===0));
  assert.equal(b.inv.filter(i=>i===0).length,b.anchors.length);
  assert.ok(b.tets.every(t=>t.volume>0));
  close(b.mass.reduce((s,m)=>s+m,0),b.volume);
}
assert.notEqual(initial.bodies[0].volume,initial.bodies[1].volume);
for(const b of free.bodies){close(b.volumeError,0);close(b.minJ,1);close(b.residual,0);}
const invert=makeBody(-1),[u,v]=invert.tets[0].ids;
[invert.x[u],invert.x[v]]=[invert.x[v],invert.x[u]];
assert.ok(tetReport(invert).inverted>0);
const enlarge=makeBody(-1);enlarge.growth=1.1**3;enlarge.x=enlarge.rest.map(p=>mul(p,1.1));
close(tetReport(enlarge).volumeError,0);
const a=[[0,0,0],[0,2,0],[0,0,2]],b=[[-1,.5,.5],[1,.5,.5],[1,.5,1.5]];
assert.ok(strictCross(b[0],b[1],a));
assert.equal(strictCross([0,.5,.5],[1,.5,.5],a),false);
assert.equal(strictCross([0,.5,.5],[0,.5,1.5],a),false);
const crossControl=crossingReport([{surface:[[0,1,2]],x:a},{surface:[[0,1,2]],x:b}]);
assert.equal(crossControl.crossBody,1);
const self=crossingReport([{surface:[[0,1,2],[3,4,5]],x:[...a,...b]}]);
assert.equal(self.self,1);
const shared=crossingReport([{surface:[[0,1,2],[0,3,4]],x:[...a,...b]}]);
assert.equal(shared.selfCandidates,0);
const overlap=createScene();
overlap.bodies[1].x=overlap.bodies[1].x.map(p=>add(p,[-.12,0,0]));
const before=measure(overlap);assert.ok(before.minimum<0&&before.crossBody>0);
console.log('CONTROLS',JSON.stringify({initialGap:free.minimum,overlapGap:before.minimum,overlapCross:before.crossBody,inversion:tetReport(invert).inverted,analyticGrowthError:tetReport(enlarge).volumeError,strictCross:crossControl.crossBody,selfCross:self.self}));
const ramp=Math.ceil((END-1)/RATE/H),hold=90,recovery=150;
function run(mode){
  const scene=createScene(mode);
  const rows=[measure(scene)];
  for(let i=1;i<=2*ramp+hold+recovery;i++)rows.push(step(scene,i<=ramp+hold?END:START));
  const all=rows.flatMap(r=>r.bodies),upper=rows.map(r=>r.bodies[1]).filter(Boolean);
  for(const r of rows){
    assert.equal(r.crossCandidates,mode==='single'?0:186624);
    assert.equal(r.selfCandidates,mode==='single'?90528:181056);
    assert.equal(r.crossBody,0);assert.equal(r.self,0);
    assert.ok(r.minimum===null||r.minimum>=-1e-9);
    for(const b of r.bodies){
      assert.equal(b.inverted,0);assert.ok(b.minJ>MIN_J);
      assert.equal(b.anchorError,0);assert.ok(b.wallGap>=0);assert.ok(Math.abs(b.volumeError)<.05);
    }
  }
  close(scene.growth,1);assert.ok(scene.checkedMinJ>MIN_J);
  const held=rows[ramp+hold],final=rows.at(-1);
  for(const b of final.bodies)assert.ok(b.residual<.005);
  if(mode==='pair'){
    assert.ok(held.minimum<.002&&held.contacts>0);
    assert.ok(-held.bodies[1].extent[0]>.04);
    assert.ok(held.bodies[1].extent[1]>.005&&held.bodies[1].extent[2]>.005);
    assert.ok(held.bodies[1].lift>0&&held.bodies[1].contactLift>0);
    assert.ok(final.minimum>.02);
    close(held.bodies[1].poleCompression,(held.bodies[1].contactLift-held.bodies[1].topLift)/1.3);
  }else if(mode==='single'){
    assert.ok(held.bodies[0].extent[0]>.1);
  }else{
    for(const b of all){close(b.residual,0,1e-8);close(b.growth,1);}
  }
  const summary={mode,steps:scene.tick,states:rows.length,ramp,hold,recovery,
    minGap:mode==='single'?null:Math.min(...rows.map(r=>r.minimum)),
    maxCross:Math.max(...rows.map(r=>r.crossBody)),maxSelf:Math.max(...rows.map(r=>r.self)),
    maxInverted:Math.max(...all.map(b=>b.inverted)),maxAnchorError:Math.max(...all.map(b=>b.anchorError)),
    minOutputJ:Math.min(...all.map(b=>b.minJ)),minPredictionSweepJ:scene.checkedMinJ,
    maxAbsVolumeError:Math.max(...all.map(b=>Math.abs(b.volumeError))),
    maxFullCompression:upper.length?Math.max(...upper.map(b=>-b.extent[0])):null,
    maxPoleCompression:upper.length?Math.max(...upper.map(b=>b.poleCompression)):null,
    pairs:rows.reduce((s,r)=>s+r.crossCandidates+r.selfCandidates,0),
    solverMsPerStep:scene.solverMs/scene.tick,checkMsPerStep:scene.metricsMs/scene.tick,
    initial:rows[0],rampEnd:rows[ramp],held,released:rows[2*ramp+hold],final};
  console.log('TRAJECTORY',JSON.stringify(summary));
  return held;
}
const pair=run('pair'),single=run('single'),stationary=run('no-growth');
assert.ok(single.bodies[0].extent[0]>pair.bodies[0].extent[0]);
assert.ok(stationary.minimum>.02);
console.log('COMPARISON',JSON.stringify({lowerOnlyGrowth:single.bodies[0].extent,contactGrowth:pair.bodies[0].extent,lowerOnlyUpperPole:single.bodies[0].topLift,contactLowerUpperPole:pair.bodies[0].topLift,upperFullCompression:-pair.bodies[1].extent[0],upperPoleCompression:pair.bodies[1].poleCompression,upperCentroidLift:pair.bodies[1].lift,upperContactPoleLift:pair.bodies[1].contactLift,upperTopPoleLift:pair.bodies[1].topLift,upperNoGrowthResidual:stationary.bodies[1].residual}));
`;
new Function('assert','performance',source+'\n'+check)(assert,performance);
