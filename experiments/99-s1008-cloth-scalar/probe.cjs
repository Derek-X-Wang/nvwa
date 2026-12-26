'use strict';

// Passive scalar diagnostic of the pinned shear-7 wall run. It changes no
// value: three observers return what they were given, and a second run without
// them must pass through the same states. Ubuntu prints one text of scalars
// and checksums; the Mac compares its own with it and names the first
// difference. No cloth, position, mesh, picture or page is made or handed on.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const Module=require('node:module');
const path=require('node:path');
const zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const {ln,exp,powFromLn,offset,shifted}=require('./reference.cjs');

const WALL='4bbd5769fa4b6223fe72588575b2453b1732f18b',TICKS=1140;
// Printed unrounded by the two accepted/refused runs 51988109033 and 52004512687.
const EXPECTED={
  linuxx64:{minLift:.5081231387806047,minMassLiftFraction:.39086395290815684,minVolumeRatio:2.9840835025183243,
    maxVolumeRatio:2.9840835047747563,contacts:81,finalGap:.0300006512387651},
  darwinarm64:{minLift:.508123138780606,minMassLiftFraction:.3908639529081578,minVolumeRatio:2.9840835025183248,
    maxVolumeRatio:2.984083504774755,contacts:81,finalGap:.030000664817510136}};
const FIXED={count:131072,lo:.65,hi:1.35};
const log=(label,data)=>console.log(label,JSON.stringify(data));
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
function once(source,needle,replacement){assert.equal(source.split(needle).length,2,'Expected exactly one: '+needle);return source.replace(needle,()=>replacement);}

const word=new Float64Array(1),half=new Uint32Array(word.buffer),START=2166136261|0;
function mix(hash,x){word[0]=x;hash=Math.imul(hash^half[0],16777619);return Math.imul(hash^half[1],16777619);}
const mixAll=(hash,list)=>{for(const x of list)hash=mix(hash,x);return hash;};
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64');
function typed(Type,text){const b=Buffer.from(text,'base64');return new Type(new Uint8Array(b).buffer);}

function observer() {
  const o={growths:[],rowOf:new Map(),table:[],exponents:[],columns:null,index:null,unstable:0,upperNotOne:0,
    call:-1,tick:-1,row:null,lower:0,first:null,powIn:new Uint32Array(TICKS),powOut:new Uint32Array(TICKS),powCalls:0,jLow:Infinity,jHigh:-Infinity};
  let hin=START,hout=START;
  o.start=scene=>{
    const tets=scene.bodies[0].tets,columnOf=new Map();
    o.lower=tets.length;o.index=new Map(tets.map((t,i)=>[t,i]));
    o.columns=new Int32Array(3*tets.length);
    tets.forEach((t,i)=>t.growthExponents.forEach((e,k)=>{
      if(!columnOf.has(e)){columnOf.set(e,o.exponents.length);o.exponents.push(e);}
      o.columns[3*i+k]=columnOf.get(e);
    }));
    // The very first pass over the lower body: J, pow result, multiplier.
    o.first={j:new Float64Array(2*tets.length).fill(NaN),pow:new Float64Array(2*tets.length).fill(NaN),out:new Float64Array(2*tets.length).fill(NaN)};
  };
  o.begin=(tick,target)=>{
    o.tick=tick;o.call=-1;hin=hout=START;
    if(!o.rowOf.has(target)){o.rowOf.set(target,o.growths.length);o.growths.push(target);o.table.push(new Float64Array(o.exponents.length).fill(NaN));}
    o.row=o.table[o.rowOf.get(target)];
  };
  o.end=()=>{o.powIn[o.tick]=hin;o.powOut[o.tick]=hout;};
  o.scale=(body,tet,scale)=>{
    o.call++;
    if(body.side>0){if(scale[0]!==1||scale[1]!==1||scale[2]!==1)o.upperNotOne++;return;}
    const at=3*o.index.get(tet);
    for(let k=0;k<3;k++){
      const c=o.columns[at+k],seen=o.row[c];
      if(seen!==scale[k]){if(seen!==seen)o.row[c]=scale[k];else o.unstable++;}
    }
  };
  const early=()=>o.tick===0&&o.call<2*o.lower;
  o.j=j=>{if(early())o.first.j[o.call]=j;if(j<o.jLow)o.jLow=j;if(j>o.jHigh)o.jHigh=j;};
  o.pow=(j,value)=>{hin=mix(hin,j);hout=mix(hout,value);o.powCalls++;if(early())o.first.pow[o.call]=value;return value;};
  o.out=value=>{if(early())o.first.out[o.call]=value;return value;};
  return o;
}

