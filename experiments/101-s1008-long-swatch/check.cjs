'use strict';

// Runs the frozen b577886 proof three times on one wall recording: its own
// short swatch, the longer one, and the longer one with softer bending. The
// frozen main() and all of its 13 gates run as written; see SEAMS.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {VARIANTS,load,variantApi,baseApi}=require('./long.cjs');
const R=require('./readout.cjs');

const PROOF='b577886d149ed8c20d54553e659b51af5bf28df8',ACCEPTED='eb7616fc04dc150eedcfbc65f507f0df4a11149d';
const round=x=>typeof x==='number'&&!Number.isInteger(x)?Number(x.toPrecision(5)):Array.isArray(x)?x.map(round):
  x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,round(v)])):x;
const log=(label,data)=>console.log(label,JSON.stringify(round(data)));
const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();

const SEAMS=[
  // Hand over what main() already holds instead of exiting.
  [`  if(firstFailing)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});`,`  return {frames,meta,arms,result,firstFailing,api};
}
module.exports=main();`],
  // One wall recording for all three; main() still hashes it before and after.
  ['=captureBodies(wallRoot),before','=module.capture(()=>captureBodies(wallRoot)),before'],
];
const LONG_SEAMS=[...SEAMS,
  ['const api=clothApi(clothRoot);','const api=module.api(clothRoot);'],
  ['new Worker(__filename,{workerData:{kind,clothRoot,auditRoot,frames,meta}})','new Worker(module.worker,{workerData:{kind,clothRoot,auditRoot,frames,meta,...module.extra}})'],
];
let captured=null,capturedHash=null;
const hash=frames=>crypto.createHash('sha256').update(Buffer.from(Float64Array.from(frames).buffer)).digest('hex');
function capture(make) {
  if(!captured){captured=make();capturedHash=hash(captured.frames);}
  assert.equal(hash(captured.frames),capturedHash,'Wall recording changed between runs');
  return captured;
}
async function proof(roots,name) {
  const file=path.join(roots.proof,'experiments/97-s1008-wall-cloth/check.cjs'),print=console.log,argv=process.argv,lines=[];
  let extra={capture},loads=null;
  if(name!=='short'){
    const n=(R.GRID+VARIANTS[name].addedRows)*R.GRID;
    loads=Object.fromEntries(['moving','static','off'].map(k=>[k,new Float64Array(new SharedArrayBuffer(24*n))]));
    extra={capture,api:root=>variantApi(root,name),worker:path.join(__dirname,'long.cjs'),extra:{variant:name,proofRoot:roots.proof,loads}};
  }
  // Compact log: the short run is compared line by line, so its rows stay out.
  console.log=(...args)=>{
    const line=args.join(' ');lines.push(line);
    if(/^ROW/.test(line)?name!=='short'&&!/"arm":"off"/.test(line)&&/"tick":(0|300|480|780|1140),/.test(line):!/^(SCENE|HELD|TRAJECTORY|SOURCE)/.test(line)&&!(name==='short'&&/^ARM/.test(line)))print(line);
  };
  try {
    process.argv=[argv[0],file,roots.wall,roots.cloth,roots.audit];
    const value=await load(file,name==='short'?SEAMS:LONG_SEAMS,extra);
    return {...value,lines,loads};
  } finally {console.log=print;process.argv=argv;}
}
// Commit, Node version and durations are not results. Arms finish in any order.
const plain=text=>text.replace(/"head":"[^"]*",/,'').replace(/,"node":"[^"]+"/,'').replace(/,"ms":\d+/,'');
function sameAsAccepted(lines,accepted) {
  const mine=lines.filter(l=>/^(SOURCE|PREREGISTERED|BODIES|ARM|ROW|RESPONSE|RESULT) /.test(l)).map(plain).sort(),theirs=accepted.trimEnd().split('\n').map(plain).sort();
  return {lines:mine.length,accepted:theirs.length,different:mine.filter((l,i)=>l!==theirs[i]).length+Math.abs(mine.length-theirs.length)};
}

