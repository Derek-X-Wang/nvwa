/* Fixed-camera offline WebGL replay. No network, no dependencies. */
(function(){
  'use strict';
  const api=DollCloth,{fromLocal,bodyAt,add,sub,scale,dot,cross,unit,mix,DT}=api;
  const $=id=>document.getElementById(id),canvas=$('scene'),gl=canvas.getContext('webgl',{alpha:false,antialias:true});
  if(!gl){$('stage').textContent='WebGL unavailable in this browser.';return;}
  const vertex=`attribute vec3 position; attribute vec3 normal;
    uniform vec3 right, up; uniform mediump vec3 view; uniform vec2 size; uniform vec3 center;
    varying mediump vec3 n; void main(){vec3 p=position-center;
    gl_Position=vec4(dot(p,right)*size.x,dot(p,up)*size.y,-dot(p,view)*0.15,1.0);n=normal;}`;
  const fragment=`precision mediump float; varying mediump vec3 n; uniform vec3 color; uniform mediump vec3 view;
    void main(){vec3 nn=normalize(n); if(dot(nn,view)<0.0)nn=-nn;
    float light=.59+.34*max(dot(nn,normalize(vec3(-.45,.85,.65))),0.0)+.07*max(dot(nn,normalize(vec3(.6,.2,-.5))),0.0);
    gl_FragColor=vec4(color*light,1.0);}`;
  function shader(type,source){
    const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(`Shader compilation failed: ${gl.getShaderInfoLog(s)}`);
    return s;
  }
  let program;
  try {
    program=gl.createProgram();
    gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(`Program link failed: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
  } catch(error) {
    $('stage').textContent=`WebGL initialization failed: ${error.message}`;
    console.error(error);
    return;
  }
  const uniform=name=>gl.getUniformLocation(program,name),attribute=name=>gl.getAttribLocation(program,name);
  const pBuffer=gl.createBuffer(),nBuffer=gl.createBuffer(),iBuffer=gl.createBuffer();
  const view=unit([.31,.08,1]),right=unit([1,0,-.31]),up=cross(view,right);
  gl.uniform3fv(uniform('right'),right);gl.uniform3fv(uniform('up'),up);gl.uniform3fv(uniform('view'),view);gl.uniform3fv(uniform('center'),[0,-.22,0]);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(.97,.957,.936,1);
  function draw(positions,normals,indices,color,mode=gl.TRIANGLES){
    gl.uniform3fv(uniform('color'),color);
    for(const [buffer,data,name] of [[pBuffer,positions,'position'],[nBuffer,normals,'normal']]){
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.DYNAMIC_DRAW);
      const attr=attribute(name);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,3,gl.FLOAT,false,0,0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,iBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.DYNAMIC_DRAW);
    gl.drawElements(mode,indices.length,gl.UNSIGNED_SHORT,0);
  }
  const LAT=24,LON=36,sphere=[],sphereFaces=[];
  for(let i=0;i<=LAT;i++)for(let j=0;j<=LON;j++){
    const phi=Math.PI*i/LAT,theta=2*Math.PI*j/LON;
    sphere.push([Math.sin(phi)*Math.cos(theta),Math.cos(phi),Math.sin(phi)*Math.sin(theta)]);
    if(i<LAT&&j<LON){const a=i*(LON+1)+j,b=a+LON+1;sphereFaces.push(a,b,a+1,a+1,b,b+1);}
  }
  function drawBody(tick){
    for(const body of bodyAt(tick)){
      const p=[],n=[];
      for(const s of sphere){p.push(...fromLocal(s,body));n.push(...unit(s.reduce((v,x,i)=>add(v,scale(body.a[i],x/body.radii[i])),[0,0,0])));}
      draw(p,n,sphereFaces,[.78,.755,.704]);
    }
  }
  let topology=null;
  const frames=[],summaries=[];
  let recording=true,playing=false,startTime=0,startFrame=0,current=0;
  const baked=typeof DollReplayData!=='undefined';
  let sampleTicks=baked?null:DollAudit.SAMPLE;
  const evidence={mode:baked?'baked':'live',sampleCount:0,solveCalls:0,firstPaintMs:null,readyMs:null};
  window.DollReplayEvidence=evidence;
  function normalsFor(positions,faces){
    const normal=Array.from({length:positions.length/3},()=>[0,0,0]);
    const p=v=>positions.slice(v*3,v*3+3);
    for(const f of faces){const n=cross(sub(p(f[1]),p(f[0])),sub(p(f[2]),p(f[0])));for(const v of f)normal[v]=add(normal[v],n);}
    return normal.flatMap(unit);
  }
  const stageAt=tick=>tick<=300?'Static gravity + settling':tick<=660?'Slow turn + settling':'Arm raise + settling';
  function sample(index){
    index=Math.max(0,Math.min(frames.length-1,index));
    const i=Math.floor(index),a=frames[i],b=frames[Math.min(i+1,frames.length-1)],t=index-i;
    const tick=a.metric.tick+(b.metric.tick-a.metric.tick)*t;
    const positions=a.positions.map((x,k)=>x+(b.positions[k]-x)*t);
    return {tick,positions,metric:a.metric,stage:stageAt(tick)};
  }
  function paint(index){
    if(!frames.length)return;
    current=Math.max(0,Math.min(frames.length-1,index));
    const {tick,positions,metric:f,stage}=sample(current);
    const dpr=Math.min(2,window.devicePixelRatio||1),w=Math.round(canvas.clientWidth*dpr),h=Math.round(canvas.clientHeight*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);gl.uniform2fv(uniform('size'),[2/4.12*h/w,2/4.12]);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    drawBody(tick);
    const normals=normalsFor(positions,topology.faces);
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,1);
    draw(positions,normals,topology.faces.flat(),[.34,.59,.55]);gl.disable(gl.POLYGON_OFFSET_FILL);
    const rim=[topology.neck,topology.hem,...topology.cuffs].flatMap(ids=>ids.flatMap((v,k)=>[v,ids[(k+1)%ids.length]]));
    draw(positions,normals,[...topology.seams.flat(),...rim],[.20,.39,.36],gl.LINES);
    $('time').value=String(Math.round(current));$('clock').textContent=(tick*DT).toFixed(2)+' s';
    $('body').textContent=f.solid.faces.crossings;$('self').textContent=f.self.transverse+f.self.coplanar;
    $('neck').textContent=f.neck.delta[1].toFixed(3);$('hem').textContent=f.hem.delta[1].toFixed(3);$('speed').textContent=f.meanSpeed.toFixed(3);
    if(!recording)$('stage').textContent=stage;
    if(evidence.firstPaintMs===null){if(baked)gl.finish();evidence.firstPaintMs=performance.now();}
  }
  function ready(){
    recording=false;
    evidence.sampleCount=frames.length;
    $('result').textContent=summaries.map(s=>`${s.name}: ${s.pass?'PASS':'STOP'} · ${s.firstFailure?`${s.firstFailure.reason} at ${s.firstFailure.seconds.toFixed(2)} s`:`settled: ${s.settled}`}`).join('\n');
    paint(0);
    $('play').disabled=false;$('time').disabled=false;
    evidence.readyMs=performance.now();
  }
  const iterator=baked?null:DollAudit.replay();
  function generate(){
    try{
      evidence.solveCalls++;
      const item=iterator.next();
      if(item.done){
        ready();return;
      }
      const e=item.value;
      if(!topology)topology=e.doll;
      if(e.frame){frames.push({positions:Array.from(e.doll.positions),metric:e.frame});$('time').max=String(frames.length-1);$('stage').textContent=`Generating staged replay · ${e.frame.seconds.toFixed(2)} s`;if(frames.length===1)paint(0);}
      else summaries.push(e.summary);
      setTimeout(generate,0);
    }catch(error){$('stage').textContent=`Replay stopped: ${error.message}`;}
  }
  async function loadBaked(){
    try{
      const data=await DollReplayData.load();
      topology=data.topology;sampleTicks=data.sampleTicks;
      frames.push(...data.frames);summaries.push(...data.summaries);
      $('time').max=String(frames.length-1);
      ready();
    }catch(error){$('stage').textContent='Replay data rejected: '+(error instanceof Error?error.message:'invalid payload');}
  }
  function animate(now){
    if(!playing)return;
    if(!startTime)startTime=now;
    const next=startFrame+(now-startTime)/1000/(sampleTicks*DT);
    paint(next);
    if(next>=frames.length-1){playing=false;$('play').textContent='Replay';return;}
    requestAnimationFrame(animate);
  }
  $('play').onclick=()=>{
    if(playing){playing=false;$('play').textContent='Play';return;}
    if(current>=frames.length-1)current=0;
    startFrame=current;startTime=0;playing=true;$('play').textContent='Pause';requestAnimationFrame(animate);
  };
  $('time').oninput=()=>{playing=false;$('play').textContent='Play';paint(Number($('time').value));};
  window.addEventListener('resize',()=>paint(current));
  if(baked)loadBaked();else setTimeout(generate,0);
})();
