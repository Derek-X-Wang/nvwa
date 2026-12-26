'use strict';

// Opens the page as a local file in the runner's own Chrome with the network
// off. The file and the browser profile live in memory (/dev/shm) and are
// removed. No picture is kept: only counts, checksums and a small text map.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function browserCheck(page,meta,expected,label) {
  const chrome=['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>fs.existsSync(p));
  assert.ok(chrome,'No preinstalled Chrome on the standard runner');
  assert.equal(fs.statfsSync('/dev/shm').type,0x01021994,'/dev/shm is not in memory');
  const dir=fs.mkdtempSync('/dev/shm/cloth-player-'),file=path.join(dir,'player.html'),url=pathToFileURL(file).href;
  fs.writeFileSync(file,page,{flag:'wx',mode:0o600});
  const child=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-sync',
    '--no-first-run','--no-default-browser-check','--disable-component-update','--disable-extensions','--use-gl=angle','--use-angle=swiftshader',
    '--enable-unsafe-swiftshader','--window-size=1280,900',`--user-data-dir=${path.join(dir,'profile')}`,'--remote-debugging-pipe','about:blank'],
    {detached:true,stdio:['ignore','ignore','pipe','pipe','pipe']});
  const pending=new Map(),exited=new Promise(resolve=>child.once('exit',resolve)),other=[],errors=[];
  let sequence=0,buffer='',stderr='',sessionId,stage='launch';
  child.stderr.on('data',data=>{stderr=(stderr+data).slice(-1500);});
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',data=>{
    buffer+=data;
    for(let cut;(cut=buffer.indexOf('\0'))>=0;){
      const answer=JSON.parse(buffer.slice(0,cut));buffer=buffer.slice(cut+1);
      if(answer.method==='Network.requestWillBeSent'&&answer.params.request.url!==url)other.push(answer.params.request.url.slice(0,200));
      if(answer.method==='Runtime.exceptionThrown')errors.push(JSON.stringify(answer.params.exceptionDetails).slice(0,500));
      const p=pending.get(answer.id);if(!p)continue;
      pending.delete(answer.id);clearTimeout(p.timer);
      if(answer.error)p.reject(Error(JSON.stringify(answer.error)));else p.resolve(answer.result);
    }
  });
  const call=(method,params={},session=sessionId)=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Chrome timed out: '+method));},30000);
    pending.set(id,{resolve,reject,timer});
    child.stdio[3].write(JSON.stringify({id,method,params,...(session?{sessionId:session}:{})})+'\0');
  });
  async function evaluate(expression) {
    const answer=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(answer.exceptionDetails)throw Error(JSON.stringify(answer.exceptionDetails).slice(0,800));
    return answer.result.value;
  }
  const state=`({...clothPlayback,probe:undefined,first:undefined,play:document.getElementById('play').textContent,clock:document.getElementById('clock').textContent,
    slider:Number(document.getElementById('time').value),phase:document.querySelector('#marks .now').textContent,pageError:document.getElementById('error').textContent})`;
  async function ready(after=0) {
    for(const start=Date.now();Date.now()-start<20000;await wait(100)){
      const now=await evaluate(`({time:performance.timeOrigin,error:window.clothPlayback?.error||null,visible:window.clothPlayback?.firstVisibleMs??null})`).catch(()=>null);
      if(!now||now.time<=after)continue;
      if(now.error)throw Error(now.error);
      if(now.visible!==null)return now.time;
    }
    throw Error('The page did not draw');
  }
  // The page must draw exactly the stored frame in both panes, and say so.
  function exact(value,frame,phase) {
    assert.equal(value.frame,frame);assert.equal(value.slider,frame);assert.equal(value.clock,(frame/60).toFixed(2)+' s');
    assert.deepEqual(value.checksum,expected(frame));assert.equal(value.pageError,'');
    if(phase)assert.equal(value.phase,phase);
    return value;
  }
  const scrub=async(frame,phase)=>exact(await evaluate(`(()=>{const t=document.getElementById('time');t.value='${frame}';t.dispatchEvent(new Event('input',{bubbles:true}));return ${state};})()`),frame,phase);
  const click=id=>evaluate(`(()=>{document.getElementById('${id}').click();return ${state};})()`);
  const probe=()=>evaluate('clothPlayback.probe()');
  function framed(p,minCloth=2000,minCovered=200) {
    for(const pane of p.panes){
      assert.ok(pane.body>500&&pane.cloth>minCloth&&pane.covered>=minCovered,JSON.stringify({gate:'bodies and cloth visible',...pane,map:undefined}));
      assert.ok(pane.left>=2&&pane.right<=p.half-3&&pane.bottom>=2&&pane.top<=p.height-3,JSON.stringify({gate:'cloth inside the pane',half:p.half,height:p.height,...pane,map:undefined}));
    }
    return p;
  }
  const picture=(name,p)=>console.log([`${label}_MAP ${name} (left: bodies move, right: still; B body, o body behind cloth, # cloth, . wall)`,...p.panes[0].map.map((row,i)=>row+' | '+p.panes[1].map[i])].join('\n'));
  try {
    const version=await call('Browser.getVersion',{},null);
    const {targetId}=await call('Target.createTarget',{url:'about:blank'},null);
    ({sessionId}=await call('Target.attachToTarget',{targetId,flatten:true},null));
    for(const domain of ['Page','Network','Runtime'])await call(domain+'.enable');
    await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await call('Page.bringToFront');
    stage='first drawing';
    await call('Page.navigate',{url});
    const loaded=await ready(),{rampEnd,holdEnd,releaseEnd,end}=meta.schedule;
    const initial=exact(await evaluate(state),0,'Grow'),first=framed(await evaluate('clothPlayback.first'));
    assert.ok(initial.firstVisibleMs<3000,JSON.stringify({gate:'first drawing',ms:initial.firstVisibleMs}));
    assert.equal(initial.playing,false);assert.equal(initial.view,'angle');
    assert.equal(await evaluate("document.getElementById('details').open"),false);
    // Both arms start equal, so with one shared camera the panes must match.
    assert.deepEqual(expected(0)[0],expected(0)[1]);
    assert.ok(first.different<=first.half*first.height*.001,JSON.stringify({gate:'same camera',different:first.different}));
    stage='scrub';
    for(const [frame,phase] of [[137,'Grow'],[rampEnd,'Hold'],[holdEnd,'Shrink back'],[631,'Shrink back'],[releaseEnd,'Settle'],[end,'Settle'],[137,'Grow']])await scrub(frame,phase);
    stage='views at the end of the hold';
    await scrub(holdEnd);
    const angle=framed(await probe());picture('45 degrees, end of hold',angle);
    const sideState=await click('side');exact(sideState,holdEnd);assert.equal(sideState.view,'side');
    // Seen edge-on, so less cloth shows.
    const side=framed(await probe(),500,0);picture('side, end of hold',side);
    // In the side view the wall is on the right, so outward is to the left.
    assert.ok(side.panes[0].left<side.panes[1].left-10,JSON.stringify({gate:'pushed outward',moving:side.panes[0].left,still:side.panes[1].left}));
    assert.equal((await click('angle')).view,'angle');
    stage='play and pause';
    await scrub(100);await click('play');
    const pace=await evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms));await sleep(400);const a={t:performance.now(),f:clothPlayback.frame,d:clothPlayback.draws};await sleep(1500);
      const b={t:performance.now(),f:clothPlayback.frame,d:clothPlayback.draws};return {playing:clothPlayback.playing,rate:(b.f-a.f)/(b.t-a.t)*1000,drawnPerSecond:(b.d-a.d)/(b.t-a.t)*1000};})()`);
    assert.ok(pace.playing&&pace.rate>48&&pace.rate<66,JSON.stringify({gate:'real speed',...pace}));
    const paused=await click('play');exact(paused,paused.frame);
    assert.equal(paused.playing,false);assert.equal(paused.play,'Play');assert.ok(paused.frame>100);
    await wait(300);
    const held=await evaluate(state);assert.equal(held.frame,paused.frame);assert.equal(held.draws,paused.draws);
    stage='scrub while playing, end and replay';
    await click('play');assert.equal((await scrub(end-20)).playing,false);
    await click('play');await wait(1500);
    const over=exact(await evaluate(state),end,'Settle');assert.equal(over.playing,false);assert.equal(over.play,'Replay');
    const again=await click('play');assert.ok(again.playing&&again.frame===0);await click('play');
    stage='details and narrow screen';
    const details=await evaluate("(()=>{const d=document.getElementById('details');d.querySelector('summary').click();return {open:d.open,items:[...document.querySelectorAll('#numbers li')].map(x=>x.textContent)};})()");
    assert.ok(details.open);assert.deepEqual(details.items,meta.numbers);
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});await wait(300);
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'),'Narrow page scrolls sideways');
    framed(await probe());
    await call('Emulation.clearDeviceMetricsOverride');
    stage='reload';
    await call('Page.reload',{ignoreCache:true});await ready(loaded);
    exact(await evaluate(state),0,'Grow');
    assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
    console.log(label+'_BROWSER',JSON.stringify({pass:true,browser:version.product,node:process.version,bytes:Buffer.byteLength(page),firstDrawMs:initial.firstDrawMs,firstVisibleMs:initial.firstVisibleMs,
      paneDifferenceAtStart:first.different,paneDifferenceAtHold:angle.different,sideClothLeft:side.panes.map(p=>p.left),pane:[side.half,side.height],pace,otherRequests:other.length,pageErrors:errors.length}));
  } catch(error) {
    throw Error(`Browser check at ${stage}: ${error.message} ${errors.join(' ')} ${stderr}`);
  } finally {
    for(const p of pending.values())clearTimeout(p.timer);
    // End the whole browser process group before removing its memory files.
    for(const signal of ['SIGTERM','SIGKILL']){try{process.kill(-child.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}await Promise.race([exited,wait(2000)]);}
    await wait(200);
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  }
}
module.exports={browserCheck};
