"""Create a private, immutable offline comparison, only in the presentation slot."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'"
REFERENCE_SHA = 'afa7b7112895dea07542b3bbdde8e406e1b3510e'
REFERENCE_HTML_SHA = 'd88b8ca62f5c9290095fcf243d082801f7d38045d15a72e18ee3886968d8c05f'
REFERENCE_PAYLOAD_SHA = '1f85de88dbbf3ae2eb69d16c031e422179c413462cb1ca8008dee016dbfe16ee'
INPUTS = [ROOT / name for name in [
    '../s939-cloth-touch/cloth.js', '../s955-doll/doll.js', '../s955-doll/audit.js',
    '../s974-sleeve/trial.js', '../s974-sleeve/renderer.js', '../s974-fuller/static.js',
    '../s974-fuller-motion/motion.js', '../s985-fuller-size/trial.js',
    '../s987-rib-neck/trial.js', '../s987-rib-neck/metrics.js', '../s987-rib-neck/rib.js',
    'grade.js', 'trial.js', 'bake.js', 'quick.html', 'quick.js',
    'quick_bundle.py', 'check.js', 'PROTOCOL.md', '../../.github/workflows/s987-auto-grade-show.yml']]


def extract_reference(path):
    # Read the previous owner-only Stage 1 file, without modifying or
    # re-solving its reference. Bind the exact file and embedded replay IDs.
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != REFERENCE_HTML_SHA:
        raise ValueError('Stage 1 private reference file identity changed')
    html = raw.decode('utf-8')
    identity_match = re.search(r'<script type="application/json" id="replay-identity">(.*?)</script>', html, re.S)
    payload_match = re.search(r'<script type="application/json" id="replay-data">(.*?)</script>', html, re.S)
    if not identity_match or not payload_match:
        raise ValueError('missing Stage 1 replay')
    identity = json.loads(identity_match.group(1))
    payload = payload_match.group(1)
    if identity['sourceSha'] != REFERENCE_SHA or identity['payloadSha256'] != REFERENCE_PAYLOAD_SHA or hashlib.sha256(payload.encode()).hexdigest() != REFERENCE_PAYLOAD_SHA:
        raise ValueError('Stage 1 payload identity changed')
    data = json.loads(payload)
    if data['sourceSha'] != REFERENCE_SHA or data['returnArm'] is not True or data['sampleTicks'] != 6:
        raise ValueError('unexpected Stage 1 motion')
    cut, summary = next(c for c in data['cuts'] if c['name'] == 'rib'), next(s for s in data['summary'] if s['name'] == 'rib')
    if summary['showPass'] or not summary['physicallySafe'] or summary['endTick'] != 1500 or len(cut['frames']) != 251:
        raise ValueError('Stage 1 reference coverage or result changed')
    return {'identity': identity, 'body': data['body'], 'cut': cut, 'summary': summary}



def exact_inputs(source_sha):
    if not re.fullmatch(r'[0-9a-f]{40}', source_sha):
        raise ValueError('expected exact source SHA')
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO, text=True).strip()
    if head != source_sha or subprocess.check_output(['git', 'status', '--porcelain'], cwd=REPO):
        raise ValueError('presentation requires the exact clean checkout')
    fingerprint = hashlib.sha256()
    for input_file in INPUTS:
        path = input_file.resolve()
        name = path.relative_to(REPO).as_posix()
        contents = path.read_bytes()
        committed = subprocess.check_output(['git', 'show', f'{source_sha}:{name}'], cwd=REPO)
        if contents != committed:
            raise ValueError('source differs from exact checkout')
        fingerprint.update(name.encode() + b'\0' + hashlib.sha256(contents).digest())
    return fingerprint.hexdigest()


def script(source, attrs=''):
    if '</script' in source.lower():
        raise ValueError('script cannot be inlined safely')
    return f'<script{attrs}>{source}</script>'


def analytic_body():
    # Same boundary as the verified 31e1bfd quickplay builder. No cloth
    # construction, contacts, solver, or audits are included in the player.
    source = (ROOT.parent / 's955-doll/doll.js').read_text(encoding='utf-8')
    marker = '  // Closest point to the origin on an entire segment or triangle'
    if source.count(marker) != 1:
        raise ValueError('analytic body source boundary has changed')
    return source.split(marker)[0] + '  return {fromLocal,bodyAt,pose,add,sub,scale,dot,cross,unit,mix,DT,STAGES,TICKS};\n});\n'


def bundle(output, source_sha, reference_path):
    output = output.resolve()
    if output.is_relative_to(REPO) or output.exists() or not output.parent.is_dir():
        raise ValueError('choose a new private output file outside the source checkout')
    fingerprint = exact_inputs(source_sha)
    with tempfile.TemporaryDirectory(prefix='s987-auto-bake-', dir=output.parent) as tmp:
        data_file = Path(tmp) / 'replay.json'
        reference_file = Path(tmp) / 'reference.json'
        reference_file.write_text(json.dumps(extract_reference(reference_path), separators=(',', ':')), encoding='utf-8')
        subprocess.run(['node', str(ROOT / 'bake.js'), str(data_file), source_sha, fingerprint, str(reference_file)], cwd=ROOT, check=True)
        payload = data_file.read_text(encoding='utf-8')
        dt = json.loads(payload)['dt']
        identity = json.dumps({'sourceSha': source_sha, 'sourceFingerprint': fingerprint,
                               'payloadSha256': hashlib.sha256(payload.encode()).hexdigest()}, separators=(',', ':'))
        inline = '\n'.join([
            script(identity, ' type="application/json" id="replay-identity"'),
            script(payload, ' type="application/json" id="replay-data"'),
            script(f'window.ClothTouch=Object.freeze({{DT:{dt!r}}});'),
            script(analytic_body()),
            script((ROOT.parent / 's974-sleeve/renderer.js').read_text(encoding='utf-8')),
            script((ROOT / 'quick.js').read_text(encoding='utf-8')),
        ])
        page = (ROOT / 'quick.html').read_text(encoding='utf-8')
        if page.count('<!-- INLINE_REPLAY -->') != 1:
            raise ValueError('unexpected replay template')
        page = page.replace('<!-- INLINE_REPLAY -->', inline)
        page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{CSP}">')
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix='.s987-auto-', delete=False) as file:
            temporary = Path(file.name)
            try:
                file.write(page.encode('utf-8'))
                file.close()
                os.link(temporary, output)
            finally:
                temporary.unlink(missing_ok=True)
        print(f'QUICK_FILE_BYTES={output.stat().st_size}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('source_sha')
    parser.add_argument('reference_path', type=Path)
    args = parser.parse_args()
    bundle(args.output, args.source_sha, args.reference_path)
