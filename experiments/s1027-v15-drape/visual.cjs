'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {browserCheck,chromePath} = require('./visual-browser.cjs');

const ACCEPTED = '8e0db95904526f6ae5c4dc735523d3047dbd7b22';
const HANDOFF = '9f9354011b93b039aed409f79420c9264ae5c00f';
const N = 693, B = 13380, SIZE = N*3, BODY = B*3, STRIDE = BODY+2*SIZE;
const root = path.resolve(__dirname,'../..'), longRoot = path.resolve(process.argv[2]);
const git = (dir,...args) => execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
const sha = values => createHash('sha256').update(Buffer.from(values.buffer,values.byteOffset,values.byteLength)).digest('hex');
const log = (label,data) => console.log(label,JSON.stringify(data));
const frames = [], f64 = createHash('sha256');
let staticBodyHash, maxRounding=0, context;

function authenticate(dir,git) {
  assert.equal(git(dir,'rev-parse','HEAD^'),HANDOFF);
  for(const name of ['settle-trace.cjs','swatch.cjs','geometry.py']) {
    const p='experiments/s1027-v15-drape/'+name;
    assert.equal(git(dir,'rev-parse',`HEAD:${p}`),git(dir,'rev-parse',`${ACCEPTED}:${p}`),p);
  }
  const asset='assets/characters/mpfb-b1-v15';
  assert.equal(git(dir,'rev-parse',`HEAD:${asset}`),git(dir,'rev-parse',`${ACCEPTED}:${asset}`));
  log('VISUAL_SOURCE',{head:process.env.GITHUB_SHA,physics:ACCEPTED,physicsRun:52025039102,handOff:HANDOFF});
}

function rounded(source) {
  f64.update(Buffer.from(source.buffer,source.byteOffset,source.byteLength));
  const result=Float32Array.from(source);
  for(let i=0;i<result.length;i++){assert.ok(Number.isFinite(result[i]));maxRounding=Math.max(maxRounding,Math.abs(result[i]-source[i]));}
  return result;
}

function capture(tick,moving,still) {
  assert.equal(tick,frames.length*12);
  assert.equal(moving.positions.length,SIZE+BODY);assert.equal(still.positions.length,SIZE+BODY);
  const stillBody=sha(still.positions.subarray(SIZE));
  staticBodyHash??=stillBody;assert.equal(stillBody,staticBodyHash,'unchanged body differs');
  if(tick===0)assert.equal(sha(moving.positions),sha(still.positions),'common fork differs');
  frames.push({tick,body:rounded(moving.positions.subarray(SIZE)),moving:rounded(moving.positions.subarray(0,SIZE)),still:rounded(still.positions.subarray(0,SIZE))});
}

function complete(value){context=value;}

function replay() {
  assert.equal(git(longRoot,'rev-parse','HEAD'),'3135512129589155e1fc211eb7ecec4f1529292c');
  const long=require(path.join(longRoot,'experiments/101-s1008-long-swatch/long.cjs'));
  const accepted=fs.readFileSync(path.join(__dirname,'visual-accepted.txt'),'utf8').trim().split('\n').map(line=>{
    const split=line.indexOf(' ');return [line.slice(0,split),JSON.parse(line.slice(split+1))];
  });
  const labels=new Set(accepted.map(([label])=>label)), actual=[], print=console.log;
  const seams=[
    ["advance(moving,mix(body,fuller,u),'moving',t,mark);advance(still,body,'static',t,mark);", "advance(moving,mix(body,fuller,u),'moving',t,mark);advance(still,body,'static',t,mark);if(t%12===0)module.protocol.visual.capture(t,moving.cloth,still.cloth);"],
    ["log('RESULT',{status:'early_diagnostic_pass',visual:'not run',fit:'not tested'});", "log('RESULT',{status:'early_diagnostic_pass',visual:'not run',fit:'not tested'});module.protocol.visual.complete({bodyAudit,ownFaces,bodyFaces,cloth,audit,proof,api,counts,steps,samples,maxStretch,bodiesHash,restHash});"]
  ];
  const visual={authenticate,capture,complete,seams};
  try {
    console.log=(label,raw,...args)=>{
      if(labels.has(label)) {
        const data=JSON.parse(raw);if(label==='SOURCE')delete data.head;if(label==='SETTLED')delete data.ms;
        actual.push([label,data]);
      }
      print(label,raw,...args);
    };
    long.load(path.join(__dirname,'settle-trace.cjs'),[
      ["assert.equal(git(root,'rev-parse','HEAD^'),HANDOFF);",'module.visual.authenticate(root,git);'],
      ['const protocol={authenticate,recordInitial,recordSample,before,after,verifyOld,extend,verifyFork};','const protocol={authenticate,recordInitial,recordSample,before,after,verifyOld,extend,verifyFork,visual:module.visual};'],
      ["log('LIVE_FORK',{tick:cloth.tick,position:hash(cloth.positions),velocity:hash(cloth.velocities),previous:hash(cloth.previous),completeState:true});", "log('LIVE_FORK',{tick:cloth.tick,position:hash(cloth.positions),velocity:hash(cloth.velocities),previous:hash(cloth.previous),completeState:true});module.visual.capture(0,a,b);"],
      ['],{protocol});',',...module.visual.seams],{protocol});']
    ],{visual});
  } finally {console.log=print;}
  assert.equal(actual.length,accepted.length,'receipt count');
  for(let i=0;i<accepted.length;i++)assert.deepEqual(actual[i],accepted[i],`accepted receipt ${i+1} ${accepted[i][0]}`);
  assert.ok(context&&frames.length===51,'incomplete physical capture');
  log('PHYSICS_REPLAY',{receipts:actual.length,identical:true,frames:frames.length,captureF64Hash:f64.digest('hex'),roundingMaxMm:maxRounding*250});
}

