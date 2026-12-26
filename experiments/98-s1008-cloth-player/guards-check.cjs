'use strict';

// Shows, before any long replay, what the two checks accept and refuse.
// usage: guards-check.cjs PROOF_CHECKOUT
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {CEILINGS,REFERENCE,matchReference,matchRecords,parse}=require('./equivalence.cjs');
const {WALL_CHECK,exactLines}=require('./build.cjs');

const proof=fs.readFileSync(path.join(path.resolve(process.argv[2]),'experiments/97-s1008-wall-cloth/check.cjs'),'utf8');
const lines=fs.readFileSync(path.join(__dirname,'accepted.txt'),'utf8').trim().split('\n');
const done=[];
const test=(name,run)=>{run();done.push(name);};

// 1. The wall values: the proof's own statement against the private one.
const constant=/^const RECORDED=(\{[\s\S]*?\});$/m.exec(proof)[1],recorded=Function(`return ${constant}`)();
assert.equal(proof.split(WALL_CHECK).length,2);
const hosted=actual=>Function('assert','actual','RECORDED',WALL_CHECK)(assert,actual,recorded);
const observed={...recorded,minLift:.508123138780606,minMassLiftFraction:.3908639529081578,minVolumeRatio:2.9840835025183248,
  maxVolumeRatio:2.984083504774755,finalGap:.030000664817510136}; // the refused Mac run
test('hosted accepts its own values',()=>{hosted(recorded);matchReference(recorded,recorded);});
test('hosted still refuses the observed Mac rounding',()=>assert.throws(()=>hosted(observed),/finalGap/));
test('private accepts the observed Mac rounding',()=>assert.ok(matchReference(observed,recorded).finalGap>1.3e-8));
test('private refuses a returned gap over 1e-7',()=>{
  for(const d of [1.01e-7,-1.01e-7,1e-3])assert.throws(()=>matchReference({...observed,finalGap:recorded.finalGap+d},recorded),/finalGap/);
  matchReference({...observed,finalGap:recorded.finalGap+.99e-7},recorded);});
test('every held wall value keeps 1e-10 and the contact count is exact',()=>{
  for(const k of Object.keys(REFERENCE).filter(k=>k!=='finalGap'))for(const d of k==='contacts'?[1,-1]:[1.1e-10,-1.1e-10]){
    assert.throws(()=>matchReference({...observed,[k]:recorded[k]+d},recorded),RegExp(k));assert.throws(()=>hosted({...recorded,[k]:recorded[k]+d}),RegExp(k));}});
test('missing or non-number wall values are refused',()=>{
  const {contacts,...rest}=observed;assert.throws(()=>matchReference(rest,recorded));
  assert.throws(()=>matchReference({...observed,finalGap:NaN},recorded));});

// 2. The 38 result lines, by changing one value at a time.
const fresh=()=>lines.map(parse),problems=records=>matchRecords(records,lines).problems;
const find=(records,label,test=()=>true)=>records.find(([l,d])=>l===label&&test(d))[1];
const moving=(label,tick)=>records=>find(records,label,d=>(d.arm||d.kind)==='moving'&&(tick===undefined||d.tick===tick));
const strict=records=>exactLines(records.map(([l,d])=>`${l} ${JSON.stringify(d)}`));
test('the accepted lines pass both',()=>{strict(fresh());assert.deepEqual(problems(fresh()),[]);});
// Every listed number of every line: just inside passes only privately, just
// outside fails. Every other value must be identical.
let measured=0,categorical=0;
test('each measured value has its ceiling, everything else is exact',()=>{
  const half=x=>x?.5*10**(Math.floor(Math.log10(Math.abs(x)))-5):0;
  const walk=(value,path,at,visit)=>{for(const k of Object.keys(value)){
    if(value[k]&&typeof value[k]==='object'&&Object.keys(value[k]).length)walk(value[k],path?path+'.'+k:k,at,visit);else visit(path?path+'.'+k:k);}};
  const set=(records,i,path,change)=>{const keys=path.split('.'),last=keys.pop(),target=keys.reduce((o,k)=>o[k],records[i][1]);target[last]=change(target[last]);return records;};
  fresh().forEach(([label,data],i)=>walk(data,'',i,p=>{
    const name=`${label} ${p}`;
    if(name==='ARM state0')return;
    const rule=CEILINGS.find(([,,pattern])=>pattern.test(name));
    if(rule){
      measured++;
      for(const sign of [1,-1]){
        const inside=set(fresh(),i,p,x=>x+sign*rule[1]*.99);
        assert.deepEqual(problems(inside),[],name);assert.throws(()=>strict(inside),undefined,name);
        assert.equal(problems(set(fresh(),i,p,x=>x+sign*(half(x)*1.001+rule[1]*1.01))).length,1,name);
      }
      assert.equal(problems(set(fresh(),i,p,()=>null)).length,1,name);
    } else {
      categorical++;
      const changed=set(fresh(),i,p,x=>typeof x==='number'?x+(Number.isInteger(x)?1:1e-6*Math.max(1,Math.abs(x))):typeof x==='boolean'?!x:x===null?'changed':x&&typeof x==='object'?null:x+'x');
      assert.ok(problems(changed).length,name);assert.throws(()=>strict(changed),undefined,name);
    }
  }));});
