(async function(){
  'use strict';
  const $=id=>document.getElementById(id),check=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const labels={'grow':'Growing','grown-settle':'Grown · settling','shrink':'Shrinking','return-settle':'Returned · settling','turn':'Turning 30°','raise':'Raising right arm to 75°','lower':'Lowering right arm','turn-return':'Returning turn'};
  const marks={size:[[300,'Start'],[660,'Grown'],[840,'Begin shrink'],[1200,'Original size'],[1380,'Recovered']],action:[[840,'Grown start'],[1200,'Turned'],[1440,'75° raise'],[2040,'Lowered'],[2400,'Begin shrink'],[2940,'Return · FIT FAIL']]};
  try{
    const raw=$('replay-data').textContent,identity=JSON.parse($('replay-identity').textContent),data=JSON.parse(raw);
    const checksum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
    check(checksum===identity.payloadSha256&&data.sourceSha===identity.sourceSha&&data.physicsSha===identity.physicsSha&&data.sourceFingerprint===identity.sourceFingerprint,'Replay identity mismatch');
    check(data.version===1&&data.sampleTicks===6&&data.dt===1/120&&data.physicsSha==='5bd590edc5f60d742788e247836d4148d56fbbd3','Unexpected physics source');
    const {topology,tracks}=data,vertices=topology.rest.length/3;
    check(Number.isInteger(vertices)&&vertices===290,'Unexpected topology');
    const ids=(rows,n)=>rows.every(row=>row.length===n&&row.every(v=>Number.isInteger(v)&&v>=0&&v<vertices));
    check(ids(topology.faces,3)&&ids(topology.seams,2),'Invalid topology');
    for(const [name,start,end] of [['size',300,1380],['action',840,2940]]){
      const track=tracks[name];check(track.frames.length===(end-start)/6+1,'Missing frames');
      for(let i=0;i<track.frames.length;i++){const f=track.frames[i];check(f.tick===start+i*6&&f.positions.length===vertices*3&&f.positions.every(Number.isFinite),'Invalid sample');}
      check(track.phases[0].start===start&&track.phases.at(-1).end===end&&track.phases.every((p,i)=>i===0||p.start===track.phases[i-1].end),'Invalid phase clock');
    }
    check(JSON.stringify(tracks.size.frames.find(f=>f.tick===840).positions)===JSON.stringify(tracks.action.frames[0].positions),'Grown fork mismatch');
    check(data.results.growth.fitPass&&data.results.shrink.fitPass&&data.results.shrink.exactTargetReturn&&!data.results.action.fitPass&&data.results.action.exactTargetReturn,'Unexpected disposition');
    let selected='size',current=300,playing=false,generation=0;
    const canvas=$('scene'),draw=SleeveRenderer(canvas,false,null,true,true);
    function paint(tick){
      const track=tracks[selected],sample=S992PlayerCore.sampleAt(track,tick);current=sample.tick;
      const input=S992Body.input(selected,current),phase=S992PlayerCore.phaseAt(track,current);
      S992Body.track=selected;draw(current,sample.positions,topology);
      $('timeline').value=String(current);$('timeline').setAttribute('aria-valuetext',`${labels[phase.name]}, ${input.growthPercent.toFixed(4)} percent`);
      $('clock').textContent=((current-track.frames[0].tick)*data.dt).toFixed(2)+' s';
      $('size').textContent='+'+input.growthPercent.toFixed(4)+'%';$('phase').textContent=labels[phase.name];
      $('phase').dataset.tick=String(current);$('phase').dataset.track=selected;
      if(!playing)$('play').textContent=current===track.frames.at(-1).tick?'Replay':'Play';
      if($('details').open)$('diagnostics').textContent=JSON.stringify({current:{track:selected,tick:current,phase:phase.name,poseDegrees:Object.fromEntries(Object.entries(input.pose).map(([k,v])=>[k,v*180/Math.PI])),growthPercent:input.growthPercent,interpolation:{lower:sample.lower,upper:sample.upper,fraction:sample.fraction}},evidence:data.evidence},null,2);
    }
    function stop(){playing=false;generation++;$('play').textContent=current===tracks[selected].frames.at(-1).tick?'Replay':'Play';}
    function select(name){
      stop();selected=name;S992Body.track=name;
      const track=tracks[name],start=track.frames[0].tick,end=track.frames.at(-1).tick;
      $('size-track').setAttribute('aria-pressed',String(name==='size'));$('action-track').setAttribute('aria-pressed',String(name==='action'));
      $('timeline').min=String(start);$('timeline').max=String(end);$('marks').replaceChildren();
      for(const [tick,label] of marks[name]){const button=document.createElement('button');button.textContent=label;button.dataset.tick=String(tick);button.onclick=()=>{stop();paint(tick);};$('marks').append(button);}
      const result=$('result');result.className='result '+(name==='size'?'pass':'fail');
      result.textContent=name==='size'?'Static growth and true shrink · numerical PASS':'FIT FAIL · first shoulder failure at tick 1338 (~60.4°); recovered fit incomplete';
      $('caption').textContent=name==='size'?'Scrub through the actual forward simulation, from settled start to grown state and back.':'Separate forward path from the grown state. Size holds during the turn and arm motion; shrink occurs afterwards.';
      paint(start);$('play').textContent='Play';
    }
    $('play').onclick=()=>{
      if(playing){stop();return;}
      const track=tracks[selected],end=track.frames.at(-1).tick;
      if(current>=end)paint(track.frames[0].tick);
      playing=true;const id=++generation,start=current;let time=null;$('play').textContent='Pause';
      function animate(now){if(!playing||id!==generation)return;if(time===null)time=now;paint(start+(now-time)/1000/data.dt);if(current>=end){stop();return;}requestAnimationFrame(animate);}
      requestAnimationFrame(animate);
    };
    $('timeline').oninput=()=>{stop();paint(Number($('timeline').value));};
    $('size-track').onclick=()=>select('size');$('action-track').onclick=()=>select('action');
    $('details').ontoggle=()=>{if($('details').open)paint(current);};window.addEventListener('resize',()=>paint(current));
    $('identity').textContent=JSON.stringify(identity,null,2);select('size');
    requestAnimationFrame(()=>requestAnimationFrame(()=>{for(const id of ['play','timeline','size-track','action-track'])$(id).disabled=false;$('phase').dataset.ready='true';$('timing').textContent=`Ready · ${Math.round(performance.now())} ms · offline precomputed`; }));
  }catch(error){$('error').textContent='Replay unavailable: '+error.message;}
})();