function wallRun(root,watch) {
  const dir=path.join(root,'experiments/96-s1008-wall-round'),file=path.join(dir,'attached-step.cjs');
  for(const key of Object.keys(require.cache))if(key.startsWith(root+path.sep))delete require.cache[key];
  require(path.join(dir,'pin.cjs')); // the files on disk stay the pinned ones
  if(watch){
    let source=fs.readFileSync(file,'utf8');
    source=once(source,'  const f = [0,1,2].map(k=>','  module.watch.scale(body,tet,scale);\n  const f = [0,1,2].map(k=>');
    source=once(source,'  const c = cof(f);','  module.watch.j(j);\n  const c = cof(f);');
    source=once(source,'factor = Math.pow(j,-2/3), squared','factor = module.watch.pow(j,Math.pow(j,-2/3)), squared');
    source=once(source,'l[0]=elastic(body,tet,false,l[0],h);','l[0]=module.watch.out(elastic(body,tet,false,l[0],h));');
    source=once(source,'l[1]=elastic(body,tet,true,l[1],h);','l[1]=module.watch.out(elastic(body,tet,true,l[1],h));');
    const child=new Module(file,module);
    child.filename=file;child.paths=Module._nodeModulePaths(dir);child.watch=watch;
    child._compile(source,file);child.loaded=true;require.cache[file]=child;
  }
  const stepModule=require(file),original=stepModule.stepAttached;
  const targets=[],states=[new Uint32Array(TICKS),new Uint32Array(TICKS)];
  let initial=null,h=0;
  stepModule.stepAttached=(scene,target)=>{
    const tick=scene.tick;
    if(tick===0){
      h=scene.h;initial=START;
      for(const b of scene.bodies){
        for(const list of [b.rest,b.x,b.v])for(const p of list)initial=mixAll(initial,p);
        for(const t of b.tets){initial=mixAll(initial,[...t.ids,t.volume]);for(const g of t.g)initial=mixAll(initial,g);}
        initial=mixAll(initial,[...b.inv,...b.mass,...b.areaWeights,b.springPerArea,b.shear||0]);
      }
      if(watch)watch.start(scene);
    }
    if(watch)watch.begin(tick,target);
    const report=original(scene,target);
    if(watch)watch.end();
    targets.push(target);
    scene.bodies.forEach((b,i)=>{let s=START;for(const p of b.x)s=mixAll(s,p);for(const p of b.v)s=mixAll(s,p);states[i][tick]=s;});
    return report;
  };
  const {report}=require(path.join(dir,'trajectory.cjs')).run({name:'shear7',cells:6,substeps:1,field:'balanced',shear:7},'pair');
  assert.equal(report.pass,true);assert.equal(targets.length,TICKS);
  const actual={minLift:report.hold.minLift,minMassLiftFraction:report.hold.minMassLiftFraction,minVolumeRatio:report.hold.minVolumeRatio,
    maxVolumeRatio:report.hold.maxVolumeRatio,contacts:report.held.contacts,finalGap:report.finalGap};
  return {targets,states,initial,h,actual};
}

