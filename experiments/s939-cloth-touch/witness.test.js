'use strict';

// Assetless deterministic witness replays. Run only in the isolated hosted job.
const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { solidFacet, occludedPolygons, visibleSegments } = require('./depth.js');
const defaultCloth = require('./cloth.js');
const {
  Cloth, GRID, SIDE, SPACING, DT, CYLINDER_RADIUS: R,
  CYLINDER_DRAW_HALF_LENGTH: H, index, point,
} = defaultCloth;
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const mix = (a, b, t) => a.map((x, i) => x + t * (b[i]-x));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const length = a => Math.hypot(...a);
const average = points => points[0].map((_, i) => points.reduce((s,p) => s+p[i],0)/points.length);

// Clip the entire segment or polygon against both finite end planes. Then
// minimize radius over its yz projection (including the triangle interior).
function clipX(points, limit, sign) {
  const result = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i+1)%points.length];
    const da = limit-sign*a[0], db = limit-sign*b[0];
    if (da >= 0) result.push(a);
    if ((da >= 0) !== (db >= 0)) result.push(mix(a,b,da/(da-db)));
  }
  return result;
}
function minRadius(points) {
  const clipped = clipX(clipX(points,H,1),H,-1);
  if (!clipped.length) return Infinity;
  let lo = Infinity, positive = false, negative = false;
  for (let i = 0; i < clipped.length; i++) {
    const a = clipped[i], b = clipped[(i+1)%clipped.length];
    const dy = b[1]-a[1], dz = b[2]-a[2];
    const denom = dy*dy+dz*dz;
    const t = denom ? clamp(-(a[1]*dy+a[2]*dz)/denom,0,1) : 0;
    lo = Math.min(lo, Math.hypot(a[1]+t*dy,a[2]+t*dz));
    const side = a[1]*b[2]-a[2]*b[1];
    positive ||= side > 1e-12;
    negative ||= side < -1e-12;
  }
  if (clipped.length >= 3 && positive !== negative) return 0;
  return lo;
}

function cylinderGeometry(cloth) {
  const world = Array.from({length: cloth.positions.length/3}, (_,v) => point(cloth.positions,v));
  const measures = list => {
    const depths = list.map(points => Math.max(0,R-minRadius(points)));
    return { crossing: depths.filter(d=>d>1e-7).length, deepest: Math.max(...depths) };
  };
  return {
    vertices: measures(world.map(p=>[p])),
    edges: measures(Array.from(cloth.edges.values(),e=>[world[e.a],world[e.b]])),
    triangles: measures(cloth.faces.map(f=>f.map(v=>world[v]))),
  };
}

