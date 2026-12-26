'use strict';
// Run only during the explicitly authorized Mac presentation slot.
// The output is a private local HTML file containing checked Float64 tracks.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const {select,LEVELS,STEPS,H}=require('./check.cjs');
if(os.platform()!=='darwin')throw Error('Private playback packaging requires the Mac slot');
const [level,output]=process.argv.slice(2),peak=Number(level);
if(process.argv.length!==4||!LEVELS.includes(peak)||!path.isAbsolute(output)||path.extname(output)!=='.html'){
  throw Error('Usage: node package.cjs <hosted-passing-peak> <absolute-private-output.html>');
}
if(fs.existsSync(output))throw Error('Refusing to overwrite an existing replay');
const result=select([peak],true);
if(!result)throw Error('Mac replay failed its dynamic gate; no playback written');
const {mesh,frames,rows}=result.on;
const stride=frames[0].length;
const track=Buffer.alloc(frames.length*stride*8);
for(let i=0;i<frames.length;i++){
  if(frames[i].length!==stride)throw Error('Inconsistent frame shape');
  for(let j=0;j<stride;j++)track.writeDoubleLE(frames[i][j],(i*stride+j)*8);
}
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const metadata={mesh:mesh.map(m=>({count:m.ids.length,triangles:m.triangles})),rows,steps:STEPS,h:H,peak,
  sourceSha256:sha256(fs.readFileSync(path.join(__dirname,'physics.js'))),trackSha256:sha256(track)};
const template=fs.readFileSync(path.join(__dirname,'replay.html'),'utf8');
if(!template.includes('__METADATA__')||!template.includes('__TRACKS__'))throw Error('Missing replay placeholders');
const html=template.replace('__METADATA__',JSON.stringify(metadata)).replace('__TRACKS__',track.toString('base64'));
fs.writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('PRIVATE_REPLAY',JSON.stringify({output,bytes:Buffer.byteLength(html),frames:frames.length,peak,trackSha256:metadata.trackSha256,sourceSha256:metadata.sourceSha256}));
