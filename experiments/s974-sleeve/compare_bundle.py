"""Make a standalone offline side-by-side page from checked procedural source."""
import argparse
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'"
INPUTS = ["../s939-cloth-touch/cloth.js", "../s955-doll/doll.js", "../s955-doll/audit.js", "trial.js", "renderer.js", "compare.js"]


def bundle(output, source_sha, candidate):
    if not re.fullmatch(r"[0-9a-f]{40}", source_sha):
        raise ValueError("expected exact source SHA")
    if candidate not in ('armhole', 'knit', 'combined'):
        raise ValueError("unknown candidate")
    page = (ROOT / 'compare.html').read_text()
    paths = re.findall(r'<script src="([^"]+)"></script>', page)
    if paths != INPUTS:
        raise ValueError("unexpected replay script inputs")
    for path in paths:
        source = (ROOT / path).read_text()
        if '</script' in source.lower():
            raise ValueError('script cannot be inlined safely')
        page = page.replace(f'<script src="{path}"></script>', f'<script>\n{source}\n</script>')
    page = page.replace('__CANDIDATE__', candidate)
    page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{CSP}">')
    page = page.replace('</main></body>', f'<p class="small">Exact source <code>{source_sha}</code></p></main></body>')
    output.write_text(page, encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('source_sha')
    parser.add_argument('candidate', choices=['armhole', 'knit', 'combined'])
    args = parser.parse_args()
    bundle(args.output, args.source_sha, args.candidate)
