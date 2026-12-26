'use strict';

// Records the exact accepted swatch proof and packs it into one offline page.
// Nothing here solves or tunes anything: the pinned check.cjs runs as it is,
// must print its accepted lines again, and hands over the states it recorded.
const path=require('node:path');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');

// Payload order: moving body frames, then cloth `moving`, then cloth `still`.
// The still body is body frame 0, exactly as in the pinned `static` arm.
const slices=({frames,body,cloth})=>({
  total:3*frames*(body+2*cloth),
  bodyAt:(pane,t)=>[pane?0:3*body*t,3*body],
  clothAt:(pane,t)=>[3*frames*(body+pane*cloth)+3*cloth*t,3*cloth],
});
const pointsOf=p=>Array.from({length:p.length/3},(_,v)=>[p[3*v],p[3*v+1],p[3*v+2]]);

// Independent check of the stored frames themselves, as decoded from the page.
function auditFrames({roots,layout,shared,bodies,pane,from,to}) {
  const {inside,boxed}=require(path.join(roots.proof,'experiments/97-s1008-wall-cloth/swatch.cjs'));
  const audit=require(path.join(roots.audit,'experiments/s955-doll/audit.js'));
  const api=require(path.join(roots.cloth,'experiments/s939-cloth-touch/cloth.js'));
  const model=new api.Cloth({mode:'flat',material:'cotton'}),edges=[...model.edges.values()];
  const data=new Float32Array(shared),at=slices(layout),read=([start,size])=>data.subarray(start,start+size);
  const out={frames:0,crossings:0,inside:0,self:0,gap:Infinity,wall:Infinity,maxRatio:0,topRowMove:0},top0=read(at.clothAt(pane,0));
  for(let t=from;t<to;t++){
    const p=read(at.clothAt(pane,t)),points=pointsOf(p),bodyPoints=pointsOf(read(at.bodyAt(pane,t)));
    if(!points.concat(bodyPoints).every(q=>q.every(Number.isFinite)))throw Error('Non-finite frame '+t);
    const clothFaces=boxed(model.faces,points);
    for(const faces of bodies){
      const solid=boxed(faces,bodyPoints);
      for(const a of clothFaces)for(const b of solid){
        if([0,1,2].some(k=>a.lo[k]>b.hi[k]+audit.PAD||b.lo[k]>a.hi[k]+audit.PAD))continue;
        const hit=audit.trianglePair(a.pts,b.pts);
        if(hit.transverse||hit.coplanar)out.crossings++;
        out.gap=Math.min(out.gap,hit.gap);
      }
      const lo=[0,1,2].map(k=>Math.min(...solid.map(f=>f.lo[k]))),hi=[0,1,2].map(k=>Math.max(...solid.map(f=>f.hi[k])));
      out.inside+=points.filter(q=>q.every((x,k)=>x>=lo[k]&&x<=hi[k])&&inside(q,solid)).length;
    }
    const self=audit.selfAudit({faces:model.faces},points);
    out.self+=self.transverse+self.coplanar;
    for(const e of edges)out.maxRatio=Math.max(out.maxRatio,api.distance(p,e.a,e.b)/e.rest);
    for(const q of points)out.wall=Math.min(out.wall,q[2]);
    for(let i=0;i<3*api.GRID;i++)out.topRowMove=Math.max(out.topRowMove,Math.abs(p[i]-top0[i]));
    out.frames++;
  }
  return out;
}
if(!isMainThread){parentPort.postMessage(auditFrames(workerData));return;}

