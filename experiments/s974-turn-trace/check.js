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
assert.equal(hash(source('../s974-fuller-motion/motion.js')),'f0822f5c68d6c91423f8500ed472fcae50cac17a77db4bebca88171c78fcfe69');
assert.equal(hash(source('../s955-doll/doll.js')),'04ea810c70d77c8444554b36f81f1988d6ea60639aaa235c14088d465af5b53d');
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
  original:'5cf5871b367d078f56948a3143c2646003c3aa4ae92f06e71f9974f4065529fa',
  fuller:'d643a151fbc72a414fb396ab2d208f195d770b856d761748247937c7567df984',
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
const historicalGroup=name=>name==='neck'?'neck':name==='torso'||name==='upper chest'?'chest/torso':
  name==='1 shoulder'||name==='1 upper arm'?'right arm/shoulder':
  name==='-1 shoulder'||name==='-1 upper arm'?'left arm/shoulder':'other';
const groups=['torso','upper chest','pelvis','neck','head',
  ...[-1,1].flatMap(sign=>['shoulder','upper arm','forearm','hand','thigh','shin','foot'].map(part=>`${sign} ${part}`))];
const regions=['neck','right armhole','left armhole','remainder'];
const bucket=()=>Object.fromEntries(groups.map(g=>[g,Object.fromEntries(regions.map(r=>[r,{length:0,xyz:[0,0,0]}]))]));
const phase=tick=>tick<=300?0:1;
function observe(doll,name){
  // The first and second 20 seam edges form the right and left cutout perimeters; their order
  // and identity are frozen by the garment fingerprint.
  const rings=[0,20].map(start=>[...new Set(doll.seams.slice(start,start+20).flat())]);
  assert.equal(doll.seams.length,40);
  for(const [i,ring] of rings.entries()){
    assert.equal(ring.length,20);
    assert.ok(ring.every(v=>(i===0?1:-1)*doll.rest[3*v]>0));
  }
  assert.deepEqual([...doll.parts.map(p=>p.name)].sort(),[...groups].sort());
  const adjacent=ids=>{
    const set=new Set(ids);
    return new Set(doll.faces.filter(f=>f.some(v=>set.has(v))).flat());
  };
  const neckRegion=adjacent(doll.neck),[rightRegion,leftRegion]=rings.map(adjacent);
  const material=Array.from(doll.mass,(_,i)=>neckRegion.has(i)?'neck':rightRegion.has(i)?'right armhole':leftRegion.has(i)?'left armhole':'remainder');
  const byPhase=[bucket(),bucket()],bySample=new Map();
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
    assert.ok(groups.includes(part),part);
    const g=part,xyz=api.yawPoint([x,y,z],-yaw),length=Math.hypot(x,y,z);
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
    const center=ids=>api.scale(ids.map(v=>api.yawPoint(Array.from(doll.positions.subarray(3*v,3*v+3)),-f.pose.yaw))
      .reduce(api.add,[0,0,0]),1/ids.length).map(round);
    const neck=f.sides.map(s=>delta(s.center,[0,.94,0]));
    return {tick:f.tick,yaw:f.pose.yaw,neck,centers:[center(doll.neck),...rings.map(center)],tilt:f.tiltY};
  }
  function coverage(){
    assert.equal(completedTick,660);
    assert.equal(zeroTicks+nonzeroTicks,660);
    assert.ok(firstNonzero!==null&&nonzeroTicks>0,'no observed nonzero contact');
    assert.ok(tick6,'missing tick 6 witness');
    assert.equal(bySample.size,110);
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
    if(event.tick===660)break;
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
    if(event.tick>=300)t.samples.push(row);
  }
}
assert.equal(previous,660);
const prior={original:{neck:[[-0.1972129,-0.0362438,-0.0005624],[0.0972503,-0.0164011,-0.0030494]],right:[0.5002161,0.4357901,0.0032049]},
  fuller:{neck:[[-0.1344321,-0.0206375,0.0018679],[0.1587254,-0.0253171,-0.0024625]],right:[0.5261691,0.4063331,0.0045786]}};
const oldTurn={original:[[.09658,.03974,.05711,-.00501,.01693,.07965],[.09461,-.04078,.05751,.00419,.03268,0],[.01348,-.00008,.00658,.00054,.00959,.00026],[.00725,.00077,-.00043,.00036,.00725,0],[.00001,0,0,-.00001,0,0]],
  fuller:[[.08691,.03685,.05419,-.00437,.02337,.06354],[.08716,-.03664,.0544,.00405,.02238,0],[.03031,-.00004,.01236,.00018,.01442,.00202],[.00192,-.00002,-.00012,.00015,.00192,0],[0,0,0,0,0,0]]};
