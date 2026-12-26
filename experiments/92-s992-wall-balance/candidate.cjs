'use strict';

// One fixed candidate declared before execution. World X is vertical, Z is
// wall-normal; the exponents sum to one so det(G) equals the volume target.
const PHYSICS_REF='5093c044706b912992eeed5566264223441fa540';
const SLIDER_REF='44beb4b23568127c0550013433bdbe42cff70d7e';
const GROWTH_EXPONENTS=Object.freeze([.38,.28,.34]);
const SHEAR=Object.freeze({lower:200,upper:12});
const GEOMETRY={cells:8,lower:{axes:[1,1.05,.85],center:-1.03},
  upper:{axes:[.65,.75,.60],center:.65,springPerArea:7.5}};
const CONTROL=Object.freeze({front:.364093783023725,up:.7703537050694328,
  frontFraction:.4283456270867354,upFraction:.3851768525347164,
  heightGainFraction:.5356436082002949,projectedFraction:.03435781302367135,
  sagReduction:.5751955308015946});

module.exports={PHYSICS_REF,SLIDER_REF,GROWTH_EXPONENTS,SHEAR,GEOMETRY,CONTROL};