const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const Module=require('node:module');
const {execFileSync}=require('node:child_process');
const PINS={proof:'b577886d149ed8c20d54553e659b51af5bf28df8',wall:'4bbd5769fa4b6223fe72588575b2453b1732f18b',
  cloth:'49cb68572cadce25e15f17f3c31306a0f33c85d4',audit:'6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
const RUN='https://github.com/Derek-X-Wang/nvwa/actions/runs/51999424977';
// The frames of the accepted hosted player, run 52001903126.
const HOSTED_FRAMES='3fb9674c045810a0eeed945a583b79de29167388a106be2623af4cf1b4d7d41b';
// The proof's own comparison of six wall values, and the line that prints.
const WALL_CHECK='  for(const [k,v] of Object.entries(RECORDED))assert.ok(Math.abs(actual[k]-v)<1e-10,`Wall replay ${k} ${actual[k]} != ${v}`);';
const PRINT='const log=(label,data)=>console.log(label,JSON.stringify(round(data)));';
const own=path.resolve(__dirname,'../..');
const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function once(source,needle,replacement){assert.equal(source.split(needle).length,2,'Expected exactly one: '+needle);return source.replace(needle,()=>replacement);}
function fnv(values,hash=2166136261){for(const v of new Uint32Array(values.buffer,values.byteOffset,values.length))hash=Math.imul(hash^v,16777619);return hash>>>0;}

// Same text as the accepted run, except commit, Node version and duration.
// The three arms print in the order they finish, so order is not compared.
const acceptedLines=()=>fs.readFileSync(path.join(__dirname,'accepted.txt'),'utf8').trim().split('\n').sort();
function exactLines(lines) {
  const plain=text=>text.replace(/"head":"[^"]*",/,'').replace(/,"head":"[^"]*"/,'').replace(/,"node":"[^"]+"/,'').replace(/,"ms":\d+/,'');
  const labels=/^(SOURCE|PREREGISTERED|BODIES|ARM|ROW|RESPONSE|RESULT) /,accepted=acceptedLines();
  assert.deepEqual(lines.filter(l=>labels.test(l)).map(plain).sort(),accepted,'Replay differs from the accepted run');
  return accepted.length;
}

async function replay(roots,exact) {
  const file=path.join(roots.proof,'experiments/97-s1008-wall-cloth/check.cjs');
  // The only seam: hand over what main() already holds instead of exiting.
  let source=once(fs.readFileSync(file,'utf8'),`  if(firstFailing)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});`,`  return {frames,meta,arms,result,firstFailing};
}
module.exports=main();`);
  // A private rebuild may differ by last-digit rounding only: it compares the
  // same values unrounded against fixed ceilings, see equivalence.cjs. The
  // hosted run keeps both exact comparisons and never loads that file.
  const equivalence=exact?null:require('./equivalence.cjs'),records=[];
  let reference=null;
  if(!exact)source=once(once(source,WALL_CHECK,'  module.matchReference(actual,RECORDED);'),
    PRINT,'const log=(label,data)=>{module.record(label,data);console.log(label,JSON.stringify(round(data)));};');
  if(!exact)for(const guard of ["  assert.equal(process.env.GITHUB_ACTIONS,'true');\n","  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');\n"])source=once(source,guard,'');
  const child=new Module(file,module),print=console.log,lines=[],argv=process.argv;
  child.matchReference=(actual,recorded)=>{reference=equivalence.matchReference(actual,recorded);console.log('WALL_REFERENCE',JSON.stringify({actual,difference:reference,ceilings:equivalence.REFERENCE}));};
  child.record=(label,data)=>records.push([label,JSON.parse(JSON.stringify(data))]);
  child.filename=file;child.paths=Module._nodeModulePaths(path.dirname(file));
  let recorded;
  try {
    process.argv=[argv[0],file,roots.wall,roots.cloth,roots.audit];
    console.log=(...args)=>{lines.push(args.join(' '));print(...args);};
    child._compile(source,file);
    recorded=await child.exports;
  } finally {console.log=print;process.argv=argv;}
  let equivalent=null;
  if(exact){
    console.log('REPLAY',JSON.stringify({acceptedLines:exactLines(lines),identical:true}));
  } else {
    assert.ok(reference,'The wall values were not compared');
    equivalent=equivalence.assertRecords(records,acceptedLines());
    let identical=true;
    try{exactLines(lines);}catch{identical=false;}
    console.log('REPLAY',JSON.stringify({acceptedLines:equivalent.results,withinCeilings:true,identical}));
  }
  assert.equal(recorded.firstFailing,null);
  assert.ok(Object.values(recorded.arms).every(a=>!a.failed));
  return recorded;
}

function pack({frames:bodyFrames,meta,arms,result}) {
  const {SCHEDULE}=require(path.join(ROOTS.proof,'experiments/97-s1008-wall-cloth/swatch.cjs'));
  const api=require(path.join(ROOTS.cloth,'experiments/s939-cloth-touch/cloth.js'));
  const frames=SCHEDULE.end+1,layout={frames,body:meta.count,cloth:arms.moving.vertices},data=new Float32Array(slices(layout).total);
  let at=0,rounding=0;
  for(const list of [bodyFrames,arms.moving.history,arms.static.history])for(const x of list){data[at]=x;rounding=Math.max(rounding,Math.abs(data[at++]-x));}
  assert.equal(at,data.length);
  const both=[arms.moving,arms.static],recorded={gap:Math.min(...both.flatMap(a=>a.cover.gap)),maxRatio:Math.max(...both.map(a=>a.cover.maxRatio))};
  const fixed=(x,n=3)=>x.toFixed(n);
  const numbers=[
    `Smallest sampled gap between cloth and bodies: ${fixed(recorded.gap)}. No crossing was found at any checked moment.`,
    `At the end of the hold, the bottom edge is ${fixed(result.hem.out)} farther out and ${fixed(result.hem.up)} higher than over the still bodies.`,
    `Largest stretch of any cloth edge: ${fixed((recorded.maxRatio-1)*100,2)}%.`,
    `After the return, the largest leftover difference from the still side is ${fixed(result.final.max)}. The cause is not known.`,
    `Near the end of the hold, one point still moves at up to ${fixed(arms.moving.hold.maxSpeed)} per second. This is minor chatter.`,
    'Lengths are in the test’s own units. The cloth is 2.4 wide.'];
  return {data,layout,recorded,rounding,bodies:meta.bodies.map(b=>b.faces),clothFaces:new api.Cloth({mode:'flat',material:'cotton'}).faces,grid:api.GRID,schedule:SCHEDULE,numbers};
}

// A small made-up scene in the same format, to test the page before the long
// replay: two growing boxes and a sheet that starts equal in both panes.
function synthetic() {
  const grid=21,frames=1141,schedule={rampEnd:300,holdEnd:480,releaseEnd:780,end:1140};
  const size=t=>t<300?t/300:t<=480?1:t<780?(780-t)/300:0;
  const box=[[0,1,3],[0,3,2],[4,7,5],[4,6,7],[0,5,1],[0,4,5],[2,3,7],[2,7,6],[0,2,6],[0,6,4],[1,5,7],[1,7,3]];
  const bodies=[box,box.map(f=>f.map(v=>v+8))],clothFaces=[],values=[];
  for(let r=0;r<grid-1;r++)for(let c=0;c<grid-1;c++){const a=r*grid+c;clothFaces.push([a,a+grid,a+grid+1],[a,a+grid+1,a+1]);}
  for(let t=0;t<frames;t++)for(const [y,half] of [[-.65,.3+.12*size(t)],[.65,.3]])for(let i=0;i<8;i++)values.push(i&1?half:-half,y+(i&2?half:-half),i&4?2*half:0);
  for(const grow of [1,0])for(let t=0;t<frames;t++)for(let v=0;v<grid*grid;v++){
    const down=Math.floor(v/grid)/(grid-1),x=(v%grid)*.12-1.2;values.push(x,1.95-2.35*down,.1+down*(.6+.45*grow*size(t)+.3*(1-x*x/1.44)));}
  return {data:Float32Array.from(values),layout:{frames,body:16,cloth:grid*grid},bodies,clothFaces,grid,schedule,numbers:['Made-up test scene.']};
}

function makePage({data,layout,bodies,clothFaces,grid,schedule,numbers},source) {
  assert.equal(data.length,slices(layout).total);
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<data.length;i++){lo[i%3]=Math.min(lo[i%3],data[i]);hi[i%3]=Math.max(hi[i%3],data[i]);}
  let first=0;
  const parts=bodies.map(faces=>{const base=first,used=new Set(faces.flat());first+=used.size;
    assert.ok(Math.min(...used)===base&&Math.max(...used)===first-1,'Body points are not in one block');
    return {faces:faces.map(f=>f.map(v=>v-base))};});
  assert.equal(first,layout.body);
  const meta={frames:layout.frames,fps:60,checksum:fnv(data),bounds:{lo,hi},schedule,body:{count:layout.body,parts},
    cloth:{count:layout.cloth,grid,faces:clothFaces},numbers,source};
  let page=once(fs.readFileSync(path.join(__dirname,'player.html'),'utf8'),'__METADATA__',JSON.stringify(meta).replace(/</g,'\\u003c'));
  page=once(page,'__FRAMES__',Buffer.from(data.buffer,data.byteOffset,data.byteLength).toString('base64'));
  return {page,meta};
}

