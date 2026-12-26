'use strict';
// Execute the exact source embedded in the one-open page. No browser or rendering.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, 'round.html'), 'utf8');
const script = html.match(/<script id="physics">([\s\S]*?)<\/script>/)[1];
const controls = `
const close=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e, a+' != '+b);
const s=createScene();
for(const b of s.bodies){
  assert.equal(b.x.length,125);assert.equal(b.surfaceCount,98);assert.equal(b.tets.length,384);assert.equal(b.surface.length,192);
  assert.equal(new Set(b.surface.map(f=>[...f].sort((a,b)=>a-b).join(','))).size,b.surface.length);
  close(b.mass.reduce((sum,m)=>sum+m,0),b.volume);
  assert.ok(b.tets.every(t=>t.volume>0));
  for(const i of new Set(b.surface.flat()))close(norm(b.rest[i]),1);
}
const initial=measure(s);
close(initial.minimum,0.4);assert.equal(initial.crossBody,0);assert.equal(initial.self,0);
for(const b of initial.bodies){close(b.volumeError,0);close(b.minJ,1);close(b.residual,0);}
// Internal inversion goes through the actual tet reporter, independently of surface crossing.
const invert=makeBody(-1), [u,v]=invert.tets[0].ids;
[invert.x[u],invert.x[v]]=[invert.x[v],invert.x[u]];
const inversion=tetReport(invert);assert.ok(inversion.inverted>0&&inversion.minJ<0);
// Analytic uniform enlargement confirms the error is relative to fixed target volume.
const enlarged=makeBody(-1);enlarged.x=enlarged.rest.map(p=>mul(p,1.1));
close(tetReport(enlarged).volumeError,1.1**3-1);
// Strict noncoplanar crossing and coplanar/endpoint controls.
const a=[[0,0,0],[0,2,0],[0,0,2]],b=[[-1,.5,.5],[1,.5,.5],[1,.5,1.5]];
assert.ok(strictCross(b[0],b[1],a));assert.equal(strictCross([0,.5,.5],[1,.5,.5],a),false);
assert.equal(strictCross([0,.5,.5],[0,.5,1.5],a),false);
const crossControl=crossingReport([{surface:[[0,1,2]],x:a},{surface:[[0,1,2]],x:b}]);assert.equal(crossControl.crossBody,1);
const self=crossingReport([{surface:[[0,1,2],[3,4,5]],x:[...a,...b]},{surface:[],x:[]}]);assert.equal(self.self,1);
const shared=crossingReport([{surface:[[0,1,2],[0,3,4]],x:[...a,...b]},{surface:[],x:[]}]);assert.equal(shared.selfCandidates,0);
// Actual body overlap gives a negative projected gap; event projection corrects it.
const overlap=createScene();overlap.bodies[0].x=overlap.bodies[0].x.map(p=>add(p,[.22,0,0]));overlap.bodies[1].x=overlap.bodies[1].x.map(p=>add(p,[-.22,0,0]));
const before=measure(overlap);close(before.minimum,-.04);assert.ok(before.crossBody>0);
envelopes(...overlap.bodies,true);const after=measure(overlap);assert.ok(after.minimum>=GUARD-1e-9);assert.equal(after.crossBody,0);
console.log('CONTROLS',JSON.stringify({initialGap:initial.minimum,negativeGap:before.minimum,overlapCrossings:before.crossBody,correctedGap:after.minimum,correctedCrossings:after.crossBody,invertedTets:inversion.inverted,strictCross:crossControl.crossBody,selfCross:self.self,coplanarAndEndpointExcluded:true,sharedVertexExcluded:true,analyticVolumeError:tetReport(enlarged).volumeError}));
`;
const sweep = `
function summary(phase,begin,end,rows){
  const reports=rows.slice(begin,end+1), all=reports.flatMap(r=>r.bodies);
  const last=reports.at(-1);
  return {phase,begin,end,states:reports.length,minGap:Math.min(...reports.map(r=>r.minimum)),maxCrossBody:Math.max(...reports.map(r=>r.crossBody)),maxSelf:Math.max(...reports.map(r=>r.self)),maxInverted:Math.max(...all.map(b=>b.inverted)),minJ:Math.min(...all.map(b=>b.minJ)),maxAbsVolumeError:Math.max(...all.map(b=>Math.abs(b.volumeError))),endState:last};
}
const scene=createScene(),rows=[measure(scene)];
// 115 inward steps, 65 hold, 115 outward, 65 recover. Every output state checked.
for(let i=1;i<=360;i++)rows.push(step(scene,i<=180?END:START));
assert.equal(scene.tick,360);assert.equal(rows.length,361);close(scene.separation,START);
for(const r of rows){
  assert.equal(r.crossCandidates,36864);assert.equal(r.selfCandidates,34416);
  assert.equal(r.crossBody,0);assert.equal(r.self,0);assert.ok(r.minimum>=-1e-9);
  for(const b of r.bodies){assert.equal(b.inverted,0);assert.ok(b.minJ>MIN_J);assert.ok(Math.abs(b.volumeError)<.05);}
}
const held=rows[180],released=rows[360];
assert.ok(held.minimum<.002&&held.contacts>0);
assert.ok(held.nearSpan[1]>.3&&held.nearSpan[2]>.3&&held.nearSpan[0]<.04);
for(const body of held.bodies){assert.ok(body.extent[0]<-.08);assert.ok(body.extent[1]>.02&&body.extent[2]>.02);}
assert.ok(released.minimum>.35);
for(const body of released.bodies){assert.ok(body.residual<.005);assert.ok(body.extent.every(x=>Math.abs(x)<.005));}
for(const [phase,begin,end] of [['initial',0,0],['inward',1,115],['hold',116,180],['outward',181,295],['recovery',296,360]])console.log('PHASE',JSON.stringify(summary(phase,begin,end,rows)));
console.log('SWEEP',JSON.stringify({steps:scene.tick,states:rows.length,stepSeconds:H,sweeps:SWEEPS,checkedMinJ:scene.checkedMinJ,crossPairsPerState:rows[0].crossCandidates,selfPairsPerState:rows[0].selfCandidates,totalPairChecks:rows.length*(rows[0].crossCandidates+rows[0].selfCandidates),solverMs:scene.solverMs,metricsMs:scene.metricsMs,solverMsPerStep:scene.solverMs/scene.tick,metricsMsPerStep:scene.metricsMs/scene.tick}));
`;
vm.runInNewContext(script+'\n'+controls+'\n'+sweep,{assert,console,performance});
