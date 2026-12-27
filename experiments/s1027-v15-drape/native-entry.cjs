'use strict';

// Explicit host adapter for the frozen visual entry. All calculations,
// original receipts, display audits and browser acceptance limits are loaded
// from the exact public commits. Only host identity, Chrome and file handling
// differ. This entry never establishes a new native numerical reference.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');

const PINS={source:'73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3',long:'3135512129589155e1fc211eb7ecec4f1529292c',
  proof:'b577886d149ed8c20d54553e659b51af5bf28df8',cloth:'49cb68572cadce25e15f17f3c31306a0f33c85d4',audit:'6ea5ba96c9600b7af8ddc610040915a1d09c6411'};
const HASHES=Object.freeze({captureF64Hash:'6c0b3f48b139693d4216d57951bcd2296ed42f378f1fc6e947806e6738da6697',
  dataHash:'6e72250ba3ce85097fd510b70534c62b17ba7b227018984642252a9ec6bf7aa3',
  bodyIndexHash:'389ebfacdbd0cb563555d37e099f3f04f2d0ee5a35227fb063ba0d0235095ac2',
  clothIndexHash:'2e840c4d70c5965154890a5fb479b188154da9ff586d519d9eb0264a1f24627c'});
const CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUTPUT='v15-swatch.html';
const own=path.resolve(__dirname,'../..');
const git=(d,...args)=>execFileSync('git',['-C',d,...args],{encoding:'utf8'}).trim();
const log=(label,value)=>console.log(label,JSON.stringify(value));
const sha=value=>createHash('sha256').update(value).digest('hex');

function hostMode(mode,host) {
  assert.ok(['--linux-hosted','--mac-hosted','--mac-private'].includes(mode),'explicit mode required');
  const mac=mode!=='--linux-hosted';
  assert.equal(host.platform,mac?'darwin':'linux','platform');
  assert.equal(host.arch,mac?'arm64':'x64','architecture');
  if(mode==='--mac-private') {
    assert.ok(!host.actions&&!host.runner,'private mode refuses hosted identity');
    assert.equal(host.slot,'granted','private slot not granted');
    assert.match(host.entrySha||'',/^[a-f0-9]{40}$/,'explicit reviewed entry SHA required');
  } else {
    assert.equal(host.actions,'true','hosted Actions only');assert.equal(host.runner,'github-hosted','standard hosted only');
    assert.equal(host.runnerOS,mac?'macOS':'Linux','runner OS');assert.equal(host.runnerArch,mac?'ARM64':'X64','runner architecture');
    assert.match(host.entrySha||'',/^[a-f0-9]{40}$/,'exact hosted entry SHA');
  }
}
function liveHost(mode) {
  return {platform:process.platform,arch:process.arch,actions:process.env.GITHUB_ACTIONS,runner:process.env.RUNNER_ENVIRONMENT,
    runnerOS:process.env.RUNNER_OS,runnerArch:process.env.RUNNER_ARCH,slot:process.env.NVWA_V15_PRESENTATION_SLOT,
    entrySha:mode==='--mac-private'?process.env.NVWA_V15_ENTRY_SHA:process.env.GITHUB_SHA};
}
function realDir(value) {
  assert.ok(path.isAbsolute(value),'absolute directory required');
  const d=path.resolve(value);assert.equal(value,d,'noncanonical directory');assert.equal(fs.realpathSync(d),d,'symlink or alias directory');
  assert.ok(fs.lstatSync(d).isDirectory(),'directory required');return d;
}
function privateDir(value) {
  const d=realDir(value),st=fs.lstatSync(d);
  assert.equal(st.uid,process.getuid(),'output owner');assert.equal(st.mode&0o777,0o700,'private 0700 directory required');
  return {dir:d,dev:st.dev,ino:st.ino};
}
function contained(parent,child) {const r=path.relative(parent,child);return r===''||(!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r));}
function absent(file) {
  try {fs.lstatSync(file);throw Error('output exists or is an alias');}catch(error){if(error.code!=='ENOENT')throw error;}
}
function outputGuard(value,checkouts) {
  const identity=privateDir(value),p=identity.dir;
  for(const checkout of checkouts)assert.ok(!contained(checkout,p)&&!contained(p,checkout),'output overlaps a checkout');
  for(let d=p;;d=path.dirname(d)) {
    try{fs.lstatSync(path.join(d,'.git'));throw Error('output is in a checkout');}catch(error){if(error.code!=='ENOENT')throw error;}
    if(path.dirname(d)===d)break;
  }
  const nested=spawnSync('git',['-C',p,'rev-parse','--is-inside-work-tree'],{encoding:'utf8'});
  assert.ok(!nested.error&&nested.status!==0,'output is in a checkout');
  absent(path.join(p,OUTPUT));return identity;
}
function safeFile(file) {
  const s=fs.lstatSync(file);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1,'regular unaliased file required');
  assert.equal(s.uid,process.getuid(),'file owner');assert.equal(s.mode&0o777,0o600,'0600 file required');return s;
}
function publish(identity,checkouts,page,passed) {
  assert.equal(passed,true,'all numeric, display and browser gates required before publication');
  assert.deepEqual(outputGuard(identity.dir,checkouts),identity,'output directory identity changed');
  assert.ok(fs.constants.O_NOFOLLOW,'no-follow open unavailable');
  const file=path.join(identity.dir,OUTPUT), fd=fs.openSync(file,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_RDWR|fs.constants.O_NOFOLLOW,0o600);
  const opened=fs.fstatSync(fd);let finished=false;
  try {
    const s=safeFile(file);assert.equal(s.dev,opened.dev);assert.equal(s.ino,opened.ino);
    fs.writeFileSync(fd,page);fs.fsyncSync(fd);
    const read=Buffer.alloc(Buffer.byteLength(page));let filled=0;
    while(filled<read.length){const n=fs.readSync(fd,read,filled,read.length-filled,filled);assert.ok(n>0,'short file readback');filled+=n;}
    assert.equal(sha(read),sha(page),'private file readback');
    const final=safeFile(file);assert.equal(final.dev,opened.dev);assert.equal(final.ino,opened.ino);assert.equal(final.size,read.length);finished=true;
  } finally {
    fs.closeSync(fd);
    if(!finished){const s=fs.lstatSync(file);if(s.dev===opened.dev&&s.ino===opened.ino)fs.unlinkSync(file);}
  }
  return file;
}