// Everything below reads the frames back out of the finished page.
function unpack(page) {
  const text=page.split('<script id="frames" type="application/octet-stream">')[1].split('</script>')[0],bytes=Buffer.from(text,'base64');
  const shared=new SharedArrayBuffer(bytes.length);new Uint8Array(shared).set(bytes);
  return shared;
}
async function auditPage(page,packed) {
  const shared=unpack(page),data=new Float32Array(shared),{layout,recorded}=packed;
  assert.ok(data.length===packed.data.length&&data.every((x,i)=>x===packed.data[i]),'Page frames differ from the recorded frames');
  const middle=Math.ceil(layout.frames/2),jobs=[0,1].flatMap(pane=>[[0,middle],[middle,layout.frames]].map(([from,to])=>({pane,from,to})));
  const parts=await Promise.all(jobs.map(job=>new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{roots:ROOTS,layout,shared,bodies:packed.bodies,...job}});
    worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code)reject(Error('Worker exit '+code));});
  })));
  const all={frames:0,crossings:0,inside:0,self:0,gap:Infinity,wall:Infinity,maxRatio:0,topRowMove:0};
  for(const part of parts){
    for(const k of ['frames','crossings','inside','self'])all[k]+=part[k];
    for(const k of ['gap','wall'])all[k]=Math.min(all[k],part[k]);
    for(const k of ['maxRatio','topRowMove'])all[k]=Math.max(all[k],part[k]);
  }
  console.log('SHOWN_FRAMES',JSON.stringify({...all,recorded,rounding:packed.rounding}));
  assert.equal(all.frames,2*layout.frames);
  assert.deepEqual([all.crossings,all.inside,all.self,all.topRowMove],[0,0,0,0]);
  assert.ok(all.wall>0&&all.gap>=recorded.gap-1e-6&&all.maxRatio<=recorded.maxRatio+1e-6);
}
// Checksum of exactly what each pane must draw at one frame.
function expected(page,layout) {
  const data=new Float32Array(unpack(page)),at=slices(layout),read=([start,size])=>data.subarray(start,start+size);
  return t=>[0,1].map(pane=>fnv(read(at.clothAt(pane,t)),fnv(read(at.bodyAt(pane,t)))));
}

