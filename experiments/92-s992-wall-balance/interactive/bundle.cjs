'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {PHYSICS_REF}=require('./track.cjs');

const {assertPin:assertPhysicsPin}=require('../../91-s986-wall-signal/interactive/bundle.cjs');
const {SLIDER_REF}=require('../candidate.cjs');
const PINNED={
  '../../91-s986-wall-signal/interactive/browser-check.cjs':'cbbf460d7db7b8b46c759291cfbb1db3dfcaee39',
  '../../91-s986-wall-signal/interactive/bundle.cjs':'abc2a6d1df8dd58d01045d7d2439dda6c30a6d6a',
  '../../91-s986-wall-signal/interactive/player.html':'616d00208b8e622bf5cbe2bffedb6c8cfe36f9d0',
  '../../91-s986-wall-signal/interactive/reconstruct.js':'909dcdae0ab13d7b666fa35d261be49afbc63488',
  '../../91-s986-wall-signal/interactive/track.cjs':'44c9a2d46f6bd701287e5bab32ff790c433d70aa',
};
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');

function assertPin() {
  assertPhysicsPin();
  for(const [filename,expected] of Object.entries(PINNED)) {
    const content=fs.readFileSync(path.join(__dirname,filename));
    const actual=crypto.createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
    assert.equal(actual,expected,`Slider reference changed: ${filename}`);
  }
  console.log('PINNED_SLIDER',SLIDER_REF);
}

function makeHtml(track) {
  assert.equal(track.metadata.physics,PHYSICS_REF);
  assert.equal(track.metadata.slider,SLIDER_REF);
  const raw=Buffer.alloc(track.samples.length*4);
  for(let i=0;i<track.samples.length;i++) raw.writeFloatLE(track.samples[i],i*4);
  const reconstruct=fs.readFileSync(path.join(__dirname,'../../91-s986-wall-signal/interactive/reconstruct.js'),'utf8');
  const template=fs.readFileSync(path.join(__dirname,'player.html'),'utf8');
  const sourceFiles=['../candidate.cjs','../attached-step.cjs','../balance-metrics.cjs','../check.cjs','track.cjs','bundle.cjs'];
  const candidateSha256=sha256(sourceFiles.map(f=>sha256(fs.readFileSync(path.join(__dirname,f)))).join(':'));
  const metadata={...track.metadata,candidateSha256,trackSha256:sha256(raw),reconstructionSha256:sha256(reconstruct),playerSha256:sha256(template)};
  for(const placeholder of ['__METADATA__','__TRACKS__','__RECONSTRUCT__']) assert.equal(template.split(placeholder).length,2);
  const html=template.replace('__METADATA__',JSON.stringify(metadata)).replace('__TRACKS__',raw.toString('base64')).replace('__RECONSTRUCT__',reconstruct);
  assert.ok(Buffer.byteLength(html)<512*1024,'Offline size budget exceeded');
  return {html,metadata,bytes:Buffer.byteLength(html)};
}

module.exports={assertPin,makeHtml};
