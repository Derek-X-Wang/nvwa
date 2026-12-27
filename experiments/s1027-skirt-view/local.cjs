'use strict';

// Rebuild the exact checked page on a named host. Physics, receipts, display
// checks and page text all come from the frozen view commit. Only the host
// identity lines and worker entry differ. There is no Mac baseline or tolerance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync, spawnSync} = require('node:child_process');
const {isMainThread} = require('node:worker_threads');

const PINS = {source: '24b196d27a4fad5c703a77a2b353511dd1274fc1', geometry: 'c5b34abee73f15d262b835686c26ee80575093ab', first: 'dfb8a0da6b18b361a27fe0b9a46cc5e1d57422b7',
  proof: 'b577886d149ed8c20d54553e659b51af5bf28df8', audit: '6ea5ba96c9600b7af8ddc610040915a1d09c6411', cloth: '49cb68572cadce25e15f17f3c31306a0f33c85d4',
  long: '3135512129589155e1fc211eb7ecec4f1529292c', player: '73eb2c73e48ebd5f4048d91c9ddcce84a602d7d3', launcher: 'fc2ccb0e40a506eb33dc9574d2703660e6430366'};
const PAGE = 'd1d6832c971749e9f616fcfe93d736a2249bf8397d7287bff7c84d8b7ae33a13', OUTPUT = 'v15-reference-skirt.html';
// Printed by run 52034659340 after its 28 trial receipts matched.
const HOSTED = {
  PHYSICS_REPLAY: {trial: '0611e39cd5aa01df1e9a2dc9f96f7f6ceddb1891', run: 52031699068, receipts: 28, identical: true, frames: 51, statesF64: 'b94c3d47a21de733294d355e5d59ae1b526c0548b48e3ca99b8728584ca2ba9c', maxRoundingMm: 0.00002980134483632213},
  DISPLAY_GEOMETRY: {pairs: 102, crossings: 0, self: 0, insidePairs: 6, insideFrames: [0, 30, 50], inside: 0, minGapMm: 2.25, waistSupportMoveMm: [2.99, 13.41], peak: {mm: 15.21, ringsBelowWaist: 3}, stretch: [1.15947, 1.02909]},
  DISPLAY_PACK: {dataHash: 'c75a32fa091fffeb75d9abcd931640caf2f7dad9aaab840ace8320d2f4936161', bodyIndexHash: '389ebfacdbd0cb563555d37e099f3f04f2d0ee5a35227fb063ba0d0235095ac2',
    clothIndexHash: 'd7600ae785e1afb49fdba941ddba74cb79dd7a136dbfb88bfdb0e122d7aecbe1', pageSha256: PAGE, bytes: 12539812},
};
const own = path.resolve(__dirname, '../..'), sha = v => createHash('sha256').update(v).digest('hex');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], {encoding: 'utf8'}).trim();

// The V15 launcher's own host, checkout and private-file guards, unedited.
function guards(base) {
  const dir = path.join(base, 'launcher');
  assert.equal(git(dir, 'rev-parse', 'HEAD'), PINS.launcher); assert.equal(git(dir, 'status', '--porcelain'), '');
  const text = fs.readFileSync(path.join(dir, 'experiments/s1027-v15-drape/native-entry.cjs'), 'utf8');
  const cut = (from, to) => {const a = text.indexOf(from), b = text.indexOf(to); assert.ok(a > 0 && b > a, 'launcher seam'); return text.slice(a, b);};
  const names = 'hostMode, privateDir, outputGuard, publish, safeFile, checkout, allCheckouts', scope = {assert, fs, path, spawnSync, sha, git, OUTPUT};
  return new Function(...Object.keys(scope), cut('function hostMode(', 'function liveHost(') + cut('function realDir(', 'function firstDifference(') + `return {${names}};`)(...Object.values(scope));
}
const liveHost = mode => ({platform: process.platform, arch: process.arch, actions: process.env.GITHUB_ACTIONS, runner: process.env.RUNNER_ENVIRONMENT, runnerOS: process.env.RUNNER_OS, runnerArch: process.env.RUNNER_ARCH,
  slot: process.env.NVWA_SKIRT_SLOT, entrySha: mode === '--mac-private' ? process.env.NVWA_SKIRT_ENTRY_SHA : process.env.GITHUB_SHA});

