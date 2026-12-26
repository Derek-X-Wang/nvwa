/* The two procedural trials share a single playback clock. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id),trial=SleeveTrial;
  const condition=document.querySelector('[data-candidate]').dataset.candidate;
  const labels={armhole:'Armhole ease',knit:'Knit',combined:'Armhole ease + knit'};
  if(!Object.hasOwn(labels,condition))throw new Error('Missing valid candidate');
  $('candidate-label').textContent=labels[condition];
  const panels=[['baseline','scene','baseline-stats'],[condition,'candidate-scene','candidate-stats']].map(([name,canvas,stats])=>({name,canvas,stats,iterator:trial.replay(name),frames:[],phases:[],done:false}));
  try{for(const p of panels)p.draw=SleeveRenderer($(p.canvas),trial.CONDITIONS[p.name].material==='knit');}catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;return;}
  let current=0,playing=false,startTime=0,startFrame=0,ready=false;
  function paint(index){
    if(panels.some(p=>!p.frames.length))return;
    current=Math.max(0,Math.min(Math.min(...panels.map(p=>p.frames.length))-1,index));
    for(const p of panels){
      const i=Math.floor(current),a=p.frames[i],b=p.frames[Math.min(i+1,p.frames.length-1)],t=current-i;
      p.draw(a.metric.tick+(b.metric.tick-a.metric.tick)*t,a.positions.map((v,k)=>v+(b.positions[k]-v)*t),p.topology);
      const f=a.metric,pre=p.frames.find(s=>s.metric.tick===660)?.metric;
      const rise=pre?(f.hem.relative[1]-pre.hem.relative[1]).toFixed(3):'—';
      const entries=[['Hem Y from pre-lift',rise],['Neck L/R Y from root',f.sides.map(s=>s.rootY.toFixed(3)).join(' / ')],['Neck tilt',f.tiltDegrees.toFixed(1)+'°'],['Body / cloth crossings',`${f.solid.faces.crossings} / ${f.self.transverse+f.self.coplanar}`],['Max edge stretch',((f.maxRatio-1)*100).toFixed(1)+'%'],['Neck contact edges',f.sides.map(s=>s.rootEdgesNear).join(' / ')]];
      $(p.stats).replaceChildren(...entries.map(([label,value])=>{const s=document.createElement('span'),b=document.createElement('strong');s.textContent=label;b.textContent=value;s.appendChild(b);return s;}));
    }
    const tick=current*DollAudit.SAMPLE;
    $('time').value=String(Math.round(current));$('clock').textContent=(tick*trial.DT).toFixed(2)+' s';
    if(ready)$('stage').textContent=`${tick<=300?'Gravity + settling':tick<=660?'30° turn + settling':tick<=1080?'32° to 75° raise + hold':'75° to 32° lower + recovery'} · ${(DollCloth.pose(tick,true).arm*180/Math.PI).toFixed(1)}°`;
  }
  function generate(){
    try{
      for(const p of panels){
        if(p.done)continue;
        const item=p.iterator.next();p.done=item.done;
        if(!item.done){const e=item.value;p.topology??=e.doll;if(e.frame)p.frames.push({positions:Array.from(e.doll.positions),metric:e.frame});else p.phases.push(e.summary);}
      }
      if(panels.every(p=>p.done)){
        ready=true;
        for(const id of ['play','time','prelift','hold','release'])$(id).disabled=false;
        const results=panels.map(p=>trial.judge(p.name,p.frames.map(f=>f.metric),p.phases));
        $('result').dataset.accepted=String(results[1].accepted);
        $('result').textContent=panels.map((p,i)=>`${i?'Candidate':'Original'}: ${p.phases.map(s=>s.pass?'PASS':'FAIL').join(' / ')} · 75° hem rise ${results[i].hemRise.toFixed(5)} · fit ${results[i].accepted?'PASS':'FAIL'} · ${Object.entries(results[i].checks).filter(([,pass])=>!pass).map(([name])=>name).join(', ')||'all criteria met'}`).join('\n');
        paint(0);return;
      }
      const count=Math.min(...panels.map(p=>p.frames.length));
      $('stage').textContent=`Generating matched simulations · ${((count-1)*DollAudit.SAMPLE*trial.DT).toFixed(2)} s`;
      if(count===1)paint(0);
      setTimeout(generate,0);
    }catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;}
  }
  function stop(){playing=false;$('play').textContent='Play';}
  function animate(now){
    if(!playing)return;
    if(!startTime)startTime=now;
    paint(startFrame+(now-startTime)/1000/(DollAudit.SAMPLE*trial.DT));
    if(current>=250){stop();$('play').textContent='Replay';return;}
    requestAnimationFrame(animate);
  }
  $('play').onclick=()=>{
    if(playing){stop();return;}
    if(current>=250)paint(0);
    startFrame=current;startTime=0;playing=true;$('play').textContent='Pause';requestAnimationFrame(animate);
  };
  $('time').oninput=()=>{stop();paint(Number($('time').value));};
  for(const [id,tick] of [['prelift',660],['hold',1080],['release',1500]])$(id).onclick=()=>{stop();paint(tick/DollAudit.SAMPLE);};
  window.addEventListener('resize',()=>paint(current));
  setTimeout(generate,0);
})();
