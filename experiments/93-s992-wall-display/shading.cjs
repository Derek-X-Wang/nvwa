'use strict';

// Import the exact accepted track packer and player template. The only
// production rendering change is the curved-body facet weight.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {makeHtml}=require('../91-s986-wall-signal/interactive/bundle.cjs');

const TEMPLATE=path.join(__dirname,'../91-s986-wall-signal/interactive/player.html');
const BASE_DRAW='draw(body,positions.subarray(offset,next),.22)';
const SMOOTH_DRAW='draw(body,positions.subarray(offset,next),0)';
const sha256=v=>crypto.createHash('sha256').update(v).digest('hex');

function replaceOnce(source,before,after) {
  assert.equal(source.split(before).length,2,'Expected exactly one source match: '+before);
  return source.replace(before,after);
}

function makeShadedHtml(track) {
  const base=makeHtml(track);
  const template=fs.readFileSync(TEMPLATE,'utf8');
  assert.equal(sha256(template),base.metadata.playerSha256);
  const changed=replaceOnce(template,BASE_DRAW,SMOOTH_DRAW);
  const metadata={...base.metadata,playerSha256:sha256(changed)};
  let html=replaceOnce(base.html,BASE_DRAW,SMOOTH_DRAW);
  html=replaceOnce(html,JSON.stringify(base.metadata),JSON.stringify(metadata));
  const bytes=Buffer.byteLength(html);
  assert.ok(bytes<512*1024);
  return {html,metadata,bytes};
}

// Test-only instrumentation, added to the in-memory browser document.
// Compare actual WebGL uploads and pixels from two consecutive draws of
// the identical view and reconstructed slider stop. No image leaves Chrome.
function withReadback(bundle) {
  let html=replaceOnce(bundle.html,'function render(){','function render(facetOverride=0){');
  html=replaceOnce(html,SMOOTH_DRAW,'draw(body,positions.subarray(offset,next),facetOverride)');
  html=replaceOnce(html,'gl.uniform3fv(uniforms.color,body.color);gl.drawArrays(gl.TRIANGLES,0,index.length);',
    `if(status.auditBuffers){
      const first=new Map();let sum=0,count=0,max=0;
      for(let i=0;i<index.length;i++){
        const n=normal.subarray(3*i,3*i+3),old=first.get(index[i]);
        if(old){
          const difference=Math.hypot(n[0]-old[0],n[1]-old[1],n[2]-old[2]);
          sum+=difference*difference;count++;max=Math.max(max,difference);
        }else first.set(index[i],n);
      }
      status.auditBuffers.push({positionHash:WallSlider.checksum(expanded),vertices:index.length,
        normalRms:Math.sqrt(sum/Math.max(1,count)),normalMax:max});
    }
    gl.uniform3fv(uniforms.color,body.color);gl.drawArrays(gl.TRIANGLES,0,index.length);`);
  html=replaceOnce(html,'new ResizeObserver(()=>render()).observe(canvas);',
    `new ResizeObserver(()=>render()).observe(canvas);
  window.wallShadingReadback=()=>{
    const w=canvas.width,h=canvas.height;
    function capture(facet){
      status.auditBuffers=[];
      render(facet);
      const pixels=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const frame={pixels,buffers:status.auditBuffers,checksum:status.checksum};
      delete status.auditBuffers;
      return frame;
    }
    const control=capture(.22),candidate=capture(0);
    function classify(p,i){
      const r=p[4*i],g=p[4*i+1],b=p[4*i+2];
      if(b>85&&b>1.6*r&&g>1.3*r)return 1;
      if(r>100&&r>1.2*g&&r>1.3*b)return 2;
      return 0;
    }
    function luminance(p,i){return .2126*p[4*i]+.7152*p[4*i+1]+.0722*p[4*i+2];}
    const masks=new Uint8Array(w*h),stats=[null,
      {pixels:0,changed:0,edges:0,controlSquared:0,candidateSquared:0},
      {pixels:0,changed:0,edges:0,controlSquared:0,candidateSquared:0}];
    let colorMaskDisagreements=0;
    for(let i=0;i<w*h;i++){
      const a=classify(control.pixels,i),b=classify(candidate.pixels,i);
      if(a!==b)colorMaskDisagreements++;
      if(a===b)masks[i]=a;
    }
    // Compare adjacent-pixel luminance gradients only in the shared color
    // interiors, away from mask edges. This is a shading diagnostic.
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,group=masks[i];
      if(!group||[i-1,i+1,i-w,i+w].some(j=>masks[j]!==group))continue;
      const v=stats[group];v.pixels++;
      if([0,1,2].some(c=>control.pixels[4*i+c]!==candidate.pixels[4*i+c]))v.changed++;
      for(const j of [i+1,i+w]){
        if(masks[j]!==group)continue;
        v.edges++;
        v.controlSquared+=(luminance(control.pixels,i)-luminance(control.pixels,j))**2;
        v.candidateSquared+=(luminance(candidate.pixels,i)-luminance(candidate.pixels,j))**2;
      }
    }
    if(gl.getError()!==gl.NO_ERROR)throw Error('Readback GL error');
    return {target:status.size,view:status.view,width:w,height:h,colorMaskDisagreements,
      control:{checksum:control.checksum,buffers:control.buffers},
      candidate:{checksum:candidate.checksum,buffers:candidate.buffers},
      interior:stats.slice(1).map(v=>({pixels:v.pixels,changed:v.changed,edges:v.edges,
        controlGradientRms:Math.sqrt(v.controlSquared/v.edges),
        candidateGradientRms:Math.sqrt(v.candidateSquared/v.edges)}))};
  };`);
  return {...bundle,html,bytes:Buffer.byteLength(html)};
}

module.exports={makeShadedHtml,withReadback};
