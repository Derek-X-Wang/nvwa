// External observer only. No npm dependencies, product hooks, captured frames,
// or public artifacts. Browser pixel buffers exist only in the page's memory.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const WIDTH = 1280, HEIGHT = 720;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const IMAGE_METADATA_CHROME = '159.0.8154.59';
const WORK = 'works/b1-appearance.nvwa.json';
const WORK_SHA = '54f177496d26c3384acaff9ca270b6f7385d79564e1b9da53758aa7b92b16a2e';
const MANIFEST = '/assets/characters/mpfb-b1-v1/manifest.json';
const requiredRequests = ['/index.html', '/nvwa_studio.js', '/nvwa_studio_bg.wasm', `/${WORK}`, MANIFEST];
const MAX_ROWS = 1200;
const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));
class Stop extends Error {}
function requireThat(value, reason) { if (!value) throw new Stop(reason); }
function deadline(ms) { return performance.now() + ms; }
async function until(check, ms, reason) {
  const end = deadline(ms);
  while (performance.now() < end) {
    const result = await check();
    if (result) return result;
    await sleep(200);
  }
  throw new Stop(reason);
}
function sha(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function median(values) { return [...values].sort((a,b) => a-b)[Math.floor(values.length / 2)]; }
function near(a, b, tolerance) { return Math.abs(a - b) <= tolerance; }

// These are normalized region counts, not pixels. Do not treat a callback as
// compositor presentation or infer a missing body from a missed callback.
function validRow(row) {
  return row && Number.isFinite(row.t) && Number.isFinite(row.now) && Number.isFinite(row.done) && row.done >= row.now && row.width === WIDTH && row.height === HEIGHT && row.dpr === 1 &&
    ['model', 'stage', 'ui'].every(name => {
      const r = row[name];
      return r && ['blue', 'foreground', 'edges', 'opaque', 'mean', 'spread', 'bandContrast'].every(k => Number.isFinite(r[k])) && r.opaque >= 0.98;
    });
}
function controls(row, reference) {
  // Floor/background is smooth horizontally. Its signed vertical mean contrast
  // (top quarter minus bottom quarter) must remain present, not just opaque.
  // The checked-in healthy and body-missing 1280x720 Web frames both measured
  // about 24.44 here, with zero horizontal strong edges.
  return validRow(row) && row.stage.bandContrast >= 12 && near(row.stage.bandContrast, reference.stage.bandContrast, 6) && ['stage','ui'].every(name => {
    const a = row[name], b = reference[name];
    return near(a.mean, b.mean, 9) && near(a.spread, b.spread, 12) && near(a.edges, b.edges, 0.025) && near(a.foreground, b.foreground, 0.06);
  });
}
function bodyVisible(row, reference) {
  return controls(row, reference) && row.model.blue >= reference.model.blue * 0.5 && row.model.foreground >= reference.model.foreground * 0.5;
}
function stableReference(rows) {
  if (rows.length < 10) return null;
  const last = rows.slice(-10);
  if (!last.every(validRow)) return null;
  const ref = last[0];
  if (ref.model.blue < Math.max(0.015, ref.stage.blue + 0.012) || ref.model.foreground < ref.stage.foreground + 0.05 ||
      ref.stage.spread < 8 || ref.stage.bandContrast < 12 || ref.ui.spread < 15 || ref.ui.edges < 0.004) return null;
  if (!last.every(r => controls(r, ref) && near(r.model.blue, ref.model.blue, 0.015) && near(r.model.foreground, ref.model.foreground, 0.035))) return null;
  const intervals = last.slice(1).map((r,i) => r.t - last[i].t);
  if (intervals.some(dt => dt <= 0 || dt > 250)) return null;
  return { ...ref, cadence: median(intervals) };
}
function classify(rows, reference, recovery, events, overflow = false) {
  if (overflow || !reference || !recovery || !events || ![events.down,events.up,events.returned].every(Number.isFinite) ||
      !(events.down <= events.up && events.up <= events.returned)) return { verdict: 'INCONCLUSIVE', reason: 'TRACE_IDENTITY' };
  const span = rows.filter(r => r.t >= events.down - Math.max(250, reference.cadence * 3));
  if (span.length < 10 || span[0].t > events.down || span.at(-1).t < events.returned + 9000 || !span.every(r => controls(r, reference)))
    return { verdict: 'INCONCLUSIVE', reason: 'CONTROL_OR_READBACK' };
  const intervals = span.slice(1).map((r,i) => r.t - span[i].t);
  const callbackIntervals = span.slice(1).map((r,i) => r.now - span[i].now);
  const gap = Math.max(...intervals, ...callbackIntervals);
  if ([...intervals,...callbackIntervals].some(dt => dt <= 0 || dt > Math.max(250, 3 * reference.cadence)))
    return { verdict: 'INCONCLUSIVE', reason: 'FRAME_GAP', gap };
  const absent = r => r.model.blue <= Math.max(0.003, r.stage.blue + 0.003, reference.model.blue * 0.05) &&
    r.model.foreground <= r.stage.foreground + 0.025 && r.model.foreground <= reference.model.foreground * 0.15;
  const active = span.filter(r => r.t >= events.down);
  const first = active.findIndex(absent);
  if (first >= 0) {
    const restored = active.findIndex((r,i) => i > first && bodyVisible(r, recovery) && bodyVisible(active[i + 1], recovery));
    if (restored < 0) return { verdict: 'INCONCLUSIVE', reason: 'RECOVERY_UNPROVED', gap };
    return { verdict: 'REPRODUCED_HOSTED_MAC_SAMPLED', onsetFromDownMs: active[first].t - events.down,
      sampledRecoveryMs: active[restored].t - active[first].t, absentSamples: active.slice(first, restored).filter(absent).length, gap };
  }
  if (active.some(r => !bodyVisible(r, reference) && !bodyVisible(r, recovery)))
    return { verdict: 'INCONCLUSIVE', reason: 'MODEL_SIGNAL_AMBIGUOUS', gap };
  const changed = active.some(r => ['blue','foreground','edges','mean'].some(k => !near(r.model[k], reference.model[k], k === 'mean' ? 0.1 : 0.0005)));
  if (!changed) return { verdict: 'INCONCLUSIVE', reason: 'STALE_OR_UNCHANGED_READBACK', gap };
  return { verdict: 'NO_DROPOUT_IN_SAMPLED_WINDOW', gap };
}

// Execute in the browser. All buffers remain in memory; only the seven aggregate
// numbers per region and monotonic sample times cross CDP.
function startSampler(maxRows) {
  const source = document.querySelector('#nvwa');
  const probe = document.createElement('canvas'); probe.width = 320; probe.height = 180;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  const rows = [];
  const state = { rows, active: true, overflow: false, error: false };
  window.__issue86Trace = state;
  const model = [115, 29, 80, 82], stage = [61, 29, 30, 82], ui = [2, 10, 38, 18];
  function pixel(data, x, y) { return (y * probe.width + x) * 4; }
  function count(data, box, reference) {
    const [x,y,w,h] = box;
    let blue=0,foreground=0,edges=0,opaque=0,total=0,lo=255,hi=0,top=0,bottom=0;
    const band = Math.floor(h/4);
    for (let j=y; j<y+h; j++) {
      const bg = reference(j);
      for (let i=x; i<x+w; i++) {
        const k=pixel(data,i,j), r=data[k],g=data[k+1],b=data[k+2];
        const lum=(r+g+b)/3;
        total+=lum; lo=Math.min(lo,lum); hi=Math.max(hi,lum);
        if (j < y+band) top+=lum;
        if (j >= y+h-band) bottom+=lum;
        opaque+=data[k+3]===255; blue+=b>r+20 && b>g+10;
        foreground+=Math.abs(r-bg[0])+Math.abs(g-bg[1])+Math.abs(b-bg[2])>48;
        if(i>x) edges+=Math.abs(r-data[k-4])+Math.abs(g-data[k-3])+Math.abs(b-data[k-2])>42;
      }
    }
    const n=w*h;
    return {blue:blue/n,foreground:foreground/n,edges:edges/n,opaque:opaque/n,mean:total/n,spread:hi-lo,bandContrast:(top-bottom)/(w*band)};
  }
  function sample(t) {
    if (!state.active) return;
    if (rows.length >= maxRows) { state.overflow=true; state.active=false; return; }
    try {
      const now=performance.now();
      // A no-op/transparent source draw must not reuse the previous healthy copy.
      ctx.clearRect(0,0,probe.width,probe.height);
      ctx.drawImage(source,0,0,probe.width,probe.height);
      const data=ctx.getImageData(0,0,probe.width,probe.height).data;
      const bg = j => {
        const channels=[[],[],[]];
        for(let x=stage[0]; x<stage[0]+stage[2]; x++){
          const k=pixel(data,x,j); for(let c=0;c<3;c++) channels[c].push(data[k+c]);
        }
        return channels.map(a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]);
      };
      const refs=new Map(); for(let y=stage[1];y<stage[1]+stage[3];y++) refs.set(y,bg(y));
      const ref = y => refs.get(y);
      const uiRef = y => {const k=pixel(data,ui[0],y); return [data[k],data[k+1],data[k+2]];};
      const m=count(data,model,ref),s=count(data,stage,ref),u=count(data,ui,uiRef);
      rows.push({t,now,done:performance.now(),width:source.width,height:source.height,dpr:devicePixelRatio,model:m,stage:s,ui:u});
      requestAnimationFrame(sample);
    } catch {state.error=true;state.active=false;}
  }
  requestAnimationFrame(sample);
  return true;
}