function checkout(value,pin) {
  const d=realDir(value);assert.equal(git(d,'rev-parse','--show-toplevel'),d,'checkout root required');
  assert.equal(git(d,'rev-parse','HEAD'),pin,'exact checkout SHA');assert.equal(git(d,'status','--porcelain','--untracked-files=all'),'','dirty checkout');return d;
}
function allCheckouts(roots) {
  const result=new Set(roots);
  for(const root of roots)for(const line of git(root,'worktree','list','--porcelain','-z').split('\0'))if(line.startsWith('worktree ')){
    const p=line.slice(9);result.add(path.resolve(p));if(fs.existsSync(p))result.add(fs.realpathSync(p));
  }
  return [...result];
}
function firstDifference(expected,actual,at='') {
  if(Object.is(expected,actual))return null;
  if(expected&&actual&&typeof expected==='object'&&typeof actual==='object') {
    for(const k of new Set([...Object.keys(expected),...Object.keys(actual)])){
      const d=firstDifference(expected[k],actual[k],`${at}.${k}`);if(d)return d;
    }
    return Array.isArray(expected)===Array.isArray(actual)?null:{field:at,expected:'array/object',actual:'different type'};
  }
  return {field:at,expected,actual};
}
function exact(expected,actual,label) {
  const d=firstDifference(expected,actual);if(d){log('FIRST_DIVERGENCE',{label,...d});throw Error(`exact receipt mismatch: ${label}${d.field}`);}
}
function verifyHash(label,value){exact(HASHES[label],value,label);}