const points=flat=>Array.from({length:flat.length/3},(_,i)=>Array.from(flat.subarray(3*i,3*i+3)));
function validateDisplay() {
  const {bodyAudit,ownFaces,bodyFaces,cloth,audit,proof,api,maxStretch}=context;
  assert.equal(ownFaces.length,1280);assert.equal(bodyFaces.length,26756);
  const edges=[...cloth.edges.values()],top=frames[0].moving.subarray(0,63);
  const results={pairs:0,crossings:0,self:0,inside:0,insidePairs:0,gap:Infinity,maxStretch:0,topMove:0};
  for(const frame of frames)for(const arm of ['moving','still']) {
    const sheet=frame[arm],solid=arm==='moving'?frame.body:frames[0].body;
    const p=points(sheet),q=points(solid),body=bodyAudit(p,ownFaces,q,bodyFaces),self=audit.selfAudit({faces:ownFaces},p);
    results.pairs++;results.crossings+=body.crossings;results.self+=self.transverse+self.coplanar;results.gap=Math.min(results.gap,body.gap);
    assert.equal(body.crossings,0,`display body crossing ${frame.tick} ${arm}`);
    assert.equal(self.transverse+self.coplanar,0,`display self crossing ${frame.tick} ${arm}`);
    if([0,360,600].includes(frame.tick)) {
      const lo=[0,1,2].map(k=>Math.min(...q.map(v=>v[k]))),hi=[0,1,2].map(k=>Math.max(...q.map(v=>v[k])));
      const inside=p.filter(v=>v.every((x,k)=>x>=lo[k]&&x<=hi[k])&&proof.inside(v,body.solid)).length;
      results.inside+=inside;results.insidePairs++;assert.equal(inside,0,'display inside body');
    }
    for(const e of edges){const ratio=api.distance(sheet,e.a,e.b)/e.rest;results.maxStretch=Math.max(results.maxStretch,ratio);assert.ok(ratio<=maxStretch[arm==='moving'?'moving':'static']+1e-5,'display stretch');}
    for(let i=0;i<top.length;i++)results.topMove=Math.max(results.topMove,Math.abs(sheet[i]-top[i]));
  }
  assert.equal(results.topMove,0);assert.ok(results.gap>=.009-1e-5,'display clearance changed');
  log('DISPLAY_GEOMETRY',results);
}

function makePage() {
  const data=new Float32Array(STRIDE*frames.length),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const [i,frame] of frames.entries()) {
    const start=i*STRIDE;data.set(frame.body,start);data.set(frame.moving,start+BODY);data.set(frame.still,start+BODY+SIZE);
  }
  for(let i=0;i<data.length;i++){lo[i%3]=Math.min(lo[i%3],data[i]);hi[i%3]=Math.max(hi[i%3],data[i]);}
  const bodyIndices=context.bodyFaces.flat(),clothIndices=context.ownFaces.flat();
  const meta={body:B,cloth:N,frames:frames.length,stride:STRIDE,fps:10,lo,hi,bodyIndices,clothIndices,
    dataHash:sha(data),bodyIndexHash:sha(Uint16Array.from(bodyIndices)),clothIndexHash:sha(Uint16Array.from(clothIndices))};
  const page=fs.readFileSync(path.join(__dirname,'visual.html'),'utf8').replace('__META__',JSON.stringify(meta)).replace('__FRAMES__',Buffer.from(data.buffer).toString('base64'));
  const decoded=Buffer.from(page.split('<script id="frames" type="application/octet-stream">')[1].split('</script>')[0],'base64');
  assert.equal(sha(decoded),meta.dataHash,'packed display bytes');
  log('DISPLAY_PACK',{frames:meta.frames,source:ACCEPTED,dataHash:meta.dataHash,bodyIndexHash:meta.bodyIndexHash,clothIndexHash:meta.clothIndexHash,bytes:decoded.length});
  return {page,meta};
}

async function main() {
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  assert.ok(chromePath(),'No preinstalled Chrome on standard hosted runner');
  replay();validateDisplay();
  const {page,meta}=makePage();await browserCheck(page,meta);
}
main().catch(error=>{console.error(String(error.stack||error).slice(0,1500));process.exitCode=1;});
