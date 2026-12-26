'use strict';

// Use only in the explicitly granted private Mac presentation slot.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {buildTrack}=require('./track.cjs');
const {assertPin,makeHtml}=require('./bundle.cjs');

if(os.platform()!=='darwin')throw Error('Private package generation requires the authorized Mac slot');
const [output]=process.argv.slice(2);
if(process.argv.length!==3||!path.isAbsolute(output)||path.extname(output)!=='.html')throw Error('Usage: node package.cjs <absolute-private-output.html>');
if(fs.existsSync(output))throw Error('Refusing to overwrite an existing package');
assertPin();
const track=buildTrack(),bundle=makeHtml(track);
fs.writeFileSync(output,bundle.html,{flag:'wx',mode:0o600});
console.log('PRIVATE_PACKAGE',JSON.stringify({bytes:bundle.bytes,trackSha256:bundle.metadata.trackSha256,candidateSha256:bundle.metadata.candidateSha256,physics:bundle.metadata.physics,slider:bundle.metadata.slider}));
