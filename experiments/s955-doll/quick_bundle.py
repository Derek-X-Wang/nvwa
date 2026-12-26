"""Generate one self-contained precomputed replay on an approved host."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

from bundle import CSP, ROOT

REPO = ROOT.parent.parent
INPUTS = [ROOT.parent / 's939-cloth-touch' / 'cloth.js', ROOT / 'doll.js',
          ROOT / 'audit.js', ROOT / 'replay.html', ROOT / 'viewer.js',
          ROOT / 'bundle.py', ROOT / 'bake.js', ROOT / 'quick-data.js', Path(__file__).resolve()]


def exact_inputs(source_sha):
    if not re.fullmatch(r'[0-9a-f]{40}', source_sha):
        raise ValueError('expected exact source SHA')
    head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO, text=True).strip()
    if head != source_sha:
        raise ValueError('source SHA differs from checkout HEAD')
    fingerprint = hashlib.sha256()
    for path in INPUTS:
        name = path.relative_to(REPO).as_posix()
        contents = path.read_bytes()
        committed = subprocess.check_output(['git', 'show', f'{source_sha}:{name}'], cwd=REPO)
        if contents != committed:
            raise ValueError('replay input differs from exact checkout')
        fingerprint.update(name.encode() + b'\0' + hashlib.sha256(contents).digest())
    return fingerprint.hexdigest()


def script(source, attrs=''):
    if '</script' in source.lower():
        raise ValueError('script cannot be inlined safely')
    return f'<script{attrs}>{source}</script>'


def analytic_body():
    # Preserve the exact pose/body formulas at fractional ticks. End before
    # collision and garment construction so the player contains no solver.
    src = (ROOT / 'doll.js').read_text(encoding='utf-8')
    marker = '  // Closest point to the origin on an entire segment or triangle'
    if src.count(marker) != 1:
        raise ValueError('analytic body source boundary has changed')
    prefix = src.split(marker)[0]
    return prefix + '  return {fromLocal,bodyAt,add,sub,scale,dot,cross,unit,mix,DT,STAGES,TICKS};\n});\n'


def bundle(output, source_sha):
    output = output.resolve()
    if output.is_relative_to(REPO) or output.exists():
        raise ValueError('choose a new output file outside the source checkout')
    source_fingerprint = exact_inputs(source_sha)
    with tempfile.TemporaryDirectory(prefix='s974-bake-') as tmp:
        data_file = Path(tmp) / 'replay.json'
        subprocess.run(['node', str(ROOT / 'bake.js'), str(data_file), source_sha, source_fingerprint],
                       cwd=ROOT, check=True)
        payload = data_file.read_text(encoding='utf-8')
        identity = json.dumps({'sourceSha': source_sha, 'sourceFingerprint': source_fingerprint,
                               'payloadSha256': hashlib.sha256(payload.encode()).hexdigest()}, separators=(',', ':'))
        dt = json.loads(payload)['dt']
        page = (ROOT / 'replay.html').read_text(encoding='utf-8')
        tags = re.findall(r'<script src="[^"]+"></script>', page)
        if tags != [f'<script src="{path}"></script>' for path in
                    ['../s939-cloth-touch/cloth.js', 'doll.js', 'audit.js', 'viewer.js']]:
            raise ValueError('unexpected original replay script order')
        inline = '\n'.join([
            script(identity, ' type="application/json" id="replay-identity"'),
            script(payload, ' type="application/json" id="replay-data"'),
            script(f'window.ClothTouch=Object.freeze({{DT:{dt!r}}});'),
            script(analytic_body()),
            script((ROOT / 'quick-data.js').read_text(encoding='utf-8')),
            script((ROOT / 'viewer.js').read_text(encoding='utf-8')),
        ])
        page = page.replace(''.join(tags), inline)
        if '<script src=' in page:
            raise ValueError('external script remains in replay')
        page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{CSP}">')
        page = page.replace('Generating geometry…', 'Loading precomputed replay…')
        page = page.replace('Generated from source entirely offline.', 'Precomputed from the exact source for offline playback.')
        page = page.replace('</main></body>', f'<p class="small">Exact source <code>{source_sha}</code></p></main></body>')
        # Publish only a complete file, without overwriting a presentation.
        with tempfile.NamedTemporaryFile(dir=output.parent, prefix='.s974-', delete=False) as file:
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
