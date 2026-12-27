'use strict';

// Every change to the accepted swatch player, each matched exactly once:
// the words, plus dots on the 36 held waist points and one pixel readout.
module.exports = [
  ['<title>V15 long swatch diagnostic</title>', '<title>V15 reference skirt diagnostic</title>'],
  ['<h1>V15 fixed-pose · long swatch</h1>', '<h1>V15 fixed pose · rough reference skirt</h1>'],
  ['<p>Diagnostic rectangle, fixed top row, free sides and hem. V15 waist +6.47%, bust +4.24%, hip +2.58%. The hold comparison is a maximum swatch displacement of 8.77 mm.</p>',
    `<p>A rough cloth test, not a finished garment or a fit. The left body grows (waist +6.47%, bust +4.24%, hip +2.58%); the right body does not.</p>
<p><b>Pink dots are the 36 waistband points, and they are placed, not simulated.</b> On the left, waistband point movement is 3.0–13.4 mm in total distance, following the body change. The largest skirt difference between the two sides, 15.21 mm, is three rings below them. Some of it comes from the waistband being moved, not from the body pushing the cloth.</p>`],
  ['<span>Moving V15 mesh</span><span>Still V15 mesh</span>', '<span>Growing body</span><span>Unchanged body</span>'],
  ['aria-label="Matched camera views of the moving mesh and still mesh with the long swatch"', 'aria-label="Same camera on the skirt with the growing body, left, and the unchanged body, right"'],
  ['</i>Still swatch</span>', '</i>Skirt, unchanged body</span>'],
  ['</i>Moving swatch</span>', '</i>Skirt, growing body</span>'],
  [`<li>Numerical source <code>8e0db95904526f6ae5c4dc735523d3047dbd7b22</code>, run 52025039102. Common live quiet fork at 8 s.</li>
<li>Previous six-second default settlement failed at 6.37 mm of half-second drift (run 52024225501). The original sportsuit intersected V15 at default (run 52023376357). Existing shoulder and full-motion failures remain.</li>
<li>One-way changing body mesh, fixed rest size, no garment or fit assessment. The numerical checks sample collisions; they do not cover times between samples.</li>
<li>Model metres × 4 solver units. Orthographic camera, common scale and fixed frame; shaded triangle faces, no smoothing. Time starts after identical quiet settling.</li>`,
  `<li>Numerical source <code>0611e39cd5aa01df1e9a2dc9f96f7f6ceddb1891</code>, run 52031699068. Both sides start from the same skirt state after 5.5 s of settling, which is not shown.</li>
<li><b>The original outfit failed.</b> The public sportsuit already overlaps this body at the default shape: first found in run 52023376357, then counted in run 52030678601 as 1,860 crossing pairs in 25 areas, up to 13.62 mm deep. It is not shown here and is not fixed.</li>
<li>This skirt is a helper surface inside the CC0 body file. It started already around the body. It was not designed, sized, put on or approved as clothing.</li>
<li>A waistband left still would be overlapped by the growing body, which is why the dots are moved. Rest size never changes. Cloth settings are not matched to any fabric, and wearability was not tested.</li>
<li>The first reference check, run 52031349149, printed BLOCKED because one of its rules was wrong for tilted rings. That record is kept; the exact replacement passed. The earlier rectangle test failed its six-second settling limit (run 52024225501). Shoulder and full-motion failures remain.</li>
<li>Collisions were checked on samples 0.1 s apart, not between them. One pose, one body change.</li>
<li>Computed and drawn on hosted Linux with software rendering. This skirt has not been computed or drawn on any Mac, where colours of edge pixels may differ.</li>
<li>Orthographic camera, one scale and fixed frame for both sides. Shaded triangle faces, no smoothing.</li>`],
  ['uniform float depth;out vec3 world;', 'uniform float depth,bias;out vec3 world;'],
  ['void main(){world=position;gl_Position=vec4(', 'void main(){world=position;gl_PointSize=5.0;gl_Position=vec4('],
  ['-dot(position,camera)/depth,1.0);}`;', '-dot(position,camera)/depth-bias,1.0);}`;'],
  ['uniform vec3 color;out vec4 frag;\n  void main(){', 'uniform vec3 color;uniform float flatColor;out vec4 frag;\n  void main(){if(flatColor>.5){frag=vec4(color,1.0);return;}'],
  ["'depth','color'].map(", "'depth','color','bias','flatColor'].map("],
  ['cloth=mesh(clothIndex,[.95,.66,.33]);', `cloth=mesh(clothIndex,[.95,.66,.33]);
  const support=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,support);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,Uint16Array.from(meta.support),gl.STATIC_DRAW);
  function dots(){gl.bindBuffer(gl.ARRAY_BUFFER,cloth.positions);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,support);gl.uniform1f(u.bias,.003);gl.uniform1f(u.flatColor,1);gl.uniform3f(u.color,1,.25,.65);gl.drawElements(gl.POINTS,meta.support.length,gl.UNSIGNED_SHORT,0);gl.uniform1f(u.bias,0);gl.uniform1f(u.flatColor,0);}`],
  ["if(mode!=='body')draw(cloth,positions(pane,'cloth'),verify);}", "if(mode!=='body')draw(cloth,positions(pane,'cloth'),verify);if(mode==='full')dots();}"],
  ['  function stop(){state.playing=false;', `  function sample(frame,pane,at){show(frame);render();const a=pixels(),colors=at.map(([x,y])=>{const i=4*(y*2*W+pane*W+x);return [a[i],a[i+1],a[i+2]];});let support=0;for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=4*(y*2*W+pane*W+x);support+=a[i]===255&&a[i+2]>a[i+1]&&a[i+1]<80;}return {colors,support,clock:el('clock').textContent};}
  function stop(){state.playing=false;`],
  ['Object.assign(state,{show,probe,', 'Object.assign(state,{show,sample,probe,'],
];
