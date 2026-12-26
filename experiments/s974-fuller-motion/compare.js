/* One shared playback clock; the same paired generator governs admission. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id),trial=FullerMotion;
  const panels=[['original','scene','baseline-stats'],['fuller','candidate-scene','candidate-stats']].map(([name,canvas,stats])=>({name,canvas,stats,frames:[]}));
  const iterator=trial.replay();
  const marks={initial:0,settled:300,turned:540,prelift:660,raised:900,hold:1080,lowered:1320,release:1500};
  try{for(const p of panels)p.draw=SleeveRenderer($(p.canvas),true,trial.BODY_SPECS[p.name],trial.RETURN_ARM);}catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;return;}
  let current=0,playing=false,startTime=0,startFrame=0,ready=false,endFrame=0;
  function paint(index){
    if(panels.some(p=>!p.frames.length))return;
    current=Math.max(0,Math.min(Math.min(...panels.map(p=>p.frames.length))-1,index));
    for(const p of panels){
      const i=Math.floor(current),a=p.frames[i],b=p.frames[Math.min(i+1,p.frames.length-1)],t=current-i;
      p.draw(a.metric.tick+(b.metric.tick-a.metric.tick)*t,a.positions.map((v,k)=>v+(b.positions[k]-v)*t),p.topology);
      const f=a.metric,pre=p.frames.find(s=>s.metric.tick===660)?.metric,initial=p.frames[0].metric;
      const reference=f.tick>=660?pre:initial;
      const entries=[['Hem Y from '+(f.tick>=660?'pre-lift':'release'),(f.hem.relative[1]-reference.hem.relative[1]).toFixed(3)],
        ['Neck L/R Y from root',f.sides.map(s=>s.rootY.toFixed(3)).join(' / ')],
        ['Neck L/R Y change',f.sides.map((s,j)=>(s.center[1]-reference.sides[j].center[1]).toFixed(3)).join(' / ')],
        ['Neck tilt',f.tiltDegrees.toFixed(1)+'°'],['Body crossings V/E/F',Object.values(f.solid).map(v=>v.crossings).join(' / ')],
        ['Self crossing / touch',`${f.self.transverse+f.self.coplanar} / ${f.self.boundary}`],
        ['Body / self clearance',`${f.solid.faces.clearanceLowerBound.toFixed(4)} / ${f.self.clearanceCapped.toFixed(4)}`],
        ['Max edge stretch',((f.maxRatio-1)*100).toFixed(1)+'%'],['Near-root edges L/R',f.sides.map(s=>s.rootEdgesNear).join(' / ')]];
      $(p.stats).replaceChildren(...entries.map(([label,value])=>{const s=document.createElement('span'),b=document.createElement('strong');s.textContent=label;b.textContent=value;s.appendChild(b);return s;}));
    }
    const tick=current*DollAudit.SAMPLE;
    const pose=DollCloth.pose(tick,trial.RETURN_ARM);
    $('time').value=String(Math.round(current));$('clock').textContent=(tick*trial.DT).toFixed(2)+' s';
    if(ready)$('stage').textContent=`${tick===0?'Initial release':tick<=300?'Gravity + settling':tick<=660?'30° turn + settling':tick<=1080?'Raise + hold':'Lower + recovery'} · yaw ${(pose.yaw*180/Math.PI).toFixed(1)}° · right arm ${(pose.arm*180/Math.PI).toFixed(1)}°`;
  }
  function generate(){
    try{
      const event=iterator.next().value;
      if(event.kind==='sample'){
        event.states.forEach((s,i)=>{
          const p=panels[i];p.topology??=s.doll;
          p.frames.push({positions:Array.from(s.doll.positions),metric:s.frames.at(-1)});
        });
        $('stage').textContent=`Generating matched simulations · ${(event.tick*trial.DT).toFixed(2)} s`;
        if(event.tick===0)paint(0);
      }else if(event.kind==='result'){
        const summary=event.summary;
        ready=true;endFrame=summary.endTick/DollAudit.SAMPLE;
        $('time').max=String(endFrame);
        for(const id of ['play','time','end'])$(id).disabled=false;
        for(const [id,tick] of Object.entries(marks))$(id).disabled=tick>summary.endTick;
        $('result').dataset.summary=JSON.stringify(summary);
        $('result').textContent=summary.bodies.map((b,i)=>`${i?'Fuller body':'Original body'} · ${b.phases.map(p=>p.pass?'PASS':'FAIL').join(' / ')} · ${b.hemRise===null?'75° hold not reached':'75° hem rise '+b.hemRise.toFixed(7)+' · hold neck tilt '+b.holdTiltDegrees.toFixed(2)+'°'} · maximum edge extension ${((b.maxTickRatio-1)*100).toFixed(2)}%${b.phases.filter(p=>!p.pass).flatMap(p=>p.failures.map(f=>`\n${f.reason} at tick ${f.tick}`)).join('')}`).join('\n')+`\n${summary.accepted?'All four stages passed.':'Stopped at first failed stage at '+(summary.endTick*trial.DT).toFixed(2)+' s.'}`;
        paint(0);return;
      }
      setTimeout(generate,0);
    }catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;}
  }
  function stop(){playing=false;$('play').textContent='Play';}
  function animate(now){
    if(!playing)return;
    if(!startTime)startTime=now;
    paint(startFrame+(now-startTime)/1000/(DollAudit.SAMPLE*trial.DT));
    if(current>=endFrame){stop();$('play').textContent='Replay';return;}
    requestAnimationFrame(animate);
  }
  $('play').onclick=()=>{
    if(playing){stop();return;}
    if(current>=endFrame)paint(0);
    startFrame=current;startTime=0;playing=true;$('play').textContent='Pause';requestAnimationFrame(animate);
  };
  $('time').oninput=()=>{stop();paint(Number($('time').value));};
  for(const [id,tick] of Object.entries(marks))$(id).onclick=()=>{stop();paint(tick/DollAudit.SAMPLE);};
  $('end').onclick=()=>{stop();paint(endFrame);};
  window.addEventListener('resize',()=>paint(current));
  setTimeout(generate,0);
})();