function frozen(base, mode, guard) {
  const {load} = require(path.join(base, 'long/experiments/101-s1008-long-swatch/long.cjs')), trial = path.join(base, 'source/experiments/s1027-skirt-reference');
  const skirt = load(path.join(trial, 'skirt.cjs'), [
    ["assert.equal(process.env.GITHUB_ACTIONS, 'true');\nassert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');", 'module.local.host();'],
    ["assert.equal(git(root, 'rev-parse', 'HEAD'), process.env.GITHUB_SHA);", "assert.equal(git(root, 'rev-parse', 'HEAD'), module.local.source);"],
  ], {local: {host: () => guard.hostMode(mode, liveHost(mode)), source: PINS.source}});
  const worker = role => ['new Worker(__filename, {argv: [process.argv[2]]', `new Worker(module.local.entry, {argv: [process.argv[2], module.local.mode, '${role}']`];
  const local = {skirt, entry: __filename, mode, drape: [["const S = require('./skirt.cjs');", 'const S = module.local.skirt;'], worker('drape')]};
  return {
    drape: () => load(path.join(trial, 'drape.cjs'), local.drape, {local}),
    view: () => load(path.join(base, 'source/experiments/s1027-skirt-view/view.cjs'), [
      ["const S = require('../s1027-skirt-reference/skirt.cjs');", 'const S = module.local.skirt;'], worker('view'),
      ["await load(path.join(trialDir, 'drape.cjs'), [", "await load(path.join(trialDir, 'drape.cjs'), [...module.local.drape,"],
      ['    ], {view});', '    ], {view, local: module.local});'],
      // Stop at the finished page. Its pixels were checked on these exact bytes.
      ['  const {page, meta} = makePage(), plan = expected(meta);', '  return makePage().page;'],
      ['main().catch(e => {console.error(String(e.stack || e).slice(0, 1800)); process.exit(1);});', 'module.exports = main();'],
    ], {local}),
  };
}

function guardTests(guard) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'nvwa-skirt-guards-'));
  let refused = 0;
  const no = (what, fn) => {assert.throws(fn, undefined, what); refused++;};
  try {
    const host = {platform: 'darwin', arch: 'arm64', slot: 'granted', entrySha: 'a'.repeat(40)};
    guard.hostMode('--mac-private', host);
    for (const bad of [{actions: 'true'}, {runner: 'github-hosted'}, {slot: undefined}, {entrySha: undefined}, {platform: 'linux'}, {arch: 'x64'}]) no('host', () => guard.hostMode('--mac-private', {...host, ...bad}));
    no('mode', () => guard.hostMode('--local', host)); no('commit', () => guard.checkout(own, '0'.repeat(40)));
    const out = path.join(dir, 'out'), file = path.join(out, OUTPUT), alias = path.join(dir, 'alias');
    fs.mkdirSync(out, {mode: 0o700});
    const place = guard.outputGuard(out, []);
    no('inside checkout', () => guard.outputGuard(out, [dir])); no('holds checkout', () => guard.outputGuard(out, [path.join(out, 'x')]));
    fs.chmodSync(out, 0o755); no('open folder', () => guard.outputGuard(out, [])); fs.chmodSync(out, 0o700);
    fs.symlinkSync(out, alias); no('alias', () => guard.outputGuard(alias, []));
    no('unfinished checks', () => guard.publish(place, [], 'test', false)); assert.ok(!fs.existsSync(file));
    no('wrong page', () => matched('test'));
    guard.safeFile(guard.publish(place, [], 'test', true));
    no('overwrite', () => guard.publish(place, [], 'again', true)); assert.equal(fs.readFileSync(file, 'utf8'), 'test');
  } finally {fs.rmSync(dir, {recursive: true, force: true});}
  console.log('GUARD_TESTS', JSON.stringify({refused, privateFile: '0600, new only'}));
}
function matched(page) {assert.equal(sha(page), PAGE, 'complete page differs from the checked page'); return true;}

async function main() {
  const [mode, base, out, ...rest] = process.argv.slice(2), began = performance.now(), hosted = mode === '--linux-hosted' || mode === '--mac-hosted';
  assert.ok(base && !rest.length && Boolean(out) === !hosted, 'use: --mac-private <pinned folder> <private 0700 folder>');
  const guard = guards(base), host = liveHost(mode);
  guard.hostMode(mode, host); process.umask(0o077);
  const every = [guard.checkout(own, host.entrySha), ...Object.entries(PINS).map(([k, pin]) => guard.checkout(path.join(base, k), pin))];
  assert.equal(new Set(every).size, 10, 'separate checkouts');
  const checkouts = guard.allCheckouts(every), place = out ? guard.outputGuard(out, checkouts) : null;
  if (hosted) guardTests(guard);
  console.log('HOST', JSON.stringify({mode, entry: host.entrySha, platform: process.platform, arch: process.arch, node: process.version, v8: process.versions.v8}));
  const print = console.log, seen = [];
  let page;
  process.argv = [process.argv[0], __filename, base];
  try {
    console.log = (label, raw) => {
      print(label, raw);
      if (!HOSTED[label]) throw Error('unexpected line ' + label);
      assert.deepEqual(JSON.parse(raw), HOSTED[label], 'first difference from hosted run: ' + label); seen.push(label);
    };
    page = await frozen(base, mode, guard).view();
  } finally {console.log = print;}
  assert.deepEqual(seen, Object.keys(HOSTED));
  const pass = matched(page);
  guard.checkout(own, host.entrySha);
  for (const [k, pin] of Object.entries(PINS)) guard.checkout(path.join(base, k), pin);
  const file = place ? guard.publish(place, checkouts, page, pass) : null;
  console.log('LOCAL_RESULT', JSON.stringify({status: 'exact page rebuilt', receipts: 28, displayPairs: 102, pageSha256: PAGE, file, openedOrDrawn: false, seconds: Number(((performance.now() - began) / 1000).toFixed(1))}));
}

if (isMainThread) main().catch(e => {console.error('STOP', String(e.stack || e).slice(0, 1800)); process.exit(1);});
else {
  const [base, mode, role] = process.argv.slice(2);
  frozen(base, mode, guards(base))[role]();
}
