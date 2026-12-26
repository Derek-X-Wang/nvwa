'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn,execFileSync}=require('node:child_process');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function browserExecutable(){for(const name of ['google-chrome','chromium','chromium-browser'])try{return execFileSync('which',[name],{encoding:'utf8'}).trim();}catch{}throw new Error('Hosted Chrome unavailable; no installation authorized');}
async function audit(file,tmp){
  const chrome=browserExecutable();
  const processChrome=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--disable-default-apps','--disable-extensions','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--remote-debugging-pipe',`--user-data-dir=${path.join(tmp,'profile')}`,'--disk-cache-size=1','--window-size=1050,850','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
  let serial=0,buffer='';const pending=new Map();
  processChrome.stdio[4].setEncoding('utf8');
  processChrome.stdio[4].on('data',chunk=>{buffer+=chunk;let cut;while((cut=buffer.indexOf('\0'))!==-1){const message=JSON.parse(buffer.slice(0,cut));buffer=buffer.slice(cut+1);if(message.id&&pending.has(message.id)){const {resolve,reject,timer}=pending.get(message.id);clearTimeout(timer);pending.delete(message.id);if(message.error)reject(new Error(JSON.stringify(message.error)));else resolve(message.result);}}});
  processChrome.on('exit',()=>{for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(new Error('Hosted Chrome exited'));}pending.clear();});
  function send(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Chrome timeout: ${method}`));},30000);pending.set(id,{resolve,reject,timer});processChrome.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');});}
  try {
    const version=await send('Browser.getVersion');
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    await send('Page.enable',{},sessionId);
    await send('Page.navigate',{url:pathToFileURL(file).href},sessionId);
    async function evaluate(expression){const value=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);if(value.exceptionDetails)throw new Error(value.exceptionDetails.exception?.description??value.exceptionDetails.text);return value.result.value;}
    let ready=false;
    for(let i=0;i<120;i++){const status=await evaluate(`({ready:document.getElementById('phase')?.dataset.ready,error:document.getElementById('error')?.textContent})`);if(status.error)throw new Error(status.error);if(status.ready==='true'){ready=true;break;}await delay(250);}
    assert.ok(ready,'Actual offline page did not reach ready state');
    const result=await evaluate(`(async()=>{const $=id=>document.getElementById(id),ok=(v,msg)=>{if(!v)throw new Error(msg);},tick=()=>Number($('phase').dataset.tick),wait=ms=>new Promise(r=>setTimeout(r,ms));
      const initial={tick:tick(),size:$('size').textContent,timing:$('timing').textContent};ok(initial.tick===300&&initial.size==='+0.0000%','initial settled state');
      const canvas=$('scene'),gl=canvas.getContext('webgl');ok(gl&&gl.drawingBufferWidth>0&&gl.drawingBufferHeight>0,'actual WebGL drawing buffer');
      function seek(t){$('timeline').value=String(t);$('timeline').dispatchEvent(new Event('input',{bubbles:true}));ok(Math.abs(tick()-t)<.00001,'seek target');}
      seek(480.5);ok($('phase').textContent==='Growing'&&parseFloat($('size').textContent)>0,'fractional growth');const growth=$('size').textContent;
      seek(660);ok($('size').textContent==='+15.6248%','measured peak');seek(1020.5);ok($('phase').textContent==='Shrinking','forward shrink direction');const shrinking=$('size').textContent;
      $('play').click();ok($('play').textContent==='Pause','play');await wait(200);ok(tick()>1020.5,'actual playback progressed');$('play').click();const paused=tick();await wait(150);ok(tick()===paused,'pause holds');
      $('action-track').click();ok(tick()===840&&$('action-track').getAttribute('aria-pressed')==='true'&&$('result').textContent.includes('FIT FAIL'),'separate grown action start');
      seek(1440);ok($('size').textContent==='+15.6248%'&&$('phase').textContent.includes('Raising'),'size holds during raise');ok(Math.abs(S992Body.input('action',1440).pose.arm*180/Math.PI-75)<1e-10,'75 degree absolute angle');
      seek(1338);ok($('result').textContent.includes('1338'),'shoulder fail visible');seek(2580.5);ok($('phase').textContent==='Shrinking','action forward shrink');seek(2940);ok($('size').textContent==='+0.0000%'&&$('result').textContent.includes('incomplete'),'action recovered fit disclosure');
      $('size-track').click();ok(tick()===300,'switch returns to actual static start');document.querySelector('#marks button[data-tick="1380"]').click();ok(tick()===1380&&$('size').textContent==='+0.0000%','true static return mark');
      $('details').open=true;await wait(80);ok($('diagnostics').textContent.includes('historicalControl'),'details');ok(! $('error').textContent,'no page error');
      const images=performance.getEntriesByType('resource').map(e=>e.name);ok(images.length===0,'offline external resources');return {initial,growth,shrinking,paused,finalTick:tick(),canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight],webglError:gl.getError(),resourceCount:images.length,controls:'PASS'};})()`);
    assert.equal(result.controls,'PASS');assert.equal(result.webglError,0);
    return {browser:version.product,...result};
  }finally{processChrome.kill();await Promise.race([new Promise(resolve=>processChrome.once('exit',resolve)),delay(2000)]);}
}
function checkBrowser(page,tmp){
  const file=path.join(tmp,'offline-check.html');fs.writeFileSync(file,page,{flag:'wx',mode:0o600});
  const raw=execFileSync(process.execPath,[__filename,file,tmp],{encoding:'utf8',timeout:90000,maxBuffer:200000});return JSON.parse(raw);
}
if(require.main===module)audit(process.argv[2],process.argv[3]).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={checkBrowser};
