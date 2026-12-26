(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();else root.S992PlayerCore=factory();
})(globalThis,function(){
  'use strict';
  const STEP=6;
  function sampleAt(track,tick){
    if(!Number.isFinite(tick))throw new Error('invalid timeline time');
    const first=track.frames[0].tick,last=track.frames.at(-1).tick;
    tick=Math.min(last,Math.max(first,tick));
    const index=Math.min(track.frames.length-1,Math.floor((tick-first)/STEP));
    const a=track.frames[index],b=track.frames[Math.min(index+1,track.frames.length-1)];
    const fraction=b.tick===a.tick?0:(tick-a.tick)/(b.tick-a.tick);
    return {tick,lower:a.tick,upper:b.tick,fraction,
      positions:a.positions.map((value,i)=>value+(b.positions[i]-value)*fraction)};
  }
  function phaseAt(track,tick){
    return track.phases.find((phase,i)=>tick>=phase.start&&(tick<phase.end||i===track.phases.length-1));
  }
  return {STEP,sampleAt,phaseAt};
});
