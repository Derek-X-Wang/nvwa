'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const api=require('../s955-doll/doll.js');
const audit=require('../s955-doll/audit.js');
const trial=require('../s974-fuller-motion/motion.js');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const source=file=>fs.readFileSync(path.join(__dirname,file),'utf8');

// Exact static-PASS inputs. Freeze the complete solver, body generator,
// rest-space garment constructor, material, measurement and body specs.
const expected={
  '../s939-cloth-touch/cloth.js':'9a66ba32c6d86f5bd9885061496a77151dff2118dee237f32accbfe1953a7790',
  '../s955-doll/doll.js':'6be4a5b96c77a4b45459bd36fdd30122bc552ff4a2ffcba84cc7135fa67c36eb',
  '../s955-doll/audit.js':'cd5cad63d96ff29a118dd57a6098c783d05dff8b648216a087ae0897c37c4686',
  '../s974-sleeve/trial.js':'68f4bd2daf986122b28bcda0d6299bc8b181d3285a2db4fa698b5c31d090072e',
  '../s974-fuller/static.js':'9c14aac5e78bad1f4df455f5dc6b5dffd6a89407032aadae1081b4496d55371e',
};
for(const [file,sha] of Object.entries(expected)){
  const original=source(file)
    .replace('      this.observeProjection?.(this.tick,part.name,ids[0],ids[1],ids[2],w[0],w[1],w[2],...correction);\n','')
    .replace('      this.observeTick?.(this.tick,this.contact.total,this.contact.faces,this.contact.up);\n','');
  assert.equal(hash(original),sha,file);
}
const renderer=source('../s974-sleeve/renderer.js');
assert.ok(renderer.includes('bodyAt(tick,returnArm,bodySpec)'));
assert.ok(renderer.includes('bodySpec=null,returnArm=true)'));
assert.equal(hash(renderer.replace('bodySpec=null,returnArm=true)','bodySpec=null)').replace('bodyAt(tick,returnArm,bodySpec)','bodyAt(tick,true,bodySpec)')),
  'bce0f9eada88a98eb01a243c7e5c6b5a9d7e93abe121fb8d7e9157ba8e434f05','camera or renderer changed beyond explicit return flag');
assert.equal(trial.RETURN_ARM,true);
assert.deepEqual(trial.BODY_SPECS,{original:null,fuller:{torso:[.54,.76,.29],chest:[.60,.39,.285]}});
assert.deepEqual(trial.PHASES.map(s=>s.ticks),[300,360,420,420]);
assert.equal(audit.SAMPLE,6);
assert.equal(api.DT,1/120);
const expectedGarment='34a6ef84ff9cf8add15b7e30fbd0d786c80cb52fc042186283d29e094915e59e';
for(const name of trial.NAMES){
  const doll=trial.makeDoll(name);
  const garmentHash=hash(JSON.stringify(trial.garmentState(doll)));
  assert.equal(garmentHash,expectedGarment,`${name} garment changed`);
  assert.ok(doll.mass.every(m=>m===1));
  assert.equal(doll.returnArm,trial.RETURN_ARM);
  assert.deepEqual(doll.parts,api.bodyAt(0,trial.RETURN_ARM,trial.BODY_SPECS[name]));
}

// SHA-256 of the exact historical JSON log lines (newline-delimited per body)
// and whole stage objects from hosted run 51957723258 at 18e33a2d.
const sampleHashes={
  original:'5c66d0783d333e9c040e9061bbf1fd069827c1f0999f8165748f62104fe33163',
  fuller:'8c9261a4ba964b595ce57fe068c6ed540a51b5a10612940c5c52d6c1637449bc',
};
const stageHashes={
  original:['6545c0c7ca573c1df3ddbca39a4f035f063a9ea23390b4e80eec2e550c567ae8','a6595bb2d1d845dacf4b9db8199654c77cfa28dddca681062672ca5f00a6a67b'],
  fuller:['821eec74cc720a90ded09aa28599c73905f5b72e7d8f46f974a2d19254ad897d','3d8be4830f89d946d254ee5c5d934c6dd84eb817d3653c2bb2f927bc88ba2f0a'],
};
const marks=new Set([0,300,540,660,900]);
function shared(name,f){
  if(marks.has(f.tick))return {name,...f};
  return {name,tick:f.tick,solid:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,{crossings:v.crossings,clearance:v.clearanceLowerBound}])),
    self:{transverse:f.self.transverse,coplanar:f.self.coplanar,boundary:f.self.boundary,clearance:f.self.clearanceCapped},maxRatio:f.maxRatio,
    hemY:f.hem.relative[1],neckY:f.sides.map(n=>n.rootY),neckEdgesNear:f.sides.map(n=>n.rootEdgesNear),tiltY:f.tiltY,tiltDegrees:f.tiltDegrees};
}
const round=n=>Number(n.toFixed(7));
const delta=(a,b)=>api.sub(a,b).map(round);
const norm=v=>round(Math.hypot(...v));
const group=name=>name==='neck'?'neck':name==='torso'||name==='upper chest'?'chest/torso':
  name==='1 shoulder'||name==='1 upper arm'?'right arm/shoulder':
  name==='-1 shoulder'||name==='-1 upper arm'?'left arm/shoulder':'other';
