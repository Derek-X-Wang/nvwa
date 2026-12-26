'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {createRequire}=require('node:module');
const {execFileSync}=require('node:child_process');
const {sampleAt}=require('./player-core.js');
const COMPARE='afa7b7112895dea07542b3bbdde8e406e1b3510e';
const GRADE='6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const PHYSICS='5bd590edc5f60d742788e247836d4148d56fbbd3';
const receipts={preflight:{sha:'b2b97a0e6d7e164c42ea1b000e6bc204a96f2087',url:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51977282616'},
  physical:{sha:'5b4e80ef4dcb85e2116b19c34dfb05f329ad77a1',url:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51977719699'},
  interpolation:{sha:PHYSICS,url:'https://github.com/Derek-X-Wang/nvwa/actions/runs/51978575614'}};
const root=path.resolve(__dirname,'../..');
const sha=text=>createHash('sha256').update(text).digest('hex');
const git=(directory,...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8'}).trim();
const read=(directory,name)=>fs.readFileSync(path.join(directory,name),'utf8');
function exact(directory,commit){assert.equal(git(directory,'rev-parse','HEAD'),commit);assert.equal(git(directory,'status','--porcelain'),'');}
function once(source,needle,replacement){assert.equal(source.split(needle).length,2);return source.replace(needle,replacement);}
function sourceFingerprint(directories){
  const hash=createHash('sha256');
  for(const [directory,commit,files] of directories)for(const name of files){
    const bytes=fs.readFileSync(path.join(directory,name));
    assert.deepEqual(bytes,execFileSync('git',['-C',directory,'show',`${commit}:${name}`]));
    hash.update(`${commit}:${name}\0`).update(createHash('sha256').update(bytes).digest());
  }
  return hash.digest('hex');
}
const playerFiles=['bundle.js','player-core.js','quick.html','quick.js','browser-check.js','PROTOCOL.md'].map(f=>`experiments/s992-grow-player/${f}`);
const physicsFiles=['runtime.js','trial.js','preflight.js','joint-policy.js'].map(f=>`experiments/s992-grow/${f}`);
const legacyFiles=['s939-cloth-touch/cloth.js','s955-doll/doll.js','s955-doll/audit.js','s974-sleeve/trial.js','s974-sleeve/renderer.js','s974-fuller/static.js','s974-fuller-motion/motion.js','s985-fuller-size/trial.js','s987-rib-neck/trial.js','s987-rib-neck/metrics.js','s987-rib-neck/rib.js','s987-auto-grade/grade.js','s987-auto-grade/trial.js'].map(f=>`experiments/${f}`);
function bodyScripts(physicsRoot,gradeRoot,pinned){
  const body=read(gradeRoot,'experiments/s955-doll/doll.js');
  const marker='  // Closest point to the origin on an entire segment or triangle';
  assert.equal(body.split(marker).length,2);
  let analytic=body.split(marker)[0]+'  return {fromLocal,bodyAt,pose,add,sub,scale,dot,cross,unit,mix,DT};\n});\n';
  analytic=once(analytic,'const {yaw,arm} = pose(tick,returnArm);','const {yaw,arm,leftArm=rad(32)} = tick;');
  analytic=once(analytic,'const angle=sign===1?arm:rad(32);','const angle=sign===1?arm:leftArm;');
  const pre=read(physicsRoot,'experiments/s992-grow/preflight.js');
  const policy=read(physicsRoot,'experiments/s992-grow/joint-policy.js');
  const preSlice=pre.slice(pre.indexOf('const GROW_TICKS'),pre.indexOf('// Intersection of an ellipsoid'));
  const policySlice=policy.slice(policy.indexOf('const PREFLIGHT'),policy.indexOf('// The original paper'));
  assert.ok(preSlice.includes('function growthInput')&&policySlice.includes('function inputAt'));
  const driver=`(function(){'use strict';${preSlice}\n${policySlice}\nconst pinned={grade:{REFERENCE_BODY:${JSON.stringify(pinned.grade.REFERENCE_BODY)}}};const base=globalThis.DollCloth;const state={track:'size',input:(track,tick)=>inputAt(pinned,tick,track==='action'),bodyAt(track,tick){const input=this.input(track,tick);return base.bodyAt(input.pose,true,input.bodySpec);}};globalThis.S992Body=state;globalThis.DollCloth={...base,bodyAt:tick=>state.bodyAt(state.track,tick)};})();`;
  return ['globalThis.ClothTouch=Object.freeze({DT:1/120});',analytic,driver];
}
function bake(physicsRoot,gradeRoot,sourceSha,fingerprint){
  const runtime=require(path.join(physicsRoot,'experiments/s992-grow/runtime.js'));
  const policy=require(path.join(physicsRoot,'experiments/s992-grow/joint-policy.js'));
  const pinned=runtime.loadPinned(gradeRoot),frames={growth:[],shrink:[],'gesture-shrink':[]},phases={growth:[],shrink:[],'gesture-shrink':[]},providers={};
  let topology;
  function capture(name,doll,phase,provider){
    if(!topology)topology={faces:doll.faces,seams:doll.seams,neck:doll.neck,hem:doll.hem,cuffs:doll.cuffs,rest:Array.from(doll.rest)};
    const list=frames[name],frame={tick:doll.tick,positions:Array.from(doll.positions)};
    if(list.at(-1)?.tick===frame.tick){assert.deepEqual(list.at(-1),frame);return;}
    if(list.length)assert.equal(frame.tick,list.at(-1).tick+6);
    providers[name]=provider;list.push(frame);
  }
  // Same exact committed solver/policy. The only two observational seams
  // route the computed samples to a write-only coordinate collector.
  const filename=path.join(physicsRoot,'experiments/s992-grow/trial.js');
  let source=read(physicsRoot,'experiments/s992-grow/trial.js');
  source=once(source,'frames.push(value);','frames.push(value);context.capture(doll,phase,provider);');
  source=once(source,'measureBody:pinned.grade.measureBody,gradeAt,interpolate});','measureBody:pinned.grade.measureBody,gradeAt,interpolate,capture:(d,p,v)=>capture(name,d,p,v)});');
  const mod={exports:{}};
  vm.runInThisContext(`(function(exports,require,module,capture){${source}\n})`,{filename})(mod.exports,createRequire(filename),mod,capture);
  const report=mod.exports.runExperiment(pinned,policy,record=>{
    if(phases[record.case]&&record.phase)phases[record.case].push({name:record.phase,start:record.startTick,end:record.expectedEndTick,geometryPass:record.geometryPass,fitPass:record.fitPass});
    if(record.phase)console.log('BAKE_PHASE '+JSON.stringify({case:record.case,phase:record.phase,end:record.lastSolvedTick??record.end,geometry:record.geometryPass??record.physicallySafe,fit:record.fitPass??record.pass}));
  },()=>{},false);
  assert.equal(report.complete,true);
  const [control,growth,shrink,action]=report.cases;
  assert.deepEqual([control.endTick,growth.endTick,shrink.endTick,action.endTick],[1500,840,1380,2940]);
  assert.deepEqual([control.fitPass,growth.fitPass,shrink.fitPass,action.fitPass],[false,true,true,false]);
  assert.ok(report.cases.every(c=>c.geometryPass));
  assert.equal(control.historical.oldTravelAdvisory.rightPeak,.1614571);
  assert.equal(control.historical.firstFailure.tick,804);
  assert.equal(shrink.exactTargetReturn,true);assert.equal(action.exactTargetReturn,true);
  assert.equal(shrink.phases.at(-1).recovery.vertexRms,.0372228);
  assert.equal(action.phases.at(-1).recovery.vertexRms,.0489686);
  assert.equal(action.phases.find(p=>p.phase==='raise').first.shoulder.tick,1338);
  assert.deepEqual(frames.growth.at(-1),frames.shrink[0]);assert.deepEqual(frames.growth.at(-1),frames['gesture-shrink'][0]);
  const tracks={size:{frames:[...frames.growth,...frames.shrink.slice(1)],phases:[...phases.growth,...phases.shrink]},
    action:{frames:frames['gesture-shrink'],phases:phases['gesture-shrink']}};
  const evidence={measuredRangePercent:[0,15.624794269166285],waist:[2.667005942174617,3.083720133785841],chest:[2.808076069584332,3.246832178378547],
    maxOpeningDegrees:2.604132378194381,fullThirty:'body-only congestion; no full physical run',historicalControl:{firstShoulderTick:804,rightTravel:.1614571},
    staticRecovery:shrink.phases.at(-1).recovery,actionFirstShoulder:action.phases.find(p=>p.phase==='raise').first.shoulder,
    actionRecovery:action.phases.at(-1).recovery,geometry:'No sampled crossings; no continuous proof.',receipts};
  const results={growth:{fitPass:growth.fitPass},shrink:{fitPass:shrink.fitPass,exactTargetReturn:shrink.exactTargetReturn},action:{fitPass:action.fitPass,exactTargetReturn:action.exactTargetReturn}};
  const data={version:1,sourceSha,sourceFingerprint:fingerprint,physicsSha:PHYSICS,dt:1/120,sampleTicks:6,topology,tracks,evidence,results};
  return {data,pinned,providers,bodyScripts:bodyScripts(physicsRoot,gradeRoot,pinned)};
}
function auditPlayer(original,decoded,pinned,providers,scripts){
  const ctx=vm.createContext({});for(const source of scripts)vm.runInContext(source,ctx);
  const doll=new pinned.rib.RibDoll(),view=pinned.view(providers.growth),element=view.metrics.elementData(doll);
  let coordinates=0,samples=0,bodyClearance=Infinity,selfClearance=Infinity;
  for(const name of ['size','action']){
    const a=original.tracks[name],b=decoded.tracks[name];assert.equal(a.frames.length,b.frames.length);
    for(let i=0;i<a.frames.length;i++){
      assert.deepEqual(a.frames[i],b.frames[i]);coordinates+=a.frames[i].positions.length;
      if(i===a.frames.length-1)continue;
      for(const fraction of [.25,.5,.75]){
        const tick=a.frames[i].tick+6*fraction,from=a.frames[i].positions,to=a.frames[i+1].positions;
        const sample=sampleAt(b,tick);assert.equal(sample.tick,tick);
        assert.deepEqual(sample.positions,from.map((v,k)=>v+(to[k]-v)*fraction));
        const parts=ctx.S992Body.bodyAt(name,tick),provider=name==='action'?providers['gesture-shrink']:(tick<=840?providers.growth:providers.shrink);
        assert.equal(JSON.stringify(parts),JSON.stringify(provider.at(tick).parts));
        const shadow=Object.assign(Object.create(doll),{tick,positions:Float64Array.from(sample.positions),parts});
        const world=Array.from({length:doll.mass.length},(_,id)=>sample.positions.slice(id*3,id*3+3));
        const solid=view.audit.solidAudit(shadow,world),self=view.audit.selfAudit(shadow,world),fold=view.metrics.adjacentFoldover(shadow,element);
        assert.ok(!Object.values(solid).some(s=>s.crossings)&&!self.transverse&&!self.coplanar&&!self.boundary&&!fold.count,JSON.stringify({name,tick,lower:sample.lower,upper:sample.upper,solid,self,fold}));
        bodyClearance=Math.min(bodyClearance,...Object.values(solid).map(s=>s.clearanceLowerBound));selfClearance=Math.min(selfClearance,self.clearanceCapped);samples++;
      }
    }
  }
  assert.equal(samples,1590);
  return {coordinates,interpolatedSamples:samples,coordinateError:0,bodyClearance,selfClearance,crossings:0};
}
function script(source,attrs=''){assert.ok(!source.toLowerCase().includes('</script'));return `<script${attrs}>${source}</script>`;}
function packagePage(data,scripts,renderer){
  const raw=JSON.stringify(data),identity={sourceSha:data.sourceSha,sourceFingerprint:data.sourceFingerprint,physicsSha:PHYSICS,compareSha:COMPARE,gradeSha:GRADE,payloadSha256:sha(raw),receipts};
  const inline=[script(JSON.stringify(identity),' type="application/json" id="replay-identity"'),script(raw,' type="application/json" id="replay-data"'),...scripts.map(s=>script(s)),script(renderer),script(read(__dirname,'player-core.js')),script(read(__dirname,'quick.js'))].join('\n');
  const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'";
  let page=once(read(__dirname,'quick.html'),'<!-- INLINE_REPLAY -->',inline);
  page=once(page,'<meta charset="utf-8">',`<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`);
  return {page,identity,raw};
}
const [physicsArg,gradeArg,outputArg]=process.argv.slice(2);
assert.ok(physicsArg&&gradeArg&&outputArg,'usage: bundle.js PHYSICS_CHECKOUT GRADE_CHECKOUT --hosted|NEW_PRIVATE_HTML');
const physicsRoot=path.resolve(physicsArg),gradeRoot=path.resolve(gradeArg),hosted=outputArg==='--hosted',sourceSha=git(root,'rev-parse','HEAD');
exact(root,sourceSha);exact(physicsRoot,PHYSICS);exact(gradeRoot,GRADE);
assert.equal(git(gradeRoot,'diff','--exit-code',COMPARE,GRADE,'--',...legacyFiles.filter(f=>!f.includes('auto-grade'))),'');
if(hosted){assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s992-grow-build');assert.equal(process.env.GITHUB_REPOSITORY,'Derek-X-Wang/nvwa');assert.equal(sourceSha,process.env.GITHUB_SHA);}
else {assert.equal(process.env.S992_SHARED_SLOT,'granted','Private Mac bake requires the assigned shared slot');const out=path.resolve(outputArg);assert.ok(!out.startsWith(root+path.sep)&&!fs.existsSync(out)&&fs.statSync(path.dirname(out)).isDirectory());}
const fingerprint=sourceFingerprint([[root,sourceSha,playerFiles],[physicsRoot,PHYSICS,physicsFiles],[gradeRoot,GRADE,legacyFiles]]);
console.log('SOURCE '+JSON.stringify({sourceSha,physicsSha:PHYSICS,compareSha:COMPARE,gradeSha:GRADE,fingerprint,receipts}));
const {data,pinned,providers,bodyScripts:scripts}=bake(physicsRoot,gradeRoot,sourceSha,fingerprint);
const bundle=packagePage(data,scripts,pinned.rendererSource());
if(hosted){
  const audit=auditPlayer(data,JSON.parse(bundle.raw),pinned,providers,scripts);
  console.log('PLAYER_DATA '+JSON.stringify({...audit,identity:bundle.identity,bytes:Buffer.byteLength(bundle.page),tracks:Object.fromEntries(Object.entries(data.tracks).map(([k,v])=>[k,v.frames.length]))}));
  const tmp=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP??os.tmpdir(),'s992-player-'));
  try{const receipt=require('./browser-check.js').checkBrowser(bundle.page,tmp);console.log('PLAYER_BROWSER '+JSON.stringify(receipt));if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'# S992 offline PARTIAL player\n\n```json\n'+JSON.stringify({identity:bundle.identity,audit,browser:receipt},null,2)+'\n```\n');}
  finally{fs.rmSync(tmp,{recursive:true,force:true});}
}else{
  const output=path.resolve(outputArg);fs.writeFileSync(output,bundle.page,{flag:'wx',mode:0o600});console.log('PRIVATE_PACKAGE '+JSON.stringify({identity:bundle.identity,bytes:Buffer.byteLength(bundle.page),htmlSha256:sha(bundle.page)}));
}
