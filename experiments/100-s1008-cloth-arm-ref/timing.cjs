'use strict';
// Diagnosis only: where the first drawing of the made-up scene spends its time
// on a fresh hosted Mac. Four launches, software and Metal in turn. The time
// limit is printed instead of enforced here, so nothing in this file is a pass.
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const {loadPlayer,seam,browserEdits}=require('./native.cjs');
async function main() {
  const root=path.resolve(process.argv[2]),player=loadPlayer(root),packed=player.synthetic(),{page,meta}=player.makePage(packed,'made-up scene');
  const file=path.join(root,'experiments/98-s1008-cloth-player/browser-check.cjs');
  for(const [i,metal] of [false,true,false,true].entries()){
    let source=fs.readFileSync(file,'utf8');
    for(const [from,to] of browserEdits)if(metal||!from.includes('swiftshader'))source=seam(source,from,to);
    source=seam(source,"    assert.ok(initial.firstVisibleMs<3000,JSON.stringify({gate:'first drawing',ms:initial.firstVisibleMs}));\n",
      "    console.log('TIMING',JSON.stringify({firstDrawMs:initial.firstDrawMs,firstVisibleMs:initial.firstVisibleMs,...await evaluate(\"(()=>{const n=performance.getEntriesByType('navigation')[0],g=document.createElement('canvas').getContext('webgl'),d=g&&g.getExtension('WEBGL_debug_renderer_info');return {responseEnd:n.responseEnd,domInteractive:n.domInteractive,loadEventEnd:n.loadEventEnd,renderer:d&&g.getParameter(d.UNMASKED_RENDERER_WEBGL)};})()\")}));\n");
    const child=new Module(file,module);child.filename=file;child.paths=[];child._compile(source,file);
    const start=performance.now();
    console.log('LAUNCH',i+1,metal?'Metal':'software');
    try{await child.exports.browserCheck(page,meta,player.expected(page,packed.layout),'TIMING');}catch(error){console.log('LATER_CHECK',String(error.message).slice(0,500));}
    console.log('LAUNCH_SECONDS',i+1,((performance.now()-start)/1000).toFixed(1));
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