// Record and compare each original numeric line before the old runner's own
// complete 46-line comparison; a native difference stops at its first line.
function observer(source,print) {
  const original=fs.readFileSync(path.join(source,'experiments/s1027-v15-drape/visual-accepted.txt'),'utf8').trim().split('\n').map(line=>{
    const p=line.indexOf(' ');return [line.slice(0,p),JSON.parse(line.slice(p+1))];
  });
  assert.equal(original.length,46);const labels=new Set(original.map(x=>x[0]));let count=0,geometry=false,browser=false;
  const matched=new Set();
  return {observe(label,raw,...rest){
    if(labels.has(label)) {
      const data=JSON.parse(raw);if(label==='SOURCE')delete data.head;if(label==='SETTLED')delete data.ms;
      exact(original[count],[label,data],`receipt ${count+1} ${label}`);count++;
    }
    if(label==='PHYSICS_REPLAY'){const d=JSON.parse(raw);assert.equal(d.receipts,46);verifyHash('captureF64Hash',d.captureF64Hash);matched.add('captureF64Hash');}
    if(label==='DISPLAY_GEOMETRY'){const d=JSON.parse(raw);assert.equal(d.pairs,102);assert.equal(d.insidePairs,6);assert.equal(d.crossings+d.self+d.inside+d.topMove,0);geometry=true;}
    if(label==='DISPLAY_PACK'){const d=JSON.parse(raw);for(const k of ['dataHash','bodyIndexHash','clothIndexHash']){verifyHash(k,d[k]);matched.add(k);}}
    if(label==='OFFLINE_BROWSER')browser=true;
    print(label,raw,...rest);
  },beforeBrowser(){assert.equal(count,46);assert.equal(matched.size,4);assert.ok(geometry,'102 display pairs not passed');},passed(){this.beforeBrowser();assert.ok(browser,'original browser checks not passed');return true;}};
}

function nativeBrowser(long,source,entry) {
  const file=path.join(source,'experiments/s1027-v15-drape/visual-browser.cjs');
  return long.load(file,[
    ["['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser']",`[${JSON.stringify(CHROME)}]`],
    ["  assert.equal(fs.statfsSync('/dev/shm').type,0x01021994,'RAM filesystem unavailable');",'  module.entry.beforeBrowser();'],
    ["fs.mkdtempSync('/dev/shm/v15-swatch-')",'module.entry.browserDirectory()'],
    ["fs.writeFileSync(file,page,{flag:'wx',mode:0o600});","fs.writeFileSync(file,page,{flag:'wx',mode:0o600});module.entry.safeFile(file);"],
    ["'--use-angle=swiftshader',\n    '--enable-unsafe-swiftshader',","'--use-angle=metal',\n    '--disable-software-rasterizer',"],
    ["'--no-first-run',","'--no-first-run','--use-mock-keychain',"],
    ['  const child=spawn(chrome,','  const coldStart=performance.now();const child=spawn(chrome,'],
    ["const version=await call('Browser.getVersion',{},null),{targetId}=await call('Target.createTarget',{url:'about:blank'},null);","const version=await call('Browser.getVersion',{},null);module.entry.coldChrome(child,performance.now()-coldStart);const {targetId}=await call('Target.createTarget',{url:'about:blank'},null);"],
    ["stage='offline first frame';await call('Page.navigate',{url});await ready();","stage='offline first frame';const navStart=performance.now();await call('Page.navigate',{url});await ready();console.log('NATIVE_NAVIGATION',JSON.stringify({ms:performance.now()-navStart}));"],
    ["    for(const signal of ['SIGTERM','SIGKILL']){try{process.kill(-child.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}await Promise.race([exited,wait(2000)]);}","    await module.entry.cleanupChrome(child,exited,wait);"]
  ],{entry});
}

