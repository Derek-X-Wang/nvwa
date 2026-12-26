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
INPUTS = [ROOT / name for name in [
    '../s939-cloth-touch/cloth.js', '../s955-doll/doll.js', '../s955-doll/audit.js',
    '../s974-sleeve/trial.js', '../s974-sleeve/renderer.js', '../s974-fuller/static.js',
    '../s974-fuller-motion/motion.js', 'trial.js', 'bake.js', 'quick.html', 'quick.js',
    'quick_bundle.py', 'check.js', 'metrics.js', 'rib.js', 'PROTOCOL.md',
    '../s985-fuller-size/trial.js', '../s985-fuller-size/release_check.js',
    '../s985-fuller-size/check.js', '../../.github/workflows/s987-rib-neck-show.yml']]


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


def bundle(output, source_sha):
    output = output.resolve()
    if output.is_relative_to(REPO) or output.exists() or not output.parent.is_dir():
        raise ValueError('choose a new private output file outside the source checkout')
    fingerprint = exact_inputs(source_sha)
    with tempfile.TemporaryDirectory(prefix='s987-bake-', dir=output.parent) as tmp:
        data_file = Path(tmp) / 'replay.json'
        subprocess.run(['node', str(ROOT / 'bake.js'), str(data_file), source_sha, fingerprint], cwd=ROOT, check=True)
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
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix='.s987-', delete=False) as file:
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
    args = parser.parse_args()
    bundle(args.output, args.source_sha)
