'use strict';
const assert=require('node:assert/strict');

// Discrete observations only. The selected replay is a complete clone of
// the pre-tick state. All projectors operate normally on that clone, and its
// entire post-tick state must equal the independently advanced original.
function contactTrace(pinned,runtime,metrics) {
  const {add,sub,scale,dot,unit,yawPoint,toLocal,fromLocal}=pinned.api;
  const point=(p,id)=>Array.from(p.subarray(3*id,3*id+3));
  const norm=p=>Math.hypot(...p);
  const zero=()=>[0,0,0];
  const IDS=[186,187,188,208,209], WITNESS=208;
  const ids=new Set(IDS);
  const supportNames=new Set(['neck','upper chest','1 shoulder']);
  const marks=new Set([1200,1290,1326,1332,1334,1335,1338,1440,1527,1620,2040,2400,2760,2940]);
  const windows=[
    ['before-lift-slip',1200,1290],['approach',1291,1334],['first-breach',1335,1335],
    ['remaining-raise',1336,1439],['75-degree-hold',1440,1620],
    ['lower',1621,2040],['yaw-return',2041,2400],['shrink',2401,2760],['return-settle',2761,2940]
  ];
  const sampleProjection=tick=>tick>=1200&&tick<=2940&&
    (tick%6===0||marks.has(tick)||(tick>=1280&&tick<=1350)||(tick>=1440&&tick<=1620));
  const round=n=>Number(n.toFixed(7));
  const increment=(map,key,value=1)=>{map[key]=(map[key]??0)+value;};
  const vector=v=>v.map(round);
  const initMotion=()=>({tangent:zero(),tangentPath:0,shoulderFrame:zero(),steps:0,switches:0});
  const initCorrection=()=>({sum:zero(),path:0,updates:0});
  const initVertex=()=>({nearest:{},minGap:Infinity,maxGap:-Infinity,overGap:0,interior:0,
    componentMin:Array(6).fill(Infinity),motion:initMotion()});
  const groups=windows.map(([name,start,end])=>({name,start,end,count:0,
    witness:initVertex(),span:initVertex(),projections:{count:0,witnessContact:0,
      witnessSupportContact:0,witnessNearestContact:0,witnessNoContact:0,
      spanAnyContact:0,spanAnySupportContact:0,spanVertexContacts:0,
      witnessParts:{},spanParts:{},witnessCorrections:{},spanCorrections:{},armholeCorrections:{},
      peakArmholeSleeve:null}}));
  const landmarks=[];
  let active=null,latest=null,pending=null,lastTick=null,replayCount=0;
  const originalDistance=pinned.cloth.projectDistance;
  const originalSelf=pinned.cloth.projectSelfContacts;

  function collect(map,key,delta) {
    const size=norm(delta);
    if(size===0)return;
    const value=map[key]??=initCorrection();
    value.sum=add(value.sum,delta);
    value.path+=size;
    value.updates++;
  }
  function delta(array,id,before) {return sub(point(array,id),before);}
  function readSelected(array,selected) {
    return selected.map(id=>[id,point(array,id)]);
  }
  function recordSelected(array,before,category) {
    for(const [id,p] of before)collect(active.collar[id],category,delta(array,id,p));
  }
  const observedIntegration=runtime.integration({...pinned,cloth:{...pinned.cloth,
    projectDistance(array,mass,constraint,alpha) {
      const collar=active.collarConstraints.get(constraint);
      const armhole=active.armholeConstraints.get(constraint);
      const before=collar?readSelected(array,collar.ids):null;
      const armBefore=armhole?readSelected(array,armhole.ids):null;
      originalDistance(array,mass,constraint,alpha);
      if(before)recordSelected(array,before,collar.category);
      if(armBefore)for(const [id,p] of armBefore)
        collect(active.armhole,armhole.category,delta(array,id,p));
    },
    projectSelfContacts(array,previous,mass,faces) {
      const before=readSelected(array,IDS);
      originalSelf(array,previous,mass,faces);
      recordSelected(array,before,'self');
    }
  }});

  function shadowContext(doll) {
    const collarConstraints=new Map(),armholeConstraints=new Map(),faces=new Map();
    const bodiceEnd=Math.max(...doll.neck);
    const rightLoop=doll.seams.slice(0,doll.seams.length/2);
    const rightSeam=new Set(rightLoop.flat());
    const seamKeys=new Set(rightLoop.map(([a,b])=>pinned.cloth.edgeKey(a,b)));
    for(const category of ['edges','bends'])for(const constraint of doll[category]) {
      const selected=[constraint.a,constraint.b].filter(id=>ids.has(id));
      if(selected.length)collarConstraints.set(constraint,{category,ids:selected});
    }
    for(const edge of doll.edges) {
      const [a,b]=[edge.a,edge.b];
      if(rightSeam.has(a)===rightSeam.has(b))continue;
      const seam=rightSeam.has(a)?a:b,other=seam===a?b:a;
      armholeConstraints.set(edge,{category:other>bodiceEnd?'sleeveStretchOnSeam':'bodiceStretchOnSeam',ids:[seam]});
    }
    const shared=doll.edges.filter(e=>e.opposite.length===2);
    assert.equal(shared.length,doll.bends.length);
    for(let i=0;i<shared.length;i++) {
      const edge=shared[i],bend=doll.bends[i];
      if(!seamKeys.has(pinned.cloth.edgeKey(edge.a,edge.b)))continue;
      assert.deepEqual(edge.opposite,[bend.a,bend.b]);
      const bodice=[bend.a,bend.b].filter(id=>id<=bodiceEnd);
      assert.equal(bodice.length,1);
      armholeConstraints.set(bend,{category:'seamBendOnBodice',ids:bodice});
    }
    for(const face of doll.faces) {
      const selected=face.filter(id=>ids.has(id));
      if(selected.length)faces.set(face,selected);
    }
    return {collarConstraints,armholeConstraints,faces,
      collar:Object.fromEntries(IDS.map(id=>[id,{}])),
      contacts:Object.fromEntries(IDS.map(id=>[id,{}])),armhole:{}};
  }

  function advance(name,doll,input,next,frozenAdvance) {
    const tick=doll.tick+1;
    if(name!=='gesture-shrink'||!sampleProjection(tick)) {
      frozenAdvance(doll,input,next);
      return;
    }
    const shadow=runtime.forkSettled(doll);
    // The original advances through the original solver and never calls
    // observation wrappers. Only the independent same-input shadow does.
    frozenAdvance(doll,input,next);
    active=shadowContext(shadow);
    const originalProject=shadow.project;
    assert.equal(Object.hasOwn(shadow,'project'),false);
    shadow.project=function(face,part) {
      const selected=active.faces.get(face);
      const before=selected?readSelected(this.positions,selected):null;
      originalProject.call(this,face,part);
      if(!before)return;
      recordSelected(this.positions,before,'body');
      for(const [id,p] of before)
        collect(active.contacts[id],part.name,delta(this.positions,id,p));
    };
    observedIntegration(shadow,input,next);
    delete shadow.project;
    assert.deepEqual(shadow,doll,'observed projection replay changed full solver state');
    replayCount++;
    pending={tick,collar:active.collar,contacts:active.contacts,armhole:active.armhole};
    active=null;
  }

  function componentMargins(p) {
    const {lateral,height,depth}=metrics.SHOULDER.bounds;
    return [p[0]-lateral[0],lateral[1]-p[0],p[1]-height[0],height[1]-p[1],
      p[2]-depth[0],depth[1]-p[2]];
  }
  function nearest(p,parts) {
    return parts.filter(part=>supportNames.has(part.name)).map(part=>({
      name:part.name,...metrics.closestBodyPoint(p,part)
    })).reduce((best,entry)=>entry.gap<best.gap?entry:best);
  }
  function framePoint(p,shoulder) {
    return shoulder.a.map(axis=>dot(sub(p,shoulder.c),axis));
  }
  function sampleVertex(doll,id,yaw,shoulder) {
    const p=point(doll.positions,id),local=yawPoint(p,-yaw);
    return {p,local,frame:framePoint(p,shoulder),components:componentMargins(local),
      nearest:nearest(p,doll.parts)};
  }
  function motion(previous,current,oldParts,newParts,yaw) {
    // Follow the same material point on the previously nearest ellipsoid
    // as its center, axes and radii move. Even when nearest identity changes,
    // use that prior support for this interval, and count the switch.
    const oldPart=oldParts.find(p=>p.name===previous.nearest.name);
    const newPart=newParts.find(p=>p.name===previous.nearest.name);
    const surface=toLocal(previous.nearest.point,oldPart);
    const transported=fromLocal(surface,newPart);
    const relative=sub(sub(current.p,previous.p),sub(transported,previous.nearest.point));
    const normal=unit(newPart.a.reduce((sum,axis,i)=>add(sum,scale(axis,surface[i]/newPart.radii[i])),zero()));
    const tangent=yawPoint(sub(relative,scale(normal,dot(relative,normal))),-yaw);
    return {tangent,tangentPath:norm(tangent),shoulderFrame:sub(current.frame,previous.frame),
      switches:Number(previous.nearest.name!==current.nearest.name)};
  }
  function accumulateVertex(stats,value,movement) {
    increment(stats.nearest,value.nearest.name);
    stats.minGap=Math.min(stats.minGap,value.nearest.gap);
    stats.maxGap=Math.max(stats.maxGap,value.nearest.gap);
    if(value.nearest.gap>metrics.SHOULDER.maxSupportGap)stats.overGap++;
    if(value.nearest.interior)stats.interior++;
    stats.componentMin=stats.componentMin.map((v,i)=>Math.min(v,value.components[i]));
    if(movement) {
      stats.motion.steps++;
      stats.motion.tangent=add(stats.motion.tangent,movement.tangent);
      stats.motion.tangentPath+=movement.tangentPath;
      stats.motion.shoulderFrame=add(stats.motion.shoulderFrame,movement.shoulderFrame);
      stats.motion.switches+=movement.switches;
    }
  }
  function mergeCorrections(target,source,yaw) {
    for(const [key,value] of Object.entries(source)) {
      const sum=target[key]??=initCorrection();
      sum.sum=add(sum.sum,yawPoint(value.sum,-yaw));
      sum.path+=value.path;
      sum.updates+=value.updates;
    }
  }
  function summarizeCorrections(source) {
    return Object.fromEntries(Object.entries(source).map(([key,value])=>[key,
      {netBodyAxes:vector(value.sum),sumCorrectionMagnitudes:round(value.path),updates:value.updates}]));
  }
  function recordProjection(group,values,yaw,tick) {
    const p=group.projections;
    assert.equal(pending.tick,tick);
    p.count++;
    const witnessParts=Object.keys(pending.contacts[WITNESS]);
    if(witnessParts.length)p.witnessContact++;else p.witnessNoContact++;
    if(witnessParts.some(name=>supportNames.has(name)))p.witnessSupportContact++;
    if(witnessParts.includes(values[WITNESS].nearest.name))p.witnessNearestContact++;
    for(const name of witnessParts)increment(p.witnessParts,name);
    let spanContact=false,spanSupport=false;
    for(const id of IDS) {
      const parts=Object.keys(pending.contacts[id]);
      if(parts.length){spanContact=true;p.spanVertexContacts++;}
      if(parts.some(name=>supportNames.has(name)))spanSupport=true;
      for(const name of parts)increment(p.spanParts,name);
      mergeCorrections(p.spanCorrections,pending.collar[id],yaw);
    }
    if(spanContact)p.spanAnyContact++;
    if(spanSupport)p.spanAnySupportContact++;
    mergeCorrections(p.witnessCorrections,pending.collar[WITNESS],yaw);
    mergeCorrections(p.armholeCorrections,pending.armhole,yaw);
    const sleeve=pending.armhole.sleeveStretchOnSeam?.path??0;
    if(!p.peakArmholeSleeve||sleeve>p.peakArmholeSleeve.sumCorrectionMagnitudes)
      p.peakArmholeSleeve={tick,sumCorrectionMagnitudes:sleeve};
    const parts=Object.fromEntries(IDS.map(id=>[id,Object.keys(pending.contacts[id])]));
    const witnessContact={};
    mergeCorrections(witnessContact,pending.contacts[WITNESS],yaw);
    const witnessCorrections={};
    mergeCorrections(witnessCorrections,pending.collar[WITNESS],yaw);
    const armholeCorrections={};
    mergeCorrections(armholeCorrections,pending.armhole,yaw);
    return {parts,witnessContact:summarizeCorrections(witnessContact),
      witnessCorrections:summarizeCorrections(witnessCorrections),
      armholeCorrections:summarizeCorrections(armholeCorrections)};
  }
  function observe(name,doll,phase,provider,view) {
    const tick=doll.tick;
    if(name!=='gesture-shrink'||tick<1200||tick===lastTick)return;
    assert.ok(lastTick===null?tick===1200:tick===lastTick+1);
    const group=groups.find(g=>tick>=g.start&&tick<=g.end);
    const yaw=provider.at(tick).pose.yaw;
    const shoulder=doll.parts.find(part=>part.name==='1 shoulder');
    const actual=view.metrics.shoulders(doll,view.metrics.localPositions(doll))[1];
    assert.deepEqual(actual.materialVertices,IDS);
    const values=Object.fromEntries(IDS.map(id=>[id,sampleVertex(doll,id,yaw,shoulder)]));
    const movements={};
    for(const id of IDS) {
      if(latest)movements[id]=motion(latest.values[id],values[id],latest.parts,doll.parts,yaw);
      accumulateVertex(group.span,values[id],movements[id]);
    }
    accumulateVertex(group.witness,values[WITNESS],movements[WITNESS]);
    group.count++;
    const projected=sampleProjection(tick)?recordProjection(group,values,yaw,tick):null;
    if(marks.has(tick)) {
      assert.ok(projected);
      landmarks.push({tick,armDegrees:round(provider.at(tick).pose.arm*180/Math.PI),
        rightMargin:actual.margin,spanEnvelopeMargin:actual.envelopeMargin,
        spanSupportMargin:actual.supportMargin,witness: {
          components:vector(values[WITNESS].components),nearest:values[WITNESS].nearest.name,
          gap:round(values[WITNESS].nearest.gap),
          relativeTangent:movements[WITNESS]?vector(movements[WITNESS].tangent):null},
        span:IDS.map(id=>({id,nearest:values[id].nearest.name,gap:round(values[id].nearest.gap),
          contactParts:projected.parts[id]})),
        witnessContact:projected.witnessContact,witnessCorrections:projected.witnessCorrections,
        armholeCorrections:projected.armholeCorrections});
    }
    pending=null;
    latest={values,parts:doll.parts};
    lastTick=tick;
  }

  function summarizeStats(stats,divisor) {
    return {nearestObservations:stats.nearest,minGap:round(stats.minGap),maxGap:round(stats.maxGap),
      overSupportGap:stats.overGap,interior:stats.interior,componentMin:vector(stats.componentMin),
      motion:{steps:stats.motion.steps,supportSwitches:stats.motion.switches,
        netTangentBodyAxes:vector(scale(stats.motion.tangent,1/divisor)),
        tangentPath:round(stats.motion.tangentPath/divisor),
        netMovingShoulderAxes:vector(scale(stats.motion.shoulderFrame,1/divisor))}};
  }
  function finish() {
    assert.equal(lastTick,2940);
    assert.equal(groups.reduce((sum,g)=>sum+g.count,0),1741);
    for(const group of groups)assert.equal(group.count,group.end-group.start+1);
    const expected=Array.from({length:1741},(_,i)=>1200+i).filter(sampleProjection).length;
    assert.equal(replayCount,expected);
    assert.equal(groups.reduce((sum,g)=>sum+g.projections.count,0),expected);
    assert.equal(landmarks.length,marks.size);
    return {observedSolvedTicks:1741,exactShadowStepMatches:replayCount,landmarkCount:landmarks.length,
      componentOrder:['medial','lateral','lower','upper','back','front'],
      tangentConvention:'advect previous nearest ellipsoid material point, remove its motion, project relative displacement to its tangent; switches counted',
      projectionConvention:'actual nonzero per-vertex position corrections during instrumented same-step replay; no force',
      windows:groups.map(g=>({name:g.name,start:g.start,end:g.end,count:g.count,
        witness:summarizeStats(g.witness,1),span:summarizeStats(g.span,IDS.length),
        projections:{...g.projections,witnessCorrections:summarizeCorrections(g.projections.witnessCorrections),
          spanCorrections:summarizeCorrections(g.projections.spanCorrections),
          armholeCorrections:summarizeCorrections(g.projections.armholeCorrections)}})),landmarks};
  }
  return {advance,observe,finish};
}
module.exports={contactTrace};