const groups=['right arm/shoulder','left arm/shoulder','chest/torso','neck','other'];
const regions=['neck','right armhole','other'];
const bucket=()=>Object.fromEntries(groups.map(g=>[g,Object.fromEntries(regions.map(r=>[r,{length:0,xyz:[0,0,0]}]))]));
const phase=tick=>tick<=300?0:tick<=660?1:2;
function observe(doll,name){
  // The first 20 seam edges form the right cutout perimeter; their order
  // and identity are frozen by the garment fingerprint.
  const ring=[...new Set(doll.seams.slice(0,20).flat())];
  assert.equal(ring.length,20);
  assert.ok(ring.every(v=>doll.rest[3*v]>0));
  const adjacent=ids=>{
    const set=new Set(ids);
    return new Set(doll.faces.filter(f=>f.some(v=>set.has(v))).flat());
  };
  const neckRegion=adjacent(doll.neck),armRegion=adjacent(ring);
  const material=Array.from(doll.mass,(_,i)=>neckRegion.has(i)?'neck':armRegion.has(i)?'right armhole':'other');
  const byPhase=[bucket(),bucket(),bucket()],bySample=new Map();
  let sampleEnd=0,interval=null,completedTick=0,projectionTick=0,yaw=0,total=0,count=0,up=0;
  let firstNonzero=null,nonzeroTicks=0,zeroTicks=0,tick6=null;
  function intervalAt(tick){
    const end=Math.ceil(tick/6)*6;
    if(end!==sampleEnd){sampleEnd=end;interval=bucket();bySample.set(end,interval);}
    return interval;
  }
  // Only scalar copies enter this callback, after the solver has applied
  // its original correction. No references to solver arrays enter it.
  doll.observeProjection=(tick,part,a,b,c,wa,wb,wc,x,y,z)=>{
    assert.equal(tick,completedTick+1,'projection outside active solver tick');
    if(tick!==projectionTick){projectionTick=tick;yaw=api.pose(tick,trial.RETURN_ARM).yaw;}
    const interval=intervalAt(tick);
    const g=group(part),xyz=api.yawPoint([x,y,z],-yaw),length=Math.hypot(x,y,z);
    total+=length;count++;up+=y;
    for(const [id,w] of [[a,wa],[b,wb],[c,wc]]){
      const region=material[id];
      for(const target of [byPhase[phase(tick)][g][region],interval[g][region]]){
        target.length+=w*length;
        for(let k=0;k<3;k++)target.xyz[k]+=w*xyz[k];
      }
    }
  };
  // The independent end-of-step witness runs exactly once even when
  // there were no projection events. Compare every tick to the solver's
  // already-computed scalar totals before clearing the observer's counters.
  doll.observeTick=(tick,solverTotal,solverCount,solverUp)=>{
    assert.equal(tick,completedTick+1,'missing or duplicate solver tick');
    assert.equal(total,solverTotal,'projection magnitude mismatch');
    assert.equal(count,solverCount,'projection event count mismatch');
    assert.equal(up,solverUp,'projection Y mismatch');
    intervalAt(tick);
    if(count===0){
      assert.equal(total,0);
      assert.equal(up,0);
      zeroTicks++;
    }else{
      assert.ok(total>0);
      nonzeroTicks++;
      firstNonzero??=tick;
    }
    if(tick===6){
      tick6={events:count,magnitude:total,up};
      if(name==='original')assert.deepEqual(tick6,{events:0,magnitude:0,up:0});
    }
    completedTick=tick;
    total=0;count=0;up=0;
  };
  function read(f){
    assert.equal(completedTick,f.tick,'missing independent solver tick');
    const center=api.scale(ring.map(v=>api.yawPoint(Array.from(doll.positions.subarray(3*v,3*v+3)),-f.pose.yaw))
      .reduce(api.add,[0,0,0]),1/ring.length).map(round);
    // Body coordinates are inverse yaw about the same origin as bodyAt.
    // Neck root relative positions subtract the fixed body root.
    const neck=f.sides.map(s=>delta(s.center,[0,.94,0]));
    return {tick:f.tick,neck,ring:center,tilt:f.tiltY};
  }
  function coverage(){
    assert.equal(completedTick,900);
    assert.equal(zeroTicks+nonzeroTicks,900);
    assert.ok(firstNonzero!==null&&nonzeroTicks>0,'no observed nonzero contact');
    assert.ok(tick6,'missing tick 6 witness');
    assert.equal(bySample.size,150);
    return {tick6,solverTicks:completedTick,zeroTicks,nonzeroTicks,firstNonzero};
  }
  return {read,byPhase,bySample,coverage};
}
const traces=Object.fromEntries(trial.NAMES.map(name=>[name,{digest:crypto.createHash('sha256'),samples:[],stages:0}]));
let previous=-6;
for(const event of trial.replay()){
  if(event.kind==='phase'){
    for(const result of event.results){
      assert.ok(result.pass);
      const t=traces[result.name];
      assert.equal(hash(JSON.stringify(result)),stageHashes[result.name][t.stages++]);
    }
    continue;
  }
  assert.equal(event.kind,'sample');
  assert.equal(event.tick,previous+6);
  previous=event.tick;
  for(const s of event.states){
    const t=traces[s.name],f=s.frames.at(-1);
    assert.equal(s.doll.tick,event.tick);
    assert.equal(f.tick,event.tick);
    assert.deepEqual(s.doll.parts,api.bodyAt(f.tick,trial.RETURN_ARM,trial.BODY_SPECS[s.name]));
    assert.deepEqual(f.pose,api.pose(f.tick,trial.RETURN_ARM));
    if(event.tick===0)t.observer=observe(s.doll,s.name);
    t.digest.update(JSON.stringify(shared(s.name,f))+'\n');
    const row=t.observer.read(f);
    if(event.tick>=660)t.samples.push(row);
  }
  // End the observation at the prescribed endpoint, without resuming the
  // generator into the hold or changing its inherited stage judgement.
  if(event.tick===900)break;
}
assert.equal(previous,900);
for(const [name,t] of Object.entries(traces)){
  assert.equal(t.stages,2);
  assert.equal(t.samples.length,41);
  assert.equal(t.digest.digest('hex'),sampleHashes[name],name+' historical shared fields');
  console.log('SHARED_FIELDS_EQUAL '+name+' 151/151 samples, 2/2 stages '+sampleHashes[name]);
  console.log('OBSERVER_COVERAGE '+JSON.stringify({name,...t.observer.coverage()}));
  const pre=t.samples[0];
  for(const row of t.samples){
    row.motion=row.neck.map((p,i)=>delta(p,pre.neck[i]));
    row.ringMotion=delta(row.ring,pre.ring);
    row.rightNorm=norm(row.motion[1]);
    row.tiltChange=round(Math.abs(row.tilt-pre.tilt));
  }
  t.right=t.samples.find(row=>row.rightNorm>.12)?.tick??null;
  t.left=t.samples.find(row=>norm(row.motion[0])>.12)?.tick??null;
  t.tilt=t.samples.find(row=>row.tiltChange>.08)?.tick??null;
  console.log('ONSET '+JSON.stringify({name,rightXYZ:t.right,leftXYZ:t.left,tiltY:t.tilt}));
}
assert.equal(traces.fuller.tilt,846);
assert.notEqual(traces.fuller.right,null);
console.log('FIT FAIL (fuller sampled neckline gate exceeded; historical raise/hold FAIL; hold and lowering not observed)');
const compact=v=>v.map(x=>Number(x.toFixed(5)));
for(const [name,t] of Object.entries(traces)){
  const pre=t.samples[0],end=t.samples.at(-1);
  console.log('ENDPOINTS '+JSON.stringify({name,pre660:{neckRootXYZ:pre.neck,armholeBodyXYZ:pre.ring},
    at900:{neckRootXYZ:end.neck,neckDeltaXYZ:end.motion,armholeBodyXYZ:end.ring,armholeDeltaXYZ:end.ringMotion}}));
}
function metrics(b,ticks){
  return groups.map(g=>{
    const r=b[g],length=regions.reduce((sum,k)=>sum+r[k].length,0);
    const xyz=regions.reduce((sum,k)=>api.add(sum,r[k].xyz),[0,0,0]);
    return [Number((length/ticks).toFixed(5)),...compact(api.scale(xyz,1/ticks)),
      Number((r.neck.length/ticks).toFixed(5)),Number((r['right armhole'].length/ticks).toFixed(5))];
  });
}
console.log('CONTACT group order '+groups.join(' | ')+'; each [mean sum displacement magnitude/tick, signed body-frame XYZ/tick, neck-region magnitude/tick, right-armhole-region magnitude/tick]; regions are fixed one-face neighborhoods, neck first if overlap');
for(const [name,t] of Object.entries(traces)){
  for(const [i,ticks] of [300,360,240].entries()){
    console.log('PHASE_CONTACT '+JSON.stringify({name,phase:['static','turn','lift'][i],metrics:metrics(t.observer.byPhase[i],ticks)}));
  }
}
const events=[traces.fuller.right,846,900];
for(const tick of events){
  console.log('EVENT '+JSON.stringify({tick,bodies:Object.entries(traces).map(([name,t])=>{
    const row=t.samples.find(r=>r.tick===tick);
    return {name,neckRootXYZ:row.neck,neckDeltaXYZ:row.motion,rightNorm:row.rightNorm,tiltChange:row.tiltChange,
      armholeBodyXYZ:row.ring,armholeDeltaXYZ:row.ringMotion,precedingSixTickContact:metrics(t.observer.bySample.get(tick),6)};
  })}));
}