// Locate candidate controls from the pinned layout and actual neutral-filled
// widget rectangles. Coordinates are hypotheses until ordinary Save/inspect
// proves the exact edit and Undo on a disposable session. No OCR/image export.
function layoutProbe() {
  const source=document.querySelector('#nvwa');
  if(source.width!==1280 || source.height!==720 || devicePixelRatio!==1) return null;
  const c=document.createElement('canvas'); c.width=source.width;c.height=source.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.clearRect(0,0,c.width,c.height);ctx.drawImage(source,0,0);
  function rectangles(x,y,w,h) {
    const data=ctx.getImageData(x,y,w,h).data;
    const seen=new Uint8Array(w*h);
    function match(i, shade){const k=i*4;return data[k+3]===255 && Math.abs(data[k]-shade)<=3 && Math.abs(data[k+1]-shade)<=3 && Math.abs(data[k+2]-shade)<=3;}
    const result=[];
    // Pinned egui inactive dark/light widget fills; allow sRGB round-trip rounding.
    for(const shade of [60,230]){
      seen.fill(0);
      for(let i=0;i<w*h;i++) {
        if(seen[i]||!match(i,shade))continue;
        const queue=[i];seen[i]=1;let minX=w,maxX=0,minY=h,maxY=0;
        for(let n=0;n<queue.length;n++){
          const k=queue[n], px=k%w,py=Math.floor(k/w);
          minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);
          for(const q of [px>0?k-1:-1,px<w-1?k+1:-1,py>0?k-w:-1,py<h-1?k+w:-1])
            if(q>=0&&!seen[q]&&match(q,shade)){seen[q]=1;queue.push(q);}
        }
        const rw=maxX-minX+1,rh=maxY-minY+1;
        if(queue.length/(rw*rh)>=0.40)result.push({x:x+minX,y:y+minY,w:rw,h:rh});
      }
    }
    return result;
  }
  const buttons=rectangles(0,0,1280,44).filter(r=>r.w>=25 && r.w<=82 && r.h>=12 && r.h<=32 && r.y>0 && r.y+r.h<44).sort((a,b)=>a.x-b.x);
  const left=buttons.filter(r=>r.x<185);
  const right=buttons.filter(r=>r.x>510 && r.x<1190);
  const inspector=rectangles(1000,90,145,240);
  const rails=inspector.filter(r=>r.w>=94 && r.w<=104 && r.h>=7 && r.h<=23 && r.x<1025);
  // A visible handle stroke can split the flat rail into two components.
  for(const a of inspector.filter(r=>r.w>=34&&r.w<=55&&r.h>=6&&r.h<=10&&r.x<1025)){
    for(const b of inspector.filter(r=>r.w>=34&&r.w<=55&&r.h>=6&&r.h<=10&&r.x>a.x)){
      const gap=b.x-a.x-a.w, width=b.x+b.w-a.x;
      if(gap>=4&&gap<=22&&width>=94&&width<=104&&Math.abs(a.y-b.y)<=2&&Math.abs(a.h-b.h)<=2)
        rails.push({x:a.x,y:Math.min(a.y,b.y),w:width,h:Math.max(a.h,b.h)});
    }
  }
  rails.sort((a,b)=>a.y-b.y);
  const unique=rails.filter((r,i)=>!rails.slice(0,i).some(q=>Math.abs(q.y-r.y)<=2&&Math.abs(q.x-r.x)<=2));
  if(left.length<2 || left[1].x-left[0].x>95 || Math.abs(left[0].y-left[1].y)>4 || right.length<2 || unique.length<2 || Math.abs(unique[0].x-unique[1].x)>2 || unique[1].y-unique[0].y<20 || unique[1].y-unique[0].y>65)return null;
  const center=r=>({x:r.x+r.w/2,y:r.y+r.h/2});
  const rail=unique[0], start=center(rail);
  return {undo:center(left[0]),save:center(right.at(-1)),start,finish:{x:start.x+0.2*(rail.w-2*5.4),y:start.y},railWidth:rail.w};
}

