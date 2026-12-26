"""Create the same self-contained file for hosted browser smoke and handoff."""
import argparse
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'"


def bundle(output, source_sha):
    if not re.fullmatch(r"[0-9a-f]{40}", source_sha):
        raise ValueError("expected exact source SHA")
    page = (ROOT / "replay.html").read_text()
    paths = re.findall(r'<script src="([^"]+)"></script>', page)
    if paths != ["../s939-cloth-touch/cloth.js", "doll.js", "audit.js", "viewer.js"]:
        raise ValueError("unexpected replay script inputs")
    for path in paths:
        source = (ROOT / path).read_text()
        if "</script" in source.lower():
            raise ValueError("script cannot be inlined safely")
        page = page.replace(f'<script src="{path}"></script>', f'<script>\n{source}\n</script>')
    page = page.replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{CSP}">')
    page = page.replace('</main></body>', f'<p class="small">Exact source <code>{source_sha}</code></p></main></body>')
    output.write_text(page, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("source_sha")
    args = parser.parse_args()
    bundle(args.output, args.source_sha)
