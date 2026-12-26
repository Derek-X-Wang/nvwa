'use strict';

// Same RAM-only, network-disabled Chrome/CDP approach as the S1008 player.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const chromePath=()=>['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>fs.existsSync(p));

async function browserCheck(page,meta) {
  const chrome=chromePath();assert.ok(chrome,'Chrome is not preinstalled');
  assert.equal(fs.statfsSync('/dev/shm').type,0x01021994,'RAM filesystem unavailable');
  const dir=fs.mkdtempSync('/dev/shm/v15-swatch-'),file=path.join(dir,'visual.html'),url=pathToFileURL(file).href;
  fs.writeFileSync(file,page,{flag:'wx',mode:0o600});
  const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-sync',
    '--no-first-run','--no-default-browser-check','--disable-component-update','--disable-extensions','--use-gl=angle','--use-angle=swiftshader',
    '--enable-unsafe-swiftshader','--window-size=1280,900',`--user-data-dir=${path.join(dir,'profile')}`,'--remote-debugging-pipe','about:blank'],
    {detached:true,stdio:['ignore','ignore','pipe','pipe','pipe']});
  const pending=new Map(),exited=new Promise(resolve=>child.once('exit',resolve)),other=[],errors=[];
  let sequence=0,buffer='',sessionId,stage='launch';
  child.stderr.resume();child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',data=>{
    buffer+=data;
    for(let cut;(cut=buffer.indexOf('\0'))>=0;){
      const answer=JSON.parse(buffer.slice(0,cut));buffer=buffer.slice(cut+1);
      if(answer.method==='Network.requestWillBeSent'&&answer.params.request.url!==url)other.push('unexpected request');
      if(answer.method==='Runtime.exceptionThrown')errors.push('browser exception');
      const p=pending.get(answer.id);if(!p)continue;
      pending.delete(answer.id);clearTimeout(p.timer);
      if(answer.error)p.reject(Error('CDP '+answer.error.message));else p.resolve(answer.result);
    }
  });
  const call=(method,params={},session=sessionId)=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Chrome timeout: '+method));},90000);
    pending.set(id,{resolve,reject,timer});child.stdio[3].write(JSON.stringify({id,method,params,...(session?{sessionId:session}:{})})+'\0');
  });
  async function evaluate(expression){const answer=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(answer.exceptionDetails)throw Error('Browser evaluation failed at '+stage);return answer.result.value;}
  async function ready(){for(const start=Date.now();Date.now()-start<30000;await wait(100)){
    const now=await evaluate('({ready:window.diagnostic?.ready||false,error:window.diagnostic?.error||null})').catch(()=>null);
    if(now?.error)throw Error(now.error);if(now?.ready)return;
  }throw Error('Offline page did not become ready');}
  function framed(result,side=false){for(const p of result.panes){assert.ok(p.body>1000&&p.cloth>(side?100:1000)&&p.visible>(side?50:500),`visible meshes ${JSON.stringify(p)}`);assert.ok(p.left>=2&&p.right<598&&p.bottom>=2&&p.top<658,'mesh outside matched camera');}return result;}
  const probe=()=>evaluate('diagnostic.probe()');
  try {
    const version=await call('Browser.getVersion',{},null),{targetId}=await call('Target.createTarget',{url:'about:blank'},null);
    ({sessionId}=await call('Target.attachToTarget',{targetId,flatten:true},null));
    for(const domain of ['Page','Network','Runtime'])await call(domain+'.enable');
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await call('Page.bringToFront');stage='offline first frame';await call('Page.navigate',{url});await ready();
    const fingerprint=await evaluate('({dataHash:diagnostic.dataHash,bodyIndexHash:diagnostic.bodyIndexHash,clothIndexHash:diagnostic.clothIndexHash})');
    assert.deepEqual(fingerprint,{dataHash:meta.dataHash,bodyIndexHash:meta.bodyIndexHash,clothIndexHash:meta.clothIndexHash});
    const initial=framed(await probe());assert.equal(initial.frame,0);assert.ok(initial.different<=396,'start cameras differ');
    stage='actual frame buffers';
    const replay=await evaluate(`(()=>{for(let i=0;i<${meta.frames};i++)diagnostic.show(i,true);return {frame:diagnostic.frame,buffers:diagnostic.verifiedBuffers,clock:document.getElementById('clock').textContent};})()`);
    assert.deepEqual(replay,{frame:50,buffers:meta.frames*4,clock:'5.0 s'});
    const held=framed(await probe());assert.equal(held.frame,50);assert.ok(held.different>0,'held panes have identical pixels');
    stage='side overlay';await evaluate("document.getElementById('side').click()");
    const side=framed(await probe(),true);assert.equal(side.view,'side');assert.equal(side.pixelsPerMetre,initial.pixelsPerMetre);
    assert.ok(side.outline.bodyDiff>0&&side.outline.clothDiff>0&&side.outline.lines>0,'side masks do not separate body and swatch changes');
    const overlay=await evaluate(`(()=>{const c=document.getElementById('overlay'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let lines=0;for(let i=0;i<p.length;i+=4)lines+=p[i]!==15||p[i+1]!==23||p[i+2]!==31;return {lines,visible:!document.getElementById('overlay-wrap').hidden};})()`);
    assert.deepEqual(overlay,{lines:side.outline.lines,visible:true});
    stage='side common fork';await evaluate('diagnostic.show(0,true)');const sideStart=framed(await probe(),true);
    assert.equal(sideStart.outline.bodyDiff,0);assert.equal(sideStart.outline.clothDiff,0);assert.ok(sideStart.different<=396);
    stage='real time playback';await evaluate("document.getElementById('angle').click()");
    const playback=await evaluate(`(async()=>{const start=performance.now(),draws=diagnostic.draws;document.getElementById('play').click();while(diagnostic.playing&&performance.now()-start<8500)await new Promise(r=>setTimeout(r,50));return {frame:diagnostic.frame,playing:diagnostic.playing,ms:performance.now()-start,draws:diagnostic.draws-draws};})()`);
    assert.equal(playback.frame,50);assert.equal(playback.playing,false);assert.ok(playback.ms>=4900&&playback.ms<=8000&&playback.draws>=15,'playback timing');
    stage='details';const details=await evaluate("(()=>{const d=document.getElementById('details');d.querySelector('summary').click();return {open:d.open,history:d.textContent.includes('52024225501')&&d.textContent.includes('52023376357')};})()");
    assert.deepEqual(details,{open:true,history:true});assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
    console.log('OFFLINE_BROWSER',JSON.stringify({browser:version.product,frames:meta.frames,verifiedBuffers:replay.buffers,initial,held,side,sideStart,overlay,playback,otherRequests:other.length,pageErrors:errors.length}));
  } finally {
    for(const p of pending.values())clearTimeout(p.timer);
    for(const signal of ['SIGTERM','SIGKILL']){try{process.kill(-child.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}await Promise.race([exited,wait(2000)]);}
    await wait(200);fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  }
}
module.exports={chromePath,browserCheck};