// Values equal on every machine by construction: 32-bit steps, one product.
const fraction=k=>(Math.imul(k+1,-1640531535)>>>0)/4294967296;
function fixedInputs() {
  const minus=[-2/3],two=[2],pow=new Int8Array(FIXED.count),square=new Int8Array(FIXED.count);
  let inputs=START,references=START;
  for(let k=0;k<FIXED.count;k++){
    const u=fraction(k),j=FIXED.lo+(FIXED.hi-FIXED.lo)*u,r=powFromLn(ln(j),minus[0]);
    inputs=mix(inputs,j);references=mix(references,r);
    pow[k]=offset(Math.pow(j,minus[0]),r);
    square[k]=offset(Math.pow(j,two[0]),j*j);
  }
  return {inputs,references,pow,square};
}

function collect(root) {
  const watch=observer(),seen=wallRun(root,watch),plain=wallRun(root,null);
  assert.deepEqual(plain.actual,seen.actual,'Observers changed the result');
  assert.deepEqual(plain.targets,seen.targets);assert.equal(plain.initial,seen.initial);
  plain.states.forEach((s,i)=>assert.deepEqual(s,seen.states[i],'Observers changed a state'));
  assert.equal(watch.upperNotOne,0);
  const columns=watch.exponents.length,offsets=new Int8Array(watch.growths.length*columns),values=new Float64Array(offsets.length),references=new Float64Array(offsets.length);
  let referenceHash=START;
  watch.growths.forEach((g,r)=>{
    const l=ln(g);
    watch.exponents.forEach((e,c)=>{
      const at=r*columns+c;
      values[at]=watch.table[r][c];references[at]=powFromLn(l,e);
      offsets[at]=offset(values[at],references[at]);referenceHash=mix(referenceHash,references[at]);
    });
  });
  const expInput=-8*seen.h,expValue=Math.exp(expInput),fixed=fixedInputs();
  return {watch,values,references,data:{
    runtime:[process.platform,process.arch,process.version,'V8 '+process.versions.v8].join(' '),actual:seen.actual,
    initial:seen.initial,targets:mixAll(START,seen.targets),growths:watch.growths,exponents:watch.exponents,columns:mixAll(START,watch.columns),
    unstable:watch.unstable,referenceHash,schedule:bytes(offsets),
    exp:{input:expInput,value:expValue,fromReference:offset(expValue,exp(expInput)),perStep:expValue/seen.h},
    fixed:{inputs:fixed.inputs,references:fixed.references,pow:bytes(fixed.pow),square:bytes(fixed.square)},
    calls:watch.powCalls,jRange:[watch.jLow,watch.jHigh],
    powIn:bytes(watch.powIn),powOut:bytes(watch.powOut),states:seen.states.map(bytes),
    first:{j:bytes(watch.first.j),pow:bytes(watch.first.pow),out:bytes(watch.first.out)}}};
}
const nonzero=a=>a.reduce((n,x)=>n+(x!==0),0);
function summary({data}) {
  const schedule=typed(Int8Array,data.schedule),pow=typed(Int8Array,data.fixed.pow),square=typed(Int8Array,data.fixed.square);
  log('OWN',{runtime:data.runtime,actual:data.actual,passive:'two runs, same states',initial:data.initial,targets:data.targets,
    growthValues:data.growths.length,exponents:data.exponents.length,unstableRepeats:data.unstable,
    checksums:{exponents:mixAll(START,data.exponents),scheduleReference:data.referenceHash,schedule:sha(data.schedule),fixedPow:sha(data.fixed.pow),
      powInputs:sha(data.powIn),powOutputs:sha(data.powOut),states:data.states.map(sha)},
    notNearestValue:{schedule:nonzero(schedule),of:schedule.length,fixedPow:nonzero(pow),fixedOf:pow.length,fixedSquareNotProduct:nonzero(square)},
    exp:data.exp,solverPowCalls:data.calls,jRange:data.jRange});
}