const refused=(name,edit)=>test(name+' refused',()=>{const records=fresh();edit(records);assert.ok(problems(records).length);assert.throws(()=>strict(records));});
refused('one crossing',r=>{moving('ARM')(r).cover.crossings[0]=1;});
refused('one point inside',r=>{moving('ARM')(r).cover.inside[1]=1;});
refused('one self crossing',r=>{moving('ROW',480)(r).self=1;});
refused('fewer crossings without a collider',r=>{find(r,'ARM',d=>d.kind==='off').hold.crossings[1]--;});
refused('one near triangle',r=>{moving('ROW',300)(r).near[0]--;});
refused('later first contact',r=>{moving('ARM')(r).cover.first['upper contact'].tick+=.5;});
refused('a new event',r=>{moving('ARM')(r).cover.first['self crossing']={tick:1,seconds:1};});
refused('another recovery tick',r=>{find(r,'RESPONSE').recoveredAtTick++;});
refused('a failed arm',r=>{moving('ARM')(r).failed={tick:0,reason:'x'};});
refused('one body face less',r=>{find(r,'BODIES').faces[0]--;});
refused('a changed schedule',r=>{find(r,'PREREGISTERED').schedule.holdEnd=481;});
refused('a wider gate limit',r=>{find(r,'PREREGISTERED').limits.recovery=.051;});
refused('another source pin',r=>{find(r,'SOURCE').pins.cloth='0'.repeat(40);});
refused('a missing row',r=>{r.splice(r.findIndex(([l])=>l==='ROW'),1);});
refused('an extra row',r=>{r.push(['ROW',{arm:'moving',tick:1141}]);});
// The exact check has always looked only at its seven kinds of line.
test('an unknown kind of result refused by the private check',()=>assert.equal(problems([...fresh(),['EXTRA',{}]]).length,1));
for(const gate of Object.keys(find(fresh(),'RESULT').gates))refused('gate '+gate,r=>{const x=find(r,'RESULT');x.gates[gate]=false;});
test('a repeated row is refused',()=>assert.throws(()=>problems([...fresh(),fresh().find(([l])=>l==='ROW')]),/Repeated/));
test('a different start checksum is reported, not called a match',()=>{
  const records=fresh();moving('ARM')(records).state0='0'.repeat(64);
  assert.throws(()=>strict(records));
  assert.deepEqual(matchRecords(records,lines).startChecksums.map(c=>c.same).sort(),[false,true,true]);
  moving('ARM')(records).state0='none';assert.equal(problems(records).length,1);});
console.log('GUARDS',JSON.stringify({pass:true,tests:done.length,measured,categorical,
  ceilings:Object.fromEntries(CEILINGS.map(([name,ceiling])=>[name,ceiling]))}));
for(const name of done)console.log('  ok',name);
