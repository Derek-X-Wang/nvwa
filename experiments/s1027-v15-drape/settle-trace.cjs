'use strict';

// Passive observation and one conditional continuation of the exact S1027
// six-second path. The old runner and all physical dependencies are unchanged.
const assert = require('node:assert/strict');
const {isDeepStrictEqual} = require('node:util');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const OLD = '80a703429aa23eb59a5861f84561416e26bf7f3a';
const HANDOFF = '5d90c876fae108eff55dc41622936b05e11bb269';
const LONG = '3135512129589155e1fc211eb7ecec4f1529292c';
const oldState = '6b3d70632cd38f35f45b5815d749cd718ab91585a237cb1af74eb3315c812a66';
const size = 693 * 3, scale = 4;
const firstEnd = 540, oldEnd = 720, windowTicks = 60, maxEnd = 1440;
const log = (label,data) => console.log(label,JSON.stringify(data));

// Exact old log receipts, excluding only host timing and the current commit.
const expectedPlacement = {top:2.139418522203953,z:0.4191861090942714,bottom:-1.1861190283282914,width:2.4,length:3.84,planeClearance:.05};
const expectedInitial = {phase:'initial',tick:0,near:0,gap:.025,bodyCross:0,bodyFirst:null,inside:0,selfCross:0,selfFirst:null,
  selfContacts:0,bodyContacts:0,witness:null,stretch:1.0000000000000029,meanSpeed:0};
const expectedFirstContact = {phase:'settle',tick:54,bodyContacts:4,witness:{cloth:[92,112,113],body:[1795,1796,1812]}};
const expectedSamples = [
  [120,13,.009000000000000011,61,1.0177250765431602,.33178925824924205],
  [240,12,.009000000000000003,60,1.029054694059378,.16809610924952836],
  [360,18,.009000000000000109,74,1.0329679209569602,.08424267359823547],
  [480,20,.008999999999999982,83,1.0339642700716636,.04095419641836088],
  [600,21,.009000000000000041,79,1.034775850065958,.019662800627914718],
  [720,21,.009000000000000024,78,1.0351528279263398,.009355998200165456]
];
const expectedSettled = {max:.02548560707859355,center:.0057132167038395016,meanSpeed:.01351258101033549,
  contacts:43270,quietContacts:4564,near:21};
const expectedCoverage = {counts:{settle:43270,moving:0,static:0,movingDuringGrowth:0},steps:{settle:720,moving:0,static:0},
  samples:{settle:60,moving:0,static:0},maxStretch:{settle:1.0351528279263398,moving:1,static:1}};

const samples = [], windows = [];
let reference, current;

function authenticate(root,git) {
  assert.equal(git(root,'rev-parse','HEAD^'),HANDOFF);
  const files = {'experiments/s1027-v15-drape/swatch.cjs':'270ebf37b6e5a2c5fbb84a8452a1740928f953ed',
    'experiments/s1027-v15-drape/geometry.py':'694040ae70d373453d7e732dc7214e42087f5cbd',
    'experiments/63-b1-accessory-fit/fit.py':'ee572b4db1af20185575ed0e3a0f7c3489080433'};
  for (const [file,identity] of Object.entries(files)) assert.equal(git(root,'rev-parse',`HEAD:${file}`),identity,file);
  log('TRACE_PROTOCOL',{old:OLD,oldRun:52024225501,files,windows:[540,600,660,720],maxEnd,quietConsecutive:2,
    minimumDecay:.2,quietLimit:0.01,physicalSource:'unchanged',continuation:'same live state'});
}

function recordInitial(place,initial) {
  assert.deepEqual(place,expectedPlacement,'original placement receipt');
  assert.deepEqual(initial,expectedInitial,'original initial receipt');
}

function recordSample(row) {
  const observed = [row.tick,row.near,row.gap,row.bodyContacts,row.stretch,row.meanSpeed];
  assert.deepEqual(observed,expectedSamples[samples.length],'original one-second sample');
  assert.equal(row.bodyCross,0);assert.equal(row.selfCross,0);assert.equal(row.selfContacts,0);
  assert.equal(row.inside,row.tick===oldEnd?0:null);
  assert.deepEqual(row.witness,{cloth:[92,112,113],body:row.tick===oldEnd?[1794,1810,1825]:[1794,1795,1811]});
  samples.push(observed);
}

// Store only one temporary reference for a window and scalar maxima. Nothing
// writes to positions, previous, velocity, constraint state or body input.
function before(cloth,tick) {
  if(tick<firstEnd-windowTicks+1 || (tick-1)%windowTicks!==0)return;
  reference=cloth.positions.slice(0,size);
  current={startTick:tick-1,endTick:tick+windowTicks-1,max:0,vertex:null,maxTick:null,center:0,meanSpeed:0};
}

function after(cloth,tick,quiet) {
  if(!current)return null;
  const q=quiet(cloth,reference);
  current.center=Math.max(current.center,q.center);
  current.meanSpeed=Math.max(current.meanSpeed,q.meanSpeed);
  for(let i=0;i<size;i+=3) {
    const d=Math.hypot(...[0,1,2].map(k=>cloth.positions[i+k]-reference[i+k]));
    if(d>current.max) {current.max=d;current.vertex=i/3;current.maxTick=tick;}
  }
  assert.ok(current.max>=q.max,'window maximum missing current step');
  if(tick!==current.endTick)return null;
  const result={...current,maxMm:current.max*1000/scale};
  windows.push(result);
  reference=null;current=null;
  return result;
}

