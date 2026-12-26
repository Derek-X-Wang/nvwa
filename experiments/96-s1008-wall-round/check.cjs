'use strict';

const assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {run}=require('./trajectory.cjs');

if(!isMainThread){
  parentPort.postMessage(run(workerData.config,workerData.mode));
  return;
}

const os=require('node:os');
const {LIMIT}=require('../90-s985-wall-lift/check.cjs');
const {controls:solverControls}=require('../91-s986-wall-signal/check.cjs');
const {bodyGeometry}=require('../91-s986-wall-signal/metrics.cjs');
const {CONTROL}=require('../94-s992-graded-growth/candidate.cjs');
const {balanceSurfaces}=require('../94-s992-graded-growth/balance-metrics.cjs');
const {BALANCE}=require('./scene.cjs');
const {subdivide}=require('./subdivide.cjs');
const shape=require('./shape.cjs');

const log=(label,data)=>console.log(label,JSON.stringify(data));
const config=(name,cells,substeps,field,shear=15)=>({name,cells,substeps,field,shear});
// Recorded held values of the pinned runs 51978712257 and 51965684695.
const RECORDED={
  graded:{front:.44402775664191363,up:.7839159948218551,projectedFraction:.030706289927360082,sagReduction:.5718867071420497},
  old:{front:CONTROL.front,up:CONTROL.up,projectedFraction:CONTROL.projectedFraction,sagReduction:CONTROL.sagReduction},
};
const TARGET={absoluteRatio:[.80,1.25],shapeImprovement:.10};

async function trajectories(configs) {
  const tasks=configs.flatMap(c=>['pair','off'].map(mode=>({config:c,mode})));
  // Longest first; the order does not change any result.
  tasks.sort((a,b)=>b.config.cells**3*b.config.substeps-a.config.cells**3*a.config.substeps);
  const results={};let next=0;
  const lane=async()=>{
    while(next<tasks.length){
      const task=tasks[next++];
      const value=await new Promise((resolve,reject)=>{
        const worker=new Worker(__filename,{workerData:task,resourceLimits:{maxOldGenerationSizeMb:3200}});
        worker.once('message',resolve);worker.once('error',reject);
        worker.once('exit',code=>{if(code)reject(Error('Worker exit '+code));});
      });
      (results[task.config.name]??={config:task.config})[task.mode]=value;
    }
  };
  await Promise.all(Array.from({length:Math.min(4,os.availableParallelism(),tasks.length)},lane));
  return results;
}

function analyze(result) {
  const {config:c,pair,off}=result,out={config:c,shape:null};
  const delta=pair.report.held&&off.report.held?pair.report.hold.minLift-off.report.hold.minLift:null;
  const matched=delta!==null&&delta>=LIMIT.lift&&off.report.coverage.minGap<0&&off.report.coverage.cross>0;
  out.physical=pair.report.pass&&off.report.pass&&matched;
  out.firstUnmet=pair.report.pass?(off.report.pass?(matched?null:'matchedContact'):'off:'+off.report.firstUnmet):'pair:'+pair.report.firstUnmet;
  if(pair.snapshot&&off.snapshot){
    const [lower,upper]=pair.snapshot.bodies,free=off.snapshot.bodies[1],surfaces=balanceSurfaces(pair.snapshot,off.snapshot);
    const regions=shape.registered(upper),measured={};
    for(const [name,faces] of Object.entries(regions))measured[name]={contact:shape.region(upper,upper.x,faces),off:shape.region(upper,free.x,faces)};
    const bands=shape.nearBands(lower,upper),upperGeometry=bodyGeometry(upper);
    out.shape={lower,upper,free,surfaces,regions,measured,bands,
      outlines:Object.fromEntries(['lower','upper'].map(k=>[k,Object.fromEntries(Object.keys(shape.VIEWS).map(v=>[v,shape.outline(k==='lower'?lower:upper,(k==='lower'?lower:upper).x,v)]))])),
      restOutlines:Object.fromEntries(['side','diagonalFront'].map(v=>[v,shape.outline(lower,lower.rest,v)]))};
    const l=surfaces.lower;
    log('SHAPE',{name:c.name,physical:out.physical,firstUnmet:out.firstUnmet,
      lower:{front:l.front,up:l.up,absoluteRatio:l.absoluteRatio,frontOverDepth:l.normalizedFront,upOverHeight:l.normalizedUp,normalizedRatio:l.normalizedRatio,
        heightGain:l.heightGain,volumeRatio:bodyGeometry(lower).volumeRatio},
      upper:{massLiftFraction:upperGeometry.massLiftFraction,heightRetained:upperGeometry.heightRetained,depthGainFraction:upperGeometry.depthGainFraction,volumeRatio:upperGeometry.volumeRatio},
      pinnedGates:surfaces.gates,projectedFraction:surfaces.projectedFraction,sagReduction:surfaces.sagReduction,
      nearPatch:surfaces.contact&&{contact:surfaces.contact,off:surfaces.uncontacted},
      bands:bands.map(({fractions,...b})=>b),regions:measured,
      bottom:['side','diagonalFront'].map(v=>({contact:shape.bottomOutline(upper,upper.x,v),off:shape.bottomOutline(upper,free.x,v)}))});
    for(const k of ['lower','upper'])for(const v of Object.keys(shape.VIEWS))log('OUTLINE',{name:c.name,body:k,...shape.brief(out.shape.outlines[k][v])});
    for(const v of ['side','diagonalFront'])log('OUTLINE_REST',{name:c.name,body:'lower',...shape.brief(out.shape.restOutlines[v])});
    log('FRONT_LINE',{name:c.name,nodes:shape.meridian(lower,c.cells)});
  } else log('SHAPE',{name:c.name,physical:out.physical,firstUnmet:out.firstUnmet,held:false});
  return out;
}

