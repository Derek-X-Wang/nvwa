'use strict';

// Display-only surface: the exact rounded 12-cell rest shape carried by the
// held 6-cell displacement. Old nodes keep their solved positions. The added
// nodes are interpolated, not solved, so this changes the shown geometry.
// linear keeps every bend of the solved motion; cubic (Catmull-Rom on the
// body lattice) also rounds the motion between solved nodes.
const assert=require('node:assert/strict');
const {MIN_J}=require('../90-s985-wall-lift/physics.js');
const {measureAttached}=require('./attached-step.cjs');
const {bodyGeometry}=require('../91-s986-wall-signal/metrics.cjs');
const {buildScene}=require('./scene.cjs');

function subdivide(held,kind) {
  const {scene}=buildScene({cells:12,substeps:1,field:'none',shear:15},'pair');
  const C=6,at=(b,i,j,k,a)=>{const id=(i*(C+1)+j)*(C+1)+k;return b.x[id][a]-b.rest[id][a];};
  // One-axis midpoint rule; past an end the line is extended linearly.
  const mid=f=>i=>{
    if(i%2===0)return f(i/2);
    const a=(i-1)/2,b=a+1,p=f(a),q=f(b);
    if(kind==='linear')return (p+q)/2;
    const before=a>0?f(a-1):2*p-q,after=b<C?f(b+1):2*q-p;
    return (9*(p+q)-before-after)/16;
  };
  scene.bodies.forEach((body,s)=>{
    const coarse=held.bodies[s];
    let id=0;
    for(let i=0;i<=12;i++)for(let j=0;j<=12;j++)for(let k=0;k<=12;k++,id++){
      const d=[0,1,2].map(a=>mid(x=>mid(y=>mid(z=>at(coarse,x,y,z,a))(k))(j))(i));
      body.x[id]=body.rest[id].map((v,a)=>v+d[a]);
      if(k===0)body.x[id][2]=0;
      if(i%2===0&&j%2===0&&k%2===0){
        const old=coarse.x[(i/2*(C+1)+j/2)*(C+1)+k/2];
        assert.ok(old.every((v,a)=>Math.abs(v-body.x[id][a])<1e-12),'Solved node moved');
      }
    }
    body.growth=s===0?3:1;
  });
  const r=measureAttached(scene);
  const failures=[r.minimum< -1e-9&&'gap',r.crossBody&&'body crossing',r.self&&'self crossing',r.bodies.some(b=>b.minJ<=MIN_J)&&'inversion',
    r.bodies.some(b=>Math.abs(b.volumeError)>=.05)&&'volume',r.bodies.some(b=>b.wallGap<0)&&'wall'].filter(Boolean);
  return {bodies:scene.bodies,audit:{failures,gap:r.minimum,cross:r.crossBody,self:r.self,minJ:r.bodies.map(b=>b.minJ),
    volumeErrors:r.bodies.map(b=>b.volumeError),wallGap:r.bodies.map(b=>b.wallGap),
    attachmentMotion:r.bodies[0].anchorError,
    enclosedVolumeChange:scene.bodies.map((b,s)=>bodyGeometry(b).actualVolume/bodyGeometry(held.bodies[s]).actualVolume-1)}};
}
module.exports={subdivide};
