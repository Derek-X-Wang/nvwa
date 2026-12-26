'use strict';
// Local presentation slot only. Do not run this in the hosted numeric job.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const trial=require('./trial.js');

function bake(sourceSha,sourceFingerprint){
  const cuts=trial.NAMES.map(name=>({name,frames:[],stages:[]}));
  let summary;
  for(const event of trial.replay()){
    if(event.kind==='sample'){
      const {name,doll,frames}=event.state;
      const cut=cuts.find(c=>c.name===name);
      if(!cut.topology){
        const {faces,seams,neck,hem,cuffs}=doll;
        cut.topology={faces,seams,neck,hem,cuffs};
        cut.grade=trial.gradeMeasurements(doll);
      }
      cut.frames.push({positions:Array.from(doll.positions),metric:trial.mark(frames.at(-1))});
    }else if(event.kind==='phase')cuts.find(c=>c.name===event.state.name).stages.push(event.stage);
    else summary=event.summary;
  }
  assert.ok(summary);
  return {version:1,sourceSha,sourceFingerprint,body:trial.BODY,returnArm:trial.RETURN_ARM,dt:trial.DT,sampleTicks:trial.SAMPLE,phases:trial.PHASES,cuts,summary};
}
// Verify actual JSON round-trip, including the interpolation used by the player.
function compare(source,decoded){
  assert.equal(source.cuts.length,decoded.cuts.length);
  let sampleMax=0,interpolatedMax=0,coordinates=0;
  for(let c=0;c<source.cuts.length;c++){
    const a=source.cuts[c],b=decoded.cuts[c];
    assert.equal(a.frames.length,b.frames.length);
    for(let i=0;i<a.frames.length;i++){
      const x=a.frames[i],y=b.frames[i];
      assert.equal(x.positions.length,y.positions.length);
      assert.equal(JSON.stringify(x.metric),JSON.stringify(y.metric));
      for(let k=0;k<x.positions.length;k++){
        assert.ok(Number.isFinite(x.positions[k])&&Number.isFinite(y.positions[k]));
        sampleMax=Math.max(sampleMax,Math.abs(x.positions[k]-y.positions[k]));
        coordinates++;
        if(i+1<a.frames.length){
          const next=a.frames[i+1].positions[k],restored=b.frames[i+1].positions[k];
          for(const t of [.25,.5,.75]){
            const original=x.positions[k]+(next-x.positions[k])*t;
            const decoded=y.positions[k]+(restored-y.positions[k])*t;
            interpolatedMax=Math.max(interpolatedMax,Math.abs(original-decoded));
          }
        }
      }
    }
    for(const key of ['name','topology','grade','stages'])assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]));
  }
  for(const key of ['version','sourceSha','sourceFingerprint','body','returnArm','dt','sampleTicks','phases','summary'])assert.equal(JSON.stringify(source[key]),JSON.stringify(decoded[key]));
  assert.equal(sampleMax,0);
  assert.equal(interpolatedMax,0);
  return {sampleMax,interpolatedMax,coordinates};
}
const [output,sourceSha,sourceFingerprint]=process.argv.slice(2);
assert.ok(output&&/^[a-f0-9]{40}$/.test(sourceSha)&&/^[a-f0-9]{64}$/.test(sourceFingerprint));
const start=performance.now(),source=bake(sourceSha,sourceFingerprint);
const serialized=JSON.stringify(source),metrics=compare(source,JSON.parse(serialized));
fs.writeFileSync(output,serialized,{flag:'wx',mode:0o600});
console.log('LOCAL_BAKE '+JSON.stringify({bakeMs:Math.round(performance.now()-start),dataBytes:Buffer.byteLength(serialized),
  grade:source.cuts.map(c=>({name:c.name,...c.grade})),summary:source.summary,...metrics}));
