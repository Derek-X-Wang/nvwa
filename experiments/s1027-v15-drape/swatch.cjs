'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');

const PRIOR = 'c5b34abee73f15d262b835686c26ee80575093ab';
const PINS = {long: '3135512129589155e1fc211eb7ecec4f1529292c', proof: 'b577886d149ed8c20d54553e659b51af5bf28df8',
  cloth: '49cb68572cadce25e15f17f3c31306a0f33c85d4', audit: '6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
const root = path.resolve(__dirname, '../..');
const roots = Object.fromEntries(Object.keys(PINS).map((key,i) => [key,path.resolve(process.argv[i+2])]));
const git = (dir,...args) => execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
const log = (label,value) => console.log(label,JSON.stringify(value));
const hash = value => createHash('sha256').update(Buffer.from(value.buffer,value.byteOffset,value.byteLength)).digest('hex');
const distance = (a,b) => Math.hypot(...a.map((v,k)=>v-b[k]));
const SCALE = 4, ROWS = 33, GRID = 21, N = ROWS*GRID, SIZE = 3*N;
const SETUP = Object.freeze({scale: SCALE, topAboveBustM: .12, tiltDegrees: 30, planeClearance: .05,
  settle: 720, growth: 360, hold: 240, sample: 12, quietWindow: 60, near: .012,
  stretch: 1.35, meanSpeed: .16, maxDrift: .01, centerDrift: .05, responseMax: .012, responseRms: .002});

assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(git(root,'rev-parse','HEAD'),process.env.GITHUB_SHA);
assert.equal(git(root,'rev-parse','HEAD:assets/characters/mpfb-b1-v15'),'f38a27dc4dba0b92fddc025ade94f6f561f47362');
assert.equal(git(root,'rev-parse','HEAD^'),PRIOR);
for(const [name,dir] of Object.entries(roots)) assert.equal(git(dir,'rev-parse','HEAD'),PINS[name]);
for(const dir of [root,...Object.values(roots)]) assert.equal(git(dir,'status','--porcelain'),'');
const long = require(path.join(roots.long,'experiments/101-s1008-long-swatch/long.cjs'));
const proof = require(path.join(roots.proof,'experiments/97-s1008-wall-cloth/swatch.cjs'));
const audit = require(path.join(roots.audit,'experiments/s955-doll/audit.js'));
const original = long.variantApi(roots.cloth,'long');

// Exact broadphase of the pinned solver, in memory. Remove only fixed boxes
// that cannot overlap any movable box, and pairs with zero total inverse
// mass. Preserve the original sorted pair order and every narrowphase call
// that can change positions. The added readout observes successful contacts.
const broadphase = [
  ['const boxes = faces.map(face => {','let boxes = faces.map(face => {'],
  ['return { face, low, high };','return { face, low, high, movable: face.some(v => mass[v] > 0) };'],
  ['    boxes.sort((a, b) => a.low[0] - b.low[0]);',`    const moving = boxes.filter(b => b.movable);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of moving) for (let k=0;k<3;k++) {
      lo[k] = Math.min(lo[k], b.low[k]); hi[k] = Math.max(hi[k], b.high[k]);
    }
    boxes = boxes.filter(b => b.movable || b.low.every((x,k) => x <= hi[k]+SELF_SKIN && lo[k] <= b.high[k]+SELF_SKIN));
    boxes.sort((a, b) => a.low[0] - b.low[0]);`],
  ['        if (b.low[0] > a.high[0] + SELF_SKIN) break;',`        if (b.low[0] > a.high[0] + SELF_SKIN) break;
        if (!a.movable && !b.movable) continue;`],
  ['          contacts.total++;',`          contacts.total++;
          if (a.face.every(v => v >= ${N}) || b.face.every(v => v >= ${N})) {
            contacts.body = (contacts.body || 0) + 1;
            contacts.witness ||= {cloth: (a.face[0] < ${N} ? a.face : b.face), body: (a.face[0] >= ${N} ? a.face : b.face).map(v => v-${N})};
          } else contacts.cloth = (contacts.cloth || 0) + 1;`]
];
const base = long.load(path.join(roots.cloth,'experiments/s939-cloth-touch/cloth.js'),broadphase);
const api = long.lengthen(base,long.VARIANTS.long.addedRows);
assert.equal(api.DT,1/120);
assert.equal(api.SIDE,2.4);
assert.equal(api.SPACING,.12);

function attach(cloth,body,faces) {
  const concat = (a,b) => {const out = new Float64Array(a.length+b.length);out.set(a);out.set(b,a.length);return out;};
  cloth.positions = concat(cloth.positions,body);
  cloth.previous = cloth.positions.slice();
  cloth.velocities = concat(cloth.velocities,new Float64Array(body.length));
  cloth.baseMass = concat(cloth.baseMass,new Float64Array(body.length/3));
  cloth.inverseMass = cloth.baseMass.slice();
  cloth.faces = cloth.faces.concat(faces.map(f=>f.map(v=>v+N)));
  return cloth;
}

// Check the broadphase seam against the pinned step with two synthetic fixed
// triangles (one touching, one distant). No second drape candidate is run.
function control() {
  const fixed = Float64Array.from([-.1,0,-.05,.1,0,-.05,0,0,.05, 40,0,0,41,0,0,40,1,0]);
  const faces = [[0,1,2],[3,4,5]];
  const a = attach(new original.Cloth({mode:'flat',material:'cotton'}),fixed,faces);
  const b = attach(new api.Cloth({mode:'flat',material:'cotton'}),fixed,faces);
  let bodyContacts=0;
  for(let i=0;i<4;i++) {
    a.step();b.step();
    assert.deepEqual(a.positions,b.positions,'broadphase altered positions');
    assert.deepEqual(a.velocities,b.velocities,'broadphase altered velocities');
    assert.equal(a.selfContacts.total,b.selfContacts.total,'broadphase altered contact count');
    bodyContacts+=b.selfContacts.body||0;
  }
  assert.ok(bodyContacts>0,'control did not exercise fixed triangle contact');
  log('BROADPHASE_CONTROL',{steps:4,exact:true,bodyContacts});
}

const points = (flat,count)=>Array.from({length:count},(_,v)=>Array.from(flat.subarray(3*v,3*v+3)));
const overlap = (a,b,pad) => a.lo.every((x,k)=>x<=b.hi[k]+pad&&b.lo[k]<=a.hi[k]+pad);
const bounds = pts => ({lo:[0,1,2].map(k=>Math.min(...pts.map(p=>p[k]))),hi:[0,1,2].map(k=>Math.max(...pts.map(p=>p[k])))});

function bodyAudit(clothPoints,clothFaces,bodyPoints,bodyFaces) {
  const sheet = proof.boxed(clothFaces,clothPoints), solid = proof.boxed(bodyFaces,bodyPoints);
  const extent = bounds(clothPoints), candidates = solid.map((b,i)=>({...b,i})).filter(b=>overlap(extent,b,audit.PAD));
  let gap = audit.PAD, near = 0, crossings = 0, first = null;
  for(let i=0;i<sheet.length;i++) {
    let close = false;
    for(const b of candidates) {
      if(!overlap(sheet[i],b,audit.PAD))continue;
      const hit = audit.trianglePair(sheet[i].pts,b.pts);
      gap = Math.min(gap,hit.gap);
      close ||= hit.gap < SETUP.near;
      if(hit.transverse||hit.coplanar) {crossings++;first ||= {clothFace:i,bodyFace:b.i,transverse:hit.transverse,coplanar:hit.coplanar};}
    }
    near += Number(close);
  }
  return {gap,near,crossings,first,solid};
}

function placement(data,cloth,body,faces) {
  const top = SCALE*(data.stations['measure-bust-circ-incr']+SETUP.topAboveBustM), tilt = SETUP.tiltDegrees*Math.PI/180;
  const bottom = top-(ROWS-1)*api.SPACING*Math.cos(tilt), half = api.SIDE/2;
  // Determine one support plane from the actual default triangles in the
  // rectangle's projected footprint. Evaluating all three triangle corners
  // conservatively bounds their linear depth relative to the inclined plane.
  const pts = points(body,data.body.length), box = {lo:[-half,bottom,-Infinity],hi:[half,top,Infinity]};
  let front = -Infinity;
  for(const face of proof.boxed(faces,pts)) if(overlap(face,box,0)) {
    for(const p of face.pts)front=Math.max(front,p[2]-(top-p[1])*Math.tan(tilt));
  }
  assert.ok(Number.isFinite(front),'projected rectangle misses body');
  const z = front+SETUP.planeClearance;
  for(let v=0;v<N;v++) {
    const s = api.SIDE/2-cloth.rest[3*v+1];
    cloth.positions[3*v+1]=top-s*Math.cos(tilt);
    cloth.positions[3*v+2]=z+s*Math.sin(tilt);
  }
  return {top,z,bottom,width:api.SIDE,length:(ROWS-1)*api.SPACING,planeClearance:SETUP.planeClearance};
}

function world(data,key){return Float64Array.from(data[key].flatMap(p=>p.map(x=>x*SCALE)));}
function smooth(t){return t*t*t*(10+t*(-15+6*t));}
function mix(a,b,t) {if(t===0)return a;if(t===1)return b;return a.map((x,i)=>x+t*(b[i]-x));}

function attachInput(cloth) {
  let next;
  cloth.traceStep=(stage,iteration,p)=>{if(stage==='predicted')p.set(next,SIZE);};
  return {cloth, step(body){next=body;cloth.step();
    for(let i=0;i<body.length;i++)assert.equal(cloth.positions[SIZE+i],body[i],'body moved by cloth');
  }};
}

function fork(cloth) {
  const {trace,...state} = cloth;
  return attachInput(Object.assign(Object.create(Object.getPrototypeOf(cloth)),structuredClone(state)));
}

function metrics(cloth,ownFaces,bodyFaces,phase,tick,checkInside=false) {
  const p=cloth.positions, material=points(p,N), body=points(p.subarray(SIZE),p.length/3-N);
  const pair=bodyAudit(material,ownFaces,body,bodyFaces), self=audit.selfAudit({faces:ownFaces},material);
  let inside=null;
  if(checkInside && pair.crossings===0) {
    const box=bounds(body);
    inside=material.filter(v=>v.every((x,k)=>x>=box.lo[k]&&x<=box.hi[k])&&proof.inside(v,pair.solid)).length;
  }
  const row={phase,tick,near:pair.near,gap:pair.gap,bodyCross:pair.crossings,bodyFirst:pair.first,
    inside,selfCross:self.transverse+self.coplanar,selfFirst:self.worst,
    selfContacts:cloth.selfContacts?.cloth||0,bodyContacts:cloth.selfContacts?.body||0,
    witness:cloth.selfContacts?.witness||null,stretch:stretch(cloth),
    meanSpeed:points(cloth.velocities,N).reduce((s,v)=>s+Math.hypot(...v),0)/N};
  if(row.bodyCross||row.selfCross||inside>0||row.stretch>SETUP.stretch)fail('sample_geometry',row);
  return row;
}

function stretch(cloth){let result=0;for(const e of cloth.edges.values())result=Math.max(result,api.distance(cloth.positions,e.a,e.b)/e.rest);return result;}
let coverage=null;
function fail(gate,detail){log('FIRST_FAILURE',{gate,...detail,coverage});throw Error(gate);}
function quiet(cloth,reference) {
  const p=cloth.positions;let max=0,center=[0,0,0];
  for(let i=0;i<SIZE;i+=3) {
    const d=[0,1,2].map(k=>p[i+k]-reference[i+k]);max=Math.max(max,Math.hypot(...d));
    for(let k=0;k<3;k++)center[k]+=d[k]/N;
  }
  return {max,center:Math.hypot(...center),meanSpeed:points(cloth.velocities,N).reduce((s,v)=>s+Math.hypot(...v),0)/N};
}
function accumulateQuiet(total,cloth,reference){const q=quiet(cloth,reference);for(const k of Object.keys(q))total[k]=Math.max(total[k]||0,q[k]);}
function response(a,b){let max=0,squared=0,out=0;for(let i=GRID;i<N;i++) {
  const d=distance(Array.from(a.positions.subarray(3*i,3*i+3)),Array.from(b.positions.subarray(3*i,3*i+3)));
  max=Math.max(max,d);squared+=d*d;out=Math.max(out,a.positions[3*i+2]-b.positions[3*i+2]);
}return {max,rms:Math.sqrt(squared/(N-GRID)),out};}

function main() {
  log('SOURCE',{head:process.env.GITHUB_SHA,prior:PRIOR,pins:PINS,setup:SETUP,rest:'fixed',sampleRateHz:120/SETUP.sample});
  control();
  const data=JSON.parse(execFileSync('python3',['-B',path.join(__dirname,'geometry.py'),'--body-only'],{maxBuffer:16*1024*1024}));
  assert.equal(data.garment,undefined);
  const body=world(data,'body'), fuller=world(data,'fuller'), bodyFaces=data.bodyFaces;
  assert.equal(body.length,13380*3);assert.equal(bodyFaces.length,26756);
  const bodiesHash=[hash(body),hash(fuller)];
  const cloth=new api.Cloth({mode:'flat',material:'cotton'}), ownFaces=cloth.faces.slice();
  assert.equal(cloth.baseMass.length,N);assert.equal(ownFaces.length,1280);
  for(let i=0;i<N;i++)assert.equal(cloth.baseMass[i],i<GRID?0:1);
  const place=placement(data,cloth,body,bodyFaces), restHash=hash(cloth.rest);
  log('PLACEMENT',place);
  const lane=attachInput(attach(cloth,body,bodyFaces)), anchors=cloth.positions.slice(0,3*GRID);
  const initial=metrics(cloth,ownFaces,bodyFaces,'initial',0,true);log('INITIAL',initial);
  if(initial.gap<SETUP.near||initial.near||Math.abs(initial.stretch-1)>1e-9)fail('initial_clearance',initial);
  const counts={settle:0,moving:0,static:0,movingDuringGrowth:0}, maxStretch={settle:1,moving:1,static:1}, firstContact={};
  const steps={settle:0,moving:0,static:0}, samples={settle:0,moving:0,static:0};
  coverage={counts,steps,samples,maxStretch};
  function advance(lane,goal,phase,tick,mark=false) {
    lane.step(goal);steps[phase]++;
    const c=lane.cloth;
    assert.deepEqual(c.positions.subarray(0,3*GRID),anchors,'top support moved');
    assert.equal(hash(c.rest),restHash,'rest changed');
    const ratio=stretch(c);maxStretch[phase]=Math.max(maxStretch[phase],ratio);
    if(!Number.isFinite(ratio)||ratio>SETUP.stretch)fail('stretch',{phase,tick,ratio});
    const bodyContacts=c.selfContacts.body||0;
    counts[phase]+=bodyContacts;
    if(phase==='moving'&&tick<=SETUP.growth)counts.movingDuringGrowth+=bodyContacts;
    if(bodyContacts&&!firstContact[phase]) {
      firstContact[phase]={phase,tick,bodyContacts,witness:c.selfContacts.witness};
      log('FIRST_CONTACT',firstContact[phase]);
    }
    if(tick%SETUP.sample===0||mark) {
      samples[phase]++;
      const row=metrics(c,ownFaces,bodyFaces,phase,tick,mark);
      if(mark||tick%120===0)log('SAMPLE',row);
      return row;
    }
  }
  const settleStart=performance.now(),settleQuiet={};let reference,settledRow,quietContactStart;
  for(let t=1;t<=SETUP.settle;t++) {
    if(t===SETUP.settle-SETUP.quietWindow+1){reference=cloth.positions.slice(0,SIZE);quietContactStart=counts.settle;}
    settledRow=advance(lane,body,'settle',t,t===SETUP.settle);
    if(reference)accumulateQuiet(settleQuiet,cloth,reference);
  }
  const settled={...settleQuiet,contacts:counts.settle,quietContacts:counts.settle-quietContactStart,near:settledRow.near};
  log('SETTLED',{...settled,ms:performance.now()-settleStart,state:hash(cloth.positions)});
  if(!settled.quietContacts||!settled.near||settled.max>SETUP.maxDrift||settled.center>SETUP.centerDrift||settled.meanSpeed>SETUP.meanSpeed)fail('default_settle',settled);
  const moving=fork(cloth), still=fork(cloth);
  assert.deepEqual(moving.cloth.positions,still.cloth.positions);assert.deepEqual(moving.cloth.velocities,still.cloth.velocities);assert.deepEqual(moving.cloth.previous,still.cloth.previous);
  let holdA,holdB;const a={},b={};
  for(let t=1;t<=SETUP.growth+SETUP.hold;t++) {
    if(t===SETUP.growth+SETUP.hold-SETUP.quietWindow+1) {holdA=moving.cloth.positions.slice(0,SIZE);holdB=still.cloth.positions.slice(0,SIZE);}
    const u=smooth(Math.min(t/SETUP.growth,1));
    const mark=t===SETUP.growth||t===SETUP.growth+SETUP.hold;
    advance(moving,mix(body,fuller,u),'moving',t,mark);advance(still,body,'static',t,mark);
    if(holdA){accumulateQuiet(a,moving.cloth,holdA);accumulateQuiet(b,still.cloth,holdB);}
    if(mark)log('RESPONSE',{tick:t,...response(moving.cloth,still.cloth)});
  }
  assert.deepEqual([hash(body),hash(fuller)],bodiesHash,'body sources changed');
  const delta=response(moving.cloth,still.cloth);
  log('COVERAGE',{counts,steps,samples,maxStretch,bodyHashes:bodiesHash,restHash});
  log('HOLD',{moving:a,static:b,response:delta});
  if(!counts.movingDuringGrowth||delta.max<SETUP.responseMax||delta.rms<SETUP.responseRms||delta.out<.009)fail('body_response',{counts,delta});
  if([a,b].some(q=>q.max>SETUP.maxDrift||q.center>SETUP.centerDrift||q.meanSpeed>SETUP.meanSpeed))fail('hold_quiet',{moving:a,static:b});
  log('RESULT',{status:'early_diagnostic_pass',visual:'not run',fit:'not tested'});
}

main();
