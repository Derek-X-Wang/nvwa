'use strict';

// In-memory data URL over Chrome's debugging pipe. No page files, screenshots,
// exported browser data, server, dependency installs, or network access.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {reconstruct,checksum}=require('../91-s986-wall-signal/interactive/reconstruct.js');

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function browserCheck(bundle,track,preflight=false) {
  const chrome=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>fs.existsSync(p));
  assert.ok(chrome,'No preinstalled Chromium browser on the standard runner');
  const profile=fs.mkdtempSync(path.join(fs.existsSync('/dev/shm')?'/dev/shm':os.tmpdir(),'wall-slider-'));
  const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',
    '--disable-sync','--no-first-run','--no-default-browser-check','--disable-component-update','--disable-extensions',
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=1280,900',
    `--user-data-dir=${profile}`,'--remote-debugging-pipe','about:blank'],{detached:true,stdio:['ignore','ignore','pipe','pipe','pipe']});
  const pending=new Map();let sequence=0,buffer='',stderr='',sessionId,externalRequests=0,stage='launch';
  const exited=new Promise(resolve=>child.once('exit',resolve));
  child.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-2000);});
  child.stdio[4].on('data',data=>{
    buffer+=data.toString();
    for(;;){
      const index=buffer.indexOf('\0');if(index<0)break;
      const answer=JSON.parse(buffer.slice(0,index));buffer=buffer.slice(index+1);
      if(answer.method==='Network.requestWillBeSent'&&answer.sessionId===sessionId&&/^https?:/i.test(answer.params.request.url))externalRequests++;
      if(!pending.has(answer.id))continue;
      const p=pending.get(answer.id);pending.delete(answer.id);clearTimeout(p.timer);
      if(answer.error)p.reject(Error(JSON.stringify(answer.error)));else p.resolve(answer.result);
    }
  });
  function call(method,params={},session){
    return new Promise((resolve,reject)=>{
      const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Chrome command timed out '+method));},20000);
      pending.set(id,{resolve,reject,timer});
      child.stdio[3].write(JSON.stringify({id,method,params,...(session?{sessionId:session}:{})})+'\0');
    });
  }
  async function evaluate(expression) {
    const response=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
    if(response.exceptionDetails)throw Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  async function ready(newerThan=0) {
    const start=Date.now();
    while(Date.now()-start<15000){
      let value;
      try{value=await evaluate('({time:performance.timeOrigin,status:window.wallSliderPlayback||null})');}catch{await wait(100);continue;}
      if(value.time>newerThan&&value.status?.error)throw Error(value.status.error);
      if(value.time>newerThan&&value.status?.firstVisibleMs!==null&&value.status?.firstVisibleMs!==undefined)return value;
      await wait(100);
    }
    throw Error('Offline browser did not render within readiness timeout');
  }
  const want=t=>checksum(reconstruct(track.samples,track.metadata.targets,track.metadata.stride,t));
  async function setSize(target) {
    const value=await evaluate(`(()=>{const slider=document.getElementById('size');slider.value=${JSON.stringify(String(target))};slider.dispatchEvent(new Event('input',{bubbles:true}));return {...window.wallSliderPlayback};})()`);
    assert.equal(value.size,target);assert.equal(value.checksum,want(target));
    return value;
  }
  try {
    const version=await call('Browser.getVersion');
    stage='navigate';
    const {targetId}=await call('Target.createTarget',{url:'about:blank'});
    ({sessionId}=await call('Target.attachToTarget',{targetId,flatten:true}));
    await call('Page.enable',{},sessionId);await call('Network.enable',{},sessionId);
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0},sessionId);
    await call('Page.bringToFront',{},sessionId);
    await call('Page.navigate',{url:'data:text/html;base64,'+Buffer.from(bundle.html).toString('base64')},sessionId);
    const initial=await ready();
    stage='initial';
    assert.equal(initial.status.size,1);assert.equal(initial.status.view,'45');assert.equal(initial.status.checksum,want(1));
    assert.ok(initial.status.firstVisibleMs<3000,JSON.stringify({gate:'offline first visible',ms:initial.status.firstVisibleMs}));
    assert.ok(initial.status.visibleSamples.lower>10&&initial.status.visibleSamples.upper>10,JSON.stringify({gate:'visible solids',counts:initial.status.visibleSamples}));
    stage='arbitrary stop and side';
    const mid=await setSize(2.333),side=await evaluate("(()=>{document.getElementById('side').click();return {...window.wallSliderPlayback};})()");
    assert.equal(side.view,'side');assert.deepEqual(side.camera,[0,1,0]);assert.equal(side.checksum,mid.checksum);
    await wait(250);
    const stopped=await evaluate('({...window.wallSliderPlayback})');
    assert.equal(stopped.size,2.333);assert.equal(stopped.checksum,mid.checksum);assert.equal(stopped.draws,side.draws);
    stage='reverse';
    const high=await setSize(3),reverse=await setSize(2.333),rest=await setSize(1);
    assert.equal(reverse.checksum,mid.checksum);assert.equal(rest.checksum,initial.status.checksum);
    const odd=await setSize(1.13729);
    stage='reload';
    await call('Page.reload',{ignoreCache:true},sessionId);
    const reload=await ready(initial.time);
    assert.equal(reload.status.size,1);assert.equal(reload.status.view,'45');assert.equal(reload.status.checksum,initial.status.checksum);
    assert.ok(reload.status.firstVisibleMs<3000);
    // Keep every original gate above. The new diagnostic runs only after
    // first-frame, stop, reversal and reload acceptance.
    if(!preflight){
      stage='shading readback';
      for(const target of [1,2.333,3]){
        await setSize(target);
        for(const view of ['front','side']){
          await evaluate(`document.getElementById('${view}').click()`);
          const evidence=await evaluate('window.wallShadingReadback()');
          assert.equal(evidence.target,target);
          assert.equal(evidence.view,view==='front'?'45':'side');
          assert.equal(evidence.control.checksum,want(target));
          assert.equal(evidence.candidate.checksum,want(target));
          assert.deepEqual(evidence.control.buffers.map(b=>[b.positionHash,b.vertices]),
            evidence.candidate.buffers.map(b=>[b.positionHash,b.vertices]));
          assert.equal(evidence.candidate.buffers.length,3);
          for(const i of [1,2]){
            assert.ok(evidence.control.buffers[i].normalRms>0);
            assert.ok(evidence.candidate.buffers[i].normalMax<=1e-6);
          }
          assert.ok(evidence.interior.every(v=>v.pixels>100&&v.changed>0&&v.edges>0&&
            Number.isFinite(v.controlGradientRms)&&Number.isFinite(v.candidateGradientRms)));
          console.log('SHADING_READBACK',JSON.stringify(evidence));
        }
      }
    }
    assert.equal(externalRequests,0);
    console.log(preflight?'BROWSER_PREFLIGHT':'BROWSER_PASS',JSON.stringify({browser:version.product,firstVisibleMs:initial.status.firstVisibleMs,
      firstDrawMs:initial.status.firstDrawMs,reloadFirstVisibleMs:reload.status.firstVisibleMs,bytes:bundle.bytes,
      visibleSamples:initial.status.visibleSamples,stopped:stopped.size,oddStop:odd.size,peak:high.size,reverse:true,reload:true,pureSide:true,externalRequests}));
  } catch(error) {
    console.error('BROWSER_FAILURE',JSON.stringify({stage,reason:String(error)}));
    throw Error('Hosted browser check at '+stage+': '+error.message+' '+stderr);
  } finally {
    for(const p of pending.values())clearTimeout(p.timer);
    // Kill the isolated browser process group, including profile-writing
    // subprocesses, before removing its temporary in-memory profile.
    try{process.kill(-child.pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
    await Promise.race([exited,wait(2000)]);
    try{process.kill(-child.pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}
    await wait(200);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  }
}

module.exports={browserCheck};