let ROOTS;
async function main() {
  // --rehearse is the private path on a hosted Mac runner: it keeps nothing.
  const [mode,...args]=process.argv.slice(2),hosted=mode!=='--private',exact=mode==='--hosted';
  assert.ok(['--preflight','--hosted','--rehearse','--private'].includes(mode),'usage: build.cjs --preflight | --hosted|--rehearse PROOF WALL CLOTH AUDIT | --private PROOF WALL CLOTH AUDIT NEW_HTML');
  assert.equal(args.length,{'--preflight':0,'--hosted':4,'--rehearse':4,'--private':5}[mode],'Wrong number of arguments');
  let output;
  if(hosted){
    assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  } else {
    assert.equal(process.env.S1008_PACKAGE_SLOT,'granted','The Mac package needs its explicit slot');
    assert.ok(args[4]);output=path.resolve(args[4]);
    assert.ok(!output.startsWith(own+path.sep)&&!fs.existsSync(output)&&fs.statSync(path.dirname(output)).isDirectory(),'Output must be a new file outside the checkout');
  }
  const head=git(own,'rev-parse','HEAD');
  assert.equal(git(own,'status','--porcelain'),'');
  if(mode==='--preflight'){
    const packed=synthetic(),{page,meta}=makePage(packed,'made-up scene '+head);
    await require('./browser-check.cjs').browserCheck(page,meta,expected(page,packed.layout),'PREFLIGHT');
    return;
  }
  ROOTS=Object.fromEntries(['proof','wall','cloth','audit'].map((k,i)=>[k,path.resolve(args[i])]));
  for(const [k,root] of Object.entries(ROOTS)){assert.equal(git(root,'rev-parse','HEAD'),PINS[k]);assert.equal(git(root,'status','--porcelain'),'');}
  const packed=pack(await replay(ROOTS,exact)),framesSha256=sha(Buffer.from(packed.data.buffer)),sameFrames=framesSha256===HOSTED_FRAMES;
  if(exact)assert.equal(framesSha256,HOSTED_FRAMES,'Hosted frames changed');
  // The page says itself when it is a rebuild and not the hosted frames.
  const rebuilt=exact?'':`; frames computed again on ${process.platform} ${process.arch}, Node ${process.version}: `+
    (sameFrames?'identical to the hosted frames':'within fixed rounding limits of the accepted results, not identical to the hosted frames');
  const {page,meta}=makePage(packed,`player ${head}; numbers ${PINS.proof}, ${RUN}${rebuilt}`);
  await auditPage(page,packed);
  console.log('PAGE',JSON.stringify({player:head,bytes:Buffer.byteLength(page),frames:meta.frames,fps:meta.fps,bounds:meta.bounds,
    framesSha256,hostedFramesSha256:HOSTED_FRAMES,sameFramesAsHosted:sameFrames,pageSha256:sha(page)}));
  if(exact)await require('./browser-check.cjs').browserCheck(page,meta,expected(page,packed.layout),'PLAYER');
  else if(mode==='--rehearse')console.log('REHEARSED',JSON.stringify({pass:true,platform:process.platform,arch:process.arch,node:process.version,written:false}));
  else{fs.writeFileSync(output,page,{flag:'wx',mode:0o600});console.log('WRITTEN',output);}
}
module.exports={WALL_CHECK,exactLines};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
