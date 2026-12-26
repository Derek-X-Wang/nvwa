'use strict';

// Decides whether a private rebuild on another machine is the accepted proof
// up to last-digit rounding. Used only by --private and its hosted rehearsal.
// The hosted check stays an exact text comparison and never comes here.
//
// Only the measured quantities listed below may differ, each by its own fixed
// ceiling. Everything else must be identical: which results exist, gates,
// pins, settings, schedule, phase ticks, counts of states, points, faces,
// contacts, near triangles, crossings and inside points. A gate that fails
// also fails here, however small the difference.
const assert=require('node:assert/strict');

const POSITION=1e-7;            // one coordinate of one point, cloth or body
const LENGTH=2*POSITION;        // distance between two points
const RATIO=LENGTH/.12;         // stretch: over the .12 cloth spacing
const SPEED=LENGTH*120;         // one 1/120 s cloth step
const PUSH=1e-6;                // summed contact push
const EXACT_REFERENCE=1e-10;    // the proof's own limit, kept for every held value
const REFERENCE=Object.freeze({minLift:EXACT_REFERENCE,minMassLiftFraction:EXACT_REFERENCE,minVolumeRatio:EXACT_REFERENCE,
  maxVolumeRatio:EXACT_REFERENCE,contacts:0,finalGap:1e-7});
const CEILINGS=Object.freeze([
  ['held body value',EXACT_REFERENCE,/^BODIES actual\.(minLift|minMassLiftFraction|minVolumeRatio|maxVolumeRatio)$/],
  ['returned body gap',REFERENCE.finalGap,/^BODIES actual\.finalGap$/],
  ['length',LENGTH,/^BODIES peakPointMovePerClothStep$/],
  ['length',LENGTH,/^ARM (cover\.(gap\.[01]|selfGap|wall)|hold\.(maxDrift|centerDrift)|detached\.meanOutwardChange)$/],
  ['length',LENGTH,/^ROW (gap\.[01]|selfGap|wall|(hem|center)\.(up|out))$/],
  ['length',LENGTH,/^RESPONSE ((response|hem|hemMiddle|bodyVersusNoCollider|final|finalHem|movingFromStart|staticFromStart)\.(max|mean|up|out)|difference\.\d+)$/],
  ['ratio',RATIO,/^(ARM cover\.(maxRatio|minRatio)|ROW ratio\.[012])$/],
  ['speed',SPEED,/^(ARM (cover\.peakSpeed|hold\.(meanSpeed|maxSpeed))|ROW (meanSpeed|maxSpeed))$/],
  ['push',PUSH,/^(ARM hold\.(pushOut|pushUp)|ROW push\.[012])$/],
]);
// A checksum cannot be close. It is reported as same or different, never
// counted as a match; the start itself is compared by its own ROW values and
// the proof's matchedStart gate.
const CHECKSUM=/^ARM state0$/;

// Replaces the proof's single 1e-10 comparison of the six wall values.
function matchReference(actual,recorded,ceilings=REFERENCE) {
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(REFERENCE).sort());
  assert.deepEqual(Object.keys(recorded).sort(),Object.keys(REFERENCE).sort());
  const difference={};
  for(const [k,v] of Object.entries(recorded)){
    assert.ok(Number.isFinite(actual[k])&&Number.isFinite(v),`Wall replay ${k} is not a number`);
    difference[k]=Math.abs(actual[k]-v);
    assert.ok(difference[k]<=ceilings[k],`Wall replay ${k} ${actual[k]} != ${v}, allowed ${ceilings[k]}`);
  }
  return difference;
}

function flatten(value,prefix='',out=new Map()) {
  const entries=value&&typeof value==='object'?Object.entries(value):null;
  if(entries?.length)for(const [k,v] of entries)flatten(v,prefix?prefix+'.'+k:k,out);
  else out.set(prefix,entries?JSON.stringify(value):value);
  return out;
}
// The commit, Node version and duration are left out, as in the exact check.
function named(label,data) {
  data=JSON.parse(JSON.stringify(data));
  if(label==='SOURCE'){delete data.head;delete data.node;}
  if(label==='ARM')delete data.ms;
  const key=label==='ARM'?`ARM ${data.kind}`:label==='ROW'?`ROW ${data.arm} ${data.tick}`:label;
  return {key,label,leaves:flatten(data)};
}
function table(list) {
  const out=new Map();
  for(const item of list){assert.ok(!out.has(item.key),'Repeated result '+item.key);out.set(item.key,item);}
  return out;
}
const parse=line=>{const cut=line.indexOf(' ');return [line.slice(0,cut),JSON.parse(line.slice(cut+1))];};
// Accepted text keeps six digits, so its own value is only known to half of
// the last one. That half digit is added to the ceiling.
const halfDigit=x=>x?.5*10**(Math.floor(Math.log10(Math.abs(x)))-5):0;

// records: [label, unrounded data] straight from the proof's own log calls.
function matchRecords(records,acceptedLines) {
  const actual=table(records.map(r=>named(...r))),accepted=table(acceptedLines.map(l=>named(...parse(l))));
  const problems=[],largest={},checksums=[];
  let same=0,rounded=0;
  for(const key of new Set([...accepted.keys(),...actual.keys()])){
    const a=actual.get(key),b=accepted.get(key);
    if(!a||!b){problems.push(`${key}: ${a?'not in the accepted run':'missing'}`);continue;}
    for(const path of new Set([...b.leaves.keys(),...a.leaves.keys()])){
      const where=`${key} ${path}`;
      if(!a.leaves.has(path)||!b.leaves.has(path)){problems.push(`${where}: ${a.leaves.has(path)?'not in the accepted run':'missing'}`);continue;}
      const x=a.leaves.get(path),y=b.leaves.get(path),name=`${b.label} ${path}`;
      if(CHECKSUM.test(name)){
        if(![x,y].every(v=>/^[0-9a-f]{64}$/.test(v)))problems.push(`${where}: not a checksum`);
        checksums.push({arm:key.slice(4),same:x===y});continue;
      }
      const rule=CEILINGS.find(([,,pattern])=>pattern.test(name));
      if(!rule){if(!Object.is(x,y))problems.push(`${where}: ${x} != ${y}, must be identical`);else same++;continue;}
      if(!Number.isFinite(x)||!Number.isFinite(y)){problems.push(`${where}: ${x} != ${y}, not a number`);continue;}
      const over=Math.max(0,Math.abs(x-y)-halfDigit(y)*(1+1e-9));
      if(!largest[rule[0]]||over>largest[rule[0]].beyondText)largest[rule[0]]={beyondText:over,ceiling:rule[1],at:where};
      if(over>rule[1])problems.push(`${where}: ${x} != ${y}, allowed ${rule[1]}`);
      if(Number(x.toPrecision(6))===y)same++;else rounded++;
    }
  }
  return {results:accepted.size,valuesSame:same,valuesRounded:rounded,largest,startChecksums:checksums,problems};
}
function assertRecords(records,acceptedLines) {
  const report=matchRecords(records,acceptedLines);
  console.log('EQUIVALENCE',JSON.stringify({...report,problems:report.problems.length}));
  for(const problem of report.problems.slice(0,60))console.log('DIFFERENT',problem);
  assert.equal(report.problems.length,0,'Private replay is not the accepted run up to rounding');
  return report;
}

module.exports={REFERENCE,CEILINGS,EXACT_REFERENCE,matchReference,matchRecords,assertRecords,parse};
