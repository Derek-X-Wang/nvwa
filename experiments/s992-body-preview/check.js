'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash, webcrypto} = require('node:crypto');
const {spawn, spawnSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const {pins, GATE, RUN} = require('./bundle');

assert.equal(process.platform,'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s992-body-preview');
const [gate, grade, policy, file, temp] = process.argv.slice(2).map(p => path.resolve(p));
const {pinned, growth, original, body} = pins(gate,grade,policy);
const html = fs.readFileSync(file,'utf8');
const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m => m[1]);
assert.equal(scripts.length,5);
const ZERO = {chest:0,waist:0,hip:0}, MAX_RATIO=1.1989428584605075;
const empty = {faces:[],seams:[],neck:[],hem:[],cuffs:[]};
const hash = data => createHash('sha256').update(data).digest('hex');
const meshHash = mesh => hash(JSON.stringify(mesh));
const base = body.state(ZERO);
const baseline = body.measureBody(base.bodySpec);
assert.deepEqual(base.parts,pinned.api.bodyAt(0,true,pinned.grade.REFERENCE_BODY));
assert.deepEqual(baseline,pinned.grade.REFERENCE_MEASUREMENTS);

// Independently run the original pinned renderer and hash its real upload data.
function expectedMesh(parts) {
  const data = [], gl = new Proxy({}, {get:(_,key) => {
    if (['getShaderParameter','getProgramParameter'].includes(key)) return () => true;
    if (/^[A-Z_]+$/.test(key)) return key;
    if (key === 'bufferData') return (_,array) => data.push(array);
    return () => ({});
  }});
  const context = {DollCloth:{...pinned.api,bodyAt:()=>parts},window:{devicePixelRatio:1}};
  vm.createContext(context);
  vm.runInContext(pinned.rendererSource(),context);
  context.SleeveRenderer({getContext:()=>gl,clientWidth:440,clientHeight:480},false,null,true,true)(0,[],empty);
  assert.equal(data.length,4*(parts.length+1));
  return parts.map((part,i) => {
    const [p,n,,index] = data.slice(i*4,i*4+4);
    return {name:part.name,vertices:p.length/3,triangles:index.length/3,
      positions:hash(p),normals:hash(n),indices:hash(index)};
  });
}
const neutralMesh = meshHash(expectedMesh(base.parts));
assert.equal(neutralMesh,'d653dcf12e6c7ad363d570238bfe05ecd3938d95d2106a7cc39c48ff5f3b2652');
const cases = [ZERO,{chest:-5,waist:10,hip:8},
  ...Object.keys(ZERO).flatMap(name=>[-15,15].map(p=>({...ZERO,[name]:p}))),
  {chest:15,waist:15,hip:15},{chest:-15,waist:-15,hip:-15},
  {chest:-15,waist:1.9,hip:15},{chest:-4,waist:15,hip:-15}];
function expected(pct) {
  const state = body.state(Object.fromEntries(Object.entries(pct).map(([k,v])=>[k,v/30])));
  const measured = body.measureBody(state.bodySpec);
  const upper = Math.min(...[64,128].map(grid=>growth.inspect(state.parts,.18,.018,grid).gap));
  const lower = original.limbGap(state.parts,['forearm','hand'],
    sign=>['torso','upper chest','pelvis',`${sign} thigh`,`${sign} shin`]).gap;
  const thigh = Math.min(...Array.from({length:9},(_,i)=>original.thighMargin(state.parts,-.51+.04*(i-4)/4)));
  return {state,measured,upper,lower,thigh,connector:original.connectorOnset(state.parts),mesh:expectedMesh(state.parts)};
}
function close(actual, desired, location='value') {
  if (typeof desired === 'number') {
    assert.ok(typeof actual === 'number' && Math.abs(actual-desired) <= 1e-12,`${location}: ${actual} != ${desired}`);
  } else if (desired && typeof desired === 'object') {
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(desired).sort(),location);
    for (const key of Object.keys(desired)) close(actual[key],desired[key],location+'.'+key);
  } else assert.equal(actual,desired,location);
}
function checkState(snapshot,pct,mesh) {
  const want = expected(pct);
  assert.deepEqual(snapshot.pct,pct);
  close(snapshot.state,want.state,'parts and pose');
  close(snapshot.metrics.measured,want.measured,'measureBody');
  for (const key of ['upper','lower','thigh','connector']) close(snapshot.metrics[key],want[key],key);
  assert.ok(snapshot.metrics.upper>=.018 && snapshot.metrics.lower>=.018 && snapshot.metrics.thigh>0);
  assert.ok(snapshot.metrics.ratio<=MAX_RATIO);
  for (const name of Object.keys(pct)) assert.ok(Math.abs(snapshot.metrics.deltas[name]-pct[name])<=.10);
  assert.deepEqual(mesh,want.mesh);
  return {pct,mesh:meshHash(mesh),upper:snapshot.metrics.upper,lower:snapshot.metrics.lower,
    thigh:snapshot.metrics.thigh,opening:snapshot.metrics.opening,connector:snapshot.metrics.connector};
}