function matchRecorded(analysis,expected) {
  const s=analysis.shape.surfaces,actual={front:s.lower.front,up:s.lower.up,projectedFraction:s.projectedFraction,sagReduction:s.sagReduction};
  for(const [k,v] of Object.entries(expected))assert.ok(Math.abs(actual[k]-v)<1e-10,`${analysis.config.name} replay ${k} ${actual[k]} != ${v}`);
  log('REPLAY_MATCH',{name:analysis.config.name,actual});
}
function outlines(label,coarse,fine) {
  if(!coarse.shape||!fine.shape)return;
  for(const body of ['lower','upper'])for(const view of Object.keys(shape.VIEWS))
    log('OUTLINE_COMPARE',{label,body,...shape.compareOutlines(coarse.shape.outlines[body][view],fine.shape.outlines[body][view])});
}
async function analyzed(configs) {
  const raw=await trajectories(configs),out={};
  for(const c of configs)out[c.name]=analyze(raw[c.name]);
  return out;
}

async function step1() {
  const a=await analyzed([config('old-c6',6,1,'none'),config('graded-c6',6,1,'graded'),config('graded-c6-half',6,2,'graded'),
    config('graded-c12',12,1,'graded'),config('graded-c12-half',12,2,'graded')]);
  matchRecorded(a['old-c6'],RECORDED.old);
  matchRecorded(a['graded-c6'],RECORDED.graded);
  outlines('mesh only, 1/60 s',a['graded-c6'],a['graded-c12']);
  outlines('mesh only, 1/120 s',a['graded-c6-half'],a['graded-c12-half']);
  outlines('step only, coarse mesh',a['graded-c6'],a['graded-c6-half']);
  outlines('growth only, coarse mesh',a['old-c6'],a['graded-c6']);
  const chosen=['graded-c12','graded-c12-half'].find(n=>a[n].physical)||null;
  log('STEP1',{chosen,physical:Object.fromEntries(Object.entries(a).map(([k,v])=>[k,v.firstUnmet||'pass']))});
  return !!chosen;
}

// Added after run 51986343149, where neither fine physical run completed.
// It changes no decision: it only tells facet corners from a solved kink.
async function step1Evidence() {
  const stopAt={pair:120,off:240};
  const raw=await trajectories([{...config('c6-half',6,2,'graded'),stopAt},{...config('c12-half',12,2,'graded'),stopAt},config('graded-c6',6,1,'graded')]);
  let ok=true;
  for(const mode of ['pair','off']){
    const c=raw['c6-half'][mode],f=raw['c12-half'][mode];
    if(!c.snapshot||!f.snapshot){ok=false;continue;}
    const label=`solved mesh, target ${c.report.target}, contact ${mode==='pair'?'on':'off'}`,[a,b]=[c,f].map(r=>r.snapshot.bodies[0]);
    for(const v of ['side','diagonalFront']){
      const [p,q]=[a,b].map(body=>shape.outline(body,body.x,v));
      log('OUTLINE',{name:label,body:'lower',mesh:6,...shape.brief(p)});log('OUTLINE',{name:label,body:'lower',mesh:12,...shape.brief(q)});
      log('OUTLINE_COMPARE',{label,body:'lower',...shape.compareOutlines(p,q)});
    }
    log('FRONT_LINE',{name:label,mesh:6,nodes:shape.meridian(a,6)});log('FRONT_LINE',{name:label,mesh:12,nodes:shape.meridian(b,12)});
  }
  const held=analyze(raw['graded-c6']);
  matchRecorded(held,RECORDED.graded);
  for(const kind of ['linear','cubic']){
    const {bodies,audit}=subdivide(raw['graded-c6'].pair.snapshot,kind);
    log('SUBDIVISION_AUDIT',{kind,...audit});
    bodies.forEach((body,j)=>{
      const k=j?'upper':'lower';
      for(const v of ['side','diagonalFront']){
        const o=shape.outline(body,body.x,v);
        log('OUTLINE',{name:'subdivided '+kind,body:k,...shape.brief(o)});
        log('OUTLINE_COMPARE',{label:'subdivided '+kind+', held 3x',body:k,...shape.compareOutlines(held.shape.outlines[k][v],o)});
      }
    });
    log('FRONT_LINE',{name:'subdivided '+kind,mesh:12,nodes:shape.meridian(bodies[0],12)});
  }
  return ok;
}

