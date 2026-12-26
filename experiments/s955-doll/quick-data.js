/* Validate the versioned embedded replay before exposing it to the renderer. */
(function () {
  'use strict';
  const check = (condition, reason) => { if (!condition) throw new Error(reason); };
  const finite = Number.isFinite;
  const hex = (value, length) => typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value);
  async function load() {
    const dataText = document.getElementById('replay-data').textContent;
    const expected = JSON.parse(document.getElementById('replay-identity').textContent);
    check(hex(expected.sourceSha, 40) && hex(expected.sourceFingerprint, 64) && hex(expected.payloadSha256, 64), 'invalid source identity');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataText));
    const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    check(actual === expected.payloadSha256, 'payload checksum mismatch');
    const data = JSON.parse(dataText);
    check(data.version === 1, 'unsupported replay schema');
    check(data.sourceSha === expected.sourceSha && data.sourceFingerprint === expected.sourceFingerprint, 'stale replay source');
    const {dt, sampleTicks, stages, topology, frames, summaries} = data;
    check(dt === DollCloth.DT && Number.isSafeInteger(sampleTicks) && sampleTicks > 0, 'invalid sample time base');
    check(Array.isArray(stages) && JSON.stringify(stages) === JSON.stringify(DollCloth.STAGES), 'stale replay stages');
    check(Array.isArray(frames) && frames.length > 0 && frames[0].positions.length % 3 === 0, 'invalid replay samples');
    const width = frames[0].positions.length, vertices = width / 3;
    check(vertices > 0 && vertices <= 65536, 'invalid topology vertex count');
    const vertex = v => Number.isInteger(v) && v >= 0 && v < vertices;
    const ring = ids => Array.isArray(ids) && ids.length >= 3 && ids.every(vertex);
    const edges = (items, count) => Array.isArray(items) && items.every(ids => Array.isArray(ids) && ids.length === count && ids.every(vertex));
    check(edges(topology.faces, 3) && topology.faces.length > 0 && edges(topology.seams, 2) &&
      ring(topology.neck) && ring(topology.hem) && Array.isArray(topology.cuffs) && topology.cuffs.every(ring), 'invalid topology');
    const nonnegativeInteger = n => Number.isSafeInteger(n) && n >= 0;
    const ticks = [0];
    let cursor = 0;
    check(Array.isArray(summaries) && summaries.length === stages.length, 'incomplete stage summaries');
    for (let i = 0; i < stages.length; i++) {
      const stage = stages[i], summary = summaries[i], end = cursor + stage.ticks;
      const startIndex = ticks.length - 1;
      for (let tick = cursor + 1; tick <= end; tick++) if (tick % sampleTicks === 0 || tick === end) ticks.push(tick);
      check(summary.name === stage.name && summary.start === cursor && summary.end === end &&
        summary.samples === ticks.length - startIndex && summary.pass === true && summary.settled === true && summary.firstFailure === null, 'invalid or incomplete physical stage');
      cursor = end;
    }
    check(frames.length === ticks.length, 'missing sampled frame');
    for (let i = 0; i < frames.length; i++) {
      const {positions, metric} = frames[i];
      check(Array.isArray(positions) && positions.length === width && positions.every(finite), 'invalid frame coordinates');
      check(metric.tick === ticks[i] && metric.seconds === Number((ticks[i] * dt).toFixed(7)), 'invalid frame clock');
      check(nonnegativeInteger(metric.solid.faces.crossings) && nonnegativeInteger(metric.self.transverse) &&
        nonnegativeInteger(metric.self.coplanar) && finite(metric.neck.delta[1]) && finite(metric.hem.delta[1]) && finite(metric.meanSpeed), 'invalid frame metrics');
    }
    return data;
  }
  window.DollReplayData = {load};
})();
