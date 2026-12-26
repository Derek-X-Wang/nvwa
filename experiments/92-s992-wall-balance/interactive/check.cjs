'use strict';

const {buildTrack,browserPreflightTrack}=require('./track.cjs');
const {assertPin,makeHtml}=require('./bundle.cjs');
const {browserCheck}=require('./browser-check.cjs');

async function main(){
  assertPin();
  const preflight=browserPreflightTrack();
  await browserCheck(makeHtml(preflight),preflight,true);
  const track=buildTrack(),bundle=makeHtml(track);
  console.log('IN_MEMORY_PACKAGE',JSON.stringify({bytes:bundle.bytes,trackSha256:bundle.metadata.trackSha256,candidateSha256:bundle.metadata.candidateSha256,physics:bundle.metadata.physics,slider:bundle.metadata.slider,filesExported:0}));
  await browserCheck(bundle,track);
  console.log('RESULT',JSON.stringify({status:'PASS',firstUnmet:null,filesExported:0}));
}

main().catch(error=>{console.error('FIRST_BLOCKER',JSON.stringify({reason:String(error)}));process.exitCode=1;});