// Exercise the generated entry in a minimal DOM/GL upload capture as a numeric
// fallback. This is explicitly not raster evidence.
function entryContext() {
  const elements = new Map(), uploads = {};
  function element(id) {
    if (!elements.has(id)) {
      const e = {id,value:'0',textContent:'',dataset:{},disabled:true,clientWidth:210,clientHeight:300,
        addEventListener(){},replaceChildren(){},getContext(){
          uploads[id]=[];
          return new Proxy({}, {get:(_,key)=>{
            if (['getShaderParameter','getProgramParameter'].includes(key)) return ()=>true;
            if (/^[A-Z_]+$/.test(key)) return key;
            if (key==='clear') return ()=>{uploads[id]=[];};
            if (key==='bufferData') return (_,array)=>uploads[id].push(array);
            return ()=>({});
          }});
        }};
      elements.set(id,e);
    }
    return elements.get(id);
  }
  const context = {document:{getElementById:element,createElement:()=>({})},performance,
    devicePixelRatio:1,addEventListener(){},requestAnimationFrame:fn=>fn(),
    structuredClone,crypto:webcrypto};
  context.window=context;
  vm.createContext(context);
  for (const script of scripts) vm.runInContext(script,context);
  const evaluate=source=>JSON.parse(JSON.stringify(vm.runInContext(source,context)));
  const mesh=id=>context.preview.snapshot().state.parts.map((part,i)=>{
    const [p,n,,index]=uploads[id].slice(i*4,i*4+4);
    return {name:part.name,vertices:p.length/3,triangles:index.length/3,
      positions:hash(p),normals:hash(n),indices:hash(index)};
  });
  return {evaluate,mesh,element};
}
const invalid = [
  'null','undefined','[]','{}','{chest:0,waist:0}','{chest:0,waist:0,hip:0,extra:0}',
  '{chest:"0",waist:0,hip:0}','{chest:NaN,waist:0,hip:0}','{chest:Infinity,waist:0,hip:0}',
  '{chest:0,waist:null,hip:0}','{chest:0,waist:0,hip:true}','{chest:15.01,waist:0,hip:0}',
  '{chest:0,waist:0,hip:-15.63}','{chest:-15,waist:15,hip:0}','{chest:-7.5,waist:15,hip:15}',
  '{chest:-15,waist:2,hip:-15}'
];
function dragAssertions(before,after,name) {
  for (const n of Object.keys(ZERO)) if (n!==name) assert.equal(after.pct[n],before.pct[n]);
  assert.ok(after.metrics.ratio<=MAX_RATIO);
  const oneMore = {...after.pct,[name]:after.pct[name]+(name==='waist'?.1:-.1)};
  assert.ok((1+oneMore.waist/100)/(1+oneMore.chest/100)>MAX_RATIO);
}
const fallback = entryContext();
for (const pct of cases) {
  assert.ok(fallback.evaluate('preview.apply('+JSON.stringify(pct)+')').ok);
  const s = fallback.evaluate('preview.snapshot()');
  const mesh = fallback.mesh('current-front');
  assert.deepEqual(fallback.mesh('current-angle'),mesh);
  console.log('ENTRY_NUMERIC',JSON.stringify(checkState(s,pct,mesh)));
}
const beforeReject = fallback.evaluate('preview.snapshot()');
for (const value of invalid) {
  assert.equal(fallback.evaluate('preview.apply('+value+')').ok,false,value);
  assert.deepEqual(fallback.evaluate('preview.snapshot()'),beforeReject);
}
for (const [name,initial,request] of [['waist',{chest:-15,waist:0,hip:8},15],['chest',{chest:0,waist:15,hip:-8},-15]]) {
  fallback.evaluate('preview.apply('+JSON.stringify(initial)+')');
  const before=fallback.evaluate('preview.snapshot()');
  assert.ok(fallback.evaluate(`preview.drag('${name}',${request})`).ok);
  const after=fallback.evaluate('preview.snapshot()');
  dragAssertions(before,after,name);
  assert.match(fallback.element('notice').textContent,/stopped/);
  console.log('ENTRY_LIMIT',JSON.stringify({name,from:initial,to:after.pct,ratio:after.metrics.ratio}));
}
assert.ok(fallback.evaluate('preview.apply({chest:-0,waist:-0,hip:-0})').ok);
assert.ok(fallback.evaluate('Object.values(preview.snapshot().pct).every(v=>Object.is(v,0))'));
assert.deepEqual(fallback.mesh('current-front'),expectedMesh(base.parts));
fallback.evaluate('preview.apply({chest:-5,waist:10,hip:8})');
fallback.evaluate('preview.reset()');
assert.deepEqual(fallback.evaluate('preview.snapshot()').pct,ZERO);
assert.deepEqual(fallback.mesh('current-front'),expectedMesh(base.parts));
console.log('ENTRY_NUMERIC_PASS',JSON.stringify({cases:cases.length,invalid:invalid.length,limits:2,reset:'exact',gate:GATE,run:RUN}));

