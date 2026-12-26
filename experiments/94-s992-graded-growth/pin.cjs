'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const pinned={
  '../90-s985-wall-lift/check.cjs':'7548cbb2b7034bb993a48371759af504e29e7941',
  '../90-s985-wall-lift/physics.js':'61eb9bb9adb4a8fd3c47ae4a09c04417c97fdda0',
  '../91-s986-wall-signal/attached-step.cjs':'5ed18895acc38accfc3ec6b1bbca619f0427e0ed',
  '../91-s986-wall-signal/check.cjs':'d3959377184fe6552dafe5ece2e75b7e7399e873',
  '../91-s986-wall-signal/geometry.cjs':'3abb4fb00804edc12970d0c0adb5e66912fbe97d',
  '../91-s986-wall-signal/metrics.cjs':'f303a2aa4e47e28ba7925991ad7b010c0c500166',
};
for(const [file,expected] of Object.entries(pinned)){
  const data=fs.readFileSync(path.join(__dirname,file));
  const actual=crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
  assert.equal(actual,expected,'Physical reference changed '+file);
}
// The candidate step is byte-identical to the reference after restoring
// just the reused geometry import and the single local growth metric.
const candidate=fs.readFileSync(path.join(__dirname,'attached-step.cjs'),'utf8');
const restored=candidate.replace("require('../91-s986-wall-signal/geometry.cjs')","require('./geometry.cjs')")
  .replace('  const exponent=tet.growthExponents;\n  const scale = exponent ? exponent.map(value=>body.growth**value) :\n    [body.growth**.44,body.growth**.28,body.growth**.28];',
    '  const scale = [body.growth**.44,body.growth**.28,body.growth**.28];');
assert.equal(restored,fs.readFileSync(path.join(__dirname,'../91-s986-wall-signal/attached-step.cjs'),'utf8'));
console.log('PINNED_PHYSICS',require('./candidate.cjs').PHYSICS_REF);
