'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const control='../91-s986-wall-signal/interactive/';
const {buildTrack,browserPreflightTrack}=require(control+'track.cjs');
const {assertPin,makeHtml}=require(control+'bundle.cjs');
const {makeShadedHtml,withReadback}=require('./shading.cjs');
const {browserCheck}=require('./browser-check.cjs');

const CONTROL_TRACK='8eefa2fd4e2595057473f0a8b8e5958b6b88b3e40761f665d1cbbdc2e668e984';
const CONTROL_PIN={
  'track.cjs':'44c9a2d46f6bd701287e5bab32ff790c433d70aa',
  'bundle.cjs':'abc2a6d1df8dd58d01045d7d2439dda6c30a6d6a',
  'player.html':'616d00208b8e622bf5cbe2bffedb6c8cfe36f9d0',
  'reconstruct.js':'909dcdae0ab13d7b666fa35d261be49afbc63488',
  'browser-check.cjs':'cbbf460d7db7b8b46c759291cfbb1db3dfcaee39',
};

async function main(){
  assertPin();
  for(const [file,expected] of Object.entries(CONTROL_PIN)){
    const data=fs.readFileSync(path.join(__dirname,control,file));
    const actual=crypto.createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    assert.equal(actual,expected,'Control slider source changed '+file);
  }
  // The original preflight remains before the unchanged physical track build.
  const preflight=browserPreflightTrack();
  await browserCheck(makeShadedHtml(preflight),preflight,true);
  const track=buildTrack(),base=makeHtml(track),shaded=makeShadedHtml(track);
  assert.equal(base.metadata.trackSha256,CONTROL_TRACK,'Regenerated states differ from accepted run');
  assert.deepEqual({...shaded.metadata,playerSha256:base.metadata.playerSha256},base.metadata,
    'Shading changed embedded geometry or interpolation metadata');
  console.log('IN_MEMORY_PACKAGE',JSON.stringify({bytes:shaded.bytes,trackSha256:shaded.metadata.trackSha256,
    physics:shaded.metadata.physics,controlPlayerSha256:base.metadata.playerSha256,
    candidatePlayerSha256:shaded.metadata.playerSha256,filesExported:0}));
  await browserCheck(withReadback(shaded),track);
  console.log('RESULT',JSON.stringify({status:'PASS',firstUnmet:null,filesExported:0,physicalVariation:0}));
}
main().catch(error=>{console.error('FIRST_BLOCKER',JSON.stringify({reason:String(error)}));process.exitCode=1;});
