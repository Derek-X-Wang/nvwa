'use strict';

// The pinned swatch with rows added below its hem, for the pinned arm runner.
// Same width, rest spacing, unit point mass, diagonal pattern, constraint
// order and solver step. As a worker it runs one pinned arm on that cloth.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Module=require('node:module');
const path=require('node:path');
const {isMainThread,parentPort,workerData}=require('node:worker_threads');

const VARIANTS=Object.freeze({
  long:Object.freeze({addedRows:12,bend:1}),
  soft:Object.freeze({addedRows:12,bend:2}), // twice the bend compliance = half the bend-spring stiffness
});
const CLOTH='experiments/s939-cloth-touch/cloth.js',BEND='8 + 6 * this.elasticity';
function seam(source,needle,replacement) {
  assert.equal(source.split(needle).length,2,'Expected exactly one: '+needle);
  return source.replace(needle,()=>replacement);
}
// Compiled under the frozen file's own name, so its relative files stay frozen.
function load(file,edits,extra={}) {
  const child=Object.assign(new Module(file,module),extra);
  child.filename=file;child.paths=Module._nodeModulePaths(path.dirname(file));
  child._compile(edits.reduce((source,[from,to])=>seam(source,from,to),fs.readFileSync(file,'utf8')),file);
  return child.exports;
}
// Only a changed bend setting touches the solver text, at this one value.
const baseApi=(root,bend)=>bend===1?require(path.join(root,CLOTH)):load(path.join(root,CLOTH),[[BEND,`(${BEND}) * ${bend}`]]);

// loadOut, if given, receives the first cloth's contact push per point, added
// up over the pinned hold window. It only reads what the step already does.
function lengthen(base,addedRows,{loadOut=null,window=null}={}) {
  const {GRID,SIDE,SPACING,index,edgeKey}=base,rows=GRID+addedRows,n=rows*GRID,size=3*n;
  let made=0;
  class LongCloth extends base.Cloth {
    constructor(options) {
      super(options);
      assert.equal(this.mode,'flat');assert.equal(this.tearEnabled,false);
      this.records=loadOut&&made===0;made++;
      this.rest=new Float64Array(size);this.baseMass=new Float64Array(n).fill(1);this.cells=[];
      for(let row=0;row<rows;row++)for(let col=0;col<GRID;col++){
        const v=index(row,col);
        this.rest.set([col*SPACING-SIDE/2,SIDE/2-row*SPACING,0],3*v);
        if(row===0)this.baseMass[v]=0;
      }
      this.positions=this.rest.slice();this.previous=this.rest.slice();
      this.velocities=new Float64Array(size);this.inverseMass=this.baseMass.slice();
      for(let row=0;row<rows-1;row++)for(let col=0;col<GRID-1;col++){
        const a=index(row,col),b=a+1,c=a+GRID,d=c+1;
        const faces=(row+col)%2===0?[[a,c,d],[a,d,b]]:[[a,c,b],[b,c,d]],keys=new Set();
        for(const f of faces)for(let k=0;k<3;k++)keys.add(edgeKey(f[k],f[(k+1)%3]));
        this.cells.push({row,col,faces,keys,alive:true,over:0});
      }
      this.rebuildTopology(); // pinned: faces and edges from the cells
      // The pinned bend rule, over all rows.
      this.bends=[];
      const add=(a,b)=>this.bends.push({a,b,rest:base.distance(this.rest,a,b),lambda:0});
      for(let row=0;row<rows;row++)for(let col=0;col<GRID;col++){
        const a=index(row,col);
        if(col+2<GRID)add(a,a+2);
        if(row+2<rows)add(a,a+2*GRID);
      }
    }
    get traceStep(){return this.trace;}
    set traceStep(inner){
      if(!this.records){this.trace=inner;return;}
      const before=new Float64Array(size);
      this.trace=(stage,iteration,p)=>{
        if(iteration>=4&&this.tick>window[0]&&this.tick<=window[1]){
          if(stage==='release')before.set(p.subarray(0,size));
          if(stage==='contact')for(let i=0;i<size;i++)loadOut[i]+=p[i]-before[i];
        }
        inner(stage,iteration,p);
      };
    }
  }
  // The pinned runner and gates ask for row GRID-1 only to name the hem.
  return {...base,Cloth:LongCloth,index:(row,col)=>index(row===GRID-1?rows-1:row,col)};
}
const variantApi=(root,name,options)=>lengthen(baseApi(root,VARIANTS[name].bend),VARIANTS[name].addedRows,options);

module.exports={VARIANTS,BEND,seam,load,baseApi,lengthen,variantApi};

if(!isMainThread&&workerData?.variant){
  const {kind,variant,proofRoot,clothRoot,auditRoot,frames,meta,loads}=workerData;
  const {SETUP,SCHEDULE,runArm}=require(path.join(proofRoot,'experiments/97-s1008-wall-cloth/swatch.cjs'));
  const at=t=>(SETUP.settle+t)*SETUP.substeps;
  const api=variantApi(clothRoot,variant,{loadOut:loads[kind],window:[at(SCHEDULE.holdEnd-SCHEDULE.window),at(SCHEDULE.holdEnd)]});
  parentPort.postMessage(runArm(kind,{api,audit:require(path.join(auditRoot,'experiments/s955-doll/audit.js')),frames,meta}));
}
