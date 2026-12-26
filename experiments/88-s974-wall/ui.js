'use strict';
const el=id=>document.getElementById(id);
const canvas=el('scene'),ctx=canvas.getContext('2d'),slider=el('growth');
slider.max=END;
let scene,report,coverage,failure,paused=false,target=START,last=0,drawMs=0,draws=0;
const fmt=x=>Number.isFinite(x)?x.toFixed(3):'—';
const percent=x=>Number.isFinite(x)?(x*100).toFixed(1)+'%':'—';
function updateCoverage(){
  coverage.states++;
  coverage.minGap=Math.min(coverage.minGap,report.minimum??Infinity);
  coverage.minJ=Math.min(coverage.minJ,...report.bodies.map(b=>b.minJ));
  for(const k of ['crossBody','self'])coverage[k]=Math.max(coverage[k],report[k]);
  coverage.inverted=Math.max(coverage.inverted,...report.bodies.map(b=>b.inverted));
  coverage.maxVolume=Math.max(coverage.maxVolume,...report.bodies.map(b=>Math.abs(b.volumeError)));
  coverage.anchorError=Math.max(coverage.anchorError,...report.bodies.map(b=>b.anchorError));
  coverage.wallGap=Math.min(coverage.wallGap,...report.bodies.map(b=>b.wallGap));
  coverage.pairs+=report.crossCandidates+report.selfCandidates;
  if(report.bodies[1])coverage.maxCompression=Math.max(coverage.maxCompression,-report.bodies[1].extent[0]);
}
function reset(){
  scene=createScene(el('mode').value);report=measure(scene);failure='';target=1;slider.value=1;
  el('target').value='100%';el('error').textContent='';
  coverage={states:0,minGap:Infinity,minJ:Infinity,crossBody:0,self:0,inverted:0,maxVolume:0,anchorError:0,wallGap:Infinity,pairs:0,maxCompression:0};
  drawMs=0;draws=0;updateCoverage();render();display();
}
const camera=[0,.55,Math.sqrt(1-.55**2)], right=[0,camera[2],-camera[1]],scale=111;
function screen(p){return [canvas.width*.36+dot(p,right)*scale,canvas.height*.43-p[0]*scale];}
function polygon(points,fill){
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(...screen(p)):ctx.moveTo(...screen(p)));ctx.closePath();ctx.fillStyle=fill;ctx.fill();
}
function render(){
  const start=performance.now();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  polygon([[-2.8,-2,0],[1.8,-2,0],[1.8,2,0],[-2.8,2,0]],'#617279');
  const drawn=[];
  for(const body of scene.bodies)for(const ids of body.surface){
    const p=ids.map(i=>body.x[i]),n=cross(sub(p[1],p[0]),sub(p[2],p[0]));
    if(dot(n,camera)<=0)continue;
    drawn.push({p,depth:p.reduce((s,v)=>s+dot(v,camera),0)/3,light:clamp(.44+.56*dot(mul(n,1/norm(n)),[.45,.25,.86]),.27,1),side:body.side});
  }
  drawn.sort((a,b)=>a.depth-b.depth);
  for(const f of drawn){
    const base=f.side<0?[237,167,111]:[121,205,207];
    polygon(f.p,'rgb('+base.map(c=>Math.round(c*f.light)).join(',')+')');
  }
  const upper=scene.bodies[1];
  if(upper){
    const edges=new Map();
    for(const ids of upper.surface){
      const p=ids.map(i=>upper.rest[i]),front=dot(cross(sub(p[1],p[0]),sub(p[2],p[0])),camera)>0;
      for(const [a,b] of EDGES){const key=[ids[a],ids[b]].sort((a,b)=>a-b).join(',');const edge=edges.get(key);if(edge)edge.silhouette=edge.front!==front;else edges.set(key,{ids:[ids[a],ids[b]],front});}
    }
    ctx.strokeStyle='#e3eff0';ctx.lineWidth=1.4;ctx.setLineDash([5,5]);ctx.beginPath();
    for(const edge of edges.values())if(edge.silhouette){ctx.moveTo(...screen(upper.rest[edge.ids[0]]));ctx.lineTo(...screen(upper.rest[edge.ids[1]]));}
    ctx.stroke();ctx.setLineDash([]);
  }
  // Side view: exact same simulation surface, looking along +Y.
  ctx.fillStyle='#253b42';ctx.fillRect(690,18,230,544);
  ctx.fillStyle='#cfdee0';ctx.font='13px system-ui';ctx.fillText('Side view · fixed wall',702,39);
  const sideScreen=p=>[720+p[2]*132,218-p[0]*115];
  ctx.strokeStyle='#b6c4c5';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(...sideScreen([-2.65,0,0]));ctx.lineTo(...sideScreen([1.45,0,0]));ctx.stroke();
  const sideFaces=[];
  for(const body of scene.bodies)for(const ids of body.surface){
    const p=ids.map(i=>body.x[i]),n=cross(sub(p[1],p[0]),sub(p[2],p[0]));
    if(n[1]>0)sideFaces.push({p,depth:p.reduce((sum,v)=>sum+v[1],0)/3,side:body.side,light:clamp(.44+.56*dot(mul(n,1/norm(n)),[.45,.86,.25]),.27,1)});
  }
  sideFaces.sort((a,b)=>a.depth-b.depth);
  for(const f of sideFaces){
    const base=f.side<0?[237,167,111]:[121,205,207];
    ctx.beginPath();f.p.forEach((p,i)=>i?ctx.lineTo(...sideScreen(p)):ctx.moveTo(...sideScreen(p)));ctx.closePath();
    ctx.fillStyle='rgb('+base.map(c=>Math.round(c*f.light)).join(',')+')';ctx.fill();
  }
  for(const body of scene.bodies){
    const ax=body.anchors.map(i=>body.rest[i][0]);
    ctx.strokeStyle=body.side<0?'#edaf75':'#7ac8ca';ctx.lineWidth=5;ctx.beginPath();
    ctx.moveTo(...sideScreen([Math.min(...ax),0,0]));ctx.lineTo(...sideScreen([Math.max(...ax),0,0]));ctx.stroke();
  }
  drawMs+=performance.now()-start;draws++;
}
function display(){
  const u=report.bodies[1],l=report.bodies[0];
  const entries=[['Current lower target',percent(scene.growth)],['Upper axial compression',percent(u&&-u.extent[0])],['Upper pole compression',percent(u?.poleCompression)],['Upper lateral bulge Y / Z',u?u.extent.slice(1).map(percent).join(' / '):'—'],['Upper centroid lift',fmt(u?.lift)],['Contact-side pole lift',fmt(u?.contactLift)],['Lower axial growth',percent(l.extent[0])],['Target volume error L / U',report.bodies.map(b=>percent(b.volumeError)).join(' / ')],['Signed gap',fmt(report.minimum)],['Cross / self intersections',report.crossBody+' / '+report.self],['Inverted tets',report.bodies.map(b=>b.inverted).join(' / ')],['Fixed anchor error',fmt(Math.max(...report.bodies.map(b=>b.anchorError)))],['Solver / checks / draw ms',scene.tick?[scene.solverMs/scene.tick,scene.metricsMs/scene.tick,drawMs/draws].map(fmt).join(' / '):'—'],['Solved steps',scene.tick]];
  el('metrics').innerHTML=entries.map(([k,v])=>'<div class="metric">'+k+'<b>'+v+'</b></div>').join('');
  el('status').textContent=report.contacts?'Contact active':scene.mode==='single'?'Lower-only control':scene.mode==='no-growth'?'No-growth control':'Separated';
  el('coverage').textContent=coverage.states+' states, '+coverage.pairs+' eligible triangle-pair checks; minimum output J '+fmt(coverage.minJ)+', prediction/sweep minimum J '+fmt(scene.checkedMinJ)+', worst gap '+fmt(coverage.minGap)+', maximum volume error '+percent(coverage.maxVolume)+', cross/self '+coverage.crossBody+'/'+coverage.self+', inverted '+coverage.inverted+'.';
}
slider.addEventListener('input',()=>{target=Number(slider.value);el('target').value=percent(target);});
el('mode').addEventListener('change',reset);el('reset').addEventListener('click',reset);
el('pause').addEventListener('click',()=>{paused=!paused;el('pause').textContent=paused?'Resume':'Pause';});
function animate(now){
  if(!failure&&!paused&&now-last>=H*1000){
    last=now;
    try{report=step(scene,target);updateCoverage();render();display();}
    catch(error){failure=String(error);el('error').textContent=failure;}
  }
  requestAnimationFrame(animate);
}
window.wallEvidence=()=>({target,growth:scene.growth,tick:scene.tick,mode:scene.mode,report,coverage,failure,solverMs:scene.solverMs,metricsMs:scene.metricsMs,drawMs,draws,checkedMinJ:scene.checkedMinJ,counts:scene.bodies.map(b=>({points:b.x.length,surface:b.surfaceCount,tets:b.tets.length,triangles:b.surface.length,anchors:b.anchors.length}))});
reset();requestAnimationFrame(animate);