// Only task-owned detached Chrome process-group identities are recorded or
// signalled. PID, creation time and command must match before each signal.
function group(pid) {
  if(!Number.isInteger(pid))return [];
  return execFileSync('/bin/ps',['-axo','pid=,pgid=,lstart=,comm='],{encoding:'utf8'}).split('\n').flatMap(line=>{
    const prefix=line.match(/^\s*(\d+)\s+(\d+)\s+/);
    if(!prefix||Number(prefix[2])!==pid)return [];
    const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.+)$/);
    assert.ok(m,'cannot authenticate private Chrome process identity');return [{pid:Number(m[1]),started:m[3],command:m[4]}];
  });
}
function ownChrome(m){return m.command===CHROME||m.command.startsWith('/Applications/Google Chrome.app/');}
function chromeHost(beforeBrowser) {
  let leader;
  return {beforeBrowser,safeFile,browserDirectory(){const parent=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(parent,'nvwa-v15-browser-'));privateDir(dir);return dir;},
    coldChrome(child,ms){leader=group(child.pid).find(m=>m.pid===child.pid);assert.ok(leader&&ownChrome(leader),'Chrome process identity missing');log('NATIVE_COLD_CHROME',{ms});},
    async cleanupChrome(child,exited,wait){
      for(const signal of ['SIGTERM','SIGKILL']){
        const members=group(child.pid);if(!members.length)break;
        const current=members.find(m=>m.pid===child.pid);if(leader&&current)assert.deepEqual(current,leader,'Chrome PID reused');
        for(const m of members)assert.ok(ownChrome(m),'unexpected process in private Chrome group');
        for(const m of members)if(group(child.pid).some(n=>n.pid===m.pid&&n.started===m.started&&n.command===m.command)){
          try{process.kill(m.pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}
        }
        await Promise.race([exited,wait(2000)]);await wait(200);
      }
      assert.equal(group(child.pid).length,0,'private Chrome group remained');log('NATIVE_CHROME_CLEANUP',{clean:true});
    }};
}

async function run(mode,args) {
  const host=liveHost(mode);hostMode(mode,host);process.umask(0o077);
  assert.equal(args.length,mode==='--mac-private'?6:5,'source, long, proof, cloth, audit, private output directory');
  const entryRoot=checkout(own,host.entrySha),roots=Object.fromEntries(Object.entries(PINS).map(([k,pin],i)=>[k,checkout(args[i],pin)]));
  assert.equal(new Set([entryRoot,...Object.values(roots)]).size,6,'aliased checkouts');
  const checkouts=allCheckouts([entryRoot,...Object.values(roots)]),out=mode==='--mac-private'?outputGuard(args[5],checkouts):null;
  log('HOST_ENTRY',{mode,entry:host.entrySha,source:PINS.source,platform:process.platform,arch:process.arch,node:process.version,v8:process.versions.v8,hashes:HASHES});
  const originalPrint=console.log,check=observer(roots.source,originalPrint),long=require(path.join(roots.long,'experiments/101-s1008-long-swatch/long.cjs'));
  const load=long.load,entry={sourceSha:PINS.source,assertNative:()=>hostMode(mode,liveHost(mode))};
  const mac=mode!=='--linux-hosted',browser=mac?nativeBrowser(long,roots.source,chromeHost(()=>check.beforeBrowser())):require(path.join(roots.source,'experiments/s1027-v15-drape/visual-browser.cjs'));
  let pageForOwner;
  entry.browser={chromePath:browser.chromePath,browserCheck:async(page,meta)=>{check.beforeBrowser();await browser.browserCheck(page,meta);check.passed();if(out)pageForOwner=page;}};
  const file=path.join(roots.source,'experiments/s1027-v15-drape/visual.cjs');
  // The frozen proof's source guard uses the exact checkout, independently of
  // the wrapper job's identity. No environment variables are spoofed.
  long.load=(filename,edits,extra={})=>{
    if(filename===path.join(roots.source,'experiments/s1027-v15-drape/swatch.cjs')) {
      const guards=[["assert.equal(git(root,'rev-parse','HEAD'),process.env.GITHUB_SHA);","assert.equal(git(root,'rev-parse','HEAD'),module.entry.sourceSha);"],
        ['head:process.env.GITHUB_SHA,prior:PRIOR','head:module.entry.sourceSha,prior:PRIOR']];
      if(mac)guards.push(["assert.equal(process.env.GITHUB_ACTIONS,'true');\nassert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');",'module.entry.assertNative();']);
      return load(filename,[...edits,...guards],{...extra,entry});
    }
    return load(filename,edits,extra);
  };
  const edits=[["const {browserCheck,chromePath} = require('./visual-browser.cjs');",'const {browserCheck,chromePath}=module.entry.browser;'],
    ['head:process.env.GITHUB_SHA,physics:ACCEPTED','head:module.entry.sourceSha,physics:ACCEPTED'],
    ['main().catch(error=>{console.error(String(error.stack||error).slice(0,1500));process.exitCode=1;});','module.exports=main();']];
  if(mac)edits.push(["assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');",'module.entry.assertNative();']);
  const argv=process.argv,start=performance.now();
  try {
    console.log=(...values)=>check.observe(...values);process.argv=[argv[0],file,roots.long,roots.proof,roots.cloth,roots.audit];
    await load(file,edits,{entry});
    assert.ok(check.passed());for(const [k,d] of Object.entries(roots))checkout(d,PINS[k]);checkout(entryRoot,host.entrySha);
    if(out){const result=publish(out,checkouts,pageForOwner,true);log('PRIVATE_ENTRY',{file:result,pageHash:sha(pageForOwner)});}
    log('ENTRY_PASS',{mode,ms:performance.now()-start,receipts:46,displayPairs:102,hashes:HASHES,ownerFile:Boolean(out)});
  } finally {console.log=originalPrint;long.load=load;process.argv=argv;}
}

