/* Offline precomputed comparison. Only the analytic body and renderer run. */
(async function(){
  'use strict';
  const $=id=>document.getElementById(id),check=(c,r)=>{if(!c)throw new Error(r);};
  const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
  const ends=[300,660,1080,1500],buttons=Array.from(document.querySelectorAll('[data-tick]'));
  const labels={reference:'Stage 1 rib reference',auto:'Automatically graded fuller body'};
  try{
    const text=$('replay-data').textContent,identity=JSON.parse($('replay-identity').textContent);
    check(hex(identity.sourceSha,40)&&hex(identity.sourceFingerprint,64)&&hex(identity.payloadSha256,64),'invalid source identity');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    const actual=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    check(actual===identity.payloadSha256,'replay checksum mismatch');
    const data=JSON.parse(text);
    check(data.version===1&&data.sourceSha===identity.sourceSha&&data.sourceFingerprint===identity.sourceFingerprint,'stale replay');
    check(data.returnArm===true&&data.dt===DollCloth.DT&&data.sampleTicks===6,'unexpected replay clock');
    check(JSON.stringify(data.measurements.baseBodySpec)===JSON.stringify({torso:[.54,.76,.29],chest:[.60,.39,.285]}),'unexpected reference body');
    check(JSON.stringify(data.phases.map(p=>p.ticks))===JSON.stringify([300,360,420,420]),'unexpected motion');
    check(data.historical.sha==='412148ca890c6e2ada8bcaed09834f4ffababe62'&&data.historical.run===51963448910&&
      data.historical.disposition==='FIT FAIL'&&data.advisory.rightNeckTravel===.12,'historical identity changed');
    check(data.reference.sha==='afa7b7112895dea07542b3bbdde8e406e1b3510e'&&data.reference.run===51966980758&&
      data.reference.disposition==='FIT FAIL'&&data.referenceIdentity.sourceSha===data.reference.sha&&
      data.referenceIdentity.payloadSha256==='1f85de88dbbf3ae2eb69d16c031e422179c413462cb1ca8008dee016dbfe16ee','invalid Stage 1 reference');
    check(data.cuts.length===2&&data.summary.length===2&&Boolean(data.comparison),'incomplete comparison evidence');
    const increase=data.measurements.body.auto;
    $('body-size').textContent=`Measured chest +${increase.chest.percentIncrease.toFixed(1)}% · waist +${increase.waist.percentIncrease.toFixed(1)}% · hip ${increase.hip.percentIncrease.toFixed(1)}%`;
    for(let i=0;i<data.cuts.length;i++){
      const cut=data.cuts[i],summary=data.summary[i],{topology,frames,stages}=cut;
      check(cut.name===['reference','auto'][i]&&summary.name===cut.name,'unexpected cut identity');
      check(JSON.stringify(cut.body)===JSON.stringify(i===0?data.measurements.baseBodySpec:data.measurements.newBodySpec),'body identity mismatch');
      check(stages.length>=1&&stages.length<=4&&summary.phases.length===stages.length,'invalid phase coverage');
      check(stages.every((s,j)=>s.phase===j+1&&s.start===(ends[j-1]??0)&&s.end<=ends[j]&&
        (j===stages.length-1||s.end===ends[j])&&s.pass===summary.phases[j].pass),'invalid stage record');
      check(summary.endTick===stages.at(-1).end&&summary.showPass===(stages.length===4&&stages.every(s=>s.pass)),
        'inconsistent fit disposition');
      check(frames.length===summary.endTick/data.sampleTicks+1,'missing samples');
      const width=frames[0].positions.length,vertices=width/3;
      check(Number.isInteger(vertices)&&vertices>0&&vertices<=65536,'invalid vertex count');
      const vertex=v=>Number.isInteger(v)&&v>=0&&v<vertices;
      const edges=(items,n)=>Array.isArray(items)&&items.every(ids=>Array.isArray(ids)&&ids.length===n&&ids.every(vertex));
      const ring=ids=>Array.isArray(ids)&&ids.length>=3&&ids.every(vertex);
      check(edges(topology.faces,3)&&topology.faces.length>0&&edges(topology.seams,2)&&ring(topology.neck)&&ring(topology.hem)&&
        topology.cuffs.length===2&&topology.cuffs.every(ring),'invalid topology');
      for(let j=0;j<frames.length;j++){
        const {positions,metric}=frames[j];
        check(positions.length===width&&positions.every(Number.isFinite)&&metric.tick===j*data.sampleTicks,'invalid sample');
        check(metric.shoulders.length===2&&metric.shoulders.every(s=>Number.isFinite(s.margin)),'missing shoulder measures');
      }
      cut.draw=SleeveRenderer($(`${cut.name}-scene`),false,cut.body,data.returnArm,true);
      const first=summary.firstFailure;
      $(`${cut.name}-result`).textContent=`${summary.showPass?'Show PASS':'Show FIT FAIL'} · ${first?`first: ${first.phaseName} at ${(first.tick*data.dt).toFixed(2)} s`:'all phases passed'}${summary.blocker?` · stopped at ${(summary.endTick*data.dt).toFixed(2)} s`:''}`;
    }
    check(JSON.stringify(data.cuts[0].topology)===JSON.stringify(data.cuts[1].topology),'comparison topology differs');
    $('summary').textContent=JSON.stringify({historical:data.historical,stage1:data.reference,advisory:data.advisory,measurements:data.measurements,summary:data.summary,
      patternChange:data.comparison},null,2);
    $('phase-evidence').textContent=JSON.stringify(data.cuts.map(c=>({cut:labels[c.name],phases:c.stages})),null,2);
    $('source').textContent=`Source ${identity.sourceSha} · payload ${actual}`;
    const endFrame=Math.max(...data.cuts.map(c=>c.frames.length-1));
    let current=0,playing=false,startTime=0,startFrame=0;
    function paint(index){
      current=Math.max(0,Math.min(endFrame,index));
      const tick=current*data.sampleTicks,pose=DollCloth.pose(tick,data.returnArm);
      const shown=[];
      for(const cut of data.cuts){
        const frame=Math.min(current,cut.frames.length-1),i=Math.floor(frame),t=frame-i;
        const a=cut.frames[i],b=cut.frames[Math.min(i+1,cut.frames.length-1)];
        cut.draw(a.metric.tick+(b.metric.tick-a.metric.tick)*t,a.positions.map((v,k)=>v+(b.positions[k]-v)*t),cut.topology);
        shown.push({cut:labels[cut.name],sample:a.metric,stopped:frame<current});
      }
      if($('details').open)$('sample').textContent=JSON.stringify(shown,null,2);
      $('time').value=String(Math.round(current));
      $('clock').textContent=(tick*data.dt).toFixed(2)+' s';
      const phase=tick<=300?'Release and settle':tick<=660?'Turn and hold':tick<=1080?'Raise and hold':'Lower and rest';
      $('stage').textContent=`${phase} · yaw ${(pose.yaw*180/Math.PI).toFixed(1)}° · right arm ${(pose.arm*180/Math.PI).toFixed(1)}°`;
    }
    function stop(){playing=false;$('play').textContent='Play';}
    function animate(now){
      if(!playing)return;
      if(!startTime)startTime=now;
      paint(startFrame+(now-startTime)/1000/(data.sampleTicks*data.dt));
      if(current>=endFrame){stop();$('play').textContent='Replay';return;}
      requestAnimationFrame(animate);
    }
    $('play').onclick=()=>{if(playing){stop();return;}if(current>=endFrame)paint(0);
      startFrame=current;startTime=0;playing=true;$('play').textContent='Pause';requestAnimationFrame(animate);};
    $('time').oninput=()=>{stop();paint(Number($('time').value));};
    for(const button of buttons)button.onclick=()=>{stop();paint(Number(button.dataset.tick)/data.sampleTicks);};
    $('details').ontoggle=()=>{if($('details').open)paint(current);};
    window.addEventListener('resize',()=>paint(current));
    $('time').max=String(endFrame);
    paint(0);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      $('play').disabled=false;$('time').disabled=false;
      for(const button of buttons)button.disabled=Number(button.dataset.tick)>endFrame*data.sampleTicks;
      const openMs=Math.round(performance.now());
      $('timing').textContent=`Ready in ${openMs} ms from navigation · offline, precomputed`;
      $('timing').dataset.openMs=String(openMs);$('stage').dataset.ready='true';
    }));
  }catch(error){$('stage').textContent='Replay rejected: '+error.message;}
})();