// Native default WebGPU adapter, with stage-coded failures. The buffer proof
// separates basic GPU submission from the canvas path; no raw error text or
// pixels escape this synthetic page. Submit and canvas copy are synchronous.
const PROBE_STAGES = new Set(['GPU_API','REQUEST_ADAPTER','ADAPTER_INFO','REQUEST_DEVICE','BUFFER_SETUP','BUFFER_SUBMIT','BUFFER_MAP','BUFFER_READ','CANVAS_SETUP','CONTEXT_CONFIGURE','SHADER_SETUP','SHADER_INFO','PIPELINE_SETUP','BIND_SETUP','COPY_SETUP','FRAME_WAIT','RENDER_SUBMIT','COPY_READ','FENCE','COUNTS','DEVICE_DESTROY','PROBE_INTERNAL']);
const PROBE_CLASSES = new Set(['NONE','CHECK','TYPE_ERROR','OPERATION_ERROR','NOT_SUPPORTED','INVALID_STATE','SECURITY_ERROR','ABORT_ERROR','RANGE_ERROR','UNKNOWN']);
const PROBE_REASONS = new Set(['OK','GPU_API_MISSING','ADAPTER_NULL','SOFTWARE_ADAPTER','BUFFER_SENTINEL_MISMATCH','CANVAS_CONTEXT_NULL','SHADER_ERRORS','COPY_CONTEXT_NULL','READBACK_COUNTS_MISMATCH','DEVICE_LOST','STAGE_EXCEPTION','PROBE_INTERNAL']);
const ADAPTER_CLASSES = new Set(['UNPROVED','SWIFTSHADER_REPORTED','SOFTWARE_REPORTED','FALLBACK_REPORTED','VIRTUAL_REPORTED','METAL_REPORTED','APPLE_REPORTED','UNCLASSIFIED']);
async function syntheticProbe() {
  const stages=[];
  const values=[];
  let device, adapterClass='UNPROVED', fallbackKnown=0, fallback=0, shaderErrors=0, bufferValue=0, deviceLost=0;
  class Check extends Error { constructor(reason){super();this.reason=reason;} }
  class Failed extends Error { constructor(stage,reason,errorClass){super();Object.assign(this,{stage,reason,errorClass});} }
  function check(value, reason){if(!value)throw new Check(reason);}
  function category(error){
    if(error instanceof Check)return 'CHECK';
    const names={TypeError:'TYPE_ERROR',OperationError:'OPERATION_ERROR',NotSupportedError:'NOT_SUPPORTED',InvalidStateError:'INVALID_STATE',SecurityError:'SECURITY_ERROR',AbortError:'ABORT_ERROR',RangeError:'RANGE_ERROR'};
    return Object.prototype.hasOwnProperty.call(names,error?.name)?names[error.name]:'UNKNOWN';
  }
  function failed(stage,start,error){
    const errorClass=category(error),reason=error instanceof Check?error.reason:'STAGE_EXCEPTION';
    stages.push({stage,ms:performance.now()-start,ok:0,errorClass,reason});throw new Failed(stage,reason,errorClass);
  }
  function sync(stage,operation){
    const start=performance.now();
    try{const result=operation();stages.push({stage,ms:performance.now()-start,ok:1,errorClass:'NONE',reason:'OK'});return result;}
    catch(error){failed(stage,start,error);}
  }
  async function asyncStage(stage,operation){
    const start=performance.now();
    try{const result=await operation();stages.push({stage,ms:performance.now()-start,ok:1,errorClass:'NONE',reason:'OK'});return result;}
    catch(error){failed(stage,start,error);}
  }
  try{
    const gpu=sync('GPU_API',()=>{check(navigator.gpu,'GPU_API_MISSING');return navigator.gpu;});
    const adapter=await asyncStage('REQUEST_ADAPTER',async()=>{const a=await gpu.requestAdapter();check(a,'ADAPTER_NULL');return a;});
    sync('ADAPTER_INFO',()=>{
      const info=adapter.info??{};
      const text=[info.vendor,info.architecture,info.device,info.description].join(' ');
      fallbackKnown=Number(typeof info.isFallbackAdapter==='boolean'||typeof adapter.isFallbackAdapter==='boolean');
      fallback=Number(info.isFallbackAdapter===true||adapter.isFallbackAdapter===true);
      if(/swiftshader/i.test(text))adapterClass='SWIFTSHADER_REPORTED';
      else if(/software|llvmpipe|lavapipe/i.test(text))adapterClass='SOFTWARE_REPORTED';
      else if(fallback)adapterClass='FALLBACK_REPORTED';
      else if(/virtual|paravirtual/i.test(text))adapterClass='VIRTUAL_REPORTED';
      else if(/metal/i.test(text))adapterClass='METAL_REPORTED';
      else if(/apple/i.test(text))adapterClass='APPLE_REPORTED';
      else adapterClass='UNCLASSIFIED';
      // No forcing or switching to software. Abort if the ordinary selection explicitly reports it.
      check(!['SWIFTSHADER_REPORTED','SOFTWARE_REPORTED','FALLBACK_REPORTED'].includes(adapterClass),'SOFTWARE_ADAPTER');
    });
    device=await asyncStage('REQUEST_DEVICE',()=>adapter.requestDevice());
    device.lost?.then(info=>{if(info.reason!=='destroyed')deviceLost=1;}).catch(()=>{deviceLost=1;});
    const buffers=sync('BUFFER_SETUP',()=>({
      input:device.createBuffer({size:4,usage:GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST}),
      output:device.createBuffer({size:4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST}),
    }));
    sync('BUFFER_SUBMIT',()=>{
      device.queue.writeBuffer(buffers.input,0,new Uint32Array([12345]));
      const encoder=device.createCommandEncoder();encoder.copyBufferToBuffer(buffers.input,0,buffers.output,0,4);
      device.queue.submit([encoder.finish()]);
    });
    await asyncStage('BUFFER_MAP',()=>buffers.output.mapAsync(GPUMapMode.READ));
    sync('BUFFER_READ',()=>{
      const value=new Uint32Array(buffers.output.getMappedRange())[0];bufferValue=Number.isInteger(value)?value:0;
      buffers.output.unmap();buffers.output.destroy();buffers.input.destroy();
      check(bufferValue===12345,'BUFFER_SENTINEL_MISMATCH');
    });
    const canvas=sync('CANVAS_SETUP',()=>{const c=document.createElement('canvas');c.width=96;c.height=32;document.body.append(c);return c;});
    const {target,format}=sync('CONTEXT_CONFIGURE',()=>{
      const t=canvas.getContext('webgpu');check(t,'CANVAS_CONTEXT_NULL');
      const f=gpu.getPreferredCanvasFormat();t.configure({device,format:f,alphaMode:'opaque'});return {target:t,format:f};
    });
    const shader=sync('SHADER_SETUP',()=>device.createShaderModule({code:`
      @group(0) @binding(0) var<uniform> present: u32;
      @vertex fn v(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
        let p=array<vec2f,3>(vec2f(-1.,-1.),vec2f(3.,-1.),vec2f(-1.,3.)); return vec4f(p[i],0.,1.);
      }
      @fragment fn f(@builtin(position) p:vec4f)->@location(0) vec4f {
        if p.x>64. {return vec4f(1.,1.,1.,1.);}
        if p.x>32. && present==1u {return vec4f(0.,0.,1.,1.);}
        return vec4f(.25,.25,.25,1.);
      }`}));
    await asyncStage('SHADER_INFO',async()=>{const info=await shader.getCompilationInfo();shaderErrors=info.messages.filter(m=>m.type==='error').length;check(shaderErrors===0,'SHADER_ERRORS');});
    const pipeline=await asyncStage('PIPELINE_SETUP',()=>device.createRenderPipelineAsync({layout:'auto',vertex:{module:shader,entryPoint:'v'},fragment:{module:shader,entryPoint:'f',targets:[{format}]},primitive:{topology:'triangle-list'}}));
    const {uniform,group}=sync('BIND_SETUP',()=>{const u=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});return{uniform:u,group:device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:u}}]})};});
    const {copy,c}=sync('COPY_SETUP',()=>{const copy=document.createElement('canvas');copy.width=96;copy.height=32;const c=copy.getContext('2d',{willReadFrequently:true});check(c,'COPY_CONTEXT_NULL');return {copy,c};});
    for(const present of [1,0,1]){
      await asyncStage('FRAME_WAIT',()=>new Promise(resolve=>requestAnimationFrame(resolve)));
      sync('RENDER_SUBMIT',()=>{
        check(!deviceLost,'DEVICE_LOST');device.queue.writeBuffer(uniform,0,new Uint32Array([present]));
        const encoder=device.createCommandEncoder();const pass=encoder.beginRenderPass({colorAttachments:[{view:target.getCurrentTexture().createView(),clearValue:[0,0,0,1],loadOp:'clear',storeOp:'store'}]});
        pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();device.queue.submit([encoder.finish()]);
      });
      // The copy must run in the same task as submit, BEFORE any fence or await.
      sync('COPY_READ',()=>{
        c.clearRect(0,0,copy.width,copy.height);c.drawImage(canvas,0,0);
        const sample=x=>{const a=c.getImageData(x,4,24,24).data;let blue=0,opaque=0,white=0,neutral=0;
          for(let i=0;i<a.length;i+=4){blue+=a[i+2]>a[i]+80&&a[i+2]>a[i+1]+80;opaque+=a[i+3]===255;white+=a[i]>235&&a[i+1]>235&&a[i+2]>235;neutral+=a[i]>20&&a[i]<220&&Math.abs(a[i]-a[i+1])<3&&Math.abs(a[i]-a[i+2])<3;}return{blue,opaque,white,neutral};};
        values.push([sample(4),sample(36),sample(68)]);
      });
      await asyncStage('FENCE',()=>device.queue.onSubmittedWorkDone());
    }
    sync('COUNTS',()=>{check(!deviceLost,'DEVICE_LOST');check(values.length===3&&values.every(([s,m,u],i)=>s.neutral===576&&s.opaque===576&&m.opaque===576&&u.opaque===576&&u.white===576&&(i===1?m.blue===0&&m.neutral===576:m.blue===576)),'READBACK_COUNTS_MISMATCH');});
    sync('DEVICE_DESTROY',()=>device.destroy());
    return {ok:1,stages,adapterClass,fallbackKnown,fallback,shaderErrors,bufferValue,deviceLost,values};
  }catch(error){
    try{device?.destroy();}catch{}
    const failure=error instanceof Failed?{stage:error.stage,reason:error.reason,errorClass:error.errorClass}:{stage:'PROBE_INTERNAL',reason:'PROBE_INTERNAL',errorClass:'UNKNOWN'};
    return {ok:0,stages,adapterClass,fallbackKnown,fallback,shaderErrors,bufferValue,deviceLost,values,failure};
  }
}

