'use strict';

// Native macOS arm64 reference of the accepted wall and swatch proof.
// Everything that computes, judges or draws is loaded from the frozen commits.
// Only guards that ask "are these the Ubuntu numbers?" are replaced here, by
// an exact comparison with this machine family's own hosted record. A physical
// limit is never changed, skipped or read from that record.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const Module=require('node:module');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const PINS={player:'eb7616fc04dc150eedcfbc65f507f0df4a11149d',proof:'b577886d149ed8c20d54553e659b51af5bf28df8',
  wall:'4bbd5769fa4b6223fe72588575b2453b1732f18b',cloth:'49cb68572cadce25e15f17f3c31306a0f33c85d4',audit:'6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
const V8='12.4.254.21-node.';
const REFERENCE=path.join(__dirname,'mac-reference.txt');
const REPLAYED="replay:'held values equal Ubuntu to 1e-10; returned gap is Mac native'";
const git=(root,...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const raw=a=>sha(Buffer.from(a.buffer,a.byteOffset,a.byteLength));
function seam(source,needle,replacement) {
  assert.equal(source.split(needle).length,2,'Expected exactly one: '+needle);
  return source.replace(needle,()=>replacement);
}
// Compiled under the frozen file's own name, so its workers load that file untouched.
function load(file,edits,extra={}) {
  const child=Object.assign(new Module(file,module),extra);
  child.filename=file;child.paths=Module._nodeModulePaths(path.dirname(file));
  child._compile(edits.reduce((source,[from,to])=>seam(source,from,to),fs.readFileSync(file,'utf8')),file);
  return child.exports;
}

const loadPlayer=root=>load(path.join(root,'experiments/98-s1008-cloth-player/build.cjs'),[
  // With the line end: the same words are also quoted once inside that file.
  ['main().catch(error=>{console.error(error);process.exitCode=1;});\n','module.exports={pack,makePage,auditPage,expected,synthetic,setRoots:roots=>{ROOTS=roots;}};']]);
// Same browser check and limits; only where Chrome and the temporary folder
// are, and that Chrome draws through the Mac's own Metal, never in software.
const browserEdits=[
  ["['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser']","['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']"],
  ["  assert.equal(fs.statfsSync('/dev/shm').type,0x01021994,'/dev/shm is not in memory');\n",''],
  ["fs.mkdtempSync('/dev/shm/cloth-player-')","fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'cloth-player-'))"],
  ["'--use-angle=swiftshader',\n    '--enable-unsafe-swiftshader',","'--use-angle=metal',\n    '--disable-software-rasterizer',"],
  ["'--no-first-run',","'--no-first-run','--use-mock-keychain',"]];
// The first Chrome start on a new virtual Mac is slow by itself. One warm-up
// prints its time; every judged launch keeps the frozen 3 s limit.
const WARM=["    assert.ok(initial.firstVisibleMs<3000,JSON.stringify({gate:'first drawing',ms:initial.firstVisibleMs}));\n",
  "    console.log('WARM_UP_NOT_JUDGED',JSON.stringify({firstVisibleMs:initial.firstVisibleMs,limit:3000}));\n"];
const loadBrowser=(root,warm)=>load(path.join(root,'experiments/98-s1008-cloth-player/browser-check.cjs'),[...browserEdits,...(warm?[WARM]:[])]).browserCheck;
const proofEdits=hosted=>[
  // Hand over what main() already holds instead of exiting, as the player does.
  [`  if(firstFailing)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});`,`  return {frames,meta,arms,result,firstFailing};
}
module.exports=main();`],
  // Ubuntu's returned gap is an identity value. The physical test of that gap
  // is the wall run's own `separated` gate (over .02, no contact), untouched.
  [',finalGap:.0300006512387651};','};'],
  ["replay:'match'",REPLAYED],
  ['const log=(label,data)=>console.log(','const log=(label,data)=>module.record(label,data)||console.log('],
  ...(hosted?[]:[["  assert.equal(process.env.GITHUB_ACTIONS,'true');\n",''],["  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');\n",'']])];

// Every digit counts, including the sign of zero and anything not finite.
const exactText=data=>JSON.stringify(data,(k,v)=>typeof v==='number'&&(!Number.isFinite(v)||Object.is(v,-0))?'number '+(Object.is(v,-0)?'-0':v):v);
const without=(data,...keys)=>Object.fromEntries(Object.entries(data).filter(([k])=>!keys.includes(k)));
// Commit, Node version and durations are not results.
const plain=text=>text.replace(/"head":"[^"]*",/,'').replace(/,"head":"[^"]*"/,'').replace(/,"node":"[^"]+"/,'').replace(/,"ms":\d+/,'');

async function listening(work) {
  const print=console.log,lines=[];
  console.log=(...args)=>{lines.push(args.join(' '));print(...args);};
  try{return {value:await work(),lines};}finally{console.log=print;}
}
async function replay(roots,hosted) {
  const file=path.join(roots.proof,'experiments/97-s1008-wall-cloth/check.cjs'),argv=process.argv,records=[];
  const record=(label,data)=>{records.push(`${label} ${exactText(without(data,'head','node','ms'))}`);};
  try {
    process.argv=[argv[0],file,roots.wall,roots.cloth,roots.audit];
    const {value,lines}=await listening(()=>load(file,proofEdits(hosted),{record}));
    for(const line of lines){
      const [,label,json]=/^(SCENE|HELD|TRAJECTORY) (.*)$/s.exec(line)||[];
      if(label)record('WALL_'+label,without(JSON.parse(json),'solverMs','metricsMs'));
    }
    return {recorded:value,lines,records};
  } finally {process.argv=argv;}
}

// What must stay word for word the accepted proof on any machine: sources,
// setup, limits, the list of results, and every one of the 13 gates passing.
const LABELS=/^(SOURCE|PREREGISTERED|BODIES|ARM|ROW|RESPONSE|RESULT) /;
const nameOf=line=>{const [label]=line.split(' ',1),d=JSON.parse(line.slice(label.length+1));return [label,d.arm??d.kind,d.tick].filter(x=>x!==undefined).join(' ');};
function samePhysicalTerms(lines,accepted) {
  const by=list=>new Map(list.map(l=>[nameOf(l),l])),mine=by(lines),theirs=by(accepted);
  assert.equal(lines.length,accepted.length);assert.equal(mine.size,lines.length);
  assert.deepEqual([...mine.keys()].sort(),[...theirs.keys()].sort());
  for(const name of ['SOURCE','PREREGISTERED','RESULT'])assert.equal(mine.get(name),theirs.get(name),name+' differs from the accepted proof');
  return {mine,theirs};
}
// Information only. The Mac record is a separate reference, not a match.
function compareUbuntu({mine,theirs}) {
  const flat=(x,at='')=>x&&typeof x==='object'?Object.entries(x).flatMap(([k,v])=>flat(v,at?at+'.'+k:k)):[[at,x]];
  const parse=(line,name)=>new Map(flat(JSON.parse(line.slice(name.split(' ')[0].length+1))));
  const different=[],discrete=[];
  for(const [name,line] of mine)if(line!==theirs.get(name)){
    different.push(name);
    const b=parse(theirs.get(name),name);
    for(const [key,x] of parse(line,name)){const y=b.get(key);if(x!==y&&!(typeof x==='number'&&typeof y==='number'&&!(Number.isInteger(x)&&Number.isInteger(y))))discrete.push(`${name} ${key}: Mac ${x}, Ubuntu ${y}`);}
  }
  return {lines:mine.size,identicalText:mine.size-different.length,different,discrete};
}

function sameReference(lines,reference) {
  const expected=reference.trimEnd().split('\n');
  for(let i=0;i<Math.max(lines.length,expected.length);i++)if(lines[i]!==expected[i])
    throw Error(`Not the hosted Mac reference, line ${i+1}: ${String(lines[i]).slice(0,300)} != ${String(expected[i]).slice(0,300)}`);
}
function checkGuards(lines,shown,accepted) {
  const text=lines.join('\n')+'\n',refused=[];
  sameReference(lines,text);
  const refuse=(name,work)=>{assert.throws(work,undefined,name+' was accepted');refused.push(name);};
  const at=lines.findIndex(l=>l.startsWith('ROW ')&&/\d\.\d+/.test(l));
  refuse('one changed digit',()=>sameReference(lines.map((l,i)=>i===at?l.replace(/(\d\.\d*)(\d)/,(m,a,b)=>a+(b+1)%10):l),text));
  refuse('a missing line',()=>sameReference(lines.slice(1),text));
  refuse('an extra line',()=>sameReference([...lines,'ROW {}'],text));
  refuse('another frame hash',()=>sameReference(lines.map(l=>l.replace(/"shownFrames":"(.)/,(m,c)=>m.slice(0,-1)+(c==='0'?'1':'0'))),text));
  for(const gate of Object.keys(JSON.parse(shown.find(l=>l.startsWith('RESULT ')).slice(7)).gates))
    refuse('gate '+gate,()=>samePhysicalTerms(shown.map(l=>l.startsWith('RESULT ')?l.replace(`"${gate}":true`,`"${gate}":false`):l),accepted));
  refuse('a wider limit',()=>samePhysicalTerms(shown.map(l=>l.replace('"ratio":1.35','"ratio":1.36')),accepted));
  return refused;
}

async function main() {
  const [mode,...args]=process.argv.slice(2),hosted=mode!=='--private';
  const count={'--preflight':1,'--hosted':5,'--private':6}[mode];
  assert.ok(count&&args.length===count,'usage: native.cjs --preflight PLAYER | --hosted PLAYER PROOF WALL CLOTH AUDIT | --private PLAYER PROOF WALL CLOTH AUDIT NEW_HTML');
  assert.equal(`${process.platform} ${process.arch}`,'darwin arm64','This reference is for macOS arm64 only');
  assert.ok(process.versions.v8.startsWith(V8),'Another V8 family: '+process.versions.v8);
  const own=path.resolve(__dirname,'../..'),reference=fs.existsSync(REFERENCE)?fs.readFileSync(REFERENCE,'utf8'):null;
  let output;
  if(hosted){
    assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  } else {
    assert.equal(process.env.S1008_PACKAGE_SLOT,'granted','The Mac package needs its explicit slot');
    assert.ok(reference,'There is no hosted Mac reference to compare with');
    output=path.resolve(args[5]);
    assert.ok(!fs.existsSync(output)&&fs.statSync(path.dirname(output)).isDirectory()&&
      ![own,...args.slice(0,5).map(p=>path.resolve(p))].some(root=>output.startsWith(root+path.sep)),'Output must be a new file outside every checkout');
  }
  const roots=Object.fromEntries(Object.keys(PINS).slice(0,mode==='--preflight'?1:5).map((k,i)=>[k,path.resolve(args[i])]));
  assert.equal(git(own,'status','--porcelain'),'');
  for(const [k,root] of Object.entries(roots)){assert.equal(git(root,'rev-parse','HEAD'),PINS[k]);assert.equal(git(root,'status','--porcelain'),'');}
  console.log('ENVIRONMENT',JSON.stringify({source:git(own,'rev-parse','HEAD'),pins:PINS,platform:process.platform,arch:process.arch,
    macOS:execFileSync('/usr/bin/sw_vers',['-productVersion'],{encoding:'utf8'}).trim(),kernel:os.release(),cpu:os.cpus()[0].model,node:process.version,v8:process.versions.v8}));
  const player=loadPlayer(roots.player);
  if(mode==='--preflight'){
    const packed=player.synthetic(),{page,meta}=player.makePage(packed,'made-up scene');
    for(const warm of [true,false])await loadBrowser(roots.player,warm)(page,meta,player.expected(page,packed.layout),warm?'WARM_UP':'PREFLIGHT');
    return;
  }

  player.setRoots(roots);
  const {recorded,lines,records}=await replay(roots,hosted);
  // Physical acceptance: decided by the frozen gates only.
  assert.equal(recorded.firstFailing,null);
  assert.ok(Object.values(recorded.arms).every(a=>!a.failed));
  const accepted=fs.readFileSync(path.join(roots.player,'experiments/98-s1008-cloth-player/accepted.txt'),'utf8').trim().split('\n');
  const shown=lines.filter(l=>LABELS.test(l)).map(plain),terms=samePhysicalTerms(shown,accepted);
  const wall=JSON.parse(lines.find(l=>l.startsWith('TRAJECTORY ')).slice(11));
  assert.ok(wall.pass&&Object.values(wall.gates).every(Boolean));

  // The page names its own origin. No commit of this folder is in it, so the
  // two hosted runs and a later local build must give one and the same file.
  const packed=player.pack(recorded);
  const {page,meta}=player.makePage(packed,`computed natively on macOS arm64, Node 22; not the Ubuntu frames; Mac builder ${sha(fs.readFileSync(__filename)).slice(0,16)}; player ${PINS.player}; proof ${PINS.proof}`);
  const {lines:audit}=await listening(()=>player.auditPage(page,packed));
  const frames=JSON.parse(audit.find(l=>l.startsWith('SHOWN_FRAMES ')).slice(13));
  console.log('PHYSICAL',JSON.stringify({pass:true,proofGates:Object.keys(JSON.parse(terms.mine.get('RESULT').slice(7)).gates).length,wallGates:Object.keys(wall.gates).length,
    shownPairsChecked:frames.frames,returnedGap:wall.finalGap}));

  const identity=[...records,'SHOWN_FRAMES '+exactText(frames)].sort();
  identity.push('HASHES '+JSON.stringify({bodies:raw(recorded.frames),...Object.fromEntries(['moving','static','off'].map(k=>[k,raw(recorded.arms[k].history)])),
    shownFrames:raw(packed.data),page:sha(page),pageBytes:Buffer.byteLength(page)}));
  for(const line of identity)console.log('MAC',line);
  console.log('UBUNTU_COMPARISON',JSON.stringify({informationOnly:true,...compareUbuntu({mine:new Map([...terms.mine].map(([k,l])=>[k,l.replace(JSON.stringify(REPLAYED.slice(8,-1)),'"match"')])),theirs:terms.theirs})}));
  console.log('GUARDS_REFUSE',JSON.stringify(checkGuards(identity,shown,accepted)));
  if(reference)sameReference(identity,reference);
  console.log('IDENTITY',JSON.stringify({lines:identity.length,sha256:sha(identity.join('\n')+'\n'),comparedWithReference:!!reference}));
  if(hosted)await loadBrowser(roots.player)(page,meta,player.expected(page,packed.layout),'MAC_PLAYER');
  else{fs.writeFileSync(output,page,{flag:'wx',mode:0o600});console.log('WRITTEN',output);}
}
module.exports={PINS,loadPlayer,loadBrowser,proofEdits,seam,samePhysicalTerms,compareUbuntu,checkGuards,plain};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
