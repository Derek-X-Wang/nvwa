/* Same fixed projection, material color and lighting as S955; optional rest-space knit texture. */
(function(root){
  'use strict';
  const {fromLocal,bodyAt,add,sub,scale,dot,cross,unit}=root.DollCloth;
  root.SleeveRenderer=function(canvas,isKnit=false,bodySpec=null,returnArm=true,solid=false){
    const gl=canvas.getContext('webgl',{alpha:false,antialias:true});
    if(!gl)throw new Error('WebGL unavailable in this browser.');
    const vertex=`attribute vec3 position; attribute vec3 normal; attribute vec3 fabric;
      uniform vec3 right, up; uniform mediump vec3 view; uniform vec2 size; uniform vec3 center;
      varying mediump vec3 n; varying mediump vec3 weave; void main(){vec3 p=position-center;
      gl_Position=vec4(dot(p,right)*size.x,dot(p,up)*size.y,-dot(p,view)*0.15,1.0);n=normal;weave=fabric;}`;
    const fragment=`precision mediump float; varying mediump vec3 n; varying mediump vec3 weave; uniform vec3 color; uniform mediump vec3 view; uniform float knit;
      void main(){vec3 nn=normalize(n); if(dot(nn,view)<0.0)nn=-nn;
      float light=.59+.34*max(dot(nn,normalize(vec3(-.45,.85,.65))),0.0)+.07*max(dot(nn,normalize(vec3(.6,.2,-.5))),0.0);
      // Fixed rest-space stitches move with the cloth; no screen-space overlay.
      float wale=cos(weave.x*95.0+weave.z*38.0+0.65*sin(weave.y*142.0));
      float course=cos(weave.y*142.0);
      float textureShade=1.0+knit*(0.075*wale+0.035*course);
      gl_FragColor=vec4(color*light*textureShade,1.0);}`;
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
      throw new Error(`WebGL initialization failed: ${error.message}`);
    }
    const uniform=name=>gl.getUniformLocation(program,name),attribute=name=>gl.getAttribLocation(program,name);
    const pBuffer=gl.createBuffer(),nBuffer=gl.createBuffer(),fabricBuffer=gl.createBuffer(),iBuffer=gl.createBuffer();
    const view=unit([.31,.08,1]),right=unit([1,0,-.31]),up=cross(view,right);
    gl.uniform3fv(uniform('right'),right);gl.uniform3fv(uniform('up'),up);gl.uniform3fv(uniform('view'),view);gl.uniform3fv(uniform('center'),[0,-.22,0]);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(.97,.957,.936,1);
    function draw(positions,normals,indices,color,mode=gl.TRIANGLES,rest=null){
      gl.uniform3fv(uniform('color'),color);
      gl.uniform1f(uniform('knit'),isKnit&&rest?1:0);
      for(const [buffer,data,name] of [[pBuffer,positions,'position'],[nBuffer,normals,'normal'],[fabricBuffer,rest||positions,'fabric']]){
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
      for(const body of bodyAt(tick,returnArm,bodySpec)){
        const p=[],n=[];
        for(const s of sphere){p.push(...fromLocal(s,body));n.push(...unit(s.reduce((v,x,i)=>add(v,scale(body.a[i],x/body.radii[i])),[0,0,0])));}
        draw(p,n,sphereFaces,[.78,.755,.704]);
      }
    }
    function normalsFor(positions,faces){
      const normal=Array.from({length:positions.length/3},()=>[0,0,0]);
      const p=v=>positions.slice(v*3,v*3+3);
      for(const f of faces){const n=cross(sub(p(f[1]),p(f[0])),sub(p(f[2]),p(f[0])));for(const v of f)normal[v]=add(normal[v],n);}
      return normal.flatMap(unit);
    }
    return function paint(tick,positions,topology){
      const dpr=Math.min(2,window.devicePixelRatio||1),w=Math.round(canvas.clientWidth*dpr),h=Math.round(canvas.clientHeight*dpr);
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      gl.viewport(0,0,w,h);gl.uniform2fv(uniform('size'),[2/4.12*h/w,2/4.12]);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      drawBody(tick);
      const normals=normalsFor(positions,topology.faces);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,1);
      draw(positions,normals,topology.faces.flat(),[.34,.59,.55],gl.TRIANGLES,topology.rest);gl.disable(gl.POLYGON_OFFSET_FILL);
      if(!solid){
        const rim=[topology.neck,topology.hem,...topology.cuffs].flatMap(ids=>ids.flatMap((v,k)=>[v,ids[(k+1)%ids.length]]));
        draw(positions,normals,[...topology.seams.flat(),...rim],[.20,.39,.36],gl.LINES);
      }
    };
  };
})(globalThis);
