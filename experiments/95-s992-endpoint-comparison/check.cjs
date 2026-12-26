'use strict';
const {buildFrames}=require('./frames.cjs');
const {makeHtml}=require('./bundle.cjs');
const {browserCheck}=require('./browser-check.cjs');
async function main(){
  const bundle=makeHtml(buildFrames());
  console.log('IN_MEMORY_COMPARISON',JSON.stringify({bytes:bundle.bytes,frameSha256:bundle.metadata.frameSha256,
    rendererSha256:bundle.metadata.rendererSha256,filesExported:0}));
  await browserCheck(bundle);
  console.log('RESULT',JSON.stringify({status:'PASS',compressionComplete:false,filesExported:0}));
}
main().catch(error=>{console.error('FIRST_BLOCKER',JSON.stringify({reason:String(error)}));process.exitCode=1;});
