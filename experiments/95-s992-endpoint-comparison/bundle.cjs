'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

function makeHtml(packet){
  const base=path.join(__dirname,'../91-s986-wall-signal/interactive');
  const player=fs.readFileSync(path.join(base,'player.html'),'utf8');
  const reconstruction=fs.readFileSync(path.join(base,'reconstruct.js'),'utf8');
  const first=player.indexOf('  const vertex='),last=player.indexOf('  function render(){');
  assert.ok(first>=0&&last>first);
  // Reuse the pinned accepted shader, colors, wall, and actual triangle
  // upload. Return only the checksum of the uploaded position buffer.
  const source=player.slice(first,last),drawCall='gl.uniform3fv(uniforms.color,body.color);gl.drawArrays(gl.TRIANGLES,0,index.length);';
  assert.equal(source.split(drawCall).length,2);
  const renderer=source.replace(drawCall,drawCall+'return WallSlider.checksum(expanded);');
  const template=fs.readFileSync(path.join(__dirname,'comparison.html'),'utf8');
  const metadata={...packet.metadata,rendererSha256:crypto.createHash('sha256').update(source).digest('hex')};
  let html=template;
  for(const [placeholder,data] of Object.entries({
    __METADATA__:JSON.stringify(metadata),__FRAMES__:packet.raw.toString('base64'),__CHECKSUM__:reconstruction,__RENDERER__:renderer
  })){
    assert.equal(html.split(placeholder).length,2);
    html=html.replace(placeholder,()=>data);
  }
  const bytes=Buffer.byteLength(html);
  assert.ok(bytes<512*1024);
  return {html,metadata,bytes};
}
module.exports={makeHtml};
