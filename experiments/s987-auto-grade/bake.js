'use strict';
// Private presentation slot only. Reuse the actual Stage 1 rib samples
// from the pinned owner's file. Solve the single automatic grade once.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const grade=require('./grade.js');
const trial=require('./trial.js');

function bake(sourceSha,sourceFingerprint,referenceInput){
  const referenceDoll=trial.makeDoll('reference');
  assert.deepEqual(referenceInput.body,grade.REFERENCE_BODY);
  assert.equal(referenceInput.identity.sourceSha,trial.REFERENCE.sha);
  const {cut,summary}=referenceInput;
  assert.equal(cut.name,'rib');
  assert.deepEqual(cut.topology,{faces:referenceDoll.faces,seams:referenceDoll.seams,neck:referenceDoll.neck,hem:referenceDoll.hem,cuffs:referenceDoll.cuffs});
  const referenceDimensions=grade.dimensions(referenceDoll);
  for(const [key,value] of Object.entries(cut.dimensions))assert.deepEqual(referenceDimensions[key],value);
  const reference={...cut,name:'reference',body:grade.REFERENCE_BODY,dimensions:referenceDimensions,
    stages:cut.stages.map(s=>({...s,name:'reference'}))};
  const {historicalPrefix,...rest}=summary;
  assert.equal(historicalPrefix,null);
  const referenceSummary={...rest,name:'reference',dimensions:referenceDimensions,blocker:null};
  trial.verifyReference(referenceSummary);
  const autoDoll=trial.makeDoll('auto'),comparison=grade.verifyGrade(referenceDoll,autoDoll);
  const candidate={name:'auto',body:grade.BODY,frames:[],stages:[]};
  const generator=trial.runCut('auto',autoDoll);
  let candidateSummary;
  while(true){
    const event=generator.next();
    if(event.done){candidateSummary=event.value;break;}
    const e=event.value;
    if(e.kind==='sample'){
      const {doll}=e.state;
      if(!candidate.topology){
        const {faces,seams,neck,hem,cuffs}=doll;
        candidate.topology={faces,seams,neck,hem,cuffs};
        candidate.dimensions=e.state.dimensions;
      }
      candidate.frames.push({positions:Array.from(doll.positions),metric:e.mark});
    }else if(e.kind==='phase')candidate.stages.push(e.stage);
  }
  assert.ok(candidateSummary);
  return {version:1,sourceSha,sourceFingerprint,referenceIdentity:referenceInput.identity,
    returnArm:trial.RETURN_ARM,dt:trial.DT,sampleTicks:trial.SAMPLE,phases:trial.PHASES,
    historical:trial.HISTORICAL,reference:trial.REFERENCE,advisory:trial.ADVISORY,
    cuts:[reference,candidate],summary:[referenceSummary,candidateSummary],comparison,
    measurements:grade.reportMeasurements()};
}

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
    for(const key of ['name','body','topology','dimensions','stages'])assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]));
  }
  for(const key of ['version','sourceSha','sourceFingerprint','referenceIdentity','returnArm','dt','sampleTicks','phases',
    'historical','reference','advisory','summary','comparison','measurements'])assert.equal(JSON.stringify(source[key]),JSON.stringify(decoded[key]));
  assert.equal(sampleMax,0);
  assert.equal(interpolatedMax,0);
  return {sampleMax,interpolatedMax,coordinates};
}
const [output,sourceSha,sourceFingerprint,referenceFile]=process.argv.slice(2);
assert.ok(output&&referenceFile&&/^[a-f0-9]{40}$/.test(sourceSha)&&/^[a-f0-9]{64}$/.test(sourceFingerprint));
const start=performance.now(),source=bake(sourceSha,sourceFingerprint,JSON.parse(fs.readFileSync(referenceFile,'utf8')));
const serialized=JSON.stringify(source),metrics=compare(source,JSON.parse(serialized));
fs.writeFileSync(output,serialized,{flag:'wx',mode:0o600});
console.log('LOCAL_BAKE '+JSON.stringify({bakeMs:Math.round(performance.now()-start),dataBytes:Buffer.byteLength(serialized),
  summary:source.summary,comparison:source.comparison,measurements:source.measurements,referenceReused:true,...metrics}));
