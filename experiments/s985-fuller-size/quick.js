/* Offline, precomputed, two-cut player. No physics runs in the browser. */
(async function(){
  'use strict';
  const $=id=>document.getElementById(id),check=(condition,reason)=>{if(!condition)throw new Error(reason);};
  const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
  const finite=Number.isFinite,buttons=Array.from(document.querySelectorAll('[data-tick]'));
  const stageEnds=[300,660,1080,1500],names=['reference','graded'];
  try{
    const text=$('replay-data').textContent,identity=JSON.parse($('replay-identity').textContent);
    check(hex(identity.sourceSha,40)&&hex(identity.sourceFingerprint,64)&&hex(identity.payloadSha256,64),'invalid source identity');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    check(actual===identity.payloadSha256,'replay checksum mismatch');
    const data=JSON.parse(text);
    check(data.version===1&&data.sourceSha===identity.sourceSha&&data.sourceFingerprint===identity.sourceFingerprint,'stale or unsupported replay');
    check(data.returnArm===true&&data.dt===DollCloth.DT&&data.sampleTicks===6,'unexpected replay clock');
    check(JSON.stringify(data.body)===JSON.stringify({torso:[.54,.76,.29],chest:[.60,.39,.285]}),'unexpected body');
    check(JSON.stringify(data.phases.map(p=>p.ticks))===JSON.stringify([300,360,420,420]),'unexpected motion phases');
    check(data.cuts.length===2&&data.summary.length===2,'missing comparison cut');
    for(let i=0;i<2;i++){
      const cut=data.cuts[i],summary=data.summary[i];
      check(cut.name===names[i]&&summary.name===names[i],'unexpected cut identity');
      const {topology,frames,stages}=cut;
      check(stages.length>=1&&stages.length<=4&&summary.stages.length===stages.length,'invalid phase coverage');
      check(stages.every((s,j)=>s.phase===j+1&&s.start===(stageEnds[j-1]??0)&&s.end===stageEnds[j]&&
        s.pass===summary.stages[j].pass&&(j===stages.length-1||s.pass)),'unexpected phase admission');
      check(summary.endTick===stages.at(-1).end&&summary.accepted===(stages.length===4&&stages.every(s=>s.pass)),'invalid gate disposition');
      check((stages.length===4||!stages.at(-1).pass)&&summary.stages.every(s=>s.pass?s.firstGate===null:s.firstGate!==null),'incomplete or inconsistent phase record');
      check(frames.length===summary.endTick/data.sampleTicks+1,'missing replay samples');
      const width=frames[0].positions.length,vertices=width/3;
      check(Number.isInteger(vertices)&&vertices>0&&vertices<=65536,'invalid vertex count');
      const vertex=v=>Number.isInteger(v)&&v>=0&&v<vertices;
      const edges=(items,n)=>Array.isArray(items)&&items.every(ids=>Array.isArray(ids)&&ids.length===n&&ids.every(vertex));
      const ring=ids=>Array.isArray(ids)&&ids.length>=3&&ids.every(vertex);
      check(edges(topology.faces,3)&&topology.faces.length>0&&edges(topology.seams,2)&&ring(topology.neck)&&ring(topology.hem)&&topology.cuffs.length===2&&topology.cuffs.every(ring),'invalid stitching topology');
      for(let j=0;j<frames.length;j++){
        const {positions,metric}=frames[j];
        check(positions.length===width&&positions.every(finite)&&metric.tick===j*data.sampleTicks,'invalid replay sample');
        check(metric.neckAbsolute.length===2&&metric.neckAbsolute.every(p=>p.length===3&&p.every(finite))&&finite(metric.tiltY)&&finite(metric.tiltDegrees)&&metric.hem.every(finite),'invalid neck or hem measures');
      }
      cut.draw=SleeveRenderer($(`${cut.name}-scene`),false,data.body,data.returnArm,true);
      const grade=cut.grade;
      $(`${cut.name}-grade`).textContent=`Chest ${grade.chestCircumference.toFixed(4)} · armholes ${grade.armholes.map(n=>n.toFixed(4)).join(' / ')}`;
      const failure=summary.stages.find(s=>!s.pass)?.firstGate;
      $(`${cut.name}-result`).textContent=`${summary.stages.map(s=>s.pass?'PASS':'FAIL').join(' / ')} · ${failure?`First breach ${failure.reason} at ${(failure.tick*data.dt).toFixed(2)} s; stopped ${(summary.endTick*data.dt).toFixed(2)} s`:'All four phases passed'}\n${summary.rightPeak===null?'Raise gate not reached':`Right neck peak ${summary.rightPeak.toFixed(4)} / .12 · tilt change ${summary.peakTilt.toFixed(4)} / .08 · held hem rise ${summary.hemRise.toFixed(4)}`}${summary.recovery?`\nRecovery neck L/R ${summary.recovery.neckline.map(n=>n.toFixed(4)).join(' / ')} · hem ${summary.recovery.hem.toFixed(4)}`:''}`;
    }
    check(JSON.stringify(data.cuts[0].topology)===JSON.stringify(data.cuts[1].topology),'comparison topology differs');
    const endFrame=Math.max(...data.cuts.map(c=>c.frames.length-1));
    let current=0,playing=false,startTime=0,startFrame=0;
    const fmt=n=>n.toFixed(4),xyz=p=>p.map(fmt).join(', ');
    function paint(index){
      current=Math.max(0,Math.min(endFrame,index));
      const tick=current*data.sampleTicks;
      const pose=DollCloth.pose(tick,data.returnArm);
      for(const cut of data.cuts){
        const clamped=Math.min(current,cut.frames.length-1),i=Math.floor(clamped),t=clamped-i;
        const a=cut.frames[i],b=cut.frames[Math.min(i+1,cut.frames.length-1)],f=a.metric;
        cut.draw(a.metric.tick+(b.metric.tick-a.metric.tick)*t,a.positions.map((v,k)=>v+(b.positions[k]-v)*t),cut.topology);
        const pre=(cut.frames[110]??cut.frames[0]).metric;
        const ref=f.tick>=660?pre:cut.frames[0].metric;
        const entries=[['Frame',(f.tick*data.dt).toFixed(2)+' s'+(clamped<current?' · stopped':'')],
          ['Hem Y change',fmt(f.hem[1]-ref.hem[1])],['Left neck XYZ',xyz(f.neckAbsolute[0])],['Right neck XYZ',xyz(f.neckAbsolute[1])],
          ['Neck tilt',f.tiltDegrees.toFixed(1)+'°'],['Right neck displacement',fmt(Math.hypot(...f.neckAbsolute[1].map((n,k)=>n-ref.neckAbsolute[1][k])))],
          ['Body crossings V/E/F',Object.values(f.bodyCrossings).join(' / ')],['Self crossing / touch',`${f.selfCrossings[0]+f.selfCrossings[1]} / ${f.selfCrossings[2]}`],
          ['Normal reversal / degenerate',`${f.orientation.sampleReversed} / ${f.orientation.degenerate}`],['Near-root edges L/R',f.nearRootEdges.join(' / ')]];
        $(`${cut.name}-stats`).replaceChildren(...entries.map(([label,value])=>{const s=document.createElement('span'),b=document.createElement('strong');s.textContent=label;b.textContent=value;s.appendChild(b);return s;}));
      }
      $('time').value=String(Math.round(current));$('clock').textContent=(tick*data.dt).toFixed(2)+' s';
      $('stage').textContent=`${tick<=300?'Release and settle':tick<=660?'Turn and hold':tick<=1080?'Raise and hold':'Lower and recover'} · yaw ${(pose.yaw*180/Math.PI).toFixed(1)}° · right arm ${(pose.arm*180/Math.PI).toFixed(1)}°`;
    }
    function stop(){playing=false;$('play').textContent='Play';}
    function animate(now){
      if(!playing)return;
      if(!startTime)startTime=now;
      paint(startFrame+(now-startTime)/1000/(data.sampleTicks*data.dt));
      if(current>=endFrame){stop();$('play').textContent='Replay';return;}
      requestAnimationFrame(animate);
    }
    $('play').onclick=()=>{
      if(playing){stop();return;}
      if(current>=endFrame)paint(0);
      startFrame=current;startTime=0;playing=true;$('play').textContent='Pause';requestAnimationFrame(animate);
    };
    $('time').oninput=()=>{stop();paint(Number($('time').value));};
    for(const button of buttons)button.onclick=()=>{stop();paint(Number(button.dataset.tick)/data.sampleTicks);};
    window.addEventListener('resize',()=>paint(current));
    $('source').textContent='Exact source '+identity.sourceSha;
    $('time').max=String(endFrame);
    paint(0);
    // The two animation frames yield to initial compositing. Report elapsed
    // navigation time on the actual file, with both canvases already drawn.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      $('play').disabled=false;$('time').disabled=false;
      for(const button of buttons)button.disabled=Number(button.dataset.tick)>endFrame*data.sampleTicks;
      const openMs=Math.round(performance.now());
      $('timing').textContent=`Ready in ${openMs} ms from navigation · offline, precomputed`;
      $('timing').dataset.openMs=String(openMs);
      $('stage').dataset.ready='true';
    }));
  }catch(error){
    $('stage').textContent='Replay rejected: '+error.message;
  }
})();
