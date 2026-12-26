'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {residualTrace}=require('./residual.js');
const reference=require('./reference.json');

const [frictionRoot,...roots]=process.argv.slice(2).map(p=>path.resolve(p));
const root=path.resolve(__dirname,'../..');
const git=(directory,...args)=>execFileSync('git',['-C',directory,...args],{encoding:'utf8'}).trim();
assert.equal(process.platform,'linux');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
assert.equal(process.env.GITHUB_REPOSITORY,'Derek-X-Wang/nvwa');
assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-friction-review');
assert.equal(roots.length,3);
assert.equal(git(root,'rev-parse','HEAD'),process.env.GITHUB_SHA);
assert.equal(git(root,'status','--porcelain'),'');
assert.equal(git(frictionRoot,'rev-parse','HEAD'),reference.sha);
assert.equal(git(frictionRoot,'status','--porcelain'),'');
assert.equal(reference.lines.length,29);

const emit=(kind,value)=>console.log(kind+' '+JSON.stringify(value));
const failures=[];
function attempt(label,action) {
  try {return action();}
  catch(error) {failures.push(label);console.log('FAILED '+label+' '+(error.stack??error).toString().slice(0,1500));return null;}
}
emit('DIAGNOSTIC',{head:process.env.GITHUB_SHA,reference:reference.sha,referenceRun:reference.run,node:process.version,arch:process.arch});

function once(source,needle,replacement) {
  assert.equal(source.split(needle).length,2,needle);
  return source.replace(needle,()=>replacement);
}
const filename=path.join(frictionRoot,'experiments/s1007-shoulder-friction/check.js');
let source=fs.readFileSync(filename,'utf8');
// Admission identity and output plumbing only. The reference physics,
// schedule, audits, observers, assertions and record construction are intact.
source=once(source,"assert.equal(process.env.GITHUB_REF,'refs/heads/brain/nvwa-s1007-shoulder');",'');
source=once(source,'exact(root,process.env.GITHUB_SHA);',`exact(root,'${reference.sha}');`);
source=once(source,'head:process.env.GITHUB_SHA',`head:'${reference.sha}'`);
source=once(source,'process.argv.slice(2)','roots');
source=once(source,'if(process.env.GITHUB_STEP_SUMMARY)','if(false)');
source=once(source,'if(!pass)process.exitCode=1;','');
// Passive hooks.
source=once(source,'const frozenAdvance=integration(pinned);',
  'const frozenAdvance=integration(pinned);\ntrace.bind({pinned,runtime,policy,model});');
source=once(source,'{view,provider,advance,',
  '{view,provider,advance:(l,i,n)=>trace.step(mu,name,l,i,n,advance),');

const trace=residualTrace(emit),lines=[],mismatches=[],landmarks={},balance={};
function record(line) {
  const kind=line.slice(0,line.indexOf(' ')),i=lines.length,expected=reference.lines[i];
  const actual=[kind,line.length,createHash('sha256').update(line).digest('hex')];
  lines.push(actual);
  if(JSON.stringify(actual)!==JSON.stringify(expected))mismatches.push({i,actual,expected});
  const value=JSON.parse(line.slice(line.indexOf(' ')+1));
  if(kind==='PHASE') {
    console.log(`REPRODUCED ${value.condition}/${value.case}/${value.phase} exact=${mismatches.length===0}`);
    if(value.condition==='friction-on'&&value.case==='gesture-shrink') {
      if(value.phase==='raise')landmarks.holdEnd=value.endShoulder[1].margin;
      if(value.phase==='lower')landmarks.minimum=[value.everyTickWorst[1].tick,value.everyTickWorst[1].shoulders[1].margin];
      if(value.phase==='return-settle')landmarks.recovery=value.recovery;
    }
  }
  if(kind==='CONDITION') {
    attempt('raw '+value.mu,()=>trace.finishRaw(value.mu));
    attempt('offsets '+value.mu,()=>trace.finishOffsets(value.mu));
    balance[value.mu]=attempt('balance '+value.mu,()=>trace.finishBalance(value.mu));
  }
}
attempt('reference schedule',()=>vm.runInThisContext(
  '(function(require,__dirname,console,roots,trace){'+source+'\n})',{filename})(
  createRequire(filename),path.dirname(filename),{log:record},roots,trace));
attempt('verdict',()=>trace.verdict(balance[0],balance[.3]));
emit('REFERENCE_LINES',{count:lines.length,expected:reference.lines.length,mismatches});
attempt('landmarks',()=>{
  emit('LANDMARKS',landmarks);
  assert.equal(landmarks.holdEnd,.0003104);
  assert.deepEqual(landmarks.minimum,[1645,.0002718]);
  assert.deepEqual(landmarks.recovery.neck,[.0553462,.0548527]);
  assert.equal(landmarks.recovery.shapeRms,.0401843);
  assert.equal(landmarks.recovery.pass,false);
});
attempt('unobserved schedule',()=>{trace.unobserved(0);trace.unobserved(.3);});
const equal=attempt('state fingerprints',()=>trace.compareChains());
const reproduced=lines.length===29&&mismatches.length===0&&equal===true&&failures.length===0;
emit('DIAGNOSTIC_RESULT',{reproduced,failures,garmentDisposition:'FIT FAIL / HOLD (unchanged)'});
if(!reproduced)process.exitCode=1;