async function step2(cells,substeps) {
  const a=await analyzed([config('graded',cells,substeps,'graded'),config('balanced',cells,substeps,'balanced')]);
  const b=a.balanced,l=b.shape?.surfaces.lower,[lo,hi]=TARGET.absoluteRatio;
  outlines(`growth only, ${cells}-cell mesh`,a.graded,b);
  const inBand=!!l&&l.front>0&&l.up>0&&l.absoluteRatio>=lo&&l.absoluteRatio<=hi;
  const closer=!!l&&!!a.graded.shape&&Math.abs(Math.log(l.absoluteRatio))<Math.abs(Math.log(a.graded.shape.surfaces.lower.absoluteRatio));
  log('STEP2',{balance:BALANCE,target:TARGET.absoluteRatio,physical:b.physical,firstUnmet:b.firstUnmet,inBand,closer,
    absoluteRatio:l?.absoluteRatio,normalizedRatio:l?.normalizedRatio,frozenField:b.physical&&closer?'balanced':'graded'});
  return b.physical&&inBand;
}

function compareShear(control,variant) {
  // Same material faces and weights for both: the control's own contact band.
  if(!control.shape||!variant.shape)return {name:variant.config.name,physical:variant.physical,firstUnmet:variant.firstUnmet,helps:false};
  const regions={...control.shape.regions,controlBand02:control.shape.bands.find(b=>b.band===.02).fractions,controlBand002:control.shape.bands[0].fractions};
  const rows={};
  for(const [name,faces] of Object.entries(regions)){
    const c=shape.region(control.shape.upper,control.shape.upper.x,faces),v=shape.region(variant.shape.upper,variant.shape.upper.x,faces),
      off=shape.region(control.shape.upper,control.shape.free.x,faces);
    const cut=k=>c&&v&&c[k]?1-Math.abs(v[k])/Math.abs(c[k]):null;
    const pick=r=>r&&{area:r.area,extent:r.extent,depthRange:r.depthRange,planeRms:r.planeRms,normalRms:r.normalRmsRadians,dihedralRms:r.dihedralRmsRadians,meanCurvature:r.meanCurvature,curvatures:r.curvatures};
    rows[name]={control:pick(c),variant:pick(v),contactOff:pick(off),
      reduction:{depth:cut('planeRms'),depthRange:cut('depthRange'),curvature:cut('meanCurvature'),normal:cut('normalRmsRadians')}};
  }
  const r=rows.underside.reduction;
  return {name:variant.config.name,shear:variant.config.shear,physical:variant.physical,firstUnmet:variant.firstUnmet,regions:rows,
    helps:variant.physical&&r.depth>=TARGET.shapeImprovement&&r.curvature>=TARGET.shapeImprovement};
}
async function step3(cells,substeps,field) {
  const a=await analyzed([config('shear15',cells,substeps,field,15),config('shear10',cells,substeps,field,10)]);
  const first=compareShear(a.shear15,a.shear10);
  log('SHEAR_COMPARE',first);
  outlines('upper shear 15 to 10',a.shear15,a.shear10);
  let second=null;
  // Predeclared: 7 runs only if 10 is physically safe but does not flatten enough.
  if(first.physical&&!first.helps){
    Object.assign(a,await analyzed([config('shear7',cells,substeps,field,7)]));
    second=compareShear(a.shear15,a.shear7);
    log('SHEAR_COMPARE',second);
    outlines('upper shear 15 to 7',a.shear15,a.shear7);
  }
  const winner=[first,second].find(r=>r?.helps)?.name||(a.shear15.physical?'shear15':null);
  log('STEP3',{field,values:Object.fromEntries(Object.entries(a).map(([k,v])=>[k,v.firstUnmet||'pass'])),helps:[first,second].filter(Boolean).map(r=>[r.name,r.helps]),winner});
  return winner!==null;
}

async function main() {
  const {cells,substeps,field}=require('./stage.json'),stage=process.argv[2];
  require('./pin.cjs');
  solverControls();
  shape.controls();
  log('STAGE',{stage,cells,substeps,field,node:process.version,cpus:os.availableParallelism()});
  let pass;
  if(stage==='step1')pass=await step1();
  else if(stage==='step1-evidence')pass=await step1Evidence();
  else {
    assert.ok([6,12].includes(cells)&&[1,2].includes(substeps));
    if(stage==='step2')pass=await step2(cells,substeps);
    else {assert.equal(stage,'step3');assert.ok(['graded','balanced'].includes(field));pass=await step3(cells,substeps,field);}
  }
  log('RESULT',{stage,pass});
  if(!pass)process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