function compare(mine,theirs) {
  const a=theirs,b=mine.data,columns=b.exponents.length;
  const same={initialBodies:a.initial===b.initial,targets:a.targets===b.targets,growths:mixAll(START,a.growths)===mixAll(START,b.growths)&&a.growths.length===b.growths.length,
    exponents:mixAll(START,a.exponents)===mixAll(START,b.exponents)&&a.exponents.length===columns&&a.columns===b.columns,
    reference:a.referenceHash===b.referenceHash&&a.fixed.references===b.fixed.references&&a.fixed.inputs===b.fixed.inputs,exp:Object.is(a.exp.value,b.exp.value)};
  log('SAME_INPUTS',same);
  for(const k of ['initialBodies','targets','growths','exponents','reference'])assert.ok(same[k],'Inputs already differ: '+k);

  // 1. Growth schedule: growth ** exponent, both read from the real runs.
  const sa=typed(Int8Array,a.schedule),sb=typed(Int8Array,b.schedule);assert.equal(sa.length,sb.length);
  const rows=new Set();let scheduleDifferent=0,scheduleFirst=null,scheduleMax=0;
  for(let i=0;i<sa.length;i++)if(sa[i]!==sb[i]){
    scheduleDifferent++;rows.add(Math.floor(i/columns));scheduleMax=Math.max(scheduleMax,Math.abs(sa[i]-sb[i]));
    scheduleFirst??={growthNumber:Math.floor(i/columns),growth:b.growths[Math.floor(i/columns)],exponent:b.exponents[i%columns],
      ubuntu:shifted(mine.references[i],sa[i]),mac:mine.values[i],nearest:mine.references[i]};
  }
  log('SCHEDULE_POW',{different:scheduleDifferent,of:sa.length,growthValuesTouched:rows.size,largestLastDigits:scheduleMax,first:scheduleFirst});
  log('EXP',{same:same.exp,ubuntu:a.exp,mac:b.exp});

  // 2. The solver's own Math.pow(J,-2/3) on inputs that are equal for sure.
  const pa=typed(Int8Array,a.fixed.pow),pb=typed(Int8Array,b.fixed.pow),qa=typed(Int8Array,a.fixed.square),qb=typed(Int8Array,b.fixed.square);
  let powDifferent=0,powFirst=null,squareDifferent=0;
  for(let k=0;k<pa.length;k++){
    if(qa[k]!==qb[k])squareDifferent++;
    if(pa[k]!==pb[k]){powDifferent++;if(!powFirst){const j=FIXED.lo+(FIXED.hi-FIXED.lo)*fraction(k),r=powFromLn(ln(j),-2/3);powFirst={j,ubuntu:shifted(r,pa[k]),mac:shifted(r,pb[k]),nearest:r};}}
  }
  const covered=[a,b].every(d=>d.jRange[0]>=FIXED.lo&&d.jRange[1]<=FIXED.hi);
  log('SOLVER_POW_FIXED_INPUTS',{different:powDifferent,of:pa.length,first:powFirst,realInputsInsideRange:covered,squareDifferent});

  // 3. The first pass of the first step, call by call.
  const read=(d,k)=>typed(Float64Array,d.first[k]),A={j:read(a,'j'),pow:read(a,'pow'),out:read(a,'out')},B={j:read(b,'j'),pow:read(b,'pow'),out:read(b,'out')};
  let callFirst=null,realPow={sameInput:0,different:0,first:null};
  for(let i=0;i<B.j.length;i++){
    if(i%2&&Object.is(A.j[i],B.j[i])&&!Number.isNaN(B.pow[i])&&!Number.isNaN(A.pow[i])){
      realPow.sameInput++;
      if(A.pow[i]!==B.pow[i]){realPow.different++;realPow.first??={call:i,j:B.j[i],ubuntu:A.pow[i],mac:B.pow[i]};}
    }
    if(!callFirst&&!['j','pow','out'].every(k=>Object.is(A[k][i],B[k][i]))){
      const tet=i>>1;
      callFirst={step:1,sweep:1,call:i,tet,part:i%2?'shape':'volume',growth:b.growths[0],
        scales:[0,1,2].map(k=>{const c=mine.watch.columns[3*tet+k];return {exponent:b.exponents[c],ubuntu:shifted(mine.references[c],sa[c]),mac:mine.values[c]};}),
        ubuntu:{j:A.j[i],pow:A.pow[i],multiplier:A.out[i]},mac:{j:B.j[i],pow:B.pow[i],multiplier:B.out[i]}};
      callFirst.scaleDiffers=callFirst.scales.some(s=>s.ubuntu!==s.mac);
      callFirst.powDiffersOnSameInput=Object.is(A.j[i],B.j[i])&&!Object.is(A.pow[i],B.pow[i]);
    }
  }
  log('FIRST_CALL_DIFFERENCE',callFirst);
  log('SOLVER_POW_REAL_FIRST_PASS',realPow);

  // 4. Whole states and the whole stream of solver pow calls, step by step.
  const states=a.states.map((s,i)=>{const x=typed(Uint32Array,s),y=typed(Uint32Array,b.states[i]);let first=null,equal=0;
    for(let t=0;t<TICKS;t++)if(x[t]===y[t])equal++;else first??={step:t+1,ubuntu:x[t].toString(16),mac:y[t].toString(16)};return {body:i?'upper':'lower',equalSteps:equal,of:TICKS,first};});
  const ia=typed(Uint32Array,a.powIn),ib=typed(Uint32Array,b.powIn),oa=typed(Uint32Array,a.powOut),ob=typed(Uint32Array,b.powOut);
  let equalInputSteps=0,ofThoseDifferent=0;
  for(let t=0;t<TICKS;t++)if(ia[t]===ib[t]){equalInputSteps++;if(oa[t]!==ob[t])ofThoseDifferent++;}
  log('STATES',{states,solverPow:{calls:[a.calls,b.calls],equalInputSteps,ofThoseDifferent}});

  const scheduleDiffers=scheduleDifferent>0||!same.exp;
  const solverDiffers=powDifferent>0||realPow.different>0||ofThoseDifferent>0||squareDifferent>0||a.unstable>0||b.unstable>0;
  const anyState=states.some(s=>s.first);
  const startsAtSchedule=!!callFirst&&callFirst.scaleDiffers&&!callFirst.powDiffersOnSameInput;
  const verdict=!anyState?'NO STATE DIFFERENCE':scheduleDiffers&&!solverDiffers&&covered&&startsAtSchedule?'LOCALIZED TO SCHEDULE':
    solverDiffers?'NOT LOCALIZED: solver pow differs too':'UNPROVEN';
  log('VERDICT',{verdict,scheduleDiffers,solverPowDiffers:solverDiffers,startsAtSchedule,replayAllowed:verdict==='LOCALIZED TO SCHEDULE'});
}

