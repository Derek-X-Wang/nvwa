"""Use the already audited owned-process browser harness on the new static comparison."""
import os
from pathlib import Path
import shutil
import sys
import tempfile

from static_bundle import bundle

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 's955-doll'))
from browser_smoke import smoke, UnsupportedRenderer


def main():
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
    driver = shutil.which('chromedriver')
    if not driver and os.environ.get('CHROMEWEBDRIVER'):
        candidate = Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'
        if candidate.is_file():
            driver = str(candidate)
    if not chrome or not driver:
        print('STATIC_BROWSER_SMOKE=NOT-RUN: preinstalled browser unavailable')
        raise SystemExit(78)
    try:
        with tempfile.TemporaryDirectory(prefix='s974-fuller-browser-') as tmp:
            smoke(Path(tmp), chrome, driver, build=bundle, comparison=True, static_comparison=True)
    except UnsupportedRenderer as error:
        print(f'STATIC_BROWSER_SMOKE=NOT-RUN: {error}')
        raise SystemExit(78) from None


if __name__ == '__main__':
    main()
