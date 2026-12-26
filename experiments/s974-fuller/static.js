/* Static comparison on the one accepted S974 garment, using the same solver. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('../s955-doll/doll.js'),require('../s955-doll/audit.js'),require('../s974-sleeve/trial.js'));
  else root.FullerTrial=factory(root.DollCloth,root.DollAudit,root.SleeveTrial);
})(globalThis,function(api,audit,sleeve){
  'use strict';
  const {Doll,STAGES,DT,SKIN,sub}=api;
  const FULLER_BODY=Object.freeze({torso:Object.freeze([.54,.76,.29]),chest:Object.freeze([.60,.39,.285])});
  const BODY_SPECS=Object.freeze({original:null,fuller:FULLER_BODY});
  const STAGE=STAGES[0],round=n=>Number(n.toFixed(7));
  const norm=v=>Math.hypot(...v),delta=(a,b)=>sub(a,b).map(round);
  function makeDoll(name){
    if(!Object.hasOwn(BODY_SPECS,name))throw new Error('unknown static body');
    return new Doll({...sleeve.CONDITIONS.combined,bodySpec:BODY_SPECS[name]});
  }
  function garmentState(doll){
    // Include constructed rest constraints and initialization, not mutable body state.
    return {positions:Array.from(doll.positions),rest:Array.from(doll.rest),previous:Array.from(doll.previous),velocity:Array.from(doll.velocity),mass:Array.from(doll.mass),
      faces:doll.faces,seams:doll.seams,neck:doll.neck,hem:doll.hem,cuffs:doll.cuffs,edges:doll.edges,bends:doll.bends,
      material:doll.material,gravity:doll.gravity,dt:DT,skin:SKIN};
  }
  function* replay(name){
    const doll=makeDoll(name),initial=sleeve.measure(doll,null),samples=[initial];
    let peakRatio=sleeve.ratio(doll),peakRatioTick=0;
    yield {doll,frame:initial};
    while(doll.tick<STAGE.ticks){
      doll.step();
      const ratio=sleeve.ratio(doll);
      if(ratio>peakRatio){peakRatio=ratio;peakRatioTick=doll.tick;}
      if(doll.tick%audit.SAMPLE===0||doll.tick===STAGE.ticks){
        const f=sleeve.measure(doll,initial);samples.push(f);yield {doll,frame:f};
      }
    }
    const phase=audit.stageSummary(STAGE.name,samples);
    const final=samples.at(-1);
    const failures=[];
    if(phase.firstFailure)failures.push({tick:phase.firstFailure.tick,reason:phase.firstFailure.reason});
    if(!phase.settled)failures.push({tick:final.tick,reason:'static hold did not settle'});
    if(peakRatio>1.35)failures.push({tick:peakRatioTick,reason:'every-tick edge extension exceeds 35%'});
    final.sides.forEach((side,i)=>{
      if(Math.abs(side.rootY)>.10||side.rootEdgesNear<1)failures.push({tick:final.tick,reason:`${i===0?'left':'right'} neck root fit failed`});
    });
    function displacement(f){
      return {hem:delta(f.hem.relative,initial.hem.relative),neck:f.sides.map((side,i)=>delta(side.center,initial.sides[i].center)),
        cuffs:f.cuffs.map((c,i)=>delta(c.center,initial.cuffs[i].center)),com:delta(f.com,initial.com)};
    }
    const marks=[initial,final].map(f=>({tick:f.tick,pose:f.pose,hem:f.hem,neck:f.sides,tiltY:f.tiltY,tiltDegrees:f.tiltDegrees,cuffs:f.cuffs,com:f.com,displacement:displacement(f)}));
    const result={name,accepted:failures.length===0,failures,phase,maxTickRatio:round(peakRatio),maxTickRatioTick:peakRatioTick,marks,
      peakHemDrop:round(Math.min(...samples.map(f=>f.hem.relative[1]-initial.hem.relative[1]))),
      peakNeckDrop:[0,1].map(i=>round(Math.min(...samples.map(f=>f.sides[i].center[1]-initial.sides[i].center[1])))),
      peakNeckMotion:[0,1].map(i=>round(Math.max(...samples.map(f=>norm(displacement(f).neck[i]))))),
      tiltRangeDegrees:[round(Math.min(...samples.map(f=>f.tiltDegrees))),round(Math.max(...samples.map(f=>f.tiltDegrees)))],
      minimumHemY:round(Math.min(...samples.map(f=>f.hem.rangeY[0]))),minimumNeckY:round(Math.min(...samples.map(f=>f.neck.rangeY[0])))};
    yield {doll,result};
  }
  return {BODY_SPECS,STAGE,DT,makeDoll,garmentState,replay};
});