function verifyOld({settled,coverage,firstContact,positionHash,setup}) {
  assert.equal(positionHash,oldState,'six-second state hash');
  assert.deepEqual(settled,expectedSettled,'six-second numeric result');
  assert.deepEqual(coverage,expectedCoverage,'six-second coverage and stretch');
  assert.deepEqual(firstContact.settle,expectedFirstContact,'first contact witness');
  assert.equal(samples.length,expectedSamples.length);
  assert.equal(windows.length,4);
  assert.deepEqual(windows.map(w=>w.endTick),[540,600,660,720]);
  assert.equal(windows[3].max,settled.max,'passive last-window maximum');
  assert.equal(windows[3].center,settled.center,'passive last-window center');
  assert.equal(windows[3].meanSpeed,settled.meanSpeed,'passive last-window speed');
  assert.ok(settled.max>setup.maxDrift&&settled.center<=setup.centerDrift&&settled.meanSpeed<=setup.meanSpeed&&settled.quietContacts&&settled.near,'original default_settle fail');
  log('MATCHED_OLD_FAILURE',{state:positionHash,oldGate:'default_settle',settled,coverage,firstContact:firstContact.settle,samples:samples.length});
  for(const w of windows)log('LATE_WINDOW',w);
  const decreasing=windows.slice(1).every((w,i)=>w.max<windows[i].max);
  const reduction=1-windows[3].max/windows[0].max;
  log('DECAY_GATE',{decreasing,reduction,required:.2,pass:decreasing&&reduction>=.2});
  return decreasing&&reduction>=.2;
}

function extend({cloth,lane,body,advance,quiet,counts,setup,fail,hash}) {
  let consecutive=0,contactStart=counts.settle;
  for(let t=oldEnd+1;t<=maxEnd;t++) {
    before(cloth,t);
    if((t-1)%windowTicks===0)contactStart=counts.settle;
    const boundary=t%windowTicks===0;
    const row=advance(lane,body,'settle',t,boundary);
    const w=after(cloth,t,quiet);
    if(!w)continue;
    const contacts=counts.settle-contactStart;
    if(!contacts||!row.near)fail('extension_contact',{window:w,contacts,near:row.near});
    const stable=w.max<=setup.maxDrift&&w.center<=setup.centerDrift&&w.meanSpeed<=setup.meanSpeed;
    consecutive=stable?consecutive+1:0;
    log('EXTENDED_WINDOW',{...w,contacts,near:row.near,stable,consecutive});
    if(consecutive===2) {
      assert.equal(cloth.tick,t);
      log('QUIET_PASS',{tick:t,seconds:t/120,consecutive,state:hash(cloth.positions),velocity:hash(cloth.velocities),previous:hash(cloth.previous)});
      return;
    }
  }
  fail('quiet_deadline',{last:windows.slice(-2),maxEnd});
}

function verifyFork(cloth,a,b,hash) {
  const state=c=>{const {trace,...fields}=c;return fields;};
  assert.ok(isDeepStrictEqual(state(cloth),state(a))&&isDeepStrictEqual(state(cloth),state(b)),'complete live fork differs');
  assert.notEqual(a.positions,b.positions);assert.notEqual(a.velocities,b.velocities);
  log('LIVE_FORK',{tick:cloth.tick,position:hash(cloth.positions),velocity:hash(cloth.velocities),previous:hash(cloth.previous),completeState:true});
}

const longRoot=path.resolve(process.argv[2]);
assert.equal(execFileSync('git',['-C',longRoot,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),LONG);
const long=require(path.join(longRoot,'experiments/101-s1008-long-swatch/long.cjs'));
const protocol={authenticate,recordInitial,recordSample,before,after,verifyOld,extend,verifyFork};

// Assert each exact source seam occurs once (pinned long.load). The solver,
// geometry, placement, per-tick advance, and matched growth/hold loops remain
// the prior implementation. Only the observation and default-settle barrier
// are extended. The recorded first six seconds still fail the old quiet gate.
long.load(path.join(__dirname,'swatch.cjs'),[
  ["assert.equal(git(root,'rev-parse','HEAD^'),PRIOR);",'module.protocol.authenticate(root,git);'],
  ["const initial=metrics(cloth,ownFaces,bodyFaces,'initial',0,true);log('INITIAL',initial);", "const initial=metrics(cloth,ownFaces,bodyFaces,'initial',0,true);log('INITIAL',initial);module.protocol.recordInitial(place,initial);"],
  ["if(mark||tick%120===0)log('SAMPLE',row);", "if(mark||tick%120===0)log('SAMPLE',row);if(phase==='settle'&&tick<=SETUP.settle&&tick%120===0)module.protocol.recordSample(row);"],
  ['for(let t=1;t<=SETUP.settle;t++) {','for(let t=1;t<=SETUP.settle;t++) {\n    module.protocol.before(cloth,t);'],
  ['if(reference)accumulateQuiet(settleQuiet,cloth,reference);','if(reference)accumulateQuiet(settleQuiet,cloth,reference);\n    module.protocol.after(cloth,t,quiet);'],
  ["if(!settled.quietContacts||!settled.near||settled.max>SETUP.maxDrift||settled.center>SETUP.centerDrift||settled.meanSpeed>SETUP.meanSpeed)fail('default_settle',settled);",`if(!module.protocol.verifyOld({settled,coverage,firstContact,positionHash:hash(cloth.positions),setup:SETUP}))fail('decay_gate',{settled});
  module.protocol.extend({cloth,lane,body,advance,quiet,counts,setup:SETUP,fail,hash});`],
  ['const moving=fork(cloth), still=fork(cloth);','const moving=fork(cloth), still=fork(cloth);\n  module.protocol.verifyFork(cloth,moving.cloth,still.cloth,hash);']
],{protocol});