// Orthographic projection and exact depth of each visible facet, independently
// of the original canvas painter's mean-depth ordering. Same camera and mesh.
function projection(mode) {
  const yaw = mode === 'cylinder' ? 0.47 : 0.10;
  const pitch = mode === 'cylinder' ? 0.33 : 0.10;
  const view = [Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
  const right = [Math.cos(yaw),0,-Math.sin(yaw)];
  const up = cross(view,right);
  return {view,right,up,project:p=>[dot(p,right),dot(p,up),dot(p,view)]};
}
function projectedFacet(points) {
  const normal = cross(sub(points[1],points[0]),sub(points[2],points[0]));
  const depth = p=>points[0][2]-(normal[0]*(p[0]-points[0][0])+normal[1]*(p[1]-points[0][1]))/normal[2];
  return {points,depth,mean:average(points)[2]};
}
function contains(points,p) {
  let positive=false,negative=false;
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    const side=(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    positive ||= side>1e-9; negative ||= side< -1e-9;
  }
  return !(positive && negative);
}
function facets(camera, segments=12) {
  const result=[];
  const ring=(x,a)=>[x,R*Math.cos(a),R*Math.sin(a)];
  for(let i=0;i<56;i++){
    const a=i*2*Math.PI/56,b=(i+1)*2*Math.PI/56;
    if(dot([0,Math.cos((a+b)/2),Math.sin((a+b)/2)],camera.view)<=0) continue;
    for(let j=0;j<segments;j++){
      const x0=H*(2*j/segments-1),x1=H*(2*(j+1)/segments-1);
      result.push(projectedFacet([ring(x0,a),ring(x1,a),ring(x1,b),ring(x0,b)].map(camera.project)));
    }
  }
  result.push(projectedFacet(Array.from({length:56},(_,i)=>camera.project(ring(H,i*2*Math.PI/56)))));
  return result;
}
function painterAudit(triangles) {
  const camera=projection('cylinder'), solid=facets(camera);
  const object=p=>({x:p[0],y:p[1],z:p[2]});
  const array=p=>[p.x,p.y,p.z];
  const clippedSolid=facets(camera,1).map(f=>solidFacet(f.points.map(object))).filter(Boolean);
  let overlap=0,falseHidden=0,falseVisible=0,clippedFalseHidden=0,clippedFalseVisible=0;
  for(const triangle of triangles){
    const projected=triangle.map(camera.project), mean=average(projected)[2];
    const cuts=occludedPolygons(projected.map(object),clippedSolid).map(cut=>cut.map(array));
    for(let a=1;a<12;a++) for(let b=1;a+b<12;b++){
      const c=12-a-b;
      const p=projected[0].map((x,i)=>(a*x+b*projected[1][i]+c*projected[2][i])/12);
      const facet=solid.find(f=>contains(f.points,p));
      if(!facet) continue;
      const difference=p[2]-facet.depth(p);
      if(Math.abs(difference)<1e-7) continue;
      overlap++;
      if(difference>0 && mean<facet.mean) falseHidden++;
      if(difference<0 && mean>facet.mean) falseVisible++;
      const clipped=cuts.some(cut=>contains(cut,p));
      if(difference>0 && clipped) clippedFalseHidden++;
      if(difference<0 && !clipped) clippedFalseVisible++;
    }
  }
  return {overlap,falseHidden,falseVisible,clippedFalseHidden,clippedFalseVisible};
}

function bounds(points) {
  return [0,1,2].map(i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))]);
}
// Strict transverse segment/triangle test. Shared topological neighbors
// excluded; boundary and coplanar contacts are not counted as crossings.
function crosses(a,b,triangle) {
  const [p,q,r]=triangle, d=sub(b,a), e=sub(q,p), f=sub(r,p);
  const h=cross(d,f), det=dot(e,h);
  if(Math.abs(det)<1e-10) return false;
  const s=sub(a,p), u=dot(s,h)/det, v=dot(d,cross(s,e))/det;
  const t=dot(f,cross(s,e))/det, eps=1e-7;
  return u>eps && v>eps && u+v<1-eps && t>eps && t<1-eps;
}
function selfCrossings(cloth) {
  const faces=cloth.faces.map(ids=>{
    const points=ids.map(v=>point(cloth.positions,v));
    return {ids,points,box:bounds(points)};
  });
  let count=0;
  for(let i=0;i<faces.length;i++) for(let j=i+1;j<faces.length;j++){
    const a=faces[i],b=faces[j];
    if(a.box.some(([lo,hi],k)=>hi<b.box[k][0] || lo>b.box[k][1])) continue;
    if(a.ids.some(v=>b.ids.includes(v))) continue;
    const hit=(x,y)=>x.points.some((p,k)=>crosses(p,x.points[(k+1)%3],y.points));
    if(hit(a,b)||hit(b,a)) count++;
  }
  return count;
}
function pull(mode, dx=1.35, dy=-1.35, material='stretch', elasticity=0.45, api=defaultCloth) {
  const { Cloth, GRID, index }=api;
  const cloth=new Cloth({mode,material,elasticity});
  const camera=projection(mode);
  const grabbed=index((GRID-1)/2, (GRID-1)/2);
  const tail=index(GRID-1,0);
  const samples=[];
  const started=performance.now();
  let maxStep=0, peakRatio=1, stepMs=0;
  const stepTimes=[];
  const worstSolid=Object.fromEntries(['vertices','edges','triangles'].map(k=>[k,{crossing:0,deepest:0,tick:0}]));
  let origin, released;
  const times=[60,84,108,120,121,128,150,180,210,240];
  for(let i=0;i<240;i++){
    if(i===60){
      origin=point(cloth.positions,grabbed);
      assert.ok(cloth.beginGrab('center',grabbed));
    }
    if(i>=60 && i<120){
      const ramp=clamp((i-60)/48,0,1);
      cloth.moveGrab('center',origin.map((p,k)=>p+ramp*(dx*camera.right[k]+dy*camera.up[k])));
    }
    if(i===120){
      released=point(cloth.positions,tail);
      cloth.endGrab('center');
    }
    const start=performance.now();
    cloth.step();
    const duration=performance.now()-start;
    stepMs+=duration;
    stepTimes.push(duration);
    maxStep=Math.max(maxStep,cloth.maxStep); peakRatio=Math.max(peakRatio,cloth.metrics().maxRatio);
    const geometry=mode==='cylinder'?cylinderGeometry(cloth):null;
    if(geometry) for(const key of Object.keys(worstSolid)){
      const worst=worstSolid[key], current=geometry[key];
      worst.crossing=Math.max(worst.crossing,current.crossing);
      if(current.deepest>worst.deepest){worst.deepest=current.deepest;worst.tick=cloth.tick;}
    }
    if(times.includes(cloth.tick)){
      const p=point(cloth.positions,tail);
      const sample={tick:cloth.tick,tail:p,tailSpeed:length(point(cloth.velocities,tail)),tailTravel:released?length(sub(p,released)):null,
        grabs:cloth.grabs.size,releaseContacts:cloth.releaseContacts.size,freeMass:cloth.inverseMass[tail],maxStep:cloth.maxStep,
        maxRatio:cloth.metrics().maxRatio,gripError:cloth.gripError,
        tension:cloth.metrics().meanTension,
        slackEdges:Array.from(cloth.edges.values()).filter(e=>cloth.edgeRatio(e)<0.98).length,
        zSpread:Math.max(...Array.from({length:GRID*GRID},(_,v)=>cloth.positions[3*v+2]))-
          Math.min(...Array.from({length:GRID*GRID},(_,v)=>cloth.positions[3*v+2]))};
      if(mode==='cylinder'){
        sample.solid=geometry;
        if([60,108,120,180,240].includes(cloth.tick)) sample.painter=painterAudit(cloth.faces.map(f=>f.map(v=>point(cloth.positions,v))));
      }else sample.crossings=selfCrossings(cloth);
      samples.push(sample);
    }
  }
  const pairs=stepTimes.filter((_,i)=>i%2===0).map((ms,i)=>ms+stepTimes[2*i+1]).sort((a,b)=>a-b);
  const timing={pairMedianMs:pairs[Math.floor(pairs.length/2)],pairP95Ms:pairs[Math.floor(pairs.length*0.95)],
    pairWorstMs:pairs.at(-1),pairsOver16_67:pairs.filter(ms=>ms>1000/60).length,pairs:pairs.length};
  return {mode,material,elasticity,dx,dy,grid:GRID,vertices:GRID*GRID,faces:cloth.faces.length,edges:cloth.edges.size,
    maxStep,peakRatio,steps:240,stepMs,timing,elapsedMs:performance.now()-started,worstSolid:mode==='cylinder'?worstSolid:null,samples};
}

