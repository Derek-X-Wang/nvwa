'use strict';

const assert=require('node:assert/strict');

const PHYSICS_REF='5093c044706b912992eeed5566264223441fa540';
const GEOMETRY={cells:6,lower:{axes:[1,1.05,.85],center:-1.03},
  upper:{axes:[.65,.75,.60],center:.65,springPerArea:5}};
const PROFILE=Object.freeze({amplitude:.18,depthStart:.20,depthEnd:.70,crownStart:.10,crownEnd:.65});
const CONTROL=Object.freeze({front:.364093783023725,up:.7703537050694328,
  frontFraction:.4283456270867354,upFraction:.3851768525347164,
  heightGainFraction:.5356436082002949,projectedFraction:.03435781302367135,
  sagReduction:.5751955308015946,dihedralOn:.08459854688906691,dihedralOff:.10928517601609446,
  normalOn:.08070817053719605,normalOff:.2065065396844109,
  holdDrift:2.6332365946538837e-7,holdSpeed:.000001552674932852084,
  upperMassRiseFraction:.4595950021413861,lowerVolumeRatio:2.98587422723187});
const smoothstep=t=>{
  const u=Math.max(0,Math.min(1,t));
  return u*u*(3-2*u);
};

function prepareGrowthField(scene) {
  // Fixed material field: normalized coordinates come only from the rest
  // tetrahedron. A product of C1 crown tapers ensures every tet with a
  // vertex in the contact crown has exactly the original local metric.
  const lower=scene.bodies[0], {axes,center}=GEOMETRY.lower;
  let volumeWeightedWeight=0, maxWeight=0, changed=0, crownTets=0, anchorTets=0;
  let modifiedVolume=0, crownVolume=0, maxDetError=0, totalTarget=0;
  const anchors=new Set(lower.anchors);
  for(const tet of lower.tets){
    const rest=tet.ids.map(i=>lower.rest[i]);
    const x=rest.map(p=>(p[0]-center)/axes[0]);
    const z=rest.reduce((sum,p)=>sum+p[2]/axes[2],0)/4;
    const front=smoothstep((z-PROFILE.depthStart)/(PROFILE.depthEnd-PROFILE.depthStart));
    const crown=x.reduce((w,v)=>w*smoothstep((PROFILE.crownEnd-v)/(PROFILE.crownEnd-PROFILE.crownStart)),1);
    const weight=front*crown, delta=PROFILE.amplitude*weight;
    tet.growthExponents=Object.freeze([.44,.28-delta,.28+delta]);
    assert.ok(weight>=0&&weight<=1);
    if(x.some(v=>v>=PROFILE.crownEnd)){
      crownTets++;crownVolume+=tet.volume;
      assert.equal(delta,0,'Crown growth field changed');
    }
    if(tet.ids.some(i=>anchors.has(i))){
      anchorTets++;
      assert.equal(delta,0,'Fixed attachment neighborhood growth changed');
    }
    if(weight>0){changed++;modifiedVolume+=tet.volume;}
    maxWeight=Math.max(maxWeight,weight);
    volumeWeightedWeight+=tet.volume*weight;
    const determinant=tet.growthExponents.reduce((product,e)=>product*3**e,1);
    maxDetError=Math.max(maxDetError,Math.abs(determinant/3-1));
    totalTarget+=tet.volume*determinant;
  }
  assert.ok(changed>0&&crownTets>0&&anchorTets>0&&maxWeight>.5);
  assert.ok(maxDetError<1e-12&&Math.abs(totalTarget/(3*lower.volume)-1)<1e-12);
  // The upper follows the unchanged original growth metric with target 1.
  assert.ok(scene.bodies[1].tets.every(t=>t.growthExponents===undefined));
  return {profile:PROFILE,totalTets:lower.tets.length,changed,crownTets,anchorTets,
    modifiedVolumeFraction:modifiedVolume/lower.volume,crownVolumeFraction:crownVolume/lower.volume,
    volumeWeightedWeight:volumeWeightedWeight/lower.volume,maxWeight,
    volumeWeightedDepthExponent:.28+PROFILE.amplitude*volumeWeightedWeight/lower.volume,
    maxDepthExponent:.28+PROFILE.amplitude*maxWeight,maxDetError,totalTargetVolumeRatio:totalTarget/lower.volume};
}

module.exports={PHYSICS_REF,GEOMETRY,PROFILE,CONTROL,prepareGrowthField};
