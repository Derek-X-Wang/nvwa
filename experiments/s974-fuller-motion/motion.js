/* Paired, stage-gated replay of the frozen S974 garment and body specifications. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('../s955-doll/doll.js'),require('../s955-doll/audit.js'),require('../s974-sleeve/trial.js'),require('../s974-fuller/static.js'));
  else root.FullerMotion=factory(root.DollCloth,root.DollAudit,root.SleeveTrial,root.FullerTrial);
})(globalThis,function(api,audit,sleeve,staticTrial){
  'use strict';
  const {BODY_SPECS,garmentState}=staticTrial;
  const RETURN_ARM=true;
  const CONTROL_HEM_RISE=.1096671;
  const PHASES=sleeve.PHASES;
  const NAMES=Object.keys(BODY_SPECS);
  const round=n=>Number(n.toFixed(7));
  const rootPass=f=>f.sides.every(s=>Math.abs(s.rootY)<=.10&&s.rootEdgesNear>0);

  function makeDoll(name){
    if(!Object.hasOwn(BODY_SPECS,name))throw new Error('unknown motion body');
    return new api.Doll({...sleeve.CONDITIONS.combined,bodySpec:BODY_SPECS[name],returnArm:RETURN_ARM});
  }
  function initialIntersects(f){
    return Object.values(f.solid).some(s=>s.crossings)||f.self.transverse||f.self.coplanar||f.self.boundary;
  }
  function diagnostics(samples,reference){
    const drops=samples.map(f=>f.sides.map((s,i)=>round(s.center[1]-reference.sides[i].center[1])));
    const hem=samples.map(f=>round(f.hem.relative[1]-reference.hem.relative[1]));
    const last=samples.at(-1);
    return {referenceTick:reference.tick,hemDisplacement:hem.at(-1),peakHemRise:Math.max(...hem),peakHemDrop:Math.min(...hem),
      neckDisplacement:last.sides.map((s,i)=>api.sub(s.center,reference.sides[i].center).map(round)),
      peakNeckDrop:[0,1].map(i=>Math.min(...drops.map(d=>d[i]))),
      tiltY:last.tiltY,tiltDegrees:last.tiltDegrees,
      tiltRangeDegrees:[Math.min(...samples.map(f=>f.tiltDegrees)),Math.max(...samples.map(f=>f.tiltDegrees))]};
  }
  function judgeStage(name,index,state,samples,peak){
    const last=samples.at(-1),initial=state.frames[0];
    const geometry=audit.stageSummary(PHASES[index].name,samples);
    const failures=[];
    const fail=(tick,reason)=>failures.push({tick,reason});
    if(index===0&&initialIntersects(initial))fail(0,'initial body or nonincident cloth intersection');
    if(geometry.firstFailure)fail(geometry.firstFailure.tick,geometry.firstFailure.reason);
    if(!geometry.settled)fail(last.tick,'hold did not settle');
    if(peak.firstOver!==null)fail(peak.firstOver,'every-tick edge extension exceeds 35%');
    if(index===0||index===1){
      if(!rootPass(last))fail(last.tick,'neck root fit failed');
    }
    const pre=state.frames.find(f=>f.tick===660);
    const phases=[...state.phases,{...geometry,pass:failures.length===0,maxTickRatio:round(peak.value)}];
    let fit=null;
    if(index===2){
      // The inherited judge computes lift metrics from ticks 660–1080.
      // Apply only its hem and neckline gates here, before recovery exists.
      const lift=sleeve.judge(name,state.frames,phases);
      fit={hemRise:lift.hemRise,peakHemRise:lift.peakHemRise,liftSidePeak:lift.liftSidePeak,peakTilt:lift.peakTilt,
        checks:{hem:lift.checks.hem,neckline:lift.checks.neckline},marks:lift.marks.slice(0,3)};
      if(!fit.checks.hem)fail(last.tick,'held hem rise outside inherited limits');
      if(!fit.checks.neckline)fail(last.tick,'raise/hold neckline fit failed');
      if(name==='original'&&fit.hemRise!==CONTROL_HEM_RISE)fail(last.tick,'original hem control changed');
    }
    if(index===3){
      const recovered=sleeve.judge(name,state.frames,phases);
      fit={recoveryDistances:recovered.recoveryDistances,checks:{recovered:recovered.checks.recovered},marks:recovered.marks.slice(-1)};
      if(!fit.checks.recovered)fail(last.tick,'lowering recovery outside inherited limits');
    }
    failures.sort((a,b)=>a.tick-b.tick);
    return {name,phase:index+1,start:samples[0].tick,end:last.tick,pass:failures.length===0,failures,geometry,
      maxTickRatio:round(peak.value),maxTickRatioTick:peak.tick,
      fromRelease:diagnostics(samples,initial),fromPrelift:index>=2?diagnostics(samples,pre):null,fit};
  }

  // One shared gate. Both bodies complete the same diagnostic stage, and
  // neither body can enter the next stage until both have passed this one.
  function* replay(){
    const states=NAMES.map(name=>({name,doll:makeDoll(name),frames:[],phases:[]}));
    for(const s of states)s.frames.push(sleeve.measure(s.doll,null));
    yield {kind:'sample',tick:0,states};
    let end=0;
    for(let index=0;index<PHASES.length;index++){
      end+=PHASES[index].ticks;
      const start=states[0].doll.tick;
      const peaks=states.map(s=>{const value=sleeve.ratio(s.doll);return {value,tick:start,firstOver:value>1.35?start:null};});
      while(states[0].doll.tick<end){
        states.forEach((s,i)=>{
          s.doll.step();
          const value=sleeve.ratio(s.doll),peak=peaks[i];
          if(value>peak.value){peak.value=value;peak.tick=s.doll.tick;}
          if(value>1.35&&peak.firstOver===null)peak.firstOver=s.doll.tick;
        });
        const tick=states[0].doll.tick;
        if(tick%audit.SAMPLE===0||tick===end){
          for(const s of states)s.frames.push(sleeve.measure(s.doll,s.frames[0]));
          yield {kind:'sample',tick,states};
        }
      }
      const results=states.map((s,i)=>judgeStage(s.name,index,s,s.frames.filter(f=>f.tick>=start),peaks[i]));
      states.forEach((s,i)=>s.phases.push(results[i]));
      yield {kind:'phase',tick:end,results};
      if(results.some(r=>!r.pass))break;
    }
    yield {kind:'result',summary:summarize(states)};
  }
  function summarize(states){
    const endTick=states[0].doll.tick;
    const bodies=states.map(s=>({name:s.name,phases:s.phases.map(p=>({phase:p.phase,pass:p.pass,failures:p.failures})),
      hemRise:s.phases[2]?.fit.hemRise??null,holdTiltDegrees:s.frames.find(f=>f.tick===1080)?.tiltDegrees??null,
      maxTickRatio:Math.max(...s.phases.map(p=>p.maxTickRatio))}));
    return {accepted:endTick===1500&&bodies.every(b=>b.phases.every(p=>p.pass)),endTick,controlHemRise:CONTROL_HEM_RISE,bodies};
  }
  return {BODY_SPECS,RETURN_ARM,CONTROL_HEM_RISE,PHASES,NAMES,DT:api.DT,makeDoll,garmentState,judgeStage,replay};
});
