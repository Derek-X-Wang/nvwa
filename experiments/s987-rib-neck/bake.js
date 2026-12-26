'use strict';
// Local presentation slot only. Precompute coordinates once; the browser
// receives neither the cloth solver nor the collision and fit judges.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const trial=require('./trial.js');

function bake(sourceSha,sourceFingerprint){
  const cuts=[];
  let result;
  for(const event of trial.replay()){
    if(event.kind==='sample'){
      const {name,doll}=event.state;
      let cut=cuts.find(c=>c.name===name);
      if(!cut){
        const {faces,seams,neck,hem,cuffs}=doll;
        cut={name,topology:{faces,seams,neck,hem,cuffs},dimensions:event.state.dimensions,frames:[],stages:[]};
        cuts.push(cut);
      }
      cut.frames.push({positions:Array.from(doll.positions),metric:event.mark});
    }else if(event.kind==='phase'){
      cuts.find(c=>c.name===event.state.name).stages.push(event.stage);
    }else if(event.kind==='result')result=event;
  }
  assert.ok(result);
  return {version:1,sourceSha,sourceFingerprint,body:trial.BODY,returnArm:trial.RETURN_ARM,dt:trial.DT,
    sampleTicks:trial.SAMPLE,phases:trial.PHASES,historical:trial.HISTORICAL,advisory:trial.ADVISORY,
    cuts,summary:result.summary,comparison:result.comparison,prototypeSkipped:result.prototypeSkipped};
}

// Verify binary64 coordinate and interpolation round-trip. All structured
// measurements and disposition data must survive the JSON encoding exactly.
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
            const decodedValue=y.positions[k]+(restored-y.positions[k])*t;
            interpolatedMax=Math.max(interpolatedMax,Math.abs(original-decodedValue));
          }
        }
      }
    }
    for(const key of ['name','topology','dimensions','stages'])assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]));
  }
  for(const key of ['version','sourceSha','sourceFingerprint','body','returnArm','dt','sampleTicks','phases',
    'historical','advisory','summary','comparison','prototypeSkipped'])assert.equal(JSON.stringify(source[key]),JSON.stringify(decoded[key]));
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
  summary:source.summary,comparison:source.comparison,prototypeSkipped:source.prototypeSkipped,...metrics}));
