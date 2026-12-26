'use strict';

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {PHYSICS_REF}=require('./track.cjs');

const PINNED={
  '../../90-s985-wall-lift/check.cjs':'7548cbb2b7034bb993a48371759af504e29e7941',
  '../../90-s985-wall-lift/physics.js':'61eb9bb9adb4a8fd3c47ae4a09c04417c97fdda0',
  '../attached-step.cjs':'5ed18895acc38accfc3ec6b1bbca619f0427e0ed',
  '../check.cjs':'d3959377184fe6552dafe5ece2e75b7e7399e873',
  '../geometry.cjs':'3abb4fb00804edc12970d0c0adb5e66912fbe97d',
  '../metrics.cjs':'f303a2aa4e47e28ba7925991ad7b010c0c500166',
};
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');

function assertPin() {
  for(const [filename,expected] of Object.entries(PINNED)) {
    const content=fs.readFileSync(path.join(__dirname,filename));
    const actual=crypto.createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
    assert.equal(actual,expected,`Physics reference changed: ${filename}`);
  }
  console.log('PINNED_PHYSICS',PHYSICS_REF);
}

function makeHtml(track) {
  assert.equal(track.metadata.physics,PHYSICS_REF);
  const raw=Buffer.alloc(track.samples.length*4);
  for(let i=0;i<track.samples.length;i++) raw.writeFloatLE(track.samples[i],i*4);
  const reconstruct=fs.readFileSync(path.join(__dirname,'reconstruct.js'),'utf8');
  const template=fs.readFileSync(path.join(__dirname,'player.html'),'utf8');
  const metadata={...track.metadata,trackSha256:sha256(raw),reconstructionSha256:sha256(reconstruct),playerSha256:sha256(template)};
  for(const placeholder of ['__METADATA__','__TRACKS__','__RECONSTRUCT__']) assert.equal(template.split(placeholder).length,2);
  const html=template.replace('__METADATA__',JSON.stringify(metadata)).replace('__TRACKS__',raw.toString('base64')).replace('__RECONSTRUCT__',reconstruct);
  assert.ok(Buffer.byteLength(html)<512*1024,'Offline size budget exceeded');
  return {html,metadata,bytes:Buffer.byteLength(html)};
}

module.exports={assertPin,makeHtml};
