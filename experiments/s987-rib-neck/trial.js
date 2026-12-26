'use strict';
const assert=require('node:assert/strict');
const api=require('../s955-doll/doll.js');
const audit=require('../s955-doll/audit.js');
const sleeve=require('../s974-sleeve/trial.js');
const historical=require('../s985-fuller-size/trial.js');
const frozenMotion=require('../s974-fuller-motion/motion.js');
const {RibDoll,dimensions,verifyIsolation}=require('./rib.js');
const metrics=require('./metrics.js');
const {norm,round}=metrics;
const {BODY,DT,SAMPLE,RETURN_ARM,PHASES}=historical;

const NAMES=['graded','rib'];
const MARKS=[0,300,540,660,798,900,1080,1140,1200,1320,1500];
const QUIET=Object.freeze({ticks:60,meanSpeed:.16,maxSpeed:.5,comDrift:.05,vertexRmsDrift:.05});
const HISTORICAL=Object.freeze({
  sha:'412148ca890c6e2ada8bcaed09834f4ffababe62',run:51963448910,
  disposition:'FIT FAIL',endTick:1080,firstBreachTick:798,
  garmentHash:'fcc368cd035f533d7dc477670a2f21a022a3f64f4577d1fff309d11482fddc08',
  hemRise:.1069324,leftPeak:.1525558,rightPeak:.1943429,peakTilt:.1091301,
  heldTiltDegrees:17.5541371,maxTickRatio:1.2416143,
});
const ADVISORY=Object.freeze({rightNeckTravel:.12,oldTiltChange:.08});

function makeDoll(name){
  if(name==='graded')return historical.makeDoll('graded');
  if(name==='rib')return new RibDoll();
  throw new Error('unknown cut');
}
function pathPeak(peak,record,tick){
  if(!peak.minimum||record.minimum.ratio<peak.minimum.ratio)peak.minimum={tick,...record.minimum};
  peak.maxRankLoss=Math.max(peak.maxRankLoss,record.rankLoss);
  if(record.rankLoss&&!peak.first)peak.first={tick,reason:'element intrinsic area collapse along linear path',...record};
}
function freshPaths(){return {minimum:null,maxRankLoss:0,first:null};}
function sample(state){
  const {doll,element,frames}=state;
  const base=sleeve.measure(doll,frames[0]??null);
  const local=metrics.localPositions(doll);
  const current=doll.positions.slice();
  const orientation=metrics.pathAudit(doll,state.previousSample??current,current,element);
  const foldover=metrics.adjacentFoldover(doll,element);
  const f={...base,local,shoulders:metrics.shoulders(doll,local),orientation,foldover};
  state.previousSample=current;
  frames.push(f);
  if(f.tick===300)state.settled={frame:f,local};
  if(f.tick===660)state.preLift={frame:f,local};
  return f;
}
function geometryFailure(f){
  if(Object.values(f.solid).some(s=>s.crossings))return 'sampled body crossing';
  if(f.self.transverse||f.self.coplanar||f.self.boundary)return 'sampled nonincident garment intersection';
  if(f.orientation.rankLoss)return 'element intrinsic area collapse along sampled playback path';
  if(f.foldover.count)return 'incident garment elements overlap coplanarly';
  return null;
}
function showFailure(f){
  const reason=geometryFailure(f);
  if(reason)return reason;
  if(f.shoulders.some(s=>!s.pass))return 'neckline outside body-frame shoulder support envelope';
  if(f.neck.rangeY[0]<-.36||f.neck.relative[1]<-.21||f.hem.relative[1]<-.6)return 'garment below retention marks';
  return null;
}

function liftAdvisories(frames){
  const pre=frames.find(f=>f.tick===660);
  if(!pre)return null;
  const lifted=frames.filter(f=>f.tick>=660&&f.tick<=1080);
  const hold=lifted.find(f=>f.tick===1080);
  const distances=f=>f.sides.map((s,i)=>round(norm(api.sub(s.center,pre.sides[i].center).map(round))));
  const first=lifted.find(f=>distances(f)[1]>ADVISORY.rightNeckTravel);
  const peaks=[0,1].map(i=>round(Math.max(...lifted.map(f=>distances(f)[i]))));
  return {referenceTick:660,leftPeak:peaks[0],rightPeak:peaks[1],
    rightTravelLimit:ADVISORY.rightNeckTravel,rightTravelExceedsAdvisory:peaks[1]>ADVISORY.rightNeckTravel,
    firstRightAdvisoryTick:first?.tick??null,peakTilt:round(Math.max(...lifted.map(f=>Math.abs(f.tiltY-pre.tiltY)))),
    oldTiltLimit:ADVISORY.oldTiltChange,heldTiltDegrees:hold?.tiltDegrees??null,
    heldHemRise:hold?round(hold.hem.relative[1]-pre.hem.relative[1]):null,
    peakHemRise:round(Math.max(...lifted.map(f=>f.hem.relative[1]-pre.hem.relative[1]))),
    preLiftNeck:pre.sides.map(s=>s.center),heldNeck:hold?.sides.map(s=>s.center)??null};
}