function systemGpuClass(devices){
  const text=JSON.stringify(devices??[]);
  if(/swiftshader/i.test(text))return 'SWIFTSHADER_REPORTED';
  if(/software|llvmpipe|lavapipe/i.test(text))return 'SOFTWARE_REPORTED';
  if(/virtual|paravirtual/i.test(text))return 'VIRTUAL_REPORTED';
  if(/metal/i.test(text))return 'METAL_REPORTED';
  if(/apple/i.test(text))return 'APPLE_REPORTED';
  return 'UNCLASSIFIED';
}
function validProbeRecord(record){
  return record&&PROBE_STAGES.has(record.stage)&&PROBE_REASONS.has(record.reason)&&PROBE_CLASSES.has(record.errorClass)&&Number.isFinite(record.ms)&&record.ms>=0&&(record.ok===0||record.ok===1);
}
function validProbeResult(result){
  if(!result||!ADAPTER_CLASSES.has(result.adapterClass)||![0,1].includes(result.ok)||![0,1].includes(result.fallbackKnown)||![0,1].includes(result.fallback)||![0,1].includes(result.deviceLost)||!Number.isInteger(result.shaderErrors)||result.shaderErrors<0||!Number.isInteger(result.bufferValue)||!Array.isArray(result.stages)||result.stages.length>40||!result.stages.every(validProbeRecord)||!Array.isArray(result.values)||result.values.length>3)return false;
  if(!result.values.every(row=>Array.isArray(row)&&row.length===3&&row.every(r=>['blue','opaque','white','neutral'].every(k=>Number.isInteger(r?.[k])&&r[k]>=0&&r[k]<=576))))return false;
  if(result.ok===0)return result.failure&&PROBE_STAGES.has(result.failure.stage)&&PROBE_REASONS.has(result.failure.reason)&&PROBE_CLASSES.has(result.failure.errorClass);
  const expected=['GPU_API','REQUEST_ADAPTER','ADAPTER_INFO','REQUEST_DEVICE','BUFFER_SETUP','BUFFER_SUBMIT','BUFFER_MAP','BUFFER_READ','CANVAS_SETUP','CONTEXT_CONFIGURE','SHADER_SETUP','SHADER_INFO','PIPELINE_SETUP','BIND_SETUP','COPY_SETUP',...Array.from({length:3},()=>['FRAME_WAIT','RENDER_SUBMIT','COPY_READ','FENCE']).flat(),'COUNTS','DEVICE_DESTROY'];
  return !result.failure&&result.stages.length===expected.length&&result.stages.every((r,i)=>r.ok===1&&r.stage===expected[i])&&result.bufferValue===12345&&result.shaderErrors===0&&result.deviceLost===0&&result.fallback===0&&!['UNPROVED','SWIFTSHADER_REPORTED','SOFTWARE_REPORTED','FALLBACK_REPORTED'].includes(result.adapterClass)&&result.values.length===3&&result.values.every(([s,m,u],i)=>s.neutral===576&&s.opaque===576&&m.opaque===576&&u.opaque===576&&u.white===576&&(i===1?m.blue===0&&m.neutral===576:m.blue===576));
}
function reportProbe(result,systemClass){
  requireThat(validProbeResult(result),'PROBE_RESULT_UNPROVED');
  for(const r of result.stages)log('capability_stage',{stage:r.stage,ms:r.ms,ok:r.ok,errorClass:r.errorClass,reason:r.reason});
  log('adapter',{adapterClass:result.adapterClass,systemGpuClass:systemClass,fallbackKnown:result.fallbackKnown,fallback:result.fallback,physicalGpuProof:0});
  log('capability_counts',{ok:result.ok,bufferValue:result.bufferValue,shaderErrors:result.shaderErrors,deviceLost:result.deviceLost,values:result.values.map(row=>row.map(r=>({blue:r.blue,opaque:r.opaque,white:r.white,neutral:r.neutral})))});
  if(!result.ok){log('capability_failure',{stage:result.failure.stage,reason:result.failure.reason,errorClass:result.failure.errorClass});throw new Stop('CAPABILITY_FAILED');}
  return result.adapterClass;
}

