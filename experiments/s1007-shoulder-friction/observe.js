'use strict';
const assert=require('node:assert/strict');
const IDS=[186,187,188,208,209];
const WITNESS=208;
const SUPPORT=new Set(['neck','upper chest','1 shoulder']);
const windows=[
  ['before-lift-slip',1200,1290],['approach',1291,1334],['first-breach-control',1335,1335],
  ['remaining-raise',1336,1439],['75-degree-hold',1440,1620],
  ['lower',1621,2040],['yaw-return',2041,2400],['shrink',2401,2760],['return-settle',2761,2940]
];
function observeContact(pinned,metrics) {
  const {sub,add,scale,dot,unit,yawPoint,toLocal,fromLocal}=pinned.api;
  const point=(p,id)=>Array.from(p.subarray(3*id,3*id+3));
  const norm=v=>Math.hypot(...v),zero=()=>[0,0,0];
  const round=n=>Number(n.toFixed(7));
  const vector=v=>v.map(round);
  const phases=new Map();
  let previousVertices=null,lastMotion=null,gesturePrevious=null;
  const groups=windows.map(([name,start,end])=>({name,start,end,count:0,
    witness:{net:zero(),path:0,motionChanges:0,motionChangeSquared:0,steps:0,maxGap:0,active:0,nearest:{}},
    span:{net:zero(),path:0,motionChanges:0,motionChangeSquared:0,steps:0,maxGap:0,active:0,nearest:{}}}));
  function closest(p,parts) {
    return parts.filter(part=>SUPPORT.has(part.name)).map(part=>({
      name:part.name,...metrics.closestBodyPoint(p,part)
    })).reduce((best,entry)=>entry.gap<best.gap?entry:best);
  }
  function relativeTangent(previous,current,oldParts,newParts,yaw) {
    // Same read-only metric as the accepted 51988046596 trace, including
    // the previous-nearest surface convention at identity transitions.
    const oldPart=oldParts.find(p=>p.name===previous.nearest.name);
    const newPart=newParts.find(p=>p.name===previous.nearest.name);
    const surface=toLocal(previous.nearest.point,oldPart);
    const transported=fromLocal(surface,newPart);
    const relative=sub(sub(current.p,previous.p),sub(transported,previous.nearest.point));
    const normal=unit(newPart.a.reduce((sum,axis,i)=>add(sum,scale(axis,surface[i]/newPart.radii[i])),zero()));
    return yawPoint(sub(relative,scale(normal,dot(relative,normal))),-yaw);
  }
  function integrateMotion(group,value,tangent,prior,active) {
    group.maxGap=Math.max(group.maxGap,value.nearest.gap);
    group.nearest[value.nearest.name]=(group.nearest[value.nearest.name]??0)+1;
    if(active)group.active++;
    if(!tangent)return;
    group.steps++;
    group.net=add(group.net,tangent);
    group.path+=norm(tangent);
    if(prior) {
      group.motionChanges++;
      group.motionChangeSquared+=norm(scale(sub(tangent,prior),1/pinned.api.DT))**2;
    }
  }
  function phaseStep(name,phase,doll,stats) {
    const key=name+'/'+phase.name;
    if(!phases.has(key))phases.set(key,{ticks:0,active:0,responses:0,capped:0,
      normalMagnitude:0,tangentMagnitude:0,maximumRatio:0,maximumCorrection:0,
      maximumNormalLeak:0,maximumOppositionDot:0,activeVertexFrames:0,activeChanges:0,
      maximumActiveChanges:0,previousComparisons:0});
    const p=phases.get(key);
    p.ticks++;
    for(const key of ['active','responses','capped','normalMagnitude','tangentMagnitude'])p[key]+=stats[key];
    for(const key of ['maximumRatio','maximumCorrection','maximumNormalLeak','maximumOppositionDot'])
      p[key]=Math.max(p[key],stats[key]);
    p.activeVertexFrames+=stats.vertices.reduce((sum,v)=>sum+v,0);
    if(previousVertices&&previousVertices.name===name&&previousVertices.tick===doll.tick-1) {
      const changes=stats.vertices.reduce((sum,v,i)=>sum+Number(v!==previousVertices.values[i]),0);
      p.activeChanges+=changes;
      p.maximumActiveChanges=Math.max(p.maximumActiveChanges,changes);
      p.previousComparisons++;
    }
    previousVertices={name,tick:doll.tick,values:stats.vertices};
  }
  function observe(name,doll,phase,provider,stats) {
    if(doll.tick>phase.start)phaseStep(name,phase,doll,stats);
    if(name!=='gesture-shrink'||doll.tick<1200||doll.tick===gesturePrevious?.tick)return;
    const tick=doll.tick,yaw=provider.at(tick).pose.yaw;
    assert.ok(gesturePrevious?tick===gesturePrevious.tick+1:tick===1200);
    const group=groups.find(g=>tick>=g.start&&tick<=g.end);
    group.count++;
    const values={},tangents={};
    for(const id of IDS) {
      const p=point(doll.positions,id);
      values[id]={p,nearest:closest(p,doll.parts)};
      const tangent=gesturePrevious?relativeTangent(gesturePrevious.values[id],values[id],
        gesturePrevious.parts,doll.parts,yaw):null;
      tangents[id]=tangent;
      const prior=lastMotion?.[id],active=stats?.vertices[id]===1;
      integrateMotion(group.span,values[id],tangent,prior,active);
      if(id===WITNESS)integrateMotion(group.witness,values[id],tangent,prior,active);
    }
    gesturePrevious={tick,parts:doll.parts,values};
    lastMotion=tangents;
  }
  function phaseReport(name,phase) {return phases.get(name+'/'+phase)??null;}
  function summarize(g,divisor) {
    return {steps:g.steps,netTangent:vector(scale(g.net,1/divisor)),tangentPath:round(g.path/divisor),
      maxGap:round(g.maxGap),active:g.active,nearest:g.nearest,
      tangentVelocityChangeRms:g.motionChanges?round(Math.sqrt(g.motionChangeSquared/g.motionChanges)):null};
  }
  function finish() {
    return groups.filter(g=>g.count).map(g=>({name:g.name,start:g.start,end:g.end,count:g.count,
      witness:summarize(g.witness,1),span:summarize(g.span,IDS.length)}));
  }
  return {observe,phaseReport,finish};
}
module.exports={observeContact};