function mark(state,f){
  const pre=state.preLift?.frame;
  return {tick:f.tick,pose:{yawDegrees:round(f.pose.yaw*180/Math.PI),armDegrees:round(f.pose.arm*180/Math.PI)},
    neckAbsolute:f.sides.map(s=>s.center),neckRootOffset:f.sides.map(s=>s.rootY),nearRootEdges:f.sides.map(s=>s.rootEdgesNear),
    tiltY:f.tiltY,tiltDegrees:f.tiltDegrees,hem:f.hem.relative,com:f.com,cuffs:f.cuffs.map(c=>c.center),
    fromPreLift:pre?{neck:f.sides.map((s,i)=>api.sub(s.center,pre.sides[i].center).map(round)),hem:api.sub(f.hem.relative,pre.hem.relative).map(round)}:null,
    bodyCrossings:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,v.crossings])),
    bodyClearance:Object.fromEntries(Object.entries(f.solid).map(([k,v])=>[k,v.clearanceLowerBound])),
    selfCrossings:[f.self.transverse,f.self.coplanar,f.self.boundary],selfClearance:f.self.clearanceCapped,
    shoulders:f.shoulders,orientation:f.orientation,foldover:f.foldover,
    meanSpeed:f.meanSpeed,maxSpeed:f.maxSpeed,edgeRatio:f.maxRatio,
    recoveryFromSettled:state.settled&&f.tick>=300?metrics.recovery(f,state.settled):null};
}
function summarizeStage(state,index,start,end,peak,paths,finiteFailure){
  const samples=state.frames.filter(f=>f.tick>=start&&f.tick<=end),last=samples.at(-1);
  const geo=audit.stageSummary(PHASES[index].name,samples);
  const quietSamples=samples.filter(f=>f.tick>=last.tick-QUIET.ticks);
  const vertexRmsDrift=Math.max(...quietSamples.map(f=>metrics.displacement(f.local,quietSamples[0].local).vertexRms));
  const quiet={...geo.quiet,peakVertexSpeed:Math.max(...quietSamples.map(f=>f.maxSpeed)),vertexRmsDrift};
  const settled=last.tick===end&&geo.settled&&quiet.peakVertexSpeed<QUIET.maxSpeed&&vertexRmsDrift<QUIET.vertexRmsDrift;
  const failures=[];
  const fail=(tick,reason,evidence)=>failures.push({tick,reason,...(evidence?{evidence}:{})});
  for(const f of samples){
    const reason=showFailure(f);
    if(reason){fail(f.tick,reason,{shoulders:f.shoulders,body:f.solid,self:f.self,orientation:f.orientation,foldover:f.foldover});break;}
  }
  if(paths.first)fail(paths.first.tick,paths.first.reason,paths.first);
  if(peak.firstOver!==null)fail(peak.firstOver,'every-tick edge extension exceeds 35%');
  if(finiteFailure)fail(finiteFailure.tick,finiteFailure.reason);
  if(!settled)fail(last.tick,'hold not quiet',quiet);
  const recovery= index===3&&last.tick===end?
    {settledStart:metrics.recovery(last,state.settled),preLift:metrics.recovery(last,state.preLift)}:null;
  if(recovery&&!recovery.settledStart.pass)fail(end,'recovery from own settled start outside limits',recovery.settledStart);
  failures.sort((a,b)=>a.tick-b.tick);
  const worstShoulders=[0,1].map(i=>{
    const f=samples.reduce((worst,f)=>f.shoulders[i].margin<worst.shoulders[i].margin?f:worst,samples[0]);
    return {tick:f.tick,...f.shoulders[i]};
  });
  const pathMinimum=samples.reduce((worst,f)=>f.orientation.minimum.ratio<worst.orientation.minimum.ratio?f:worst,samples[0]);
  const folded=samples.find(f=>f.foldover.count);
  const sampledGeometryFailure=samples.find(geometryFailure);
  return {name:state.name,phase:index+1,phaseName:PHASES[index].name,start,end:last.tick,expectedEnd:end,
    pass:failures.length===0,firstFailure:failures[0]??null,failures,geometry:geo.maxima,
    settled,quiet,worstShoulders,
    elements:{everyTickPath:paths,sampledPlaybackPath:{tick:pathMinimum.tick,...pathMinimum.orientation.minimum},
      maxSampleRankLoss:Math.max(...samples.map(f=>f.orientation.rankLoss)),maxIncidentOverlap:Math.max(...samples.map(f=>f.foldover.count)),
      firstIncidentOverlap:folded?{tick:folded.tick,...folded.foldover}:null},
    maxTickRatio:round(peak.value),maxTickRatioTick:peak.tick,
    firstSampledGeometryFailure:sampledGeometryFailure?{tick:sampledGeometryFailure.tick,reason:geometryFailure(sampledGeometryFailure)}:null,
    physicallySafe:!sampledGeometryFailure&&!paths.first&&peak.firstOver===null&&!finiteFailure,
    oldTravelAdvisory:index===2?liftAdvisories(state.frames):null,recovery,wall:'N/A: no wall in this analytic body scene'};
}

