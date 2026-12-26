'use strict';

const path=require('node:path');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {SETUP,SCHEDULE,runArm,inside,boxed}=require('./swatch.cjs');
const clothApi=root=>require(path.join(root,'experiments/s939-cloth-touch/cloth.js'));
const auditApi=root=>require(path.join(root,'experiments/s955-doll/audit.js'));

if(!isMainThread){
  const {kind,clothRoot,auditRoot,frames,meta}=workerData;
  parentPort.postMessage(runArm(kind,{api:clothApi(clothRoot),audit:auditApi(auditRoot),frames,meta}));
  return;
}

const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const PINS={wall:'4bbd5769fa4b6223fe72588575b2453b1732f18b',cloth:'49cb68572cadce25e15f17f3c31306a0f33c85d4',audit:'6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
// Held and final values printed by the pinned upper-shear-7 run 51988109033.
const RECORDED={minLift:.5081231387806047,minMassLiftFraction:.39086395290815684,minVolumeRatio:2.9840835025183243,
  maxVolumeRatio:2.9840835047747563,contacts:81,finalGap:.0300006512387651};
// Fixed before the first run. LIMIT.ratio, meanSpeed and centerDrift are the
// existing S955 garment audit limits. LIMIT.recovery is the shirt recovery gate.
const LIMIT={ratio:1.35,meanSpeed:.16,centerDrift:.05,maxDrift:.01,response:.10,hemOut:.05,recovery:.05};
const round=x=>typeof x==='number'&&!Number.isInteger(x)?Number(x.toPrecision(6)):Array.isArray(x)?x.map(round):
  x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,round(v)])):x;
const log=(label,data)=>console.log(label,JSON.stringify(round(data)));
const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();

function captureBodies(root) {
  const dir=path.join(root,'experiments/96-s1008-wall-round');
  require(path.join(dir,'pin.cjs'));
  // Passive recorder around the pinned step; trajectory.cjs then runs its own
  // schedule and all of its own per-step gates.
  const stepModule=require(path.join(dir,'attached-step.cjs')),original=stepModule.stepAttached;
  let frames=null,meta=null,parts=null,states=0;
  function record(scene) {
    let at=scene.tick*3*meta.count;
    // Wall axes (up, lateral, outward) to cloth axes: a proper rotation.
    for(const {body,ids} of parts)for(const i of ids){const [up,lateral,out]=body.x[i];frames[at++]=-lateral;frames[at++]=up;frames[at++]=out;}
    states++;
  }
  stepModule.stepAttached=(scene,target)=>{
    if(!meta){
      assert.equal(scene.tick,0);
      let offset=0;const bodies=[];
      parts=scene.bodies.map((body,j)=>{
        const ids=[...new Set(body.surface.flat())].sort((a,b)=>a-b),index=new Map(ids.map((id,k)=>[id,k+offset]));
        bodies.push({name:j?'upper':'lower',faces:body.surface.map(f=>f.map(id=>index.get(id)))});
        offset+=ids.length;
        return {body,ids};
      });
      meta={count:offset,bodies,faces:bodies.flatMap(b=>b.faces)};
      frames=new Float64Array(new SharedArrayBuffer(8*(SCHEDULE.end+1)*3*offset));
      record(scene);
    }
    const report=original(scene,target);
    record(scene);
    return report;
  };
  const {run}=require(path.join(dir,'trajectory.cjs'));
  const {report,snapshot}=run({name:'shear7',cells:6,substeps:1,field:'balanced',shear:7},'pair');
  assert.equal(report.pass,true,'Pinned wall trajectory failed '+report.firstUnmet);
  assert.equal(states,SCHEDULE.end+1);
  const actual={minLift:report.hold.minLift,minMassLiftFraction:report.hold.minMassLiftFraction,minVolumeRatio:report.hold.minVolumeRatio,
    maxVolumeRatio:report.hold.maxVolumeRatio,contacts:report.held.contacts,finalGap:report.finalGap};
  for(const [k,v] of Object.entries(RECORDED))assert.ok(Math.abs(actual[k]-v)<1e-10,`Wall replay ${k} ${actual[k]} != ${v}`);
  // The captured hold frame is exactly the state the pinned run reported.
  let at=SCHEDULE.holdEnd*3*meta.count;
  parts.forEach(({ids},j)=>{for(const i of ids){const [up,lateral,out]=snapshot.bodies[j].x[i];
    assert.ok(frames[at++]===-lateral&&frames[at++]===up&&frames[at++]===out,'Captured hold frame differs');}});
  let peakStep=0;
  const size=3*meta.count;
  for(let i=size;i<frames.length;i+=3)peakStep=Math.max(peakStep,Math.hypot(...[0,1,2].map(k=>frames[i+k]-frames[i+k-size]))/SETUP.substeps);
  log('BODIES',{states,points:meta.count,faces:meta.bodies.map(b=>b.faces.length),replay:'match',actual,peakPointMovePerClothStep:peakStep});
  return {frames,meta};
}
const digest=frames=>crypto.createHash('sha256').update(Buffer.from(Float64Array.from(frames).buffer)).digest('hex');

