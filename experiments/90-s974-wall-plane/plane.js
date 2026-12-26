// Loaded after the exact retained synthetic physics source. One passive upper
// body, same rest mesh and mounts; a rigid frictionless plate faces the wall.
const PLANE_RATE=.15, CLEARANCE=.02, LOW=.05, DEEP=.30;
function createPlaneScene(h){
  const body=makeBody(1),height=bounds(body.rest)[2][1];
  return {body,h,height,position:height*(1+CLEARANCE),tick:0,minJ:1,last:null};
}
function planeLoads(body){
  return {...newLoads([body])[0],elastic:body.x.map(zero),anchor:body.x.map(zero)};
}
function projectPlane(body,position,loads,scale){
  for(let i=0;i<body.x.length;i++){
    const penetration=body.x[i][2]-position;
    if(penetration<=0)continue;
    if(!body.inv[i])throw Error('Rigid plane conflicts with a fixed mount');
    loads.contact[i][2]-=penetration/(body.inv[i]*scale);
    body.x[i][2]=position;
  }
}
// Same XPBD update as retained elastic(), additionally record the virtual
// force at every node, including the fixed nodes with zero inverse mass.
function planeElastic(body,tet,dev,lambda,h,loads){
  const {value,g,stiffness}=elasticData(body,tet,dev);
  if(dev&&value===0)return 0;
  const alpha=1/(stiffness*h*h);
  const denominator=alpha+g.reduce((s,v,k)=>s+body.inv[tet.ids[k]]*dot(v,v),0);
  const dl=(-value-alpha*lambda)/denominator;
  for(let k=0;k<4;k++){
    const i=tet.ids[k],force=mul(g[k],dl/(h*h));
    loads.elastic[i]=add(loads.elastic[i],force);
    if(!body.inv[i])loads.anchor[i]=sub(loads.anchor[i],force);
    body.x[i]=add(body.x[i],mul(g[k],body.inv[i]*dl));
  }
  return lambda+dl;
}
function planeGeometry(scene){
  const body=scene.body,geometry=measure({bodies:[body]}),extent=bounds(body.x);
  return {...geometry,height:extent[2][1]-extent[2][0],gap:scene.position-extent[2][1],
    wallGap:extent[2][0],maxRestDisplacement:geometry.bodies[0].residual};
}
function planeStep(scene,target){
  const start=performance.now(),body=scene.body,h=scene.h;
  const prior={x:body.x.map(p=>[...p]),v:body.v.map(p=>[...p]),position:scene.position};
  const position=scene.position+clamp(target-scene.position,-PLANE_RATE*scene.height*h,PLANE_RATE*scene.height*h);
  const loads=planeLoads(body);
  let minJ=Infinity;
  try{
    const predicted=prior.x.map((p,i)=>body.inv[i]?add(p,mul(prior.v[i],h)):[...body.rest[i]]);
    body.x=predicted.map(p=>[...p]);
    scene.position=position;
    let t=tetReport(body);minJ=Math.min(minJ,t.minJ);
    if(t.minJ<=MIN_J)throw Error('Invalid prediction J='+t.minJ);
    const lambda=body.tets.map(()=>[0,0]);
    for(let sweep=0;sweep<SWEEPS;sweep++){
      for(let k=0;k<body.tets.length;k++){
        const i=(sweep+scene.tick)%2?body.tets.length-1-k:k;
        const tet=body.tets[i],l=lambda[i];
        l[0]=planeElastic(body,tet,false,l[0],h,loads);
        l[1]=planeElastic(body,tet,true,l[1],h,loads);
      }
      projectWall(body,loads,h*h);
      projectPlane(body,position,loads,h*h);
      t=tetReport(body);minJ=Math.min(minJ,t.minJ);
      if(t.minJ<=MIN_J)throw Error('Invalid corrected tet at sweep '+(sweep+1)+' J='+t.minJ);
    }
    body.v=body.x.map((p,i)=>mul(sub(p,prior.x[i]),Math.exp(-8*h)/h));
    const geometry=planeGeometry(scene);validate(geometry,false);
    if(geometry.gap< -1e-9)throw Error('Rigid plane penetration '+geometry.gap);
    // Prediction/correction momentum ledger: the individual projected force
    // increments sum to m*(x_final-x_predicted)/h² at free nodes, and zero
    // at fixed nodes including their virtual support. Report this separately
    // from independent final-strain equilibrium.
    let ledgerError=0,ledgerScale=1;
    for(let i=0;i<body.x.length;i++){
      const actual=add(add(loads.elastic[i],loads.anchor[i]),add(loads.wall[i],loads.contact[i]));
      const expected=mul(sub(body.x[i],predicted[i]),body.mass[i]/(h*h));
      ledgerError=Math.max(ledgerError,norm(sub(actual,expected)));
      ledgerScale=Math.max(ledgerScale,norm(actual),norm(expected));
      if(loads.contact[i][0]!==0||loads.contact[i][1]!==0||loads.contact[i][2]>0||loads.wall[i][2]<0)
        throw Error('Invalid frictionless unilateral load');
    }
    const ledgerRatio=ledgerError/ledgerScale;
    if(ledgerRatio>1e-8)throw Error('Projection ledger mismatch '+ledgerRatio);
    scene.tick++;scene.minJ=Math.min(scene.minJ,minJ);
    scene.last={geometry,loads,ledgerRatio,ms:performance.now()-start};
    return scene.last;
  }catch(error){
    body.x=prior.x;body.v=prior.v;scene.position=prior.position;
    throw Error('Attempted displacement '+(1-position/scene.height)+': '+error.message);
  }
}
function supportReport(scene,loads){
  const body=scene.body,elastic=elasticState(body);
  const staticAnchor=body.x.map((p,i)=>body.inv[i]?zero():mul(add(add(elastic.force[i],loads.contact[i]),loads.wall[i]),-1));
  const external=body.x.map((p,i)=>add(add(loads.contact[i],loads.wall[i]),staticAnchor[i]));
  const freeResidual=body.x.map((p,i)=>add(elastic.force[i],external[i]));
  const internal=loadSum(body.x,elastic.force),contact=loadSum(body.x,loads.contact),wall=loadSum(body.x,loads.wall),anchor=loadSum(body.x,staticAnchor);
  const net=loadSum(body.x,external),residual=loadSum(body.x,freeResidual);
  const forceScale=Math.max(1,contact.forceL1+wall.forceL1+anchor.forceL1);
  const torqueScale=Math.max(1,contact.torqueL1+wall.torqueL1+anchor.torqueL1);
  const projectedAnchor=loadSum(body.x,loads.anchor);
  const projectedInternal=loadSum(body.x,loads.elastic);
  const projectedExternal=loadSum(body.x,body.x.map((p,i)=>add(add(loads.contact[i],loads.wall[i]),loads.anchor[i])));
  return {energy:elastic.energy,internal,contact,wall,anchor,net,residual,
    forceRatio:norm(net.force)/forceScale,torqueRatio:norm(net.torque)/torqueScale,
    nodalRatio:residual.forceL1/Math.max(1,internal.forceL1+forceScale),
    maxSpeed:Math.max(...body.v.map(norm)),
    maxContactLiftOffForce:Math.max(...loads.contact.map((f,i)=>scene.position-body.x[i][2]>1e-8?norm(f):0)),
    maxWallLiftOffForce:Math.max(...loads.wall.map((f,i)=>body.x[i][2]>1e-8?norm(f):0)),
    projectedAnchor,projectedInternal,projectedExternal,
    planeLoadedNodes:loads.contact.filter(f=>f[2]<0).length,wallLoadedNodes:loads.wall.filter(f=>f[2]>0).length};
}