function verifyHistoricalPrefix(state){
  if(state.name!=='graded'||state.frames.at(-1).tick!==1080)return null;
  const hs=state.oldPhases;
  const old=hs[2].fit;
  const advice=liftAdvisories(state.frames);
  assert.deepEqual(hs.map(s=>s.pass),[true,true,false]);
  assert.equal(old.hemRise,HISTORICAL.hemRise);
  assert.deepEqual(old.liftSidePeak,[HISTORICAL.leftPeak,HISTORICAL.rightPeak]);
  assert.equal(old.peakTilt,HISTORICAL.peakTilt);
  assert.equal(advice.heldTiltDegrees,HISTORICAL.heldTiltDegrees);
  assert.equal(Math.max(...hs.map(s=>s.maxTickRatio)),HISTORICAL.maxTickRatio);
  assert.equal(state.frames.filter(f=>f.tick>=660).find(f=>{
    const pre=state.preLift.frame;
    const distance=f.sides.map((s,i)=>round(norm(api.sub(s.center,pre.sides[i].center).map(round))));
    return distance.some(d=>d>.12)||round(Math.abs(f.tiltY-pre.tiltY))>.08;
  }).tick,HISTORICAL.firstBreachTick);
  return {historicalResult:HISTORICAL,exactPrefixReproduced:true,oldFit:old};
}

function* runCut(name,doll){
  const state={name,doll,element:metrics.elementData(doll),frames:[],phases:[],oldPhases:[],dimensions:dimensions(doll)};
  sample(state);
  yield {kind:'sample',state,frame:state.frames[0],mark:mark(state,state.frames[0])};
  let start=0,historicalPrefix=null;
  for(let index=0;index<PHASES.length;index++){
    const end=start+PHASES[index].ticks;
    const value=sleeve.ratio(doll),peak={value,tick:start,firstOver:value>1.35?start:null};
    const paths=freshPaths();
    let finiteFailure=null;
    pathPeak(paths,metrics.pathAudit(doll,doll.positions,doll.positions,state.element),start);
    while(doll.tick<end){
      doll.step();
      if(!doll.positions.every(Number.isFinite)||!doll.velocity.every(Number.isFinite)){
        finiteFailure={tick:doll.tick,reason:'nonfinite simulation state'};
        break;
      }
      pathPeak(paths,metrics.pathAudit(doll,doll.previous,doll.positions,state.element),doll.tick);
      const ratio=sleeve.ratio(doll);
      if(ratio>peak.value){peak.value=ratio;peak.tick=doll.tick;}
      if(ratio>1.35&&peak.firstOver===null)peak.firstOver=doll.tick;
      if(doll.tick%SAMPLE===0||doll.tick===end){
        const f=sample(state);
        yield {kind:'sample',state,frame:f,mark:mark(state,f)};
      }
    }
    const stage=summarizeStage(state,index,start,end,peak,paths,finiteFailure);
    state.phases.push(stage);
    yield {kind:'phase',state,stage};
    if(finiteFailure)break;
    if(name==='graded'&&index<3){
      const samples=state.frames.filter(f=>f.tick>=start&&f.tick<=end);
      state.oldPhases.push(frozenMotion.judgeStage(name,index,{frames:state.frames,phases:state.oldPhases},samples,peak));
      if(index===2){
        historicalPrefix=verifyHistoricalPrefix(state);
        yield {kind:'history',historicalPrefix};
      }
    }
    start=end;
  }
  const first=state.phases.find(s=>!s.pass);
  const final=state.frames.at(-1);
  return {name,endTick:final.tick,showPass:state.phases.length===4&&state.phases.every(s=>s.pass),
    physicallySafe:state.phases.length===4&&final.tick===1500&&state.phases.every(s=>s.physicallySafe),
    firstFailure:first?{phase:first.phase,phaseName:first.phaseName,...first.firstFailure}:null,
    phases:state.phases.map(s=>({phase:s.phase,pass:s.pass,firstFailure:s.firstFailure,physicallySafe:s.physicallySafe})),
    dimensions:state.dimensions,oldTravelAdvisory:liftAdvisories(state.frames),
    recovery:state.phases[3]?.recovery??null,historicalPrefix:historicalPrefix?.exactPrefixReproduced??null};
}

function* replay(){
  const original=makeDoll('graded');
  const graded=yield* runCut('graded',original);
  const summary=[graded];
  let comparison=null,prototypeSkipped=null;
  if(graded.physicallySafe&&graded.historicalPrefix){
    const rib=makeDoll('rib');
    // Verify changed rest geometry against a fresh copy of the exact control.
    comparison=verifyIsolation(makeDoll('graded'),rib);
    yield {kind:'comparison',comparison};
    summary.push(yield* runCut('rib',rib));
  }else{
    prototypeSkipped='Exact control did not complete the full motion with finite, crossing-free, noncollapsed geometry and <=35% edge extension.';
  }
  yield {kind:'result',summary,comparison,prototypeSkipped};
}

module.exports={BODY,DT,SAMPLE,RETURN_ARM,PHASES,NAMES,MARKS,QUIET,HISTORICAL,ADVISORY,makeDoll,replay};