const compact=v=>v.map(x=>Number(x.toFixed(5)));
const oldGroups=['right arm/shoulder','left arm/shoulder','chest/torso','neck','other'];
function aggregate(b,parts,regionList){
  const sum={length:0,xyz:[0,0,0]};
  for(const p of parts)for(const r of regionList){sum.length+=b[p][r].length;sum.xyz=api.add(sum.xyz,b[p][r].xyz);}
  return sum;
}
function metrics(b,ticks){
  const result={};
  for(const g of groups){
    const values=regions.map(r=>{const v=b[g][r];return compact([v.length/ticks,...api.scale(v.xyz,1/ticks)]);});
    if(values.some(v=>v.some(x=>x!==0)))result[g]=values;
  }
  return result;
}
function oldMetrics(b){
  return oldGroups.map(g=>{
    const parts=groups.filter(p=>historicalGroup(p)===g),v=aggregate(b,parts,regions);
    return compact([v.length/360,...api.scale(v.xyz,1/360),aggregate(b,parts,['neck']).length/360,aggregate(b,parts,['right armhole']).length/360]);
  });
}
const labels=['neck center','right armhole','left armhole','left neck side','right neck side'];
const points=r=>[...r.centers,...r.neck];
for(const [name,t] of Object.entries(traces)){
  assert.equal(t.stages,2);
  assert.equal(t.samples.length,61);
  assert.equal(t.digest.digest('hex'),sampleHashes[name],name+' historical shared fields');
  const first=t.samples[0],last=t.samples.at(-1);
  assert.deepEqual(last.neck,prior[name].neck);
  assert.deepEqual(last.centers[1],prior[name].right);
  const old=oldMetrics(t.observer.byPhase[1]);
  for(let i=0;i<old.length;i++)for(let j=0;j<old[i].length;j++)assert.ok(Math.abs(old[i][j]-oldTurn[name][i][j])<.000011,'prior turn contact mismatch');
  console.log('MATCH '+JSON.stringify({name,samples:111,stages:2,prior660:true,priorTurnContact:true,sha:sampleHashes[name],coverage:t.observer.coverage()}));
  for(const row of t.samples){
    row.motion=points(row).map((p,i)=>delta(p,points(first)[i]));
    // Relative center vectors cancel a common cloth translation.
    row.shape=row.centers.slice(1).map((p,i)=>delta(api.sub(p,row.centers[0]),api.sub(first.centers[i+1],first.centers[0])));
  }
  console.log('TURN_CONTACT '+JSON.stringify({name,metrics:metrics(t.observer.byPhase[1],360)}));
  console.log('STATIC_CONTACT '+JSON.stringify({name,metrics:metrics(t.observer.byPhase[0],300)}));
}
console.log('ORDER '+JSON.stringify({centers:labels,shape:['right armhole minus neck','left armhole minus neck'],contactRegions:regions,eachContact:['sum magnitude/tick','signed X/tick','signed Y/tick','signed Z/tick'],threshold:.01,thresholdMeaning:'descriptive center displacement, not fit gate'}));
const [original,fuller]=[traces.original,traces.fuller];
const difference=(a,b)=>a.motion.map((v,i)=>delta(v,b.motion[i]));
const onset=(rows,fn)=>labels.map((_,i)=>rows.find((r,j)=>norm(fn(r,j)[i])>.01)?.tick??null);
const onsets={original:onset(original.samples,r=>r.motion),fuller:onset(fuller.samples,r=>r.motion),paired:onset(fuller.samples,(r,j)=>difference(r,original.samples[j]))};
console.log('ONSET '+JSON.stringify(onsets));
const events=new Set([300,660,...Object.values(onsets).flat().filter(t=>t!==null)]);
for(const tick of [...events].sort((a,b)=>a-b)){
  const i=(tick-300)/6,a=original.samples[i],b=fuller.samples[i];
  console.log('TURN_EVENT '+JSON.stringify({tick,yawDegrees:round(a.yaw*180/Math.PI),pairedOriginDifference:points(b).map((p,k)=>delta(p,points(a)[k])),pairedMotionDifference:difference(b,a),bodies:Object.entries(traces).map(([name,t])=>{
    const r=t.samples[i];return {name,centers:r.centers,neckRootSides:r.neck,motion:r.motion,shape:r.shape,tilt:r.tilt,precedingSixTickContact:metrics(t.observer.bySample.get(tick),6)};
  })}));
}
console.log('OBSERVATION COMPLETE at 660; prior lift failure at 840/846 is historical only. Projection sums are displacement corrections; temporal association alone cannot establish causation.');
