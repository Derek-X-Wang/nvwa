'use strict';
const api=require('../s955-doll/doll.js');
const audit=require('../s955-doll/audit.js');
const sleeve=require('../s974-sleeve/trial.js');
const motion=require('../s974-fuller-motion/motion.js');
const {BODY_SPECS,PHASES,RETURN_ARM,garmentState,judgeStage}=motion;
const BODY=BODY_SPECS.fuller;
const NAMES=['reference','graded'];
const round=n=>Number(n.toFixed(7));
const point=(p,id)=>Array.from(p.subarray(3*id,3*id+3));
const distance=(a,b)=>Math.hypot(...api.sub(a,b));

function makeDoll(name){
  if(!NAMES.includes(name))throw new Error('unknown cut');
  return new api.Doll({...sleeve.CONDITIONS.combined,bodySpec:BODY,returnArm:RETURN_ARM,fullerGrade:name==='graded'});
}
function gradeMeasurements(doll){
  const length=([a,b])=>distance(point(doll.rest,a),point(doll.rest,b));
  const half=doll.seams.length/2;
  return {chestCircumference:round(doll.patternChestCircumference),
    armholes:[doll.seams.slice(0,half),doll.seams.slice(half)].map(edges=>round(edges.reduce((sum,e)=>sum+length(e),0)))};
}
function faceNormals(doll,positions,yaw){
  return doll.faces.map(([a,b,c])=>api.yawPoint(api.cross(api.sub(point(positions,b),point(positions,a)),api.sub(point(positions,c),point(positions,a))),-yaw));
}
function sample(state){
  const {doll,frames,restNormals}=state;
  const f=sleeve.measure(doll,frames[0]??null);
  const normals=faceNormals(doll,doll.positions,f.pose.yaw);
  // An unanchored 3D cloth triangle has no absolute signed area. Flag
  // opposite rest normals, abrupt sample-to-sample normal reversals, and
  // near-zero area separately; these are orientation/degeneracy diagnostics.
  const previous=state.previousNormals??restNormals;
  f.orientation={restOpposed:0,sampleReversed:0,degenerate:0};
  for(let i=0;i<normals.length;i++){
    const n=normals[i];
    if(api.dot(n,restNormals[i])<0)f.orientation.restOpposed++;
    if(api.dot(n,previous[i])<0)f.orientation.sampleReversed++;
    if(Math.hypot(...n)<=1e-6*Math.hypot(...restNormals[i]))f.orientation.degenerate++;
  }
  state.previousNormals=normals;
  frames.push(f);
  return f;
}
function firstGate(result,samples){
  const failures=result.failures.slice();
  if(result.phase===3){
    const pre=samples[0];
    for(const f of samples){
      const sideMotion=f.sides.map((s,i)=>round(Math.hypot(...api.sub(s.center,pre.sides[i].center).map(round))));
      const tilt=round(Math.abs(f.tiltY-pre.tiltY));
      if(sideMotion[0]>.12||sideMotion[1]>.12||tilt>.08){
        failures.push({tick:f.tick,reason:'raise/hold neckline displacement or tilt limit',sideMotion,tilt});
        break;
      }
    }
  }
  failures.sort((a,b)=>a.tick-b.tick);
  return failures[0]??null;
}
function summarizeStage(state,result,samples){
  return {name:state.name,phase:result.phase,start:result.start,end:result.end,pass:result.pass,firstGate:firstGate(result,samples),failures:result.failures,
    geometry:result.geometry.maxima,settled:result.geometry.settled,quiet:result.geometry.quiet,
    orientation:Object.fromEntries(Object.keys(samples[0].orientation).map(k=>[k,Math.max(...samples.map(f=>f.orientation[k]))])),
    maxTickRatio:result.maxTickRatio,maxTickRatioTick:result.maxTickRatioTick,
    fromRelease:result.fromRelease,fromPrelift:result.fromPrelift,fit:result.fit};
}
function mark(f){
  return {tick:f.tick,neckAbsolute:f.sides.map(s=>s.center),neckRootOffset:f.sides.map(s=>s.rootY),nearRootEdges:f.sides.map(s=>s.rootEdgesNear),
    tiltY:f.tiltY,tiltDegrees:f.tiltDegrees,hem:f.hem.relative,bodyCrossings:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,v.crossings])),
    selfCrossings:[f.self.transverse,f.self.coplanar,f.self.boundary],orientation:f.orientation};
}

// Each cut is independently admitted by the frozen gates. Finish a failed
// diagnostic phase, then freeze that cut; the other may continue only if it
// passed its own gates. This keeps the known failing reference from blocking
// observation of a passing candidate's lowering/recovery.
function* replay(){
  const states=NAMES.map(name=>{
    const doll=makeDoll(name);
    return {name,doll,frames:[],phases:[],active:true,restNormals:faceNormals(doll,doll.rest,0)};
  });
  for(const state of states){sample(state);yield {kind:'sample',state};}
  let start=0;
  for(let index=0;index<PHASES.length;index++){
    const end=start+PHASES[index].ticks;
    const active=states.filter(s=>s.active);
    if(!active.length)break;
    const peaks=active.map(s=>{const value=sleeve.ratio(s.doll);return {value,tick:start,firstOver:value>1.35?start:null};});
    for(let tick=start+1;tick<=end;tick++){
      for(let i=0;i<active.length;i++){
        const s=active[i],peak=peaks[i];
        s.doll.step();
        const value=sleeve.ratio(s.doll);
        if(value>peak.value){peak.value=value;peak.tick=tick;}
        if(value>1.35&&peak.firstOver===null)peak.firstOver=tick;
        if(tick%audit.SAMPLE===0||tick===end){sample(s);yield {kind:'sample',state:s};}
      }
    }
    for(let i=0;i<active.length;i++){
      const s=active[i],samples=s.frames.filter(f=>f.tick>=start);
      const stage=judgeStage(s.name,index,s,samples,peaks[i]);
      s.phases.push(stage);
      s.active=stage.pass;
      yield {kind:'phase',state:s,stage:summarizeStage(s,stage,samples)};
    }
    start=end;
  }
  yield {kind:'result',summary:states.map(s=>({name:s.name,endTick:s.doll.tick,accepted:s.phases.length===PHASES.length&&s.phases.every(p=>p.pass),
    stages:s.phases.map(p=>({phase:p.phase,pass:p.pass,firstGate:firstGate(p,s.frames.filter(f=>f.tick>=p.start&&f.tick<=p.end))})),
    hemRise:s.phases[2]?.fit.hemRise??null,rightPeak:s.phases[2]?.fit.liftSidePeak[1]??null,peakTilt:s.phases[2]?.fit.peakTilt??null,
    heldTiltDegrees:s.frames.find(f=>f.tick===1080)?.tiltDegrees??null,recovery:s.phases[3]?.fit.recoveryDistances??null,
    maxTickRatio:Math.max(...s.phases.map(p=>p.maxTickRatio))}))};
}
module.exports={BODY,NAMES,PHASES,RETURN_ARM,DT:api.DT,SAMPLE:audit.SAMPLE,makeDoll,gradeMeasurements,garmentState,replay,mark};