class CDP {
  constructor(ws) { this.ws=ws;this.next=0;this.pending=new Map();this.listeners=[];
    ws.addEventListener('message',e=>{let p;try{p=JSON.parse(e.data);}catch{return;}
      const item=this.pending.get(p.id);if(item){clearTimeout(item.timer);this.pending.delete(p.id);if(p.error)item.reject(new Stop('CDP_ERROR'));else item.resolve(p.result);}
      else if(p.method)for(const listener of this.listeners)listener(p);
    });
    ws.addEventListener('close',()=>{for(const item of this.pending.values()){clearTimeout(item.timer);item.reject(new Stop('CDP_CLOSED'));}this.pending.clear();});
  }
  call(method,params={},sessionId,ms=20000){return new Promise((resolve,reject)=>{const id=++this.next;
    const timer=setTimeout(()=>{this.pending.delete(id);reject(new Stop('CDP_TIMEOUT'));},ms);this.pending.set(id,{resolve,reject,timer});
    this.ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});}
  close(){this.ws.close();}
}
async function listen(server){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});return server.address().port;}
function errorKind(value){const s=String(value??'').toLowerCase();return /device.?lost/.test(s)?'device_lost':/webgpu|wgpu|shader|validation/.test(s)?'gpu_validation':/network|fetch|failed to load/.test(s)?'network':'other';}
function isLocalPageRequest(url,origin){return url===origin || url.startsWith(origin+'/') || url.startsWith(`blob:${origin}/`) || url.startsWith('data:');}
function denyProxyConnect(socket, onReset, onFault) {
  socket.on('error', error => {
    if (error.code === 'ECONNRESET' || error.code === 'EPIPE') onReset();
    else onFault();
    socket.destroy();
  });
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
}
async function browserIdentity(mode,scratch){
  const identity=await fs.lstat(CHROME).catch(()=>null);
  requireThat(identity?.isFile()&&!identity.isSymbolicLink(),'CHROME_ABSENT');
  const architecture=spawnSync('/usr/bin/lipo',['-archs',CHROME],{encoding:'utf8',timeout:30000,killSignal:'SIGKILL',stdio:['ignore','pipe','pipe']});
  requireThat(architecture.status===0&&architecture.stdout.trim().split(/\s+/).includes('arm64'),'CHROME_ARCH_UNPROVED');
  const version=spawnSync('/usr/bin/arch',['-arm64',CHROME,'--version'],{encoding:'utf8',timeout:30000,killSignal:'SIGKILL',stdio:['ignore','pipe','pipe']});
  const match=version.stdout?.trim().match(/^Google Chrome (\d+\.\d+\.\d+\.\d+)$/);
  requireThat(version.status===0&&match,'CHROME_VERSION_UNPROVED');
  const digest=createHash('sha256');for await(const chunk of createReadStream(CHROME))digest.update(chunk);
  const observed={version:match[1],sha256:digest.digest('hex'),arm64:1,metadataVersionMatch:Number(match[1]===IMAGE_METADATA_CHROME)};
  const receipt=path.join(scratch,'browser-identity.json');
  if(mode==='probe')await fs.writeFile(receipt,JSON.stringify(observed),{flag:'wx',mode:0o600});
  else requireThat(same(JSON.parse(await fs.readFile(receipt,'utf8')),observed),'CHROME_IDENTITY_CHANGED');
  log('browser_identity',observed);
}
let activeChrome;
function browserAlive(child){return child?.pid&&child.exitCode===null&&child.signalCode===null;}
async function terminateBrowser(child){
  if(!browserAlive(child))return;
  try{child.kill('SIGTERM');}catch{}
  for(let i=0;i<5&&browserAlive(child);i++)await sleep(100);
  if(browserAlive(child))try{child.kill('SIGKILL');}catch{}
}
async function createBrowser(scratch,exportRoot) {
  const profile=await fs.mkdtemp(path.join(scratch,'chrome-'));
  let browser,cdp,server,proxy;
  let denied=0,proxyResets=0,proxyFaults=0;
  const deniedSockets=new Set();
  const closeDeniedSockets=()=>{for(const socket of deniedSockets)socket.destroy();deniedSockets.clear();};
  const errors={device_lost:0,gpu_validation:0,network:0,other:0};let warnings=0;
  const responseMap=new Map(),finished=new Set();let external=0;
  try{
    proxy=http.createServer((req,res)=>{denied++;res.writeHead(403).end();});
    proxy.on('connect',(_req,socket)=>{
      denied++;
      deniedSockets.add(socket);
      socket.once('close',()=>deniedSockets.delete(socket));
      denyProxyConnect(socket,()=>{proxyResets++;},()=>{proxyFaults++;});
    });
    const proxyPort=await listen(proxy);
    server=http.createServer(async(req,res)=>{try{
      if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return;}
      const p=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      if(p==='/favicon.ico'){res.writeHead(204).end();return;}
      if(p==='/__probe'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>numeric probe</title>');return;}
      if(!exportRoot || !/^\/(?:index\.html|nvwa_studio\.js|nvwa_studio_bg\.wasm|assets\/[^.][^?]*|works\/b1-appearance\.nvwa\.json)$/.test(p)){res.writeHead(404).end();return;}
      const file=await fs.realpath(path.join(exportRoot,p));
      if(!file.startsWith(exportRoot+path.sep)){res.writeHead(403).end();return;}
      const st=await fs.stat(file);if(!st.isFile()){res.writeHead(404).end();return;}
      const type={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json','.glb':'model/gltf-binary'}[path.extname(file)]??'application/octet-stream';
      res.writeHead(200,{'Content-Type':type,'Content-Length':st.size,'Cache-Control':'no-store'});
      if(req.method==='HEAD')res.end();else createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }catch{if(!res.headersSent)res.writeHead(404);res.end();}});
    const port=await listen(server), origin=`http://127.0.0.1:${port}`;
    // Runner-provided Chrome, sandbox retained. Proxy/DNS/CDP deny non-loopback;
    // no profile from an existing user, no remote debugging exposure. Use
    // Chromium's mock keychain only for this uncredentialed throwaway profile.
    browser=spawn('/usr/bin/arch',['-arm64',CHROME,'--headless=new','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${profile}`,
      '--window-size=1280,720','--force-device-scale-factor=1','--no-first-run','--no-default-browser-check','--use-mock-keychain','--disable-background-networking','--disable-sync','--disable-quic','--disable-component-update',
      '--disable-breakpad','--disable-crash-reporter',
      `--proxy-server=http://127.0.0.1:${proxyPort}`,'--proxy-bypass-list=localhost;127.0.0.1','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','about:blank'],
      {stdio:'ignore',detached:false,env:{PATH:process.env.PATH,HOME:profile,TMPDIR:profile,LANG:'C.UTF-8'}});
    browser.on('error',()=>{});
    requireThat(browser.pid,'CHROME_ABSENT');activeChrome=browser;
    const active=await until(async()=>{if(!browserAlive(browser))throw new Stop('CHROME_EXIT');try{return (await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split('\n');}catch{return null;}},30000,'CHROME_CDP_UNAVAILABLE');
    requireThat(/^\d+$/.test(active[0])&&/^\/devtools\/browser\/[\w-]+$/.test(active[1]),'CHROME_CDP_IDENTITY');
    const ws=new WebSocket(`ws://127.0.0.1:${active[0]}${active[1]}`);
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Stop('CDP_CONNECT_TIMEOUT')),10000);ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(timer);reject(new Stop('CDP_CONNECT_ERROR'));},{once:true});});
    cdp=new CDP(ws);
    const {targetId}=await cdp.call('Target.createTarget',{url:'about:blank'}); const {sessionId}=await cdp.call('Target.attachToTarget',{targetId,flatten:true});
    const call=(m,p={},ms)=>cdp.call(m,p,sessionId,ms);
    cdp.listeners.push(p=>{
      if(p.sessionId!==sessionId)return;
      const q=p.params??{};
      if(p.method==='Runtime.consoleAPICalled'){
        if(q.type==='error'||q.type==='assert') errors[errorKind(q.args?.map(a=>a.value??a.description).join(' '))]++;
        if(q.type==='warning')warnings++;
      }
      if(p.method==='Runtime.exceptionThrown')errors[errorKind(q.exceptionDetails?.text)]++;
      if(p.method==='Log.entryAdded'){if(q.entry?.level==='error')errors[errorKind(q.entry.text)]++;else if(q.entry?.level==='warning')warnings++;}
      if(p.method==='Fetch.requestPaused'){
        const local=isLocalPageRequest(q.request.url,origin);
        if(!local)external++;
        call(local?'Fetch.continueRequest':'Fetch.failRequest',local?{requestId:q.requestId}:{requestId:q.requestId,errorReason:'BlockedByClient'}).catch(()=>{external++;});
      }
      if(p.method==='Network.responseReceived'){try{const u=new URL(q.response.url);if(u.origin===origin)responseMap.set(u.pathname,{status:q.response.status,id:q.requestId});}catch{}}
      if(p.method==='Network.loadingFinished')finished.add(q.requestId);
    });
    await call('Runtime.enable');await call('Page.enable');await call('Log.enable');await call('Network.enable');await call('Network.setCacheDisabled',{cacheDisabled:true});await call('Fetch.enable',{patterns:[{urlPattern:'*'}]});
    await call('Emulation.setDeviceMetricsOverride',{width:WIDTH,height:HEIGHT,deviceScaleFactor:1,mobile:false});
    async function evaluate(expression,ms=20000){const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},ms);requireThat(!r.exceptionDetails,'PAGE_EVALUATION_ERROR');return r.result.value;}
    async function navigate(route){responseMap.clear();finished.clear();const result=await call('Page.navigate',{url:origin+route});requireThat(!result.errorText,'NAVIGATION_ERROR');
      await until(async()=>{try{return await evaluate(`location.href === ${JSON.stringify(origin+route)} && document.readyState === 'complete'`);}catch(e){if(e instanceof Stop && ['CDP_ERROR','PAGE_EVALUATION_ERROR'].includes(e.message))return false;throw e;}},20000,'NAVIGATION_CONTEXT');
    }
    let adapterClass='UNPROVED';
    async function probe(){
      let stage='BROWSER_NAVIGATION';
      try{
        await navigate('/__probe');
        stage='SYSTEM_INFO';const info=await cdp.call('SystemInfo.getInfo');const systemClass=systemGpuClass(info.gpu?.devices);
        stage='PAGE_EVALUATE';const result=await evaluate(`(${syntheticProbe.toString()})()`,45000);
        stage='PROBE_RESULT';adapterClass=reportProbe(result,systemClass);
        stage='NETWORK_BOUNDARY';requireThat(external===0&&proxyFaults===0,'NETWORK_BOUNDARY');
        stage='BROWSER_ERRORS';requireThat(Object.values(errors).every(n=>n===0),'BROWSER_ERROR_OBSERVED');
      }catch(e){log('probe_stop',{stage,reason:e instanceof Stop?e.message:'INTERNAL_ERROR'});throw e;}
    }
    let stopped=false;
    async function stop(){
      if(stopped)return;stopped=true;
      // Browser.close is scoped to this CDP instance. Chrome remains in the
      // bounded Python phase's process group, including its helper children.
      try{await cdp?.call('Browser.close',{},undefined,1500);}catch{}
      cdp?.close();await sleep(200);await terminateBrowser(browser);activeChrome=undefined;
      closeDeniedSockets();server.closeAllConnections();proxy.closeAllConnections();server.close();proxy.close();
      log('browser_errors',{...errors,warnings,externalBlocked:external,proxyDenied:denied,proxyResets,proxyFaults});
    }
    return {cdp,call,evaluate,navigate,probe,stop,origin,responseMap,finished,errors,get adapterClass(){return adapterClass;},get external(){return external;},get proxyFaults(){return proxyFaults;}};
  }catch(e){cdp?.close();await terminateBrowser(browser);activeChrome=undefined;closeDeniedSockets();for(const s of [server,proxy])if(s){s.closeAllConnections();s.close();}throw e;}
}