function guardTests() {
  hostMode('--linux-hosted',liveHost('--linux-hosted'));process.umask(0o077);
  checkout(own,process.env.GITHUB_SHA);
  const d=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'nvwa-v15-guards-'));privateDir(d);
  let checks=0;
  const refuses=fn=>{assert.throws(fn);checks++;};
  try {
    const base={platform:'darwin',arch:'arm64',actions:undefined,runner:undefined,entrySha:'a'.repeat(40),slot:'granted'};
    refuses(()=>hostMode('--unknown',base));refuses(()=>hostMode('--mac-private',{...base,platform:'linux'}));
    refuses(()=>hostMode('--mac-private',{...base,slot:undefined}));refuses(()=>hostMode('--mac-private',{...base,actions:'true'}));
    refuses(()=>hostMode('--mac-hosted',{...base,actions:'true',runner:'github-hosted',runnerOS:'macOS',runnerArch:'X64'}));
    refuses(()=>checkout(own,'0'.repeat(40)));
    const output=path.join(d,'output');fs.mkdirSync(output,{mode:0o700});const identity=outputGuard(output,[]);
    refuses(()=>outputGuard(output,[d]));refuses(()=>outputGuard(output,[output]));
    fs.chmodSync(output,0o755);refuses(()=>outputGuard(output,[]));fs.chmodSync(output,0o700);
    const alias=path.join(d,'alias');fs.symlinkSync(output,alias);refuses(()=>outputGuard(alias,[]));
    refuses(()=>exact(HASHES.captureF64Hash,'0'.repeat(64),'guard wrong hash (expected refusal)'));
    refuses(()=>publish(identity,[],'guard only',false));
    const name=path.join(output,OUTPUT);fs.symlinkSync(path.join(d,'missing'),name);refuses(()=>outputGuard(output,[]));fs.unlinkSync(name);
    const result=publish(identity,[],'guard only',true);safeFile(result);
    refuses(()=>publish(identity,[],'overwrite',true));assert.equal(fs.readFileSync(result,'utf8'),'guard only');
    log('GUARD_TESTS',{refusals:checks,exclusive0600:true,wrongHashRejected:true});
  } finally {fs.rmSync(d,{recursive:true,force:true});}
}

if(require.main===module) {
  const [mode,...args]=process.argv.slice(2);
  (mode==='--guard-tests'?Promise.resolve().then(guardTests):run(mode,args)).catch(error=>{console.error('ENTRY_STOP',String(error.message).slice(0,1000));process.exitCode=1;});
}
