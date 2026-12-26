'use strict';

// In-memory data URL over Chrome's debugging pipe. No page files, screenshots,
// exported browser data, server, dependency installs, or network access.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function browserCheck(bundle) {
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
      try{value=await evaluate('({time:performance.timeOrigin,status:window.endpointComparison||null})');}catch{await wait(100);continue;}
      if(value.time>newerThan&&value.status?.error)throw Error(value.status.error);
      if(value.time>newerThan&&value.status?.firstVisibleMs!==null&&value.status?.firstVisibleMs!==undefined)return value;
      await wait(100);
    }
    throw Error('Offline browser did not render within readiness timeout');
  }
  function verify(status){
    assert.equal(status.panels.length,3);
    assert.ok(status.firstVisibleMs<3000);
    const first=status.panels[0];
    for(const [i,p] of status.panels.entries()){
      const expected=bundle.metadata.frames[i];
      assert.equal(p.checksum,expected.checksum);
      assert.deepEqual(p.uploaded,expected.uploaded);
      assert.deepEqual(p.camera,[0,1,0]);
      assert.deepEqual(p.center,first.center);
      assert.deepEqual(p.scale,first.scale);
      assert.equal(p.w,first.w);assert.equal(p.h,first.h);
      assert.ok(Math.abs(p.cssWidth-first.cssWidth)<=1&&Math.abs(p.cssHeight-first.cssHeight)<=1);
      assert.ok(p.visibleSamples.lower>10&&p.visibleSamples.upper>10,JSON.stringify({gate:'visible endpoint',i,p}));
    }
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
    stage='desktop endpoints';
    verify(initial.status);
    const text=await evaluate('document.body.innerText');
    assert.ok(text.includes('underside compression incomplete')&&text.includes('Shared rest')&&
      text.includes('Accepted held')&&text.includes('Graded held')&&text.includes('previously saved accepted'));
    assert.ok(!text.includes('NaN')&&!text.includes('undefined'));
    stage='responsive endpoint layout';
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true},sessionId);
    let mobile;
    for(let tries=0;tries<30;tries++){
      await wait(100);
      mobile=await evaluate('({...window.endpointComparison})');
      if(mobile.error)throw Error(mobile.error);
      if(mobile.panels[0]?.cssWidth<200)break;
    }
    assert.ok(mobile.panels[0].cssWidth<200,'Mobile layout did not resize');
    verify(mobile);
    assert.equal(externalRequests,0);
    console.log('BROWSER_PASS',JSON.stringify({browser:version.product,desktop:initial.status,mobile,
      bytes:bundle.bytes,externalRequests,exported:0}));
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