function inspect(cli, file, assets) {
  const run=(args)=>spawnSync(cli,args,{encoding:'utf8',timeout:15000,maxBuffer:3*1024*1024,stdio:['ignore','pipe','pipe']});
  const a=run(['inspect',file]);requireThat(a.status===0,'CLI_INSPECT');const b=run(['validate',file,assets]);requireThat(b.status===0,'CLI_VALIDATE');
  const work=JSON.parse(a.stdout), validation=JSON.parse(b.stdout);requireThat(validation.valid===true&&validation.asset_checked===true&&validation.revision===work.revision,'CLI_VALIDATION_IDENTITY');return work;
}
function expected(base,revision,value){const copy=structuredClone(base);copy.revision=revision;copy.character.parameters.torso_length=value;return copy;}
function same(a,b){try{assert.deepStrictEqual(a,b);return true;}catch{return false;}}
function evidence(work,phase){log('work_identity',{phase,revision:work.revision,torso:work.character.parameters.torso_length,identityVerified:1});}
async function openProduct(browser){
  await browser.navigate(`/index.html?work=${WORK}`);
  await until(async()=>{if(browser.external||browser.proxyFaults)throw new Stop('NETWORK_BOUNDARY');return await browser.evaluate("document.querySelector('#boot-status')?.hidden === true && document.querySelector('#nvwa')?.width === 1280 && document.querySelector('#nvwa')?.height === 720 && devicePixelRatio === 1") && requiredRequests.every(p=>{const r=browser.responseMap.get(p);return r?.status===200&&browser.finished.has(r.id);});},65000,'STUDIO_BOOT_OR_HTTP');
  await browser.evaluate(`(${startSampler.toString()})(${MAX_ROWS})`);
  const sample=await stable(browser,15000);
  await browser.evaluate('window.__issue86Trace.active=false');return sample;
}
async function stable(browser,ms){return until(async()=>{const t=await browser.evaluate('({rows:window.__issue86Trace?.rows.slice(-10),error:window.__issue86Trace?.error,overflow:window.__issue86Trace?.overflow})');if(t?.error||t?.overflow)throw new Stop('READBACK_UNAVAILABLE');return stableReference(t?.rows??[]);},ms,'STABLE_ROIS_UNPROVED');}
async function click(browser,p){await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'none'});await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',buttons:1,clickCount:1});await sleep(80);await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',buttons:0,clickCount:1});}
async function save(browser,point,scratch,cli,assets){
  const directory=await fs.mkdtemp(path.join(scratch,'save-'));
  await browser.cdp.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory,eventsEnabled:true});
  await click(browser,point);
  const file=await until(async()=>{const names=await fs.readdir(directory);if(names.some(n=>n.endsWith('.crdownload')))return null;if(names.length>1)throw new Stop('SAVE_FILE_COUNT');if(names.length!==1)return null;
    const p=path.join(directory,names[0]),s=await fs.lstat(p);requireThat(s.isFile()&&!s.isSymbolicLink()&&s.size>0&&s.size<=2*1024*1024,'SAVE_FILE_SHAPE');return p;},7000,'NORMAL_SAVE_UNPROVED');
  return inspect(cli,file,assets);
}
async function drag(browser,layout){
  const {start,finish}=layout;const events={};
  await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:start.x,y:start.y,button:'none'});
  events.down=await browser.evaluate('performance.now()');
  await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',x:start.x,y:start.y,button:'left',buttons:1,clickCount:1});await sleep(80);
  for(let i=1;i<=3;i++){await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:start.x+(finish.x-start.x)*i/3,y:start.y,button:'left',buttons:1});await sleep(65);}
  events.up=await browser.evaluate('performance.now()');await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:finish.x,y:finish.y,button:'left',buttons:0,clickCount:1});events.returned=await browser.evaluate('performance.now()');return events;
}
async function undo(browser,point){const events={};await browser.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y,button:'none'});events.down=await browser.evaluate('performance.now()');await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});await sleep(80);events.up=await browser.evaluate('performance.now()');await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',buttons:0,clickCount:1});events.returned=await browser.evaluate('performance.now()');return events;}
async function measure(browser,operation){
  await browser.evaluate(`(${startSampler.toString()})(${MAX_ROWS})`);const reference=await stable(browser,15000);
  const events=await operation();await sleep(10000);const result=await browser.evaluate('window.__issue86Trace.active=false;({rows:window.__issue86Trace.rows,overflow:window.__issue86Trace.overflow,error:window.__issue86Trace.error})');
  return{reference,events,...result};
}
function maxUnchangedModelMs(rows) {
  let start=null, previous=null, longest=0;
  for(const row of rows){
    if(!validRow(row)){start=null;previous=null;continue;}
    const identical=previous && ['blue','foreground','edges','opaque','mean','spread','bandContrast'].every(k=>row.model[k]===previous.model[k]);
    if(!identical)start=row.t;
    longest=Math.max(longest,row.t-start);
    previous=row;
  }
  return longest;
}
function reportTrace(label,trace,recovery){
  const result=classify(trace.rows,trace.reference,recovery,trace.events,trace.overflow||trace.error);
  // An unchanged numeric model may be a normally settled image or stale source;
  // this duration is descriptive, not proof of compositor frame freshness.
  log('trace_result',{label,...result,rows:trace.rows.length,eventTimes:trace.events,cadenceMs:trace.reference.cadence,maxUnchangedModelMs:maxUnchangedModelMs(trace.rows)});
  for(let i=0;i<trace.rows.length;i+=40){const rows=trace.rows.slice(i,i+40).map(r=>[r.t,r.now,r.done,r.width,r.height,r.dpr,...['model','stage','ui'].flatMap(k=>['blue','foreground','edges','opaque','mean','spread','bandContrast'].map(n=>Number(r[k][n].toFixed(4))))]);log('trace_counts',{label,offset:i,rows});}
  return result;
}
async function replay(browser,scratch,root,cli,assets){
  const original=path.join(root,WORK);requireThat(sha(await fs.readFile(original))===WORK_SHA,'WORK_SHA');const base=inspect(cli,original,assets);
  requireThat(base.revision===2&&base.character.parameters.torso_length===0,'WORK_BASELINE');
  // A single disposable calibration. Numeric rectangle hypotheses cannot become
  // evidence unless normal Save proves exact input, a one-revision edit, and Undo.
  const initial=await openProduct(browser);const layout=await browser.evaluate(`(${layoutProbe.toString()})()`);requireThat(layout,'CONTROL_GEOMETRY_UNAVAILABLE');
  requireThat(same(await save(browser,layout.save,scratch,cli,assets),base),'CALIBRATION_BASE_SAVE');
  await drag(browser,layout);let edit=await save(browser,layout.save,scratch,cli,assets);
  if(!same(edit,expected(base,3,0.4))){
    const actual=edit.character?.parameters?.torso_length;
    requireThat(Number.isFinite(actual)&&actual>=0.30&&actual<=0.50&&same(edit,expected(base,3,actual)),'CALIBRATION_WRONG_GESTURE');
    const shift=(0.4-actual)*(layout.railWidth-10.8)/2;requireThat(Math.abs(shift)<=4,'CALIBRATION_RANGE');
    await undo(browser,layout.undo);requireThat(same(await save(browser,layout.save,scratch,cli,assets),expected(base,4,0)),'CALIBRATION_UNDO');
    await openProduct(browser);const again=await browser.evaluate(`(${layoutProbe.toString()})()`);requireThat(same(again,layout),'CALIBRATION_LAYOUT_CHANGED');
    layout.finish.x+=shift;await drag(browser,layout);edit=await save(browser,layout.save,scratch,cli,assets);
  }
  requireThat(same(edit,expected(base,3,0.4)),'CALIBRATION_TARGET_UNPROVED');
  await undo(browser,layout.undo);requireThat(same(await save(browser,layout.save,scratch,cli,assets),expected(base,4,0)),'CALIBRATION_UNDO_UNPROVED');
  log('calibration',{baselineSave:1,drag:1,undo:1});
  const reset=await openProduct(browser);requireThat(bodyVisible(reset,initial),'REOPEN_BODY_UNPROVED');const reopenedLayout=await browser.evaluate(`(${layoutProbe.toString()})()`);
  requireThat(reopenedLayout&&same(reopenedLayout.save,layout.save)&&same(reopenedLayout.undo,layout.undo)&&same(reopenedLayout.start,layout.start)&&reopenedLayout.railWidth===layout.railWidth,'REOPEN_LAYOUT_MISMATCH');
  const before=await save(browser,layout.save,scratch,cli,assets);requireThat(same(before,base),'BASE_SAVE_IDENTITY');evidence(before,'before');
  const editTrace=await measure(browser,()=>drag(browser,layout));const afterEdit=await save(browser,layout.save,scratch,cli,assets);requireThat(same(afterEdit,expected(base,3,0.4)),'ACTUAL_EDIT_UNPROVED');evidence(afterEdit,'edited');
  await browser.evaluate(`(${startSampler.toString()})(${MAX_ROWS})`);const editedStable=await stable(browser,15000);await browser.evaluate('window.__issue86Trace.active=false');
  const undoTrace=await measure(browser,()=>undo(browser,layout.undo));const afterUndo=await save(browser,layout.save,scratch,cli,assets);requireThat(same(afterUndo,expected(base,4,0)),'ACTUAL_UNDO_UNPROVED');evidence(afterUndo,'undo');
  requireThat(sha(await fs.readFile(original))===WORK_SHA,'ORIGINAL_CHANGED');
  const a=reportTrace('edit',editTrace,editedStable), b=reportTrace('undo',undoTrace,reset);
  requireThat(browser.external===0&&browser.proxyFaults===0,'NETWORK_BOUNDARY');
  requireThat(Object.values(browser.errors).every(n=>n===0),'BROWSER_ERROR_OBSERVED');
  if(a.verdict==='INCONCLUSIVE'||b.verdict==='INCONCLUSIVE')throw new Stop('TRACE_INCONCLUSIVE');
  const verdict=[a,b].some(x=>x.verdict==='REPRODUCED_HOSTED_MAC_SAMPLED')?'REPRODUCED_HOSTED_MAC_SAMPLED':'NO_DROPOUT_IN_SAMPLED_WINDOW';
  log('result',{verdict,adapterClass:browser.adapterClass,hostedMacOnly:1,physicalGpuProof:0,geometryMaterialProof:0});
}

