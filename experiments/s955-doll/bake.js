'use strict';
// Run the original staged audit once, on the generation machine only.
const fs = require('node:fs');
const {performance} = require('node:perf_hooks');
const {DT, STAGES} = require('./doll.js');
const {replay, SAMPLE} = require('./audit.js');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function bake(sourceSha, sourceFingerprint) {
  const frames = [], summaries = [];
  let topology;
  for (const event of replay()) {
    if (!topology) {
      const {faces, seams, neck, hem, cuffs} = event.doll;
      topology = {faces, seams, neck, hem, cuffs};
    }
    if (event.frame) {
      frames.push({positions: Array.from(event.doll.positions), metric: event.frame});
    } else {
      summaries.push(event.summary);
      check(event.summary.pass, 'Original physical stage stopped; no presentation file generated');
    }
  }
  check(summaries.length === STAGES.length, 'Incomplete original replay');
  return {version: 1, sourceSha, sourceFingerprint, dt: DT, sampleTicks: SAMPLE,
    stages: STAGES, topology, frames, summaries};
}

// Measure every coordinate and the original linear interpolation at three
// interior points per segment against the actual serialized representation.
function compare(source, decoded) {
  check(source.frames.length === decoded.frames.length, 'Sample count changed');
  let sampleMax = 0, interpolatedMax = 0, coordinates = 0, interpolatedCoordinates = 0;
  for (let i = 0; i < source.frames.length; i++) {
    const a = source.frames[i], b = decoded.frames[i];
    check(a.positions.length === b.positions.length, 'Coordinate count changed');
    check(JSON.stringify(a.metric) === JSON.stringify(b.metric), 'Sample metrics changed');
    for (let k = 0; k < a.positions.length; k++) {
      check(Number.isFinite(a.positions[k]) && Number.isFinite(b.positions[k]), 'Nonfinite sample');
      sampleMax = Math.max(sampleMax, Math.abs(a.positions[k] - b.positions[k]));
      coordinates++;
      if (i + 1 < source.frames.length) {
        const next = source.frames[i + 1].positions[k];
        const decodedNext = decoded.frames[i + 1].positions[k];
        for (const t of [.25, .5, .75]) {
          const original = a.positions[k] + (next - a.positions[k]) * t;
          const restored = b.positions[k] + (decodedNext - b.positions[k]) * t;
          interpolatedMax = Math.max(interpolatedMax, Math.abs(original - restored));
          interpolatedCoordinates++;
        }
      }
    }
  }
  for (const key of ['version', 'sourceSha', 'sourceFingerprint', 'dt', 'sampleTicks', 'stages', 'topology', 'summaries']) {
    check(JSON.stringify(source[key]) === JSON.stringify(decoded[key]), 'Replay metadata changed');
  }
  check(sampleMax === 0 && interpolatedMax === 0, 'Replay representation introduced error');
  return {sampleMax, interpolatedMax, coordinates, interpolatedCoordinates};
}

if (require.main === module) {
  const [output, sourceSha, sourceFingerprint] = process.argv.slice(2);
  check(output && /^[a-f0-9]{40}$/.test(sourceSha) && /^[a-f0-9]{64}$/.test(sourceFingerprint), 'Invalid bake arguments');
  const started = performance.now();
  const source = bake(sourceSha, sourceFingerprint);
  const serialized = JSON.stringify(source);
  const metrics = compare(source, JSON.parse(serialized));
  fs.writeFileSync(output, serialized, {flag: 'wx', mode: 0o600});
  console.log(JSON.stringify({bakeMs: Math.round(performance.now() - started), dataBytes: Buffer.byteLength(serialized),
    samples: source.frames.length, stagesPassed: source.summaries.length,
    stageEndTicks: source.summaries.map(s => s.end), endSeconds: source.frames.at(-1).metric.seconds, ...metrics}));
}