test('finite-cylinder continuous mesh and opaque depth ordering witness', t=>{
  assert.equal(minRadius([[0,R,0]]),R);
  assert.equal(minRadius([[H+1,0,0],[H+2,0,0]]),Infinity);
  assert.ok(minRadius([[0,R+0.01,0],[0,0,R+0.01]])<R);
  assert.equal(minRadius([[0,1,0],[0,-0.5,1],[0,-0.5,-1]]),0);
  const report=pull('cylinder');
  // Entire nonintersecting, opaque tangential strips. Old centroid ordering
  // can still obscure the front strip or reveal the back one at overlap.
  const strips=[];
  for(let i=0;i<56;i++){
    const a=(i+0.5)*2*Math.PI/56;
    const n=[Math.cos(a),Math.sin(a)], tangent=[-n[1],n[0]];
    const p=(x,s)=>[x,(R+0.006)*n[0]+s*tangent[0],(R+0.006)*n[1]+s*tangent[1]];
    for(let j=0;j<12;j++){
      const x=H*(2*j/12-1);
      strips.push([p(x+0.02,-0.025),p(x+0.11,-0.025),p(x+0.02,0.025)]);
    }
  }
  assert.ok(strips.every(f=>minRadius(f)>R));
  const opaque=painterAudit(strips);
  t.diagnostic(JSON.stringify({cylinder:report,opaqueNonintersecting:opaque}));
  assert.ok(opaque.falseHidden>0, 'old painter fails even on separated opaque cloth');
  assert.equal(opaque.clippedFalseHidden+opaque.clippedFalseVisible,0);
  for(const sample of report.samples) if(sample.painter) {
    assert.equal(sample.painter.clippedFalseHidden+sample.painter.clippedFalseVisible,0);
  }
  for(const measure of Object.values(report.worstSolid)){
    assert.equal(measure.crossing,0,JSON.stringify(measure));
  }
  const p=(x,y,z)=>({x,y,z});
  const facet=solidFacet([p(-1,-1,0),p(1,-1,0),p(1,1,0),p(-1,1,0)]);
  const visible=visibleSegments([p(-2,0,-1),p(2,0,1)],[facet]);
  assert.equal(visible.length,2);
  assert.equal(visible[0][1].x,-1);
  assert.equal(visible[1][0].x,0);
});

