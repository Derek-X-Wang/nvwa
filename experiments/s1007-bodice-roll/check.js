'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {LIMIT,COMPARISONS,mask,witnesses,compare,decide,controls}=require('./roll.js');
const recorded=require('./reference.json');

const [observerRoot,frictionRoot,...roots]=process.argv.slice(2).map(p=>path.resolve(p));
const root=path.resolve(__dirname,'../..');
const git=(directory,...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8'}).trim();
function exact(directory,sha) {
  assert.equal(git(directory,'rev-parse','HEAD'),sha);
  assert.equal(git(directory,'status','--porcelain'),'');
}
assert.equal(process.platform,'linux');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-bodice-roll');
assert.equal(roots.length,3);
exact(root,process.env.GITHUB_SHA);
exact(observerRoot,recorded.observer.sha);
exact(frictionRoot,recorded.friction.sha);

const emit=(kind,value)=>console.log(kind+' '+JSON.stringify(value,(k,v)=>
  typeof v==='number'&&!Number.isInteger(v)?Number(v.toPrecision(8)):v));
const sha=text=>createHash('sha256').update(text).digest('hex');
const receipt=line=>[line.slice(0,line.indexOf(' ')),line.length,sha(line)];
function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2,needle);
  return source.replace(needle,()=>replacement);
}
emit('DIAGNOSTIC',{head:process.env.GITHUB_SHA,friction:recorded.friction,observer:recorded.observer,
  node:process.version,arch:process.arch});

// The original capture module. The only edit exposes its own state hashes and
// the point copies it already keeps at ticks 300, 1200, 1620, 2040 and 2940.
const observerFile=path.join(observerRoot,'experiments/s1007-shoulder-residual/residual.js');
const observerModule={exports:{}};
vm.runInThisContext('(function(exports,require,module){'+once(fs.readFileSync(observerFile,'utf8'),
  '  return {bind,step,','  return {chains,conditions,bind,step,')+'\n})',{filename:observerFile})(
  observerModule.exports,createRequire(observerFile),observerModule);
const observerLines=[];
const trace=observerModule.exports.residualTrace((kind,value)=>
  observerLines.push(receipt(kind+' '+JSON.stringify(value))));

// The original .30 path. Same admission, output and hook edits as the pinned
// diagnostic; the zero-friction half is not replayed. Decisions stay intact.
const filename=path.join(frictionRoot,'experiments/s1007-shoulder-friction/check.js');
let source=fs.readFileSync(filename,'utf8');
source=once(source,"assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-shoulder');",'');
source=once(source,'exact(root,process.env.GITHUB_SHA);',`exact(root,'${recorded.friction.sha}');`);
source=once(source,'head:process.env.GITHUB_SHA',`head:'${recorded.friction.sha}'`);
source=once(source,'process.argv.slice(2)','roots');
source=once(source,'const frozenAdvance=integration(pinned);',
  'const frozenAdvance=integration(pinned);\nprepare(reference);\ntrace.bind({pinned,runtime,policy,model});');
source=once(source,'{view,provider,advance,',
  '{view,provider,advance:(l,i,n)=>trace.step(mu,name,l,i,n,advance),');
const cut='const off=runCondition(0);';
assert.equal(source.split(cut).length,2);
source=source.slice(0,source.indexOf(cut))+'return runCondition(MU);\n';

let ids,collar,hem;
function prepare(doll) {
  ids=mask(doll);collar=witnesses(doll);hem=doll.hem.slice();
  emit('PREREGISTERED',{mask:{rule:'bodice vertices on no open boundary and no armhole seam',count:ids.length,ids,
    sha256:sha(JSON.stringify(ids))},collar,hem,comparisons:COMPARISONS,limit:LIMIT,
    fit:'unweighted frontal X/Y rotation and translation, mask vertices only'});
  emit('ARITHMETIC_CONTROLS',controls(doll,ids,collar));
}
const lines=[];
const log=line=>{
  const got=receipt(line),want=recorded.lines[lines.length];
  lines.push(got);
  assert.deepEqual(got,want,'an original output line changed; stopped');
  if(got[0]==='PHASE'){const p=JSON.parse(line.slice(6));console.log(`REPRODUCED ${p.case}/${p.phase}`);}
};
const on=vm.runInThisContext('(function(require,__dirname,console,roots,trace,prepare){'+source+'\n})',{filename})(
  createRequire(filename),path.dirname(filename),{log},roots,trace,prepare);

// Fidelity first. Any difference throws, so no reading is printed.
assert.deepEqual(lines,recorded.lines);
trace.finishRaw(.3);
trace.finishOffsets(.3);
trace.finishBalance(.3);
assert.deepEqual(observerLines,recorded.observerLines,'an original observer line changed; stopped');
assert.equal(trace.chains.observed.size,4);
let states=0;
for(const [key,want] of Object.entries(recorded.chains)) {
  const got=trace.chains.observed.get(key);
  assert.deepEqual({ticks:got.ticks,chain:got.hash.digest('hex'),marks:got.marks},want,'complete state changed: '+key);
  states+=got.ticks;
}
assert.equal(states,3480);
const {complete,geometryPass,fitPass}=on.result;
const disposition=complete&&geometryPass&&fitPass?'PASS':'FIT FAIL / HOLD';
assert.deepEqual([complete,geometryPass,fitPass,disposition],[true,true,false,recorded.friction.disposition]);
emit('FIDELITY',{outputLines:lines.length,observerLines:observerLines.length,completeStates:states,
  chains:Object.keys(recorded.chains).length,allEqual:true,originalDecision:{complete,geometryPass,fitPass,disposition}});

const full=trace.conditions.get(.3).full;
const comparisons=COMPARISONS.map(([name,from,to])=>{
  const result={name,from,to,...compare(full.get(from),full.get(to),ids,collar,hem)};
  emit('COMPARISON',result);
  return result;
});
emit('RESULT',{question:'is one shared frontal rigid motion of the bodice enough to give the collar and hem X shifts',
  ...decide(comparisons),limit:LIMIT,
  errors:comparisons.map(c=>({name:c.name,collar:c.heldOut.collar.rigidError,hem:c.heldOut.hem.rigidError})),
  garmentDisposition:disposition+' (unchanged)',scope:'kinematics only; no mechanism, force or fit credit'});