// In-memory canvas double for the actual sampler, not a browser or image file.
// A null source represents drawImage doing nothing; the destination otherwise
// retains the old buffer, just as in the independent review's regression.
function mockSampleRows(frameAt, samplerSource = startSampler.toString()) {
  const destination = new Uint8ClampedArray(320 * 180 * 4);
  const source = {width: WIDTH, height: HEIGHT};
  let input, callback, clock=0, clears=0;
  const ctx = {
    clearRect(x,y,w,h) { assert.deepEqual([x,y,w,h],[0,0,320,180]); destination.fill(0); clears++; },
    drawImage(actual,x,y,w,h) {
      assert.equal(actual,source);
      assert.deepEqual([x,y,w,h],[0,0,320,180]);
      if(input!==null) destination.set(input);
    },
    getImageData() { return {data:destination}; },
  };
  const page={};
  runInNewContext(`(${samplerSource})(${MAX_ROWS})`, {
    window:page, devicePixelRatio:1,
    document:{querySelector:()=>source,createElement:()=>({getContext:()=>ctx})},
    requestAnimationFrame:fn=>{callback=fn;}, performance:{now:()=>clock+0.1},
  });
  for(clock=0;clock<=12500;clock+=100){
    input=frameAt(clock);
    callback(clock);
  }
  assert.equal(page.__issue86Trace.error,false);
  return {rows:page.__issue86Trace.rows,clears};
}
function mockScene(width, flatStage=false) {
  const frame=new Uint8ClampedArray(320*180*4);
  for(let y=0;y<180;y++) for(let x=0;x<320;x++){
    const gray=Math.max(190,Math.min(235,Math.round(234-(y-15)*0.44)));
    let color=[gray,gray,gray];
    if (x>=115&&x<115+width&&y>=43&&y<101) color=[32,64,192];
    if (x>=2&&x<40&&y>=10&&y<28) color=x%6<3?[32,32,32]:[210,210,210];
    if (flatStage&&x>=61&&x<91&&y>=29&&y<111) color=[208,208,208];
    frame.set([...color,255],(y*320+x)*4);
  }
  return frame;
}
async function mockProbe(fault='',probeSource=syntheticProbe.toString()) {
  // In-memory only: a fence/next frame invalidates a current texture, and
  // synthetic JS failures carry deliberately private-looking text that must
  // not escape the stage enum boundary.
  let current=null,written=0,copy=null;
  const noop=()=>{};
  function rejectAt(stage,name='OperationError'){
    if(fault===stage){const e=new Error('PRIVATE_TEXT_MUST_NOT_ESCAPE');e.name=name;throw e;}
  }
  const pass={setPipeline:noop,setBindGroup:noop,draw:noop,end:noop};
  const device={
    createShaderModule:()=>({getCompilationInfo:async()=>{rejectAt('SHADER_INFO');return{messages:fault==='SHADER_ERRORS'?[{type:'error',message:'PRIVATE_TEXT_MUST_NOT_ESCAPE'}]:[]};}}),
    createRenderPipelineAsync:async()=>{rejectAt('PIPELINE_SETUP');return{getBindGroupLayout:()=>({})};},
    createBuffer:()=>({value:0,mapAsync:async()=>rejectAt('BUFFER_MAP'),getMappedRange(){return new Uint32Array([fault==='BUFFER_SENTINEL_MISMATCH'?0:this.value]).buffer;},unmap:noop,destroy:noop}),
    createBindGroup:()=>({}),
    createCommandEncoder:()=>{let kind='render',from,to;return{copyBufferToBuffer(a,_a,b){kind='buffer';from=a;to=b;},beginRenderPass(){rejectAt('RENDER_SUBMIT');return pass;},finish:()=>({kind,from,to})};},
    destroy:noop,lost:new Promise(()=>{}),
    queue:{writeBuffer(buffer,_offset,data){buffer.value=data[0];written=data[0];},submit([command]){if(command.kind==='buffer')command.to.value=command.from.value;else current=written;},
      onSubmittedWorkDone:async()=>{rejectAt('FENCE');current=null;}},
  };
  const adapter={info:{architecture:'apple',isFallbackAdapter:fault==='SOFTWARE_ADAPTER'},requestDevice:async()=>{rejectAt('REQUEST_DEVICE','PrivateUnexpectedError');return device;}};
  const webgpu={configure:()=>rejectAt('CONTEXT_CONFIGURE','TypeError'),getCurrentTexture:()=>({createView:()=>({})})};
  const copyCtx={
    clearRect:()=>{copy=null;},
    drawImage:()=>{rejectAt('COPY_READ','SecurityError');if(current!==null)copy=current;},
    getImageData(x,_y,w,h){
      const data=new Uint8ClampedArray(w*h*4);
      const color=copy===null?[0,0,0,0]:x>=64?[255,255,255,255]:x>=32&&copy===1?[0,0,255,255]:[64,64,64,255];
      for(let i=0;i<data.length;i+=4)data.set(color,i);return {data};
    },
  };
  return runInNewContext(`(${probeSource})()`,{
    navigator:{gpu:fault==='GPU_API_MISSING'?undefined:{requestAdapter:async()=>{rejectAt('REQUEST_ADAPTER','NotSupportedError');return fault==='ADAPTER_NULL'?null:adapter;},getPreferredCanvasFormat:()=> 'bgra8unorm'}},
    document:{body:{append:noop},createElement:()=>({getContext:type=>type==='webgpu'?(fault==='CANVAS_CONTEXT_NULL'?null:webgpu):(fault==='COPY_CONTEXT_NULL'?null:copyCtx)})},
    GPUBufferUsage:{UNIFORM:1,COPY_DST:2,COPY_SRC:4,MAP_READ:8},GPUMapMode:{READ:1},
    requestAnimationFrame:fn=>{current=null;fn();},performance:{now:()=>0},
  });
}
async function mock(){
  // Numeric-only fixtures measured off the historical committed healthy and
  // body-missing frames; no images loaded or generated by this test.
  const stage={blue:0,foreground:0,edges:0,opaque:1,mean:207.8,spread:33.33333,bandContrast:24.44056};
  const ui={blue:0.16228,foreground:0.3231,edges:0.23246,opaque:1,mean:44.31238,spread:235.33333,bandContrast:-25.91886};
  const model={blue:0.13171,foreground:0.21448,edges:0.09466,opaque:1,mean:193.6064,spread:235.33333,bandContrast:35.15646};
  const missingModel={blue:0,foreground:0,edges:0,opaque:1,mean:208.87307,spread:36.33333,bandContrast:24.93021};
  function row(t){return{t,now:t+0.1,done:t+0.2,width:1280,height:720,dpr:1,stage:{...stage},ui:{...ui},model:{...model,blue:t>=500?0.13671:0.13171}};}
  const rows=Array.from({length:601},(_,i)=>row(i*20)),ref=stableReference(rows.slice(0,10)),events={down:300,up:400,returned:420};assert.ok(ref);
  assert.equal(classify(rows,ref,ref,events).verdict,'NO_DROPOUT_IN_SAMPLED_WINDOW');
  const stale=rows.map(r=>({...r,model:{...model}}));assert.equal(classify(stale,ref,ref,events).reason,'STALE_OR_UNCHANGED_READBACK');
  assert.equal(maxUnchangedModelMs(stale),12000);
  const drop=structuredClone(rows);drop[25].model={...missingModel};drop[26].model={...missingModel};assert.equal(classify(drop,ref,ref,events).verdict,'REPRODUCED_HOSTED_MAC_SAMPLED');
  const controlsLost=structuredClone(drop);controlsLost[25].ui.opaque=0;assert.equal(classify(controlsLost,ref,ref,events).verdict,'INCONCLUSIVE');
  const stageLost=structuredClone(drop);stageLost[25].stage.bandContrast=0;assert.equal(classify(stageLost,ref,ref,events).reason,'CONTROL_OR_READBACK');
  const gap=drop.filter(r=>r.t<400||r.t>800);assert.equal(classify(gap,ref,ref,events).reason,'FRAME_GAP');
  const noRecovery=structuredClone(rows);for(const r of noRecovery.filter(r=>r.t>=500))r.model={...missingModel};assert.equal(classify(noRecovery,ref,ref,events).reason,'RECOVERY_UNPROVED');
  const resize=structuredClone(rows);resize[35].width=1279;assert.equal(classify(resize,ref,ref,events).verdict,'INCONCLUSIVE');
  const weak=rows.slice(0,10).map(r=>({...r,model:{...missingModel}}));assert.equal(stableReference(weak),null);
  assert.equal(stableReference(rows.slice(0,10).map(r=>({...r,stage:{...stage,bandContrast:0}}))),null);
  assert.equal(classify(rows,ref,ref,null).verdict,'INCONCLUSIVE');assert.equal(classify(rows,ref,ref,events,true).verdict,'INCONCLUSIVE');

  const initial=mockScene(30),edited=mockScene(32),bodyMissing=mockScene(0),flat=mockScene(32,true);
  const opaqueBlank=new Uint8ClampedArray(320*180*4).fill(208);
  for(let i=3;i<opaqueBlank.length;i+=4)opaqueBlank[i]=255;
  const realEvents={down:1200,up:1300,returned:1320};
  const normal=t=>t<1300?initial:edited;
  const observed=mockSampleRows(normal),actualRef=stableReference(observed.rows.slice(0,10));
  assert.ok(actualRef);assert.equal(observed.clears,observed.rows.length);
  assert.equal(classify(observed.rows,actualRef,actualRef,realEvents).verdict,'NO_DROPOUT_IN_SAMPLED_WINDOW');
  const noOp=t=>t>=1400&&t<4400?null:normal(t);
  const cleared=mockSampleRows(noOp);
  assert.equal(cleared.clears,cleared.rows.length);
  assert.equal(cleared.rows[14].model.opaque,0);
  assert.equal(classify(cleared.rows,actualRef,actualRef,realEvents).reason,'CONTROL_OR_READBACK');
  // Negative control: omit the production clear. The actual sampler then
  // reproduces the false no-dropout on this very same 3-second no-op draw.
  const oldSampler=startSampler.toString().replace('ctx.clearRect(0,0,probe.width,probe.height);','');
  assert.notEqual(oldSampler,startSampler.toString());
  const staleCopy=mockSampleRows(noOp,oldSampler);
  assert.equal(staleCopy.clears,0);
  assert.equal(classify(staleCopy.rows,actualRef,actualRef,realEvents).verdict,'NO_DROPOUT_IN_SAMPLED_WINDOW');
  const opaqueLost=mockSampleRows(t=>t>=1400&&t<4400?opaqueBlank:normal(t));
  assert.equal(opaqueLost.rows[14].stage.opaque,1);
  assert.equal(classify(opaqueLost.rows,actualRef,actualRef,realEvents).reason,'CONTROL_OR_READBACK');
  const flatControl=mockSampleRows(t=>t===1500?flat:normal(t));
  assert.equal(classify(flatControl.rows,actualRef,actualRef,realEvents).reason,'CONTROL_OR_READBACK');
  const bodyOnly=mockSampleRows(t=>t===1500||t===1600?bodyMissing:normal(t));
  assert.equal(classify(bodyOnly.rows,actualRef,actualRef,realEvents).verdict,'REPRODUCED_HOSTED_MAC_SAMPLED');

  const goodProbe=await mockProbe();assert.equal(goodProbe.ok,1);assert.equal(validProbeResult(goodProbe),true);
  assert.deepEqual(Array.from(goodProbe.values,v=>v[1].blue),[576,0,576]);assert.equal(goodProbe.bufferValue,12345);
  const lateProbe=syntheticProbe.toString().replace("sync('COPY_READ',()=>{","await asyncStage('FENCE',()=>device.queue.onSubmittedWorkDone());sync('COPY_READ',()=>{");
  assert.notEqual(lateProbe,syntheticProbe.toString());
  const late=await mockProbe('',lateProbe);assert.equal(late.ok,0);assert.equal(late.failure.reason,'READBACK_COUNTS_MISMATCH');
  const cases=[['GPU_API_MISSING','GPU_API','GPU_API_MISSING','CHECK'],['REQUEST_ADAPTER','REQUEST_ADAPTER','STAGE_EXCEPTION','NOT_SUPPORTED'],
    ['ADAPTER_NULL','REQUEST_ADAPTER','ADAPTER_NULL','CHECK'],['SOFTWARE_ADAPTER','ADAPTER_INFO','SOFTWARE_ADAPTER','CHECK'],
    ['REQUEST_DEVICE','REQUEST_DEVICE','STAGE_EXCEPTION','UNKNOWN'],['BUFFER_MAP','BUFFER_MAP','STAGE_EXCEPTION','OPERATION_ERROR'],
    ['BUFFER_SENTINEL_MISMATCH','BUFFER_READ','BUFFER_SENTINEL_MISMATCH','CHECK'],['CANVAS_CONTEXT_NULL','CONTEXT_CONFIGURE','CANVAS_CONTEXT_NULL','CHECK'],
    ['CONTEXT_CONFIGURE','CONTEXT_CONFIGURE','STAGE_EXCEPTION','TYPE_ERROR'],['SHADER_INFO','SHADER_INFO','STAGE_EXCEPTION','OPERATION_ERROR'],
    ['SHADER_ERRORS','SHADER_INFO','SHADER_ERRORS','CHECK'],['PIPELINE_SETUP','PIPELINE_SETUP','STAGE_EXCEPTION','OPERATION_ERROR'],
    ['COPY_CONTEXT_NULL','COPY_SETUP','COPY_CONTEXT_NULL','CHECK'],['RENDER_SUBMIT','RENDER_SUBMIT','STAGE_EXCEPTION','OPERATION_ERROR'],
    ['COPY_READ','COPY_READ','STAGE_EXCEPTION','SECURITY_ERROR'],['FENCE','FENCE','STAGE_EXCEPTION','OPERATION_ERROR']];
  for(const [fault,stage,reason,errorClass] of cases){
    const failed=await mockProbe(fault);assert.equal(failed.ok,0);assert.equal(validProbeResult(failed),true);
    assert.equal(failed.failure.stage,stage);assert.equal(failed.failure.reason,reason);assert.equal(failed.failure.errorClass,errorClass);
    assert.equal(JSON.stringify(failed).includes('PRIVATE_TEXT_MUST_NOT_ESCAPE'),false);
  }
  assert.equal(validProbeResult({...goodProbe,adapterClass:'RAW_GPU_STRING'}),false);
  assert.equal(validProbeResult({...goodProbe,stages:goodProbe.stages.slice(1)}),false);
  assert.equal(validProbeResult({...goodProbe,values:[]}),false);
  assert.equal(systemGpuClass([{renderer:'Virtual Metal'}]),'VIRTUAL_REPORTED');
  let resets=0,faults=0;
  for(const code of ['ECONNRESET','EPIPE','EUNEXPECTED']){
    const socket=new EventEmitter();let answer='',destroyed=false;
    socket.end=value=>{answer=value;};socket.destroy=()=>{destroyed=true;};
    denyProxyConnect(socket,()=>{resets++;},()=>{faults++;});
    assert.equal(answer,'HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.emit('error',{code});assert.equal(destroyed,true);
  }
  assert.equal(resets,2);assert.equal(faults,1);
  const origin='http://127.0.0.1:12345';
  for(const url of [origin,origin+'/index.html',`blob:${origin}/id`,'data:text/plain,local'])assert.equal(isLocalPageRequest(url,origin),true);
  for(const url of ['https://example.invalid/', 'http://127.0.0.1:12346/', 'http://127.0.0.1:12345.example.invalid/', 'blob:https://example.invalid/id'])assert.equal(isLocalPageRequest(url,origin),false);
  log('mock_classifier',{controls:13,passed:13,actualBrowser:0});
  log('mock_sampler',{healthy:1,noOpCleared:1,noClearFalseNegativeReproduced:1,opaqueBlankRejected:1,stageOnlyLossRejected:1,bodyOnlyReproduced:1});
  log('mock_probe',{sameTaskPositiveClearRecovery:1,fenceBeforeCopyRejected:1,stageFailures:cases.length,malformedResultsRejected:3,bufferSentinel:1,virtualLabel:1});
  log('mock_proxy',{expectedResets:resets,unexpectedFaults:faults,allDenied:3,actualSockets:0,networkCases:8});
}
let browser;
async function main(){const [mode,scratch,root,cli,assets]=process.argv.slice(2);if(mode==='mock'){await mock();return;}
  requireThat(process.platform==='darwin'&&process.arch==='arm64'&&process.env.ISSUE86_HOSTED_MAC==='1'&&typeof WebSocket==='function'&&['probe','replay'].includes(mode),'RUNNER_OR_MODE');
  await browserIdentity(mode,scratch);
  browser=await createBrowser(await fs.realpath(scratch),root?await fs.realpath(root):null);
  try{await browser.probe();if(mode==='replay')await replay(browser,scratch,root,cli,assets);}finally{await browser.stop();browser=undefined;}
}
process.once('SIGTERM',async()=>{try{if(browser)await browser.stop();else await terminateBrowser(activeChrome);}finally{log('result',{verdict:'INCONCLUSIVE',reason:'TIMEOUT'});process.exit(1);}});
main().catch(e=>{log('result',{verdict:'INCONCLUSIVE',reason:e instanceof Stop?e.message:'INTERNAL_ERROR'});process.exitCode=1;});