test('hanging center down-right release witness through one second',t=>{
  const report=pull('flat');
  const idle=new Cloth();
  for(let i=0;i<240;i++){
    idle.step();
    const sample=report.samples.find(s=>s.tick===idle.tick);
    if(sample) sample.tailDistanceFromIdle=length(sub(sample.tail,point(idle.positions,index(GRID-1,0))));
  }
  const peakCrossings=Math.max(...report.samples.map(s=>s.crossings));
  t.diagnostic(JSON.stringify({hanging:report,peakSampleCrossings:peakCrossings}));
  assert.ok(peakCrossings<=10, 'reduce baseline 29 transverse triangle crossings during pull/release');
  assert.ok(report.samples.filter(s=>s.tick>=150).every(s=>s.crossings===0));
  assert.ok(report.samples.at(-1).tailTravel>0.5, 'free tail must actually move after release');
  assert.equal(report.samples.at(-1).grabs,0);
  assert.equal(report.samples.at(-1).releaseContacts,0);
  assert.equal(report.samples.at(-1).freeMass,1);
});

test('cotton limits extension under the same center grab with real slack and tension',t=>{
  const stretch=pull('flat');
  const cotton=pull('flat',1.35,-1.35,'cotton');
  const firm=pull('flat',1.35,-1.35,'cotton',0);
  const soft=pull('flat',1.35,-1.35,'cotton',1);
  const held=report=>report.samples.find(s=>s.tick===120);
  const summary=report=>({material:report.material,elasticity:report.elasticity,peakRatio:report.peakRatio,
    faces:report.faces, held:held(report),maxStep:report.maxStep,stepMs:report.stepMs});
  t.diagnostic(JSON.stringify({materialComparison:[stretch,cotton,firm,soft].map(summary)}));
  assert.ok(cotton.peakRatio<1.35 && cotton.peakRatio<stretch.peakRatio/2);
  assert.ok(held(cotton).slackEdges>0 && held(cotton).tension>0.001 && held(cotton).zSpread>0.01);
  assert.ok(held(soft).tension>held(firm).tension);
  for(const report of [stretch,cotton,firm,soft]){
    assert.equal(report.faces,2*(GRID-1)**2);
    assert.equal(report.samples.at(-1).releaseContacts,0);
  }
});

test('same input at original and doubled face density reports hosted CPU pair cost',t=>{
  const original=defaultCloth.withGrid(15);
  const results=[];
  for(const mode of ['flat','cylinder']){
    for(const material of ['stretch','cotton']){
      for(const api of [original,defaultCloth]){
        const report=pull(mode,1.35,-1.35,material,0.45,api);
        results.push({mode,material,grid:report.grid,vertices:report.vertices,faces:report.faces,edges:report.edges,
          peakRatio:report.peakRatio,stepMs:report.stepMs,timing:report.timing,
          peakSampleCrossings:mode==='flat'?Math.max(...report.samples.map(s=>s.crossings)):null,
          worstSolid:report.worstSolid});
      }
    }
  }
  t.diagnostic(JSON.stringify({densityTiming:results}));
  assert.equal(original.GRID,15);
  assert.equal(defaultCloth.GRID,21);
  assert.ok(results.filter(r=>r.grid===15).every(r=>r.faces===392 && r.edges===616));
  assert.ok(results.filter(r=>r.grid===21).every(r=>r.faces===800 && r.edges===1240));
  for(const result of results.filter(r=>r.mode==='cylinder')){
    assert.equal(result.worstSolid.triangles.crossing,0);
  }
});