// Chrome's existing standard runner executable; no package manager or driver.
const browser = ['google-chrome','google-chrome-stable','chromium','chromium-browser'].find(name=>
  spawnSync('sh',['-c','command -v "$1"','sh',name],{stdio:'ignore'}).status===0);
if (!browser) {
  console.log('BROWSER_NOT_RUN no existing Chromium executable; raster and offline controls unverified');
  process.exit(0);
}
const chrome = spawn(browser,['--headless','--no-sandbox','--disable-background-networking','--disable-sync',
  '--no-first-run','--disable-default-apps','--use-gl=angle','--use-angle=swiftshader',
  '--enable-unsafe-swiftshader','--remote-debugging-pipe','--user-data-dir='+path.join(temp,'browser'),
  '--window-size=1280,900','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let nextId=0, pending=new Map(), received='', sessionId;
chrome.stdio[4].setEncoding('utf8');
chrome.stdio[4].on('data',chunk=>{
  received+=chunk;
  for (let end; (end=received.indexOf('\0'))>=0;) {
    const message=JSON.parse(received.slice(0,end)); received=received.slice(end+1);
    const waiter=pending.get(message.id);
    if (!waiter) continue;
    pending.delete(message.id);
    clearTimeout(waiter.timer);
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
    else waiter.resolve(message.result);
  }
});
chrome.on('exit',()=>{for (const waiter of pending.values()) {clearTimeout(waiter.timer);waiter.reject(new Error('Browser exited'));}});
function send(method,params={},session=sessionId) {
  return new Promise((resolve,reject)=>{
    const id=++nextId;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout '+method));},30000);
    pending.set(id,{resolve,reject,timer});
    chrome.stdio[3].write(JSON.stringify({id,method,params,...(session?{sessionId:session}:{})})+'\0');
  });
}
async function evaluate(expression) {
  const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
// Instrument uploads before the page runs. Retain only the most recent frame
// per canvas, and return hashes, not arrays or screenshots.
const probe = `(() => {
  const frames = {};
  const proto=WebGLRenderingContext.prototype;
  const clear=proto.clear, bufferData=proto.bufferData;
  proto.clear=function(...a){frames[this.canvas.id]=[];return clear.apply(this,a);};
  proto.bufferData=function(target,data,...rest){
    if(frames[this.canvas.id] && ArrayBuffer.isView(data)) frames[this.canvas.id].push(data.slice());
    return bufferData.call(this,target,data,...rest);
  };
  const hex=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
  window.frameMesh=async id=>{
    const frame=frames[id],parts=preview.snapshot().state.parts;
    if(frame.length!==4*(parts.length+1)) throw Error('missing real GL buffers');
    return Promise.all(parts.map(async (part,i)=>{
      const [p,n,,index]=frame.slice(i*4,i*4+4);
      return {name:part.name,vertices:p.length/3,triangles:index.length/3,
        positions:await hex(p),normals:await hex(n),indices:await hex(index)};
    }));
  };
  window.realPixels=async id=>{
    const c=document.getElementById(id), gl=c.getContext('webgl'), w=c.width,h=c.height;
    const rgba=new Uint8Array(w*h*4); gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    if(gl.getError()!==gl.NO_ERROR) throw Error('readPixels failed');
    const bg=rgba.slice(0,3); let count=0,minX=w,minY=h,maxX=0,maxY=0;
    for(let i=0;i<w*h;i++){
      if(Math.max(...[0,1,2].map(k=>Math.abs(rgba[4*i+k]-bg[k])))<12) continue;
      const x=i%w,y=Math.floor(i/w);count++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    const rect=c.getBoundingClientRect();
    return {w,h,count,bounds:[minX,minY,maxX,maxY],visible:rect.width>0&&rect.height>0&&rect.top>=0&&rect.bottom<=innerHeight,hash:await hex(rgba)};
  };
})();`;
async function pixels() {
  const result=await evaluate(`Promise.all(['neutral-front','current-front','neutral-angle','current-angle'].map(realPixels))`);
  for (const p of result) {
    assert.ok(p.visible && p.count>p.w*p.h*.05 && p.count<p.w*p.h*.8,JSON.stringify(p));
    assert.ok(p.bounds[0]>0 && p.bounds[1]>0 && p.bounds[2]<p.w-1 && p.bounds[3]<p.h-1,'clipped raster');
  }
  assert.notEqual(result[1].hash,result[3].hash);
  return result;
}
async function snapshot() {return evaluate('preview.snapshot()');}
async function displayMatches() {
  assert.ok(await evaluate(`Object.entries(preview.snapshot().pct).every(([n,v])=>
    Number(document.getElementById(n).value)===v &&
    document.getElementById(n+'-value').textContent===(v>0?'+':'')+String(v)+'%')`));
}
async function main() {
  const target=await send('Target.createTarget',{url:'about:blank'},null);
  sessionId=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
  await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:probe});
  const nav=await send('Page.navigate',{url:pathToFileURL(file).href});
  assert.ok(!nav.errorText,nav.errorText);
  let ready=null;
  for(let i=0;i<150&&!ready;i++){
    ready=await evaluate('document.getElementById("timing")?.dataset.readyMs || null');
    if(!ready) await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(ready,'entry failed to become visible: '+await evaluate('document.getElementById("timing")?.textContent'));
  assert.equal(await evaluate('navigator.onLine'),false);
  assert.equal(await evaluate('performance.getEntriesByType("resource").length'),0);
  const first=await pixels();
  const neutralHash=first.map(p=>p.hash);
  console.log('FIRST_VISIBLE',JSON.stringify({browser,ms:Number(ready),pixels:first.map(({hash,...p})=>p),offline:true}));
  for(const pct of cases){
    assert.ok((await evaluate('preview.apply('+JSON.stringify(pct)+')')).ok);
    const state=await snapshot(), mesh=await evaluate('frameMesh("current-front")');
    assert.deepEqual(await evaluate('frameMesh("current-angle")'),mesh);
    console.log('BROWSER_CASE',JSON.stringify(checkState(state,pct,mesh)));
    await displayMatches();
  }
  const beforeReject=await snapshot(), beforePixels=(await pixels()).map(p=>p.hash);
  for(const value of invalid){
    assert.equal((await evaluate('preview.apply('+value+')')).ok,false,value);
    assert.deepEqual(await snapshot(),beforeReject);
  }
  assert.deepEqual((await pixels()).map(p=>p.hash),beforePixels);
  // Drive the actual range control event path and the reset button. CDP
  // keyboard is trusted input, with deterministic near-end target.
  for(const [name,initial,key] of [['waist',{chest:-15,waist:0,hip:8},'End'],['chest',{chest:0,waist:15,hip:-8},'Home']]){
    await evaluate('preview.apply('+JSON.stringify(initial)+')');
    const before=await snapshot();
    await evaluate(`document.getElementById('${name}').focus()`);
    await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:key==='End'?35:36});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:key==='End'?35:36});
    const after=await snapshot();
    dragAssertions(before,after,name);
    assert.match(await evaluate('document.getElementById("notice").textContent'),/stopped/);
    await displayMatches();
    console.log('BROWSER_LIMIT',JSON.stringify({name,from:initial,to:after.pct,ratio:after.metrics.ratio}));
  }
  // Trusted pointer movement exercises the independent hip slider too.
  const rect=await evaluate(`(()=>{const r=document.getElementById('hip').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:rect.x+rect.w*.75,y:rect.y+rect.h/2,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x+rect.w*.85,y:rect.y+rect.h/2,button:'left',buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x+rect.w*.85,y:rect.y+rect.h/2,button:'left',clickCount:1});
  const moved=await snapshot();
  assert.ok(moved.pct.hip>0);
  await displayMatches();
  await evaluate('preview.apply({chest:-0,waist:-0,hip:-0})');
  assert.ok(await evaluate('Object.values(preview.snapshot().pct).every(v=>Object.is(v,0))'));
  await evaluate('preview.apply({chest:-5,waist:10,hip:8})');
  const mixed=await pixels();
  assert.notEqual(mixed[1].hash,neutralHash[1]); assert.notEqual(mixed[3].hash,neutralHash[3]);
  await evaluate('document.getElementById("reset").click()');
  assert.deepEqual((await snapshot()).pct,ZERO);
  assert.deepEqual(await evaluate('frameMesh("current-front")'),expectedMesh(base.parts));
  assert.deepEqual((await pixels()).map(p=>p.hash),neutralHash);
  await displayMatches();
  console.log('BROWSER_PASS',JSON.stringify({gate:GATE,run:RUN,sha:process.env.GITHUB_SHA,offline:true,
    cases:cases.length,invalid:invalid.length,limitDirections:2,realPointer:true,reset:'exact mesh and pixels',firstVisibleMs:Number(ready)}));
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>chrome.kill());
