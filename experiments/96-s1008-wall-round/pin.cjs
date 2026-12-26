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
  '../94-s992-graded-growth/attached-step.cjs':'48e04e0b91fb73c76b0b327fa705f7a7330a4f23',
  '../94-s992-graded-growth/balance-metrics.cjs':'2a18b53f789421ed0a6cd3c9d851daeb95a44622',
  '../94-s992-graded-growth/candidate.cjs':'ee10d41d89b45d2ef35a37e39ab1e6861ba951fc',
  '../94-s992-graded-growth/pin.cjs':'2b98c9bf10f38e42a95c7f2f91869d2ce6ad0d9d',
};
for(const [file,expected] of Object.entries(pinned)){
  const data=fs.readFileSync(path.join(__dirname,file));
  const actual=crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
  assert.equal(actual,expected,'Pinned source changed '+file);
}
// The step differs from the pinned graded step only by reading the upper
// shear stiffness from the body. The bulk (volume) stiffness stays literal.
const step=fs.readFileSync(path.join(__dirname,'attached-step.cjs'),'utf8');
assert.equal(step.split('body.shear').length,2);
assert.equal(step.replace('(body.side<0?200:body.shear)','(body.side<0?200:15)'),
  fs.readFileSync(path.join(__dirname,'../94-s992-graded-growth/attached-step.cjs'),'utf8'));
console.log('PINNED',JSON.stringify({graded:'361a25e64f0f89ae67369a6752a179f39d234362',old:'5093c044706b912992eeed5566264223441fa540'}));