function main() {
  const [mode,wallArgument]=process.argv.slice(2);
  assert.ok(['--ubuntu','--mac'].includes(mode)&&wallArgument);
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  const here=process.platform+process.arch;
  assert.equal(here,mode==='--ubuntu'?'linuxx64':'darwinarm64');
  const root=fs.realpathSync(path.resolve(wallArgument));
  assert.equal(git(root,'rev-parse','HEAD'),WALL);assert.equal(git(root,'status','--porcelain'),'');
  const head=git(path.resolve(__dirname,'../..'),'rev-parse','HEAD');assert.equal(head,process.env.GITHUB_SHA);
  log('SOURCE',{head,wall:WALL});
  const own=collect(root);
  summary(own);
  assert.deepEqual(own.data.actual,EXPECTED[here],'Not the recorded wall fingerprints of this system');
  assert.equal(git(root,'status','--porcelain'),'');
  if(mode==='--ubuntu'){
    const text=zlib.gzipSync(JSON.stringify(own.data),{level:9}).toString('base64');
    log('HANDED_ON',{characters:text.length,sha256:sha(text),kind:'scalars and checksums only'});
    assert.ok(text.length<400000,'Too large for a job output');
    fs.appendFileSync(process.env.GITHUB_OUTPUT,`canonical=${text}\n`);
  } else {
    const text=process.env.CANONICAL;assert.ok(text,'No Ubuntu scalars');
    log('RECEIVED',{characters:text.length,sha256:sha(text)});
    const theirs=JSON.parse(zlib.gunzipSync(Buffer.from(text,'base64')));
    assert.deepEqual(theirs.actual,EXPECTED.linuxx64);
    compare(own,theirs);
  }
}
main();
