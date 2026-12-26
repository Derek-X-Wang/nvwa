"""Hosted Chrome checks of the same standalone two-panel file supplied locally."""
import os
from pathlib import Path
import shutil
import sys
import tempfile

from compare_bundle import bundle

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 's955-doll'))
from browser_smoke import smoke, UnsupportedRenderer


def main():
    candidate, expected = sys.argv[1:]
    if candidate not in ('armhole', 'knit', 'combined') or expected not in ('true', 'false'):
        raise ValueError('expected candidate and fit disposition')
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
    driver = shutil.which('chromedriver')
    if not driver and os.environ.get('CHROMEWEBDRIVER'):
        path = Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'
        if path.is_file():
            driver = str(path)
    if not chrome or not driver:
        print('MATCHED_BROWSER_SMOKE=NOT-RUN: preinstalled browser unavailable')
        raise SystemExit(78)
    try:
        with tempfile.TemporaryDirectory(prefix='s974-browser-') as path:
            smoke(Path(path), chrome, driver, build=lambda output, sha: bundle(output, sha, candidate),
                  comparison=True, expected_fit=expected == 'true')
    except UnsupportedRenderer as error:
        print(f'MATCHED_BROWSER_SMOKE=NOT-RUN: {error}')
        raise SystemExit(78) from None


if __name__ == '__main__':
    main()
