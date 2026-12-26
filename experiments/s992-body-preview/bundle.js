'use strict';
// Build only in the hosted or explicitly authorized offline slot.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createRequire} = require('node:module');

const GATE = '0ffde4dcbb47644bc97bd3e99d279a60c054ae08';
const GRADE = '6ea5ba96c9600b7af8ddc610040915a1d09c6411';
const POLICY = '5bd590edc5f60d742788e247836d4148d56fbbd3';
const RUN = '52017906965';
const root = path.resolve(__dirname, '../..');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding:'utf8'});
function verify(dir, sha) {
  assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), sha);
  assert.equal(git(dir, 'status', '--porcelain'), '');
}
function exact(dir, name) {
  const content = fs.readFileSync(path.join(dir, name), 'utf8');
  assert.equal(content, git(dir, 'show', 'HEAD:' + name), name);
  return content;
}
function replaceOnce(source, before, after) {
  assert.equal(source.split(before).length, 2, before);
  return source.replace(before, after);
}
function between(source, start, end) {
  assert.equal(source.split(start).length, 2, start);
  assert.equal(source.split(end).length, 2, end);
  const a = source.indexOf(start), b = source.indexOf(end);
  assert.ok(b > a);
  return source.slice(a, b);
}
function pins(gate, grade, policy) {
  verify(gate, GATE); verify(grade, GRADE); verify(policy, POLICY);
  const pinned = require(path.join(policy, 'experiments/s992-grow/runtime.js')).loadPinned(grade);
  const growth = require(path.join(policy, 'experiments/s992-grow/preflight.js'));
  const source = exact(gate, 'experiments/s992-separate-body/body.js');
  const original = require(path.join(gate, 'experiments/s992-separate-body/body.js'));
  return {pinned, growth, source, original, body: original.create(grade, pinned, growth)};
}

function bundle(gate, grade, policy, output) {
  const head = git(root, 'rev-parse', 'HEAD').trim();
  verify(root, head);
  const {pinned, growth, source, body} = pins(gate, grade, policy);
  const captures = {};
  // Execute the exact tested create() with its binding seam instrumented.
  // The capture contains the very same asserted pelvis and arm substitutions.
  function captureBind(dir, name, dependencies, transform = text => text) {
    const filename = path.join(dir, 'experiments', name);
    const local = createRequire(filename);
    const module = {exports:{}};
    const text = transform(exact(dir, 'experiments/' + name));
    captures[name] = text;
    new Function('require', 'module', 'exports', text)(key => dependencies[key] ?? local(key), module, module.exports);
    return module.exports;
  }
  const common = between(source, 'const NAMES =', 'function bind(');
  const methods = between(source, 'function create(', 'module.exports =');
  const captured = new Function('assert', 'bind', common + methods + '\nreturn create;')(assert, captureBind)(grade, pinned, growth);
  assert.deepEqual(captured.state({chest: -.05/.30, waist: .10/.30, hip: .08/.30}), body.state({chest: -.05/.30, waist: .10/.30, hip: .08/.30}));

  // The same analytic-only source boundary as the pinned quick_bundle.py.
  function analytic(text) {
    const prefix = between(text, '(function (root, factory)', '  // Closest point to the origin on an entire segment or triangle');
    return '(()=>{const module={exports:{}}; const require=()=>({DT:' + pinned.api.DT + '});\n' +
      prefix + 'return {fromLocal,bodyAt,pose,add,sub,scale,dot,cross,unit};\n});\nreturn module.exports;})()';
  }
  const originalBody = analytic(exact(grade, 'experiments/s955-doll/doll.js'));
  const modifiedBody = analytic(captures['s955-doll/doll.js']);
  const gradeText = captures['s987-auto-grade/grade.js'];
  const measurement = between(gradeText, 'function polygonPerimeter(', 'function gradeFunction(');
  const preflight = exact(policy, 'experiments/s992-grow/preflight.js');
  const inspect = between(preflight, 'function xInterval(', 'function runPreflight(');
  const factory = `
const PinnedModel = (() => {
  const assert = {ok(value) {if(!value) throw new Error('Pinned assertion failed');},
    equal(a,b) {if(a!==b) throw new Error('Pinned binding changed');},
    deepEqual(a,b) {if(JSON.stringify(a)!==JSON.stringify(b)) throw new Error('Pinned reference changed');}};
  const original = ${originalBody};
  const raw = ${modifiedBody};
  const PLANES = Object.freeze(${JSON.stringify(pinned.grade.PLANES)});
  const reference = ${JSON.stringify(pinned.grade.REFERENCE_BODY)};
  function bind(root, name, dependencies) {
    if (name === 's955-doll/doll.js') return raw;
    if (name === 's987-auto-grade/grade.js') {
      const api = dependencies['../s955-doll/doll.js'];
      const SEGMENTS = 4096;
      ${measurement}
      return {measureBody};
    }
    throw new Error('Unknown pinned module');
  }
  ${common}
  ${methods}
  const growth = {FULL:${growth.FULL}, rad:${growth.rad.toString()}};
  const body = create(null,{api:original,grade:{REFERENCE_BODY:reference}},growth);
  const inspect = (()=>{${inspect};return inspect;})();
  return {body,NAMES,PLANES,limbGap,connectorOnset,thighMargin,inspect};
})();
`;
  // Only camera direction and readback retention differ from the tested
  // renderer; sphere topology, normals, material, lighting and scale are exact.
  let renderer = exact(grade, 'experiments/s974-sleeve/renderer.js');
  renderer = replaceOnce(renderer, 'solid=false)', 'solid=false,angle=0)');
  renderer = replaceOnce(renderer, 'alpha:false,antialias:true', 'alpha:false,antialias:true,preserveDrawingBuffer:true');
  renderer = replaceOnce(renderer, 'const view=unit([.31,.08,1]),right=unit([1,0,-.31]),up=cross(view,right);',
    'const view=unit([Math.sin(angle),.08,Math.cos(angle)]),right=unit([Math.cos(angle),0,-Math.sin(angle)]),up=cross(view,right);');
  const scripts = [
    factory,
    'const PreviewIdentity = Object.freeze(' + JSON.stringify({head, gate:GATE, run:RUN, grade:GRADE, policy:POLICY}) + ');',
    // The renderer closes over the same body math used by the factory.
    'globalThis.DollCloth = {...PinnedModel.body.api, bodyAt: tick => tick};',
    renderer,
    exact(root, 'experiments/s992-body-preview/preview.js')
  ];
  const inline = scripts.map(text => {
    assert.ok(!/<\/script/i.test(text));
    return '<script>' + text + '</script>';
  }).join('\n');
  const page = replaceOnce(exact(root, 'experiments/s992-body-preview/index.html'), '<!-- INLINE -->', inline);
  const resolved = path.resolve(output);
  assert.ok(!resolved.startsWith(root + path.sep), 'output must be outside source');
  fs.writeFileSync(resolved, page, {flag:'wx'});
  console.log('BUNDLE', JSON.stringify({head, gate:GATE, run:RUN, bytes:Buffer.byteLength(page)}));
}

module.exports = {pins, GATE, GRADE, POLICY, RUN};
if (require.main === module) {
  assert.equal(process.argv.length, 6, 'usage: node bundle.js GATE_CHECKOUT GRADE_CHECKOUT POLICY_CHECKOUT NEW_OUTPUT');
  bundle(...process.argv.slice(2).map(p => path.resolve(p)));
}
