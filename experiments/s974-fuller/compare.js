/* Shared clock for the original and fuller static-body trials. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id),trial=FullerTrial;
  const panels=[['original','scene','baseline-stats'],['fuller','candidate-scene','candidate-stats']].map(([name,canvas,stats])=>({name,canvas,stats,iterator:trial.replay(name),frames:[],done:false}));
  try{for(const p of panels)p.draw=SleeveRenderer($(p.canvas),true,trial.BODY_SPECS[p.name]);}catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;return;}
  let current=0,playing=false,startTime=0,startFrame=0,ready=false;
  const endFrame=trial.STAGE.ticks/DollAudit.SAMPLE;
  function paint(index){
    if(panels.some(p=>!p.frames.length))return;
    current=Math.max(0,Math.min(Math.min(...panels.map(p=>p.frames.length))-1,index));
    for(const p of panels){
      const i=Math.floor(current),a=p.frames[i],b=p.frames[Math.min(i+1,p.frames.length-1)],t=current-i;
      p.draw(a.metric.tick+(b.metric.tick-a.metric.tick)*t,a.positions.map((v,k)=>v+(b.positions[k]-v)*t),p.topology);
      const f=a.metric,initial=p.frames[0].metric;
      const entries=[['Hem Y from release',(f.hem.relative[1]-initial.hem.relative[1]).toFixed(3)],['Neck L/R Y from root',f.sides.map(s=>s.rootY.toFixed(3)).join(' / ')],['Neck tilt',f.tiltDegrees.toFixed(1)+'°'],['Body / cloth crossings',`${f.solid.faces.crossings} / ${f.self.transverse+f.self.coplanar}`],['Max edge stretch',((f.maxRatio-1)*100).toFixed(1)+'%'],['Neck proximity edges',f.sides.map(s=>s.rootEdgesNear).join(' / ')]];
      $(p.stats).replaceChildren(...entries.map(([label,value])=>{const s=document.createElement('span'),b=document.createElement('strong');s.textContent=label;b.textContent=value;s.appendChild(b);return s;}));
    }
    const tick=current*DollAudit.SAMPLE;
    $('time').value=String(Math.round(current));$('clock').textContent=(tick*trial.DT).toFixed(2)+' s';
    if(ready)$('stage').textContent=tick===0?'Initial release (before solving)':tick===trial.STAGE.ticks?'Settled static fit':'Static gravity settling';
  }
  function generate(){
    try{
      for(const p of panels){
        if(p.done)continue;
        const item=p.iterator.next();p.done=item.done;
        if(!item.done){const e=item.value;p.topology??=e.doll;if(e.frame)p.frames.push({positions:Array.from(e.doll.positions),metric:e.frame});else p.result=e.result;}
      }
      if(panels.every(p=>p.done)){
        ready=true;
        for(const id of ['play','time','initial','settled'])$(id).disabled=false;
        $('result').dataset.accepted=String(panels[1].result.accepted);
        $('result').textContent=panels.map((p,i)=>`${i?'Fuller body':'Original body'}: ${p.result.accepted?'PASS':'FAIL — partial static diagnostic'} · ${p.result.failures.map(f=>`${f.reason} at tick ${f.tick}`).join('; ')||'all static criteria met'} · maximum extension ${((p.result.maxTickRatio-1)*100).toFixed(2)}%`).join('\n');
        paint(0);return;
      }
      const count=Math.min(...panels.map(p=>p.frames.length));
      $('stage').textContent=`Generating matched static simulations · ${((count-1)*DollAudit.SAMPLE*trial.DT).toFixed(2)} s`;
      if(count===1)paint(0);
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
  $('initial').onclick=()=>{stop();paint(0);};
  $('settled').onclick=()=>{stop();paint(endFrame);};
  window.addEventListener('resize',()=>paint(current));
  setTimeout(generate,0);
})();
