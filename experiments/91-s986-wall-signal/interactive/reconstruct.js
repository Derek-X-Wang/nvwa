'use strict';

// This exact source is embedded in the offline page and imported by the audit.
(function (root) {
  function reconstruct(samples, targets, stride, target) {
    if (!Number.isFinite(target) || target < targets[0] || target > targets[targets.length-1]) {
      throw Error('Size outside the checked interval');
    }
    let right = 1;
    while (right < targets.length-1 && target > targets[right]) right++;
    const left = right-1, fraction = (target-targets[left])/(targets[right]-targets[left]);
    const positions = new Float32Array(stride);
    for (let i=0;i<stride;i++) {
      const a=samples[left*stride+i], b=samples[right*stride+i];
      positions[i]=a+(b-a)*fraction;
    }
    return positions;
  }

  function checksum(positions) {
    const data=new Uint32Array(positions.buffer,positions.byteOffset,positions.length);
    let hash=2166136261;
    for (const value of data) hash=Math.imul(hash^value,16777619);
    return (hash>>>0).toString(16).padStart(8,'0');
  }

  const api={reconstruct,checksum};
  if (typeof module==='object' && module.exports) module.exports=api;
  else root.WallSlider=api;
})(globalThis);
