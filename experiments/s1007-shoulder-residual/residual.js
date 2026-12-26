'use strict';
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');

// Passive observer. The live state is advanced only by the exact reference
// advance function. Every solver breakdown is read from a disposable clone of
// the complete pre-step state, and that clone must end exactly equal to live.
const CATEGORIES=['predictor','stretch','bend','self','normal','friction'];
const WINDOWS=[
  ['reference-quiet','initial-settle',241,300],
  ['pre-lift-quiet','gesture-shrink',1141,1200],
  ['raise-motion','gesture-shrink',1291,1440],
  ['hold-quiet','gesture-shrink',1561,1620],
  ['lower-motion','gesture-shrink',1621,1860],
  ['post-lower-quiet','gesture-shrink',1981,2040],
  ['final-quiet','gesture-shrink',2881,2940],
];
const MARKS=[1200,1260,1290,1302,1320,1335,1350,1380,1410,1440,1500,1560,1620,1645,
  1680,1740,1800,1860,1920,1980,2040,2160,2280,2400,2520,2640,2760,2820,2880,2940];
const BLOCKS=[['hold',[1440,1500,1560,1620]],['post-lower',[1860,1920,1980,2040]],
  ['final',[2760,2820,2880,2940]]];
const LANDMARKS={'initial-settle':[1,300],growth:[660,840],shrink:[1200,1380],
  'gesture-shrink':[841,1200,1335,1440,1620,1645,2040,2400,2760,2940]};
const RIGHT=[186,187,188,208,209];
const SINGLE=[186,188,198,200,208];
const FOCUS=['collarSides','garment'];