function measure(name,run,audit) {
  const {frames,meta,arms}=run,{moving,static:still}=arms,n=moving.vertices,rows=n/R.GRID;
  const faces=new run.api.Cloth({mode:'flat',material:'cotton'}).faces,out={rows};
  const bodyFaces=meta.bodies.map(b=>b.faces);
  for(const [label,arm,tick] of [['settled',moving,0],['held',moving,480],['heldStill',still,480],['returned',moving,1140]]){
    const body=R.pointsAt(frames,arm===still?0:tick,meta.count),points=R.pointsAt(arm.history,tick,n),s=R.section(meta,frames,arm===still?0:tick);
    const near=R.nearPoints(audit,faces,points,bodyFaces.flat(),body);
    const hem=R.hemReadout(points,rows,s),bends=R.creases(arm.history,tick,Math.min(30,tick),faces,rows,near,s);
    out[label]={section:s,hem,touchingPoints:near.size,touchingSides:[...near].filter(v=>v%R.GRID===0||v%R.GRID===R.GRID-1).length};
    log('COVER',{run:name,state:label,...out[label],front:{lower:R.frontCover(bodyFaces[0],body,faces,points),upper:R.frontCover(bodyFaces[1],body,faces,points)}});
    log('CREASE',{run:name,state:label,...bends});
    out[label].bends=bends;
    if(label==='held')log('HOLD_WORST',{run:name,...R.drift(arm.history,450,480,n,near)});
    if(label==='returned')log('RETURN_WORST',{run:name,...R.difference(moving.history,1140,n,still.history,1140,n)});
  }
  if(run.loads)for(const kind of ['moving','static'])log('CONTACT_LOAD',{run:name,arm:kind,window:'hold',...R.loading(run.loads[kind],rows)});
  return out;
}
function between(label,a,b) {
  const na=a.arms.moving.vertices,nb=b.arms.moving.vertices,at=(kind,t)=>R.difference(a.arms[kind].history,t,na,b.arms[kind].history,t,nb);
  log('BETWEEN',{runs:label,points:'same material points',settled:at('moving',0),held:at('moving',480),returned:at('moving',1140),heldStill:at('static',480)});
}

async function main() {
  const [proofRoot,wall,cloth,audit,acceptedRoot]=process.argv.slice(2).map(p=>path.resolve(p)),roots={proof:proofRoot,wall,cloth,audit};
  for(const [root,pin] of [[proofRoot,PROOF],[acceptedRoot,ACCEPTED]]){assert.equal(git(root,'rev-parse','HEAD'),pin);assert.equal(git(root,'status','--porcelain'),'');}
  const alpha=new (baseApi(cloth,1).Cloth)({mode:'flat',material:'cotton'}),edge=.002+.035*alpha.elasticity**2,bend=8+6*alpha.elasticity;
  const straight=f=>1/(2*edge)+1/(f*bend);
  log('LONG_PREREGISTERED',{source:process.env.GITHUB_SHA,proof:PROOF,variants:VARIANTS,rule:R.RULE,edgeCompliance:edge,bendCompliance:[bend,2*bend],
    straightPullStiffnessChange:straight(2)/straight(1)-1});
  const auditApi=require(path.join(audit,'experiments/s955-doll/audit.js')),runs={},verdict={};
  const stop=(run,gate)=>{log('VERDICT',{...verdict,stoppedAt:run,firstFailing:gate,notRun:['short','long','soft'].slice(['short','long','soft'].indexOf(run)+1)});process.exitCode=1;};
  for(const name of ['short','long','soft']){
    console.log('RUN',name);
    const run=runs[name]=await proof(roots,name);
    if(name==='short'){
      const same=sameAsAccepted(run.lines,fs.readFileSync(path.join(acceptedRoot,'experiments/98-s1008-cloth-player/accepted.txt'),'utf8'));
      log('SHORT_UNCHANGED',same);
      if(run.firstFailing||same.different)return stop(name,run.firstFailing||'shortUnchanged');
      measure(name,run,auditApi);verdict[name]='pass';continue;
    }
    if(run.firstFailing==='complete')return stop(name,'complete');
    const m=measure(name,run,auditApi);
    between(name==='long'?'long minus short':'soft minus long',run,name==='long'?runs.short:runs.long);
    // Last gate, after the 13 frozen ones: the whole hem, settled and held.
    const coverage=[m.settled,m.held].every(x=>x.hem.belowSection>=R.RULE.clearBelow);
    log('COVERAGE_GATE',{run:name,pass:coverage,needed:R.RULE.clearBelow,settled:m.settled.hem.belowSection,held:m.held.hem.belowSection});
    const failing=run.firstFailing||(coverage?null:'coverage');
    if(failing)return stop(name,failing);
    verdict[name]='pass';
  }
  log('VERDICT',{...verdict,stoppedAt:null,note:'one synthetic swatch, one way, not a garment'});
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={SEAMS,LONG_SEAMS,measure,between,sameAsAccepted};
