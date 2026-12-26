"""Hosted only. Compare real offline playback with the paired numeric disposition."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

from motion_bundle import bundle

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 's955-doll'))
from browser_smoke import smoke, UnsupportedRenderer


def main():
    lines = Path(sys.argv[1]).read_text().splitlines()
    results = [json.loads(line.removeprefix('MOTION_RESULT ')) for line in lines if line.startswith('MOTION_RESULT ')]
    if len(results) != 1:
        raise ValueError('missing unique completed numeric disposition')
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
    driver = shutil.which('chromedriver')
    if not driver and os.environ.get('CHROMEWEBDRIVER'):
        candidate = Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'
        if candidate.is_file():
            driver = str(candidate)
    if not chrome or not driver:
        print('MOTION_BROWSER_SMOKE=NOT-RUN: preinstalled browser unavailable')
        raise SystemExit(78)
    try:
        with tempfile.TemporaryDirectory(prefix='s974-fuller-motion-browser-') as tmp:
            smoke(Path(tmp), chrome, driver, build=bundle, comparison=True, motion_expected=results[0])
    except UnsupportedRenderer as error:
        print(f'MOTION_BROWSER_SMOKE=NOT-RUN: {error}')
        raise SystemExit(78) from None


if __name__ == '__main__':
    main()