// True material area is the cross-product magnitude, independent of bending
// orientation. Compare it with projected area and actual edge compression
// to distinguish folded cloth from triangles that have physically collapsed.
function elementTrace(cloth, positions) {
  const regions={left:{areas:[],edges:[],projectedOnly:0},right:{areas:[],edges:[],projectedOnly:0}};
  const severe=[];
  for(const face of cloth.faces){
    const [a,b,c]=face.map(v=>point(positions,v));
    const normal=cross(sub(b,a),sub(c,a));
    const area=length(normal)/(SPACING*SPACING);
    const projected=Math.abs(normal[2])/(SPACING*SPACING);
    const region=regions[face.reduce((sum,v)=>sum+v%GRID,0)/3<(GRID-1)/2?'left':'right'];
    region.areas.push(area);
    if(projected<0.3 && area>=0.7) region.projectedOnly++;
    if(area<0.3) severe.push({face,area,projected});
  }
  for(const edge of cloth.edges.values()){
    const region=regions[(edge.a%GRID+edge.b%GRID)/2<(GRID-1)/2?'left':'right'];
    region.edges.push(length(sub(point(positions,edge.a),point(positions,edge.b)))/edge.rest);
  }
  const measure=values=>{
    const sorted=values.slice().sort((a,b)=>a-b);
    return {count:sorted.length,min:sorted[0],p05:sorted[Math.floor(sorted.length*0.05)],
      below30:sorted.filter(v=>v<0.3).length,below50:sorted.filter(v=>v<0.5).length,
      below70:sorted.filter(v=>v<0.7).length,above180:sorted.filter(v=>v>1.8).length};
  };
  return {left:{area:measure(regions.left.areas),edge:measure(regions.left.edges),foldedOnly:regions.left.projectedOnly},
    right:{area:measure(regions.right.areas),edge:measure(regions.right.edges),foldedOnly:regions.right.projectedOnly},
    worst:severe.sort((a,b)=>a.area-b.area).slice(0,4)};
}

