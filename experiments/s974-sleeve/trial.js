/* Shared deterministic four-condition study. No serialized geometry. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('../s955-doll/doll.js'),require('../s955-doll/audit.js'));
  else root.SleeveTrial=factory(root.DollCloth,root.DollAudit);
})(globalThis,function(api,audit){
  'use strict';
  const {Doll,STAGES,DT,pose,yawPoint,add,sub,scale,dot,closest,toLocal}=api;
  const CONDITIONS=Object.freeze({
    baseline:{ease:false,material:'original'},
    armhole:{ease:true,material:'original'},
    knit:{ease:false,material:'knit'},
    combined:{ease:true,material:'knit'},
  });
  const PHASES=[...STAGES,{name:'Right arm lower 75° to 32° + recovery',ticks:420}];
  const norm=p=>Math.hypot(...p),round=n=>Number(n.toFixed(7));
  const mean=points=>scale(points.reduce(add,[0,0,0]),1/points.length);
  const point=(p,v)=>Array.from(p.subarray(3*v,3*v+3));
  const delta=(a,b)=>sub(a,b).map(round);
  const max=values=>Math.max(...values),min=values=>Math.min(...values);
  function measure(doll,initial){
    const f=audit.frame(doll,initial);
    const yaw=f.pose.yaw,local=v=>yawPoint(point(doll.positions,v),-yaw);
    const support=doll.parts.filter(p=>['neck','upper chest'].includes(p.name));
    const sides=[-1,1].map(sign=>{
      // Material halves are fixed by index even after the neckline moves.
      const onSide=v=>sign*point(doll.rest,v)[0]>=-1e-10;
      const ids=doll.neck.filter(onSide),center=mean(ids.map(local));
      const gaps=[];
      for(let i=0;i<doll.neck.length;i++){
        const a=doll.neck[i],b=doll.neck[(i+1)%doll.neck.length];
        if(!onSide(a)||!onSide(b)||Math.abs((local(a)[1]+local(b)[1])/2-.94)>.12)continue;
        const gap=min(support.map(p=>(closest([a,b].map(v=>toLocal(point(doll.positions,v),p))).rho-1)*p.minR));
        gaps.push(gap);
      }
      return {center:center.map(round),rootY:round(center[1]-.94),rootEdgesNear:gaps.filter(g=>g<=.025).length,rootClearance:gaps.length?round(min(gaps)):null};
    });
    const span=sub(sides[1].center,sides[0].center);
    const cuffs=doll.cuffs.map((ids,i)=>{
      const sign=i===0?1:-1,angle=sign===1?f.pose.arm:32*Math.PI/180;
      const center=mean(ids.map(local)),axis=[sign*Math.sin(angle),-Math.cos(angle),0];
      return {side:sign,center:center.map(round),axial:round(dot(sub(center,[sign*.48,.65,0]),axis))};
    });
    return {...f,sides,tiltY:round(span[1]),tiltDegrees:round(Math.atan2(span[1],Math.hypot(span[0],span[2]))*180/Math.PI),cuffs};
  }
  function ratio(doll){
    return max(doll.edges.map(e=>norm(sub(point(doll.positions,e.a),point(doll.positions,e.b)))/e.rest));
  }
  function* replay(condition){
    if(!Object.hasOwn(CONDITIONS,condition))throw new Error('unknown trial');
    const doll=new Doll({...CONDITIONS[condition],returnArm:true});
    const initial=measure(doll,null),all=[initial];
    yield {doll,frame:initial};
    let end=0;
    for(const phase of PHASES){
      const samples=[all.at(-1)];end+=phase.ticks;
      let maxTickRatio=ratio(doll);
      while(doll.tick<end){
        doll.step();maxTickRatio=Math.max(maxTickRatio,ratio(doll));
        if(doll.tick%audit.SAMPLE===0||doll.tick===end){
          const f=measure(doll,initial);samples.push(f);all.push(f);yield {doll,frame:f};
        }
      }
      const summary=audit.stageSummary(phase.name,samples);
      yield {doll,summary:{...summary,maxTickRatio:round(maxTickRatio),pass:summary.pass&&maxTickRatio<=1.35}};
    }
  }
  function judge(condition,frames,phases){
    const pre=frames.find(f=>f.tick===660),raised=frames.find(f=>f.tick===900),hold=frames.find(f=>f.tick===1080),recovery=frames.at(-1);
    const lifting=frames.filter(f=>f.tick>=660&&f.tick<=1080);
    const hemRise=f=>round(f.hem.relative[1]-pre.hem.relative[1]);
    const sideMotion=f=>f.sides.map((s,i)=>delta(s.center,pre.sides[i].center));
    const liftSidePeak=[0,1].map(i=>round(max(lifting.map(f=>norm(sideMotion(f)[i])))));
    const peakTilt=round(max(lifting.map(f=>Math.abs(f.tiltY-pre.tiltY))));
    const rootPass=[pre,hold].every(f=>f.sides.every(s=>Math.abs(s.rootY)<=.10&&s.rootEdgesNear>0));
    const recoveryDistances={hem:round(norm(delta(recovery.hem.relative,pre.hem.relative))),com:round(norm(delta(recovery.com,pre.com))),
      neckline:sideMotion(recovery).map(v=>round(norm(v))),cuffs:recovery.cuffs.map((c,i)=>round(norm(delta(c.center,pre.cuffs[i].center))))};
    const checks={allPhases:phases.length===4&&phases.every(p=>p.pass),hem:hemRise(hold)<=.1231&&hemRise(hold)>=-.05,
      neckline:rootPass&&liftSidePeak.every(v=>v<=.12)&&peakTilt<=.08,
      recovered:recoveryDistances.hem<=.05&&recoveryDistances.com<=.05&&recoveryDistances.neckline.every(v=>v<=.05)&&recoveryDistances.cuffs.every(v=>v<=.08)};
    const marks=[pre,raised,hold,recovery].map(f=>({tick:f.tick,armDegrees:round(f.pose.arm*180/Math.PI),hem:f.hem.relative,hemRise:hemRise(f),
      neck:f.sides,sideDisplacement:sideMotion(f),tiltY:f.tiltY,tiltDegrees:f.tiltDegrees,cuffs:f.cuffs,com:f.com}));
    return {condition,checks,accepted:Object.values(checks).every(Boolean),hemRise:hemRise(hold),peakHemRise:max(lifting.map(hemRise)),
      liftSidePeak,peakTilt,recoveryDistances,marks,maxTickRatio:max(phases.map(p=>p.maxTickRatio))};
  }
  return {CONDITIONS,PHASES,replay,judge,measure,ratio,DT};
});