function residualTrace(emit) {
  let api,cloth,runtime,policy,model,pinned,observedIntegration,active=null;
  const conditions=new Map();
  const chains={observed:new Map(),unobserved:new Map()};
  const norm=v=>Math.hypot(...v);
  const num=n=>n===null?null:Number(n.toPrecision(8));
  const vec=v=>v.map(num);

  function bind(context) {
    ({pinned,runtime,policy,model}=context);
    api=pinned.api;cloth=pinned.cloth;
    observedIntegration=runtime.integration({...pinned,cloth:{...cloth,
      projectDistance(array,mass,constraint,alpha) {
        const a=3*constraint.a,b=3*constraint.b;
        const old=[array[a],array[a+1],array[a+2],array[b],array[b+1],array[b+2]];
        cloth.projectDistance(array,mass,constraint,alpha);
        const kind=active.bends.has(constraint)?'bend':'stretch';
        const da=[array[a]-old[0],array[a+1]-old[1],array[a+2]-old[2]];
        const db=[array[b]-old[3],array[b+1]-old[4],array[b+2]-old[5]];
        credit(kind,constraint.a,da);credit(kind,constraint.b,db);
        const ra=active.region[constraint.a],rb=active.region[constraint.b];
        if(ra!==rb) {
          accumulate(active.pulls,`${kind}:${rb}>${ra}`,da);
          accumulate(active.pulls,`${kind}:${ra}>${rb}`,db);
        }
      },
      projectSelfContacts(array,previous,mass,faces) {
        const old=array.slice();
        cloth.projectSelfContacts(array,previous,mass,faces);
        for(let id=0;id<mass.length;id++) {
          const d=[0,1,2].map(k=>array[3*id+k]-old[3*id+k]);
          if(d[0]||d[1]||d[2])credit('self',id,d);
        }
      }
    }});
  }
  function accumulate(map,key,delta) {
    const v=map[key]??=[0,0,0];
    for(let k=0;k<3;k++)v[k]+=delta[k];
  }
  function credit(kind,id,delta) {
    const entry=active.work[kind];
    for(let k=0;k<3;k++)entry.sum[3*id+k]+=delta[k];
    entry.path[id]+=norm(delta);
  }

  function digest(hash,doll) {
    for(const a of [doll.positions,doll.previous,doll.velocity])
      hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));
    const values=[doll.tick,doll.contact.up,doll.contact.total,doll.contact.faces];
    for(const list of [doll.edges,doll.bends])for(const e of list)values.push(e.rest,e.lambda);
    for(const p of doll.parts)values.push(...p.c,...p.radii,...p.a.flat(),...p.lo,...p.hi,p.minR);
    const packed=Float64Array.from(values);
    hash.update(Buffer.from(packed.buffer,packed.byteOffset,packed.byteLength));
  }
  function fingerprint(kind,mu,name,doll) {
    const key=`${mu}/${name}`,map=chains[kind];
    if(!map.has(key))map.set(key,{hash:createHash('sha256'),ticks:0,marks:{}});
    const chain=map.get(key);
    digest(chain.hash,doll);
    chain.ticks++;
    if(LANDMARKS[name].includes(doll.tick)) {
      const single=createHash('sha256');
      digest(single,doll);
      chain.marks[doll.tick]=single.digest('hex');
    }
  }

  function groupsOf(doll) {
    const n=doll.mass.length,all=Array.from({length:n},(_,i)=>i);
    const maxX=Math.max(...doll.neck.map(id=>Math.abs(doll.rest[3*id])));
    const side=sign=>doll.neck.filter(id=>sign*doll.rest[3*id]>=maxX*Math.cos(Math.PI/6)-1e-12);
    const right=side(1),left=side(-1);
    assert.deepEqual([...right].sort((a,b)=>a-b),RIGHT);
    assert.equal(left.length,5);
    const neck=new Set(doll.neck),bodiceEnd=Math.max(...doll.neck),leftStart=doll.cuffs[1][0];
    assert.ok(bodiceEnd<Math.min(...doll.cuffs[0])&&Math.min(...doll.cuffs[1])===leftStart);
    const region=all.map(id=>id>=leftStart?'leftSleeve':id>bodiceEnd?'rightSleeve':neck.has(id)?'neckRing':'body');
    const groups={collarSides:[...right,...left],collarRight:right,collarLeft:left};
    for(const name of ['neckRing','body','rightSleeve','leftSleeve'])groups[name]=all.filter(id=>region[id]===name);
    groups.garment=all;
    for(const id of SINGLE)groups['v'+id]=[id];
    return {groups,region};
  }
  function condition(mu,doll) {
    if(!conditions.has(mu))conditions.set(mu,{mu,...groupsOf(doll),track:new Map(),full:new Map(),
      windows:new Map(),replays:0,maximumClosure:0});
    return conditions.get(mu);
  }
  function local(doll,yaw) {
    const out=[];
    for(let id=0;id<doll.mass.length;id++)
      out.push(api.yawPoint(Array.from(doll.positions.subarray(3*id,3*id+3)),-yaw));
    return out;
  }
  function centroid(points,ids) {
    const sum=[0,0,0];
    for(const id of ids)for(let k=0;k<3;k++)sum[k]+=points[id][k];
    return sum.map(v=>v/ids.length);
  }

  function step(mu,name,live,input,next,advance) {
    const tick=live.tick+1,state=condition(mu,live);
    const window=WINDOWS.find(([,kase,start,end])=>kase===name&&tick>=start&&tick<=end);
    const shadow=window?runtime.forkSettled(live):null;
    advance(live,input,next);
    fingerprint('observed',mu,name,live);
    if(shadow)replay(state,window,shadow,live,input,next);
    if((name==='gesture-shrink'&&tick>=1140)||(name==='initial-settle'&&tick>=180)) {
      const points=local(live,input.pose.yaw),row={};
      for(const [key,ids] of Object.entries(state.groups))row[key]=centroid(points,ids);
      state.track.set(tick,row);
      if([300,1200,1620,2040,2940].includes(tick))state.full.set(tick,points);
    }
  }

  function replay(state,[label,,start,end],shadow,live,input,next) {
    const n=shadow.mass.length,before=shadow.positions.slice(),velocity=shadow.velocity.slice();
    const {DT}=api;
    active={bends:new Set(shadow.bends),region:state.region,pulls:{},parts:{},
      work:Object.fromEntries(CATEGORIES.map(c=>[c,{sum:new Float64Array(3*n),path:new Float64Array(n)}]))};
    for(let id=0;id<n;id++)credit('predictor',id,[velocity[3*id]*DT,
      (velocity[3*id+1]-shadow.gravity*DT)*DT,velocity[3*id+2]*DT]);
    const normal=api.Doll.prototype.project;
    const response=model.projectFor(state.mu,shadow.parts,model.freshStats(n));
    const read=(p,ids)=>ids.map(id=>[p[3*id],p[3*id+1],p[3*id+2]]);
    assert.equal(Object.hasOwn(shadow,'project'),false);
    shadow.project=function(ids,part) {
      // Read the original normal correction, restore the clone exactly, then
      // run the actual combined projector. Their difference is its friction.
      const old=read(this.positions,ids),contact={...this.contact};
      normal.call(this,ids,part);
      if(this.contact.faces===contact.faces)return;
      const middle=read(this.positions,ids);
      ids.forEach((id,j)=>{for(let k=0;k<3;k++)this.positions[3*id+k]=old[j][k];});
      this.contact=contact;
      response.call(this,ids,part);
      const last=read(this.positions,ids);
      ids.forEach((id,j)=>{
        for(const [kind,from,to] of [['normal',old,middle],['friction',middle,last]]) {
          const d=[0,1,2].map(k=>to[j][k]-from[j][k]);
          if(!d[0]&&!d[1]&&!d[2])continue;
          credit(kind,id,d);
          const byPart=active.parts[`${kind}:${part.name}`]??=new Float64Array(3*n);
          for(let k=0;k<3;k++)byPart[3*id+k]+=d[k];
        }
      });
    };
    observedIntegration(shadow,input,next);
    delete shadow.project;
    assert.deepEqual(shadow,live,'passive breakdown changed the complete step state');
    state.replays++;
    const {work,parts,pulls}=active;
    active=null;
    if(state.mu===0)assert.ok(work.friction.path.every(v=>v===0));
    let closure=0;
    for(let i=0;i<3*n;i++) {
      let sum=0;
      for(const c of CATEGORIES)sum+=work[c].sum[i];
      closure=Math.max(closure,Math.abs(live.positions[i]-before[i]-sum));
    }
    assert.ok(closure<1e-11,'categories do not account for the whole step');
    state.maximumClosure=Math.max(state.maximumClosure,closure);

    const yaw=input.pose.yaw,body=v=>api.yawPoint(v,-yaw);
    if(!state.windows.has(label))state.windows.set(label,{label,start,end,ticks:0,groups:{},parts:{},pulls:{},series:{},last:null});
    const w=state.windows.get(label);
    const gather=(array,ids)=>{
      const sum=[0,0,0];
      for(const id of ids)for(let k=0;k<3;k++)sum[k]+=array[3*id+k];
      return body(sum);
    };
    w.ticks++;
    const now={};
    for(const [name,ids] of Object.entries(state.groups)) {
      const g=w.groups[name]??=Object.fromEntries(CATEGORIES.map(c=>[c,{sum:[0,0,0],path:0}]));
      now[name]={};
      for(const c of CATEGORIES) {
        const v=gather(work[c].sum,ids);
        now[name][c]=v;
        for(let k=0;k<3;k++)g[c].sum[k]+=v[k];
        for(const id of ids)g[c].path+=work[c].path[id];
      }
    }
    for(const name of FOCUS) {
      (w.series[name]??=[]).push(now[name]);
      const target=w.parts[name]??={};
      for(const [key,array] of Object.entries(parts))accumulate(target,key,gather(array,state.groups[name]));
    }
    for(const [key,v] of Object.entries(pulls))accumulate(w.pulls,key,body(v));
    if(live.tick===end)w.last=now;
  }

  // Compact numeric aggregates only.
  function finishRaw(mu) {
    const state=conditions.get(mu);
    for(const [label,,start,end] of WINDOWS) {
      const w=state.windows.get(label);
      assert.equal(w.ticks,end-start+1);
      const mean=v=>vec(v.map(x=>x/w.ticks));
      emit('WINDOW',{mu,window:label,start,end,ticks:w.ticks,unit:'body-frame mean position correction per tick summed over group [x,y,z], then mean absolute correction',
        groups:Object.fromEntries(Object.entries(w.groups).map(([name,g])=>[name,{vertices:state.groups[name].length,
          ...Object.fromEntries(CATEGORIES.map(c=>[c,[...mean(g[c].sum),num(g[c].path/w.ticks)]]))}])),
        parts:Object.fromEntries(Object.entries(w.parts).map(([name,p])=>[name,
          Object.fromEntries(Object.entries(p).map(([key,v])=>[key,mean(v)]))])),
        crossRegion:Object.fromEntries(Object.entries(w.pulls).map(([key,v])=>[key,mean(v)]))});
    }
    emit('REPLAY',{mu,replays:state.replays,maximumClosure:state.maximumClosure});
  }
  const minus=(a,b)=>a.map((v,k)=>v-b[k]);
  const along=(v,d)=>v[0]*d[0]+v[1]*d[1]+v[2]*d[2];
  function directions(state) {
    const lift=minus(state.track.get(2040).collarSides,state.track.get(1200).collarSides);
    const total=minus(state.track.get(2940).collarSides,state.track.get(300).collarSides);
    return {lift:lift.map(v=>v/norm(lift)),total:total.map(v=>v/norm(total))};
  }
  function finishOffsets(mu) {
    const state=conditions.get(mu),d=directions(state),at=t=>state.track.get(t);
    const names=Object.keys(state.groups),pairs=[['lift',1200,2040,d.lift],['total',300,2940,d.total]];
    for(const [pair,from,to,direction] of pairs) {
      const a=state.full.get(from),b=state.full.get(to);
      const moved=b.map((p,id)=>minus(p,a[id]));
      emit('OFFSET',{mu,pair,from,to,residualDirection:vec(direction),
        groups:Object.fromEntries(names.map(name=>{
          const ids=state.groups[name],center=centroid(moved,ids);
          const rms=list=>Math.sqrt(list.reduce((s,v)=>s+along(v,v),0)/list.length);
          return [name,{offset:vec(center),along:num(along(center,direction)),
            rms:num(rms(ids.map(id=>moved[id]))),shapeRms:num(rms(ids.map(id=>minus(moved[id],center))))}];
        }))});
    }
    const formation={};
    for(const name of ['collarSides','v186','v188','v198','garment','body','rightSleeve','leftSleeve']) {
      const offset=t=>minus(at(t)[name],at(1200)[name]);
      const value=t=>along(offset(t),d.lift),final=value(2040);
      const reach={};
      for(const f of [.1,.5,.9]) {
        for(let t=1201;t<=2040;t++)if(value(t)/final>=f){reach[f]=t;break;}
      }
      let peak=1200;
      for(let t=1201;t<=2040;t++)if(value(t)>value(peak))peak=t;
      formation[name]={reach,peakTick:peak,peak:num(value(peak)),hold1620:num(value(1620)),post2040:num(final),
        loweringReturnedFraction:num(1-final/value(1620)),
        marks:MARKS.map(t=>[t,num(value(t)),num(offset(t)[0])])};
    }
    emit('FORMATION',{mu,convention:'marks are [tick, offset along lift residual, body-frame x offset], all from tick 1200',groups:formation});
    const quiet={};
    for(const [label,ticks] of BLOCKS) {
      const total=label==='final',r=(total?d.total:d.lift).map(v=>-v),base=total?300:1200;
      quiet[label]={};
      for(const name of ['collarSides','v188','garment']) {
        const end=ticks.at(-1),remaining=-along(minus(at(end)[name],at(base)[name]),r);
        const blocks=ticks.slice(1).map((t,i)=>{
          let path=0;
          for(let s=ticks[i]+1;s<=t;s++)path+=norm(minus(at(s)[name],at(s-1)[name]));
          const drift=minus(at(t)[name],at(ticks[i])[name]);
          return {from:ticks[i],to:t,restoringDrift:num(along(drift,r)),xDrift:num(drift[0]),path:num(path)};
        });
        const last=blocks.at(-1).restoringDrift/60;
        quiet[label][name]={remainingOffset:num(remaining),blocks,
          ticksToRecoverAtLastRate:last>0&&remaining>0?num(remaining/last):null};
      }
    }
    emit('QUIET',{mu,groups:quiet});
  }
  function finishBalance(mu) {
    const state=conditions.get(mu),d=directions(state),result={};
    for(const [label] of WINDOWS) {
      const w=state.windows.get(label);
      const r=(label==='reference-quiet'||label==='final-quiet'?d.total:d.lift).map(v=>-v);
      result[label]={};
      for(const name of FOCUS) {
        const rows=w.series[name].map(row=>{
          const p=Object.fromEntries(CATEGORIES.map(c=>[c,along(row[c],r)]));
          const other=CATEGORIES.filter(c=>c!=='friction').reduce((s,c)=>s+p[c],0);
          return {friction:p.friction,other,motion:other+p.friction,elastic:p.stretch+p.bend,p};
        });
        const mean=f=>rows.reduce((s,row)=>s+f(row),0)/rows.length;
        const budget=.30*w.groups[name].normal.path/w.ticks;
        result[label][name]={friction:num(mean(x=>x.friction)),nonFriction:num(mean(x=>x.other)),
          motion:num(mean(x=>x.motion)),elastic:num(mean(x=>x.elastic)),
          categories:Object.fromEntries(CATEGORIES.map(c=>[c,num(mean(x=>x.p[c]))])),
          opposedTicks:rows.filter(x=>x.other>0&&x.friction<0).length,ticks:rows.length,
          frictionBudget:num(budget),budgetUsed:mu===0?null:num(Math.abs(mean(x=>x.friction))/budget),
          exactLast:Object.fromEntries(CATEGORIES.map(c=>[c,num(along(w.last[name][c],r))]))};
      }
    }
    emit('BALANCE',{mu,convention:'positive points back to the pre-lift (or tick-300) position; corrections, not forces',windows:result});
    return result;
  }
  function verdict(off,on) {
    const classify=name=>{
      const post=on['post-lower-quiet'][name],pre=on['pre-lift-quiet'][name];
      if(post.opposedTicks>=.9*post.ticks&&post.budgetUsed>=.10&&post.nonFriction-pre.nonFriction>=.5*post.nonFriction)
        return 'identifiable non-friction correction toward pre-lift opposed by friction';
      if(post.budgetUsed<.02)return 'little net restoring correction';
      return 'inconclusive';
    };
    const drift={};
    for(const [mu,state] of conditions) {
      const d=directions(state).lift,at=t=>state.track.get(t).collarSides;
      const remaining=along(minus(at(2040),at(1200)),d),back=-along(minus(at(2040),at(1980)),d);
      drift[mu]={offset2040:num(remaining),returnedLast60:num(back),fraction:num(back/remaining)};
    }
    emit('VERDICT',{preregisteredRule:true,collarSides:classify('collarSides'),garment:classify('garment'),drift,
      frictionlessMotionCheck:{collarSides:off['post-lower-quiet'].collarSides.motion,garment:off['post-lower-quiet'].garment.motion},
      caution:'corrections depend on projection order; near-zero sums at rest are bookkeeping, not proof of cause'});
  }

  // The same complete schedule with no trace, audit, clone replay or observer.
  function unobserved(mu) {
    const doll=pinned.stage2.makeDoll('reference'),prepared=policy.build(pinned,doll);
    const advance=runtime.integration(pinned);
    const go=(live,name,provider,end)=>{
      while(live.tick<end) {
        const input=provider.at(live.tick+1);
        live.project=model.projectFor(mu,live.parts,model.freshStats(live.mass.length));
        advance(live,input,prepared.grade.at(input).targets);
        delete live.project;
        fingerprint('unobserved',mu,name,live);
      }
    };
    go(doll,'initial-settle',prepared.plain,300);
    go(doll,'growth',prepared.plain,840);
    go(runtime.forkSettled(doll),'shrink',prepared.plain,1380);
    go(runtime.forkSettled(doll),'gesture-shrink',prepared.motion,2940);
  }
  function compareChains() {
    const rows=[];
    assert.equal(chains.observed.size,8);
    assert.equal(chains.unobserved.size,8);
    for(const [key,a] of chains.observed) {
      const b=chains.unobserved.get(key),x=a.hash.digest('hex'),y=b.hash.digest('hex');
      rows.push({key,ticks:[a.ticks,b.ticks],chain:x,equal:x===y&&a.ticks===b.ticks&&
        JSON.stringify(a.marks)===JSON.stringify(b.marks),marks:a.marks});
    }
    emit('FINGERPRINT',{observedVersusUnobserved:rows});
    return rows.every(r=>r.equal)&&rows.reduce((s,r)=>s+r.ticks[0],0)===6960;
  }
  return {bind,step,finishRaw,finishOffsets,finishBalance,verdict,unobserved,compareChains};
}
module.exports={residualTrace};