// Observable release gate declared against a matched no-drag control. The
// corner may still oscillate; it must have recovered most of its hanging
// span within one second, without held or intersecting material.
test('hanging lower-left returns down within one second of center release',t=>{
  const cloth=new Cloth(), idle=new Cloth();
  const camera=projection('flat');
  const grabbed=index((GRID-1)/2,(GRID-1)/2), tail=index(GRID-1,0);
  let origin, releaseCorner;
  const samples=[], windows=[], elementFrames=[];
  let windowContact=0, windowTailContact=0, peakUp=0, peakDown=0;
  let maxReleaseStep=0;
  const normalVelocity=(model,v)=>{
    const incident=model.faces.filter(f=>f.includes(v));
    const normal=incident.reduce((sum,f)=>{
      const [a,b,c]=f.map(id=>point(model.positions,id));
      return sum.map((x,i)=>x+cross(sub(b,a),sub(c,a))[i]);
    },[0,0,0]);
    const n=length(normal);
    return n>1e-10?dot(point(model.velocities,v),normal)/n:0;
  };
  for(let i=0;i<240;i++){
    if(i===60){
      origin=point(cloth.positions,grabbed);
      assert.ok(cloth.beginGrab('center',grabbed));
    }
    if(i>=60 && i<120){
      const ramp=clamp((i-60)/48,0,1);
      cloth.moveGrab('center',origin.map((p,k)=>p+ramp*(1.35*camera.right[k]-1.35*camera.up[k])));
    }
    if(i===120){
      releaseCorner=point(cloth.positions,tail);
      cloth.endGrab('center');
    }
    const traceTicks=[60,72,84,96,108,120,121,124,128,132,135,150];
    if(traceTicks.includes(i+1)){
      let previous=cloth.positions.slice();
      const stageTotals={};
      const stages=[];
      cloth.traceStep=(stage,iteration,p)=>{
        const sum=stageTotals[stage] ||= {cornerDy:0,leftDy:0,rightDy:0,maxShift:0};
        sum.cornerDy+=p[tail*3+1]-previous[tail*3+1];
        for(let v=0;v<GRID*GRID;v++){
          const offset=v*3;
          const dy=p[offset+1]-previous[offset+1];
          if(v%GRID<(GRID-1)/2) sum.leftDy+=dy;
          else sum.rightDy+=dy;
          sum.maxShift=Math.max(sum.maxShift,length(sub(point(p,v),point(previous,v))));
        }
        if(stage==='predicted' || (iteration===6 && ['distance','bend','release','area','contact'].includes(stage))){
          stages.push({stage,iteration,cornerY:p[tail*3+1],elements:elementTrace(cloth,p)});
        }
        previous=p.slice();
      };
      cloth.step();
      cloth.traceStep=null;
      elementFrames.push({tick:cloth.tick,cornerY:cloth.positions[tail*3+1],cornerVy:cloth.velocities[tail*3+1],
        stageTotals,stages});
    }else cloth.step();
    idle.step();
    if(cloth.tick>120){
      windowContact+=cloth.selfContacts.total;
      windowTailContact+=cloth.selfContacts.tail;
      const vy=point(cloth.velocities,tail)[1];
      peakUp=Math.max(peakUp,vy); peakDown=Math.min(peakDown,vy);
      maxReleaseStep=Math.max(maxReleaseStep,cloth.maxStep);
    }
    if([60,120,121,128,135,150,180,210,240].includes(cloth.tick)){
      const corner=point(cloth.positions,tail), control=point(idle.positions,tail);
      const v=point(cloth.velocities,tail), idleV=point(idle.velocities,tail);
      samples.push({tick:cloth.tick,secondsAfterRelease:(cloth.tick-120)*DT,
        corner,control,verticalGap:corner[1]-control[1],displacement:length(sub(corner,control)),
        movedSinceRelease:releaseCorner?length(sub(corner,releaseCorner)):null,
        velocity:v,idleVelocity:idleV,normalVelocity:normalVelocity(cloth,tail),idleNormalVelocity:normalVelocity(idle,tail),
        contacts:cloth.selfContacts.total,tailContacts:cloth.selfContacts.tail,
        crossings:selfCrossings(cloth),grabs:cloth.grabs.size,releaseContacts:cloth.releaseContacts.size,
        cornerMass:cloth.inverseMass[tail],gripMass:cloth.inverseMass[grabbed],
        fixedVertices:Array.from(cloth.inverseMass).filter(m=>m===0).length,
        cornerEdgeRatios:Array.from(cloth.edges.values()).filter(e=>e.a===tail||e.b===tail).map(e=>cloth.edgeRatio(e))});
      windows.push({throughTick:cloth.tick,contactCorrections:windowContact,tailContactCorrections:windowTailContact,peakUp,peakDown});
      windowContact=0; windowTailContact=0; peakUp=0; peakDown=0;
    }
  }
  const last=samples.at(-1), previous=samples.find(s=>s.tick===210);
  const criteria={height:0.075*SIDE,displacement:0.125*SIDE,lateSelfCrossings:0,
    downward: last.corner[1]<previous.corner[1] || (Math.abs(last.verticalGap)<SPACING && Math.abs(last.velocity[1])<0.25)};
  t.diagnostic(JSON.stringify({squareReleaseGate:{criteria,samples,windows,maxReleaseStep}}));
  for(const frame of elementFrames) t.diagnostic(JSON.stringify({elementFrame:frame}));
  assert.ok(Math.abs(last.verticalGap)<=criteria.height,'corner height remains above/below recovery band');
  assert.ok(last.displacement<=criteria.displacement,'corner remains contracted away from idle position');
  assert.ok(criteria.downward,'corner must be falling back or already near its idle height with low vertical speed');
  assert.ok(samples.filter(s=>s.tick>=150).every(s=>s.crossings===0));
  assert.ok(windows.filter(w=>w.throughTick>180).every(w=>w.tailContactCorrections===0),'persistent tail contact after half a second');
  assert.equal(last.grabs,0);
  assert.equal(last.releaseContacts,0);
  assert.equal(last.cornerMass,1);
  assert.equal(last.gripMass,1);
  assert.equal(last.fixedVertices,GRID);
});