function compare(a,ta,b,tb,ids) {
  const size=3*a.vertices;
  let max=0,mean=0,up=0,out=0;
  for(const v of ids){
    const d=[0,1,2].map(k=>a.history[ta*size+3*v+k]-b.history[tb*size+3*v+k]),length=Math.hypot(...d);
    max=Math.max(max,length);mean+=length/ids.length;up+=d[1]/ids.length;out+=d[2]/ids.length;
  }
  return {max,mean,up,out};
}

async function main() {
  const [wallRoot,clothRoot,auditRoot]=process.argv.slice(2).map(p=>path.resolve(p));
  assert.equal(process.env.GITHUB_ACTIONS,'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  for(const [name,root] of [['wall',wallRoot],['cloth',clothRoot],['audit',auditRoot]]){
    assert.equal(git(root,'rev-parse','HEAD'),PINS[name]);
    assert.equal(git(root,'status','--porcelain'),'');
  }
  log('SOURCE',{head:process.env.GITHUB_SHA,pins:PINS,node:process.version});
  log('PREREGISTERED',{setup:SETUP,schedule:SCHEDULE,limits:LIMIT});
  const {frames,meta}=captureBodies(wallRoot),before=digest(frames);
  const api=clothApi(clothRoot);
  assert.equal(api.GRID,21);
  const rest=boxed(meta.bodies[1].faces,Array.from({length:meta.count},(_,v)=>[frames[3*v],frames[3*v+1],frames[3*v+2]]));
  assert.ok(inside([.01,.65,.2],rest)&&!inside([.01,.65,.7],rest)&&!inside([.01,1.6,.1],rest),'Inside test');

  const arms={};
  await Promise.all(['moving','static','off'].map(kind=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{kind,clothRoot,auditRoot,frames,meta}});
    worker.once('message',value=>{arms[kind]=value;resolve();});worker.once('error',reject);
    worker.once('exit',code=>{if(code)reject(Error('Worker exit '+code));});
  })));
  for(const a of Object.values(arms)){
    const {history,rows,...summary}=a;
    log('ARM',summary);
    for(const row of rows)log('ROW',{arm:a.kind,...row});
  }
  const {moving,static:still,off}=arms,all=Array.from({length:moving.vertices},(_,v)=>v);
  const hem=Array.from({length:api.GRID},(_,c)=>api.index(api.GRID-1,c)),middle=[api.index(api.GRID-1,(api.GRID-1)/2)];
  const {holdEnd,releaseEnd,end}=SCHEDULE;
  const done=Object.values(arms).every(a=>!a.failed);
  let result=null;
  if(done){
    let recovered=null;
    for(let t=releaseEnd;t<=end;t++){const ok=compare(moving,t,still,t,all).max<=LIMIT.recovery;if(!ok)recovered=null;else recovered??=t;}
    result={response:compare(moving,holdEnd,still,holdEnd,all),hem:compare(moving,holdEnd,still,holdEnd,hem),hemMiddle:compare(moving,holdEnd,still,holdEnd,middle),
      bodyVersusNoCollider:compare(moving,holdEnd,off,holdEnd,all),
      difference:Object.fromEntries([120,240,300,holdEnd,600,700,releaseEnd,840,900,1000,end].map(t=>[t,compare(moving,t,still,t,all).max])),
      recoveredAtTick:recovered,final:compare(moving,end,still,end,all),finalHem:compare(moving,end,still,end,hem),
      movingFromStart:compare(moving,end,moving,0,all),staticFromStart:compare(still,end,still,0,all)};
    log('RESPONSE',result);
  }
  const contacts=[moving,still],clean=a=>!a.cover.crossings.some(Boolean)&&!a.cover.inside.some(Boolean);
  const states=(SETUP.settle+end)*SETUP.substeps+1;
  const gates=[
    ['complete',done&&Object.values(arms).every(a=>a.cover.states===states)],
    ['oneWay',digest(frames)===before],
    ['matchedStart',!!moving.state0&&moving.state0===still.state0&&!moving.rows[0].near.some(Boolean)&&clean({cover:moving.rows[0]})],
    ['actualContact',moving.hold.samples===SCHEDULE.window*SETUP.substeps&&moving.hold.near.every(x=>x>0)&&moving.hold.pushOut>0],
    ['bodyCrossing',contacts.every(clean)],
    ['wallCrossing',contacts.every(a=>a.cover.wall>=0)],
    ['selfCrossing',contacts.every(a=>a.cover.self===0)],
    ['noColliderControl',off.hold.samples>0&&off.hold.crossings.every(x=>x>0)],
    ['noAdhesion',!!moving.detached&&moving.detached.identicalToNoCollider&&moving.detached.meanOutwardChange<0],
    ['stretch',contacts.every(a=>a.cover.maxRatio<=LIMIT.ratio)],
    ['response',!!result&&result.response.max>=LIMIT.response&&result.hem.out>=LIMIT.hemOut],
    ['hold',moving.hold.samples>0&&moving.hold.maxDrift<=LIMIT.maxDrift&&moving.hold.meanSpeed<LIMIT.meanSpeed&&moving.hold.centerDrift<LIMIT.centerDrift],
    ['return',!!result&&result.final.max<=LIMIT.recovery],
  ];
  const firstFailing=gates.find(([,ok])=>!ok)?.[0]||null;
  log('RESULT',{pass:!firstFailing,firstFailing,gates:Object.fromEntries(gates)});
  if(firstFailing)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
