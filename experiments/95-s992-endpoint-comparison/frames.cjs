'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const prior='../91-s986-wall-signal/';
const graded='../94-s992-graded-growth/';
const {buildTrack}=require(prior+'interactive/track.cjs');
const {assertPin}=require(prior+'interactive/bundle.cjs');
const {reconstruct,checksum}=require(prior+'interactive/reconstruct.js');
const {makeShadedHtml}=require('../93-s992-wall-display/shading.cjs');
const {newScene}=require(prior+'geometry.cjs');
const {measureAttached}=require(prior+'attached-step.cjs');
const {envelopes,validate}=require('../90-s985-wall-lift/physics.js');
const {bodyGeometry,compareSurfaces}=require(prior+'metrics.cjs');
const {GEOMETRY,CONTROL}=require(graded+'candidate.cjs');
const {balanceSurfaces,lowerBalance}=require(graded+'balance-metrics.cjs');
const {run,passed}=require(graded+'check.cjs');

const REFS={
  physics:'5093c044706b912992eeed5566264223441fa540',
  slider:'44beb4b23568127c0550013433bdbe42cff70d7e',
  shading:'852d68dcf57d9a8fa518b9b7ee2290eaeaf56724',
  graded:'361a25e64f0f89ae67369a6752a179f39d234362',
  sliderRun:51968230153,shadingRun:51977878288,gradedRun:51978712257,
  acceptedTrack:'8eefa2fd4e2595057473f0a8b8e5958b6b88b3e40761f665d1cbbdc2e668e984',
  shadedPlayer:'d47ba020407a1696b12ab0054cdde08209b421bb2a1fcdb6401e0a6c6212130c',
};
const PINNED={
  '91-s986-wall-signal/interactive/track.cjs':'44c9a2d46f6bd701287e5bab32ff790c433d70aa',
  '91-s986-wall-signal/interactive/bundle.cjs':'abc2a6d1df8dd58d01045d7d2439dda6c30a6d6a',
  '91-s986-wall-signal/interactive/player.html':'616d00208b8e622bf5cbe2bffedb6c8cfe36f9d0',
  '91-s986-wall-signal/interactive/reconstruct.js':'909dcdae0ab13d7b666fa35d261be49afbc63488',
  '93-s992-wall-display/shading.cjs':'df58b74e4407d0cda25eee4782933813f73581b1',
  '94-s992-graded-growth/attached-step.cjs':'48e04e0b91fb73c76b0b327fa705f7a7330a4f23',
  '94-s992-graded-growth/balance-metrics.cjs':'2a18b53f789421ed0a6cd3c9d851daeb95a44622',
  '94-s992-graded-growth/candidate.cjs':'ee10d41d89b45d2ef35a37e39ab1e6861ba951fc',
  '94-s992-graded-growth/check.cjs':'39f5d587e4b22315998367dfc6c6667654bc791a',
  '94-s992-graded-growth/pin.cjs':'2b98c9bf10f38e42a95c7f2f91869d2ce6ad0d9d',
};
const EXPORT='\n// Export-only adapter for the endpoint comparison; the original run body is pinned.\nmodule.exports={run,passed};\n';
const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function assertSources(){
  assertPin();
  require(graded+'pin.cjs');
  for(const [file,expected] of Object.entries(PINNED)){
    let data=fs.readFileSync(path.join(__dirname,'..',file));
    if(file==='94-s992-graded-growth/check.cjs'){
      assert.ok(data.toString().endsWith(EXPORT));
      data=data.subarray(0,data.length-Buffer.byteLength(EXPORT));
    }
    const actual=crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    assert.equal(actual,expected,'Source mismatch '+file);
  }
  console.log('SOURCE_MATCH',JSON.stringify(REFS));
}
function pack(scene,padding=0){
  const data=new Float32Array(scene.bodies.reduce((sum,b)=>sum+b.x.length*3,0));
  let offset=0;
  for(const [j,b] of scene.bodies.entries())for(const [i,p] of b.x.entries()){
    data[offset++]=p[0]-(j===0&&b.inv[i]>0?padding:0);
    data[offset++]=p[1];data[offset++]=p[2];
  }
  return data;
}
function unpack(points,target){
  const scene=newScene('pair',GEOMETRY);
  let offset=0;
  for(const [j,b] of scene.bodies.entries()){
    b.growth=j===0?target:1;
    b.x=b.x.map(()=>[points[offset++],points[offset++],points[offset++]]);
  }
  assert.equal(offset,points.length);
  return scene;
}
function audit(points,target,label,padding){
  const scene=unpack(points,target),r=measureAttached(scene);
  for(const [j,b] of scene.bodies.entries()){
    for(const i of b.anchors)for(let k=0;k<3;k++)assert.equal(b.x[i][k],Math.fround(b.rest[i][k]));
    r.bodies[j].anchorError=0;
  }
  validate(r,true);
  const lower=lowerBalance(scene.bodies[0]),upper=bodyGeometry(scene.bodies[1]);
  const surface=target===1?null:compareSurfaces(scene,newScene('off',GEOMETRY));
  const geometry=scene.bodies.map(b=>({count:b.x.length,triangles:b.surface.flat()}));
  let offset=0;
  const uploaded=geometry.map(m=>{
    const expanded=new Float32Array(m.triangles.length*3);
    m.triangles.forEach((id,i)=>expanded.set(points.subarray(offset+id*3,offset+id*3+3),i*3));
    offset+=m.count*3;
    return checksum(expanded);
  });
  const summary={label,target,padding,checksum:checksum(points),uploaded,mesh:geometry.map(m=>m.triangles.length/3),
    gap:r.minimum,cross:r.crossBody,self:r.self,minJ:Math.min(...r.bodies.map(b=>b.minJ)),
    volumeErrors:r.bodies.map(b=>b.volumeError),lowerActual:bodyGeometry(scene.bodies[0]).volumeRatio,
    lower:target===1?null:lower,upperMassRise:upper.massLiftFraction,
    projectedFraction:surface?.projectedFraction??null,sagReduction:surface?.sagReduction??null};
  console.log('AUDITED_ENDPOINT',JSON.stringify(summary));
  return {points,summary,geometry};
}
function candidateDisplay(held){
  let padding=0;
  for(let attempt=0;attempt<5;attempt++){
    const points=pack(held,padding),scene=unpack(points,3);
    const gap=envelopes(...scene.bodies,false).minimum;
    if(gap>=2e-6)return audit(points,3,'graded',padding);
    padding+=2e-6-gap+1e-7;
    assert.ok(padding<=.00002,JSON.stringify({gate:'graded display clearance',gap,padding}));
  }
  throw Error('Graded display clearance did not converge');
}
function matchReplay(actual,expected,label){
  assert.ok(Math.abs(actual-expected)<1e-10,JSON.stringify({gate:'graded endpoint replay',label,actual,expected}));
}
function buildFrames(){
  assertSources();
  const track=buildTrack(),shaded=makeShadedHtml(track);
  assert.equal(shaded.metadata.trackSha256,REFS.acceptedTrack);
  assert.equal(shaded.metadata.playerSha256,REFS.shadedPlayer);
  const rest=reconstruct(track.samples,track.metadata.targets,track.metadata.stride,1);
  const peak=reconstruct(track.samples,track.metadata.targets,track.metadata.stride,3);
  assert.deepEqual(rest,pack(newScene('pair',GEOMETRY)),'Rest geometry differs');
  const on=run(3,'pair',GEOMETRY),off=run(3,'off',GEOMETRY);
  assert.ok(passed(on.report)&&passed(off.report),'Graded stability/geometry replay failed');
  const surfaces=balanceSurfaces(on.heldScene,off.heldScene);
  const exact={
    front:.44402775664191363,up:.7839159948218551,
    rise:.4688474397888544,patch:.030706289927360082,sag:.5718867071420497,
    dihedral:.07600786574945613,drift:2.4007879215373286e-7,speed:1.4858398851901097e-6,
  };
  matchReplay(surfaces.lower.front,exact.front,'front');
  matchReplay(surfaces.lower.up,exact.up,'up');
  // Held volume bounds and centroid minimum were recorded across the
  // last half-second; retain those exact measured bounds.
  matchReplay(on.report.hold.minActualVolumeRatio,2.9881914044922877,'minimum held volume');
  matchReplay(on.report.hold.maxActualVolumeRatio,2.988191406729434,'maximum held volume');
  matchReplay(on.report.hold.minMassLiftFraction,exact.rise,'centroid');
  matchReplay(surfaces.projectedFraction,exact.patch,'near patch');
  matchReplay(surfaces.sagReduction,exact.sag,'sag');
  matchReplay(surfaces.contact.dihedralRmsRadians,exact.dihedral,'dihedral');
  matchReplay(on.report.hold.drift,exact.drift,'hold drift');
  matchReplay(on.report.hold.maxSpeed,exact.speed,'hold speed');
  assert.deepEqual(surfaces.gates,{flatten:true,outwardUpward:true,frontUp:true,largerPatch:false,
    greaterSagReduction:false,fixedUndersideFlattening:true});
  const frames=[audit(rest,1,'rest',0),audit(peak,3,'accepted',track.metadata.rows.at(-1).padding),
    candidateDisplay(on.heldScene)];
  const mesh=frames[0].geometry;
  for(const f of frames)assert.deepEqual(f.geometry,mesh);
  const stride=frames[0].points.length,raw=Buffer.alloc(stride*frames.length*4);
  let offset=0;
  for(const f of frames)for(const value of f.points){raw.writeFloatLE(value,offset);offset+=4;}
  const metadata={refs:REFS,mesh,stride,frames:frames.map(f=>f.summary),frameSha256:sha256(raw),
    physics:{accepted:{...CONTROL},graded:{...exact,volume:on.report.held[0].volumeRatio,
      normalizedFront:surfaces.lower.normalizedFront,normalizedUp:surfaces.lower.normalizedUp}},
    compressionComplete:false};
  console.log('ENDPOINT_MATCH',JSON.stringify({frameSha256:metadata.frameSha256,graded:metadata.physics.graded,
    compressionComplete:metadata.compressionComplete}));
  return {metadata,raw};
}
module.exports={buildFrames};
