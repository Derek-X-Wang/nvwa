"""Real preinstalled Chrome/SwiftShader smoke. Pixels are inspected in memory only."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zlib

from bundle import bundle


class UnsupportedRenderer(Exception):
    pass


def identity(pid):
    """Linux PID identity: immutable start tick and exact command line."""
    proc = Path('/proc') / str(pid)
    try:
        stat = (proc / 'stat').read_text().rsplit(')', 1)[1].split()
        return {'pid': pid, 'start': stat[19], 'command': (proc / 'cmdline').read_bytes().split(b'\0')[:-1]}
    except (FileNotFoundError, ProcessLookupError):
        return None


def wait_for(predicate, timeout, message):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = predicate()
        if result:
            return result
        time.sleep(.1)
    raise AssertionError(message)


def pixels(png):
    """Decode Chrome's RGB/RGBA PNG screenshot without third-party packages."""
    if png[:8] != b'\x89PNG\r\n\x1a\n':
        raise AssertionError('browser screenshot is not a PNG')
    pos, blocks = 8, []
    while pos < len(png):
        length, name = struct.unpack_from('>I4s', png, pos)
        data = png[pos + 8:pos + 8 + length]
        if name == b'IHDR':
            width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', data)
        if name == b'IDAT':
            blocks.append(data)
        if name == b'IEND':
            break
        pos += 12 + length
    if depth != 8 or color not in (2, 6) or compression or filtering or interlace:
        raise AssertionError('unexpected Chrome PNG encoding')
    channels = 3 if color == 2 else 4
    stride = width * channels
    raw = zlib.decompress(b''.join(blocks))
    if len(raw) != height * (stride + 1):
        raise AssertionError('truncated screenshot')
    prev = bytearray(stride)
    teal, neutral, background, total = 0, 0, 0, 0
    for y in range(height):
        start = y * (stride + 1)
        kind, row = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        for x in range(stride):
            a = row[x - channels] if x >= channels else 0
            b = prev[x]
            c = prev[x - channels] if x >= channels else 0
            if kind == 0:
                continue
            if kind == 1:
                predictor = a
            elif kind == 2:
                predictor = b
            elif kind == 3:
                predictor = (a + b) // 2
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                predictor = a if pa <= pb and pa <= pc else b if pb <= pc else c
            else:
                raise AssertionError('invalid PNG filter')
            row[x] = (row[x] + predictor) & 255
        if y % 4 == 0:
            for x in range(0, stride, channels * 4):
                r, g, b = row[x:x + 3]
                teal += g > r + 12 and b > r + 8 and r < 180
                neutral += r > g > b and r < 225 and r > 75 and r - b > 8
                background += r > 232 and g > 230 and b > 225
                total += 1
        prev = row
    assert total > 1000 and teal > total * .005 and neutral > total * .005 and background > total * .1, 'actual canvas lacks garment, body or background colors'


def smoke(tmp, chrome, driver, *, build=bundle, comparison=False, expected_fit=None, static_comparison=False, motion_expected=None):
    page = tmp / 'sample.html'
    build(page, os.environ['GITHUB_SHA'])
    profile = tmp / 'chrome-profile'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    command = [driver, f'--port={port}', '--allowed-ips=127.0.0.1']
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def driver_identity():
        current = identity(process.pid)
        # /proc/cmdline can be empty immediately after Popen. Admit the
        # process only when the actual executable and arguments are readable.
        return current if current and current['command'] == [os.fsencode(arg) for arg in command] else None

    owned_driver = wait_for(driver_identity, 5, 'ChromeDriver command identity unavailable')
    ledger = [owned_driver]
    session, owned_browser = None, None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def request(method, path, data=None):
        payload = json.dumps(data).encode() if data is not None else None
        req = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=payload, method=method,
                                     headers={'Content-Type': 'application/json'})
        try:
            with opener.open(req, timeout=30) as response:
                return json.load(response)['value']
        except urllib.error.HTTPError as error:
            value = json.load(error)['value']
            raise RuntimeError(f"{value.get('error')}: {value.get('message')}") from None

    def ready_driver():
        if process.poll() is not None:
            raise UnsupportedRenderer('preinstalled ChromeDriver exited before session startup')
        try:
            return request('GET', '/status')['ready']
        except OSError:
            return False

    def record():
        receipt = json.dumps(ledger, default=lambda b: b.decode(errors='replace'))
        (tmp / 'owned-processes.json').write_text(receipt)
        print('OWNED_PROCESSES=' + receipt, flush=True)

    try:
        record()
        try:
            wait_for(ready_driver, 10, 'ChromeDriver startup timed out')
            result = request('POST', '/session', {'capabilities': {'alwaysMatch': {
                'browserName': 'chrome', 'goog:chromeOptions': {'binary': chrome, 'args': [
                    '--headless=new', '--window-size=1280,1000', '--disable-dev-shm-usage',
                    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                    '--disable-background-networking', '--disable-component-update', '--disable-sync',
                    '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND',
                    f'--user-data-dir={profile}',
                ]},
            }}})
        except (RuntimeError, AssertionError) as error:
            raise UnsupportedRenderer(f'preinstalled browser session unavailable: {error}') from None
        session = result['sessionId']
        browser_pid = result['capabilities'].get('goog:processID')
        if isinstance(browser_pid, int):
            def browser_identity():
                current = identity(browser_pid)
                return current if current and os.fsencode(f'--user-data-dir={profile}') in current['command'] else None

            owned_browser = wait_for(browser_identity, 5, 'browser command identity unavailable')
            ledger.append(owned_browser)
            record()
        if not owned_browser:
            raise UnsupportedRenderer('browser PID identity unavailable')
        prefix = f'/session/{session}'

        def script(source):
            return request('POST', prefix + '/execute/sync', {'script': source, 'args': []})

        def find(selector):
            result = request('POST', prefix + '/element', {'using': 'css selector', 'value': selector})
            return result['element-6066-11e4-a52e-4f735466cecf']

        def click(selector):
            request('POST', prefix + f'/element/{find(selector)}/click', {})

        request('POST', prefix + '/url', {'url': page.as_uri()})
        canvases = [find('#scene')]
        if comparison:
            canvases.append(find('#candidate-scene'))

        def state():
            return script("""const s=document.getElementById('stage').textContent;
                return {stage:s, ready:!document.getElementById('play').disabled,
                    button:document.getElementById('play').textContent,
                    seconds:parseFloat(document.getElementById('clock').textContent),
                    result:document.getElementById('result').textContent};""")

        def generated():
            s = state()
            if s['stage'] == 'WebGL unavailable in this browser.':
                raise UnsupportedRenderer('Chrome created no WebGL context with SwiftShader')
            if s['stage'].startswith(('WebGL initialization failed:', 'Replay stopped:')):
                raise AssertionError(s['stage'])
            return s if s['ready'] else None

        s = wait_for(generated, 360 if comparison else 240, 'offline page did not enable Play')
        if motion_expected is not None:
            observed = script("return JSON.parse(document.getElementById('result').dataset.summary)")
            assert observed['accepted'] == motion_expected['accepted']
            assert observed['endTick'] == motion_expected['endTick']
            assert observed['controlHemRise'] == motion_expected['controlHemRise']
            assert [b['phases'] for b in observed['bodies']] == [b['phases'] for b in motion_expected['bodies']], 'browser and numeric phase gates disagree'
            print('BROWSER_MOTION_RESULT=' + json.dumps(observed))
        elif static_comparison:
            assert 'Original body: PASS' in s['result'], 'original-body static fit did not pass in browser'
            fit = script("return document.getElementById('result').dataset.accepted")
            assert fit in ('true', 'false'), 'missing fuller-body fit disposition'
            assert f"Fuller body: {'PASS' if fit == 'true' else 'FAIL'}" in s['result']
            print('BROWSER_STATIC_COMPARISON=' + s['result'].replace('\n', ' | '))
        elif comparison:
            assert 'Original: PASS / PASS / PASS / PASS' in s['result'], 'baseline browser phases did not pass'
            assert script("return document.getElementById('result').dataset.accepted") == str(expected_fit).lower(), 'candidate browser fit disagrees with hosted numeric disposition'
            print('BROWSER_COMPARISON=' + s['result'].replace('\n', ' | '))
        else:
            assert s['result'].count('PASS') == 3 and 'STOP' not in s['result'], 'staged browser replay did not reach all three stages'
        linked = script("""return Array.from(document.querySelectorAll('canvas')).every(canvas=>{
            const gl=canvas.getContext('webgl');const p=gl&&gl.getParameter(gl.CURRENT_PROGRAM);
            return !!(p&&gl.getProgramParameter(p,gl.LINK_STATUS)&&!gl.isContextLost());});""")
        assert linked, 'actual canvas WebGL program did not link'
        print('WEBGL_LINK=PASS')

        def image_has_content(label):
            hashes = []
            for index, canvas in enumerate(canvases):
                encoded = request('GET', prefix + f'/element/{canvas}/screenshot')
                png = base64.b64decode(encoded)
                pixels(png)
                print(f'NONBLANK={label}:{index}' if comparison else f'NONBLANK={label}')
                hashes.append(hashlib.sha256(png).digest())
            return tuple(hashes)

        images = [image_has_content('initial')]
        if motion_expected is not None:
            assert state()['seconds'] == 0
            end_seconds = motion_expected['endTick'] / 120
            click('#play')
            wait_for(lambda: state()['button'] == 'Pause', 5, 'Play did not start')
            end = wait_for(lambda: (s if (s := state())['button'] == 'Replay' else None), 20, 'staged replay did not complete')
            assert end['seconds'] == end_seconds, 'playback exceeded or missed admitted stage'
            final = image_has_content('end_playback')
            assert all(a != b for a, b in zip(images[0], final)), 'both panels must move under gravity'
            for button, seconds in [('initial', 0), ('settled', 2.5), ('turned', 4.5), ('prelift', 5.5), ('raised', 7.5), ('hold', 9), ('lowered', 11), ('release', 12.5)]:
                disabled = script(f"return document.getElementById('{button}').disabled")
                assert disabled == (seconds > end_seconds), f'{button} admission differs from numeric result'
                if disabled:
                    continue
                click('#' + button)
                assert state()['seconds'] == seconds, f'{button} did not seek both panels'
                pair = image_has_content(button)
                if button in ('settled', 'hold'):
                    assert pair[0] != pair[1], f'{button}: original and fuller views are identical'
                images.append(pair)
            if end_seconds >= 12.5:
                assert all(len({pair[i] for pair in images}) >= 4 for i in range(2)), 'staged images did not change'
            print('MOTION_BROWSER_SMOKE=PASS')
            return
        if static_comparison:
            assert state()['seconds'] == 0
            click('#play')
            wait_for(lambda: state()['button'] == 'Pause', 5, 'Play did not start')
            end = wait_for(lambda: (s if (s := state())['button'] == 'Replay' else None), 15, 'static replay did not complete')
            assert end['seconds'] == 2.5
            settled = image_has_content('settled_playback')
            assert all(a != b for a, b in zip(images[0], settled)), 'both body panels must move under gravity'
            assert settled[0] != settled[1], 'original and fuller settled images are identical'
            click('#initial')
            assert state()['seconds'] == 0
            image_has_content('initial_seek')
            click('#settled')
            assert state()['seconds'] == 2.5
            image_has_content('settled_seek')
            print('STATIC_BROWSER_SMOKE=PASS')
            return
        click('#play')
        wait_for(lambda: state()['button'] == 'Pause', 5, 'Play did not start')
        windows = [('static', .25, 2.5), ('turn', 2.75, 5.5), ('arm_raise', 5.75, 9.0)]
        if comparison:
            windows.append(('lowering', 9.25, 12.5))
        for label, lower, upper in windows:
            def reached():
                s = state()
                if s['seconds'] > upper:
                    raise AssertionError(f'playback skipped {label} observation window')
                return s['seconds'] >= lower
            wait_for(reached, 15, f'playback did not reach {label}')
            images.append(image_has_content(label))
            assert state()['seconds'] <= upper, f'capture did not finish inside {label} observation window'
        end = wait_for(lambda: (s if (s := state())['button'] == 'Replay' else None), 20, 'replay did not complete')
        assert end['seconds'] == (12.5 if comparison else 9.0), 'replay did not reach the end hold'
        images.append(image_has_content('end_hold'))
        for index in range(len(canvases)):
            assert len({pair[index] for pair in images}) >= 4, 'actual canvas images did not change during staged playback'
        if comparison:
            for button, seconds in [('prelift', 5.5), ('hold', 9.0), ('release', 12.5)]:
                click('#' + button)
                assert state()['seconds'] == seconds, 'shared phase button did not seek'
                pair = image_has_content(button)
                if button == 'hold':
                    assert pair[0] != pair[1], 'the matched 75 degree images are identical'
            print('MATCHED_BROWSER_SMOKE=PASS')
        else:
            print('OFFLINE_BROWSER_SMOKE=PASS')
    finally:
        browser_matches = bool(owned_browser and identity(owned_browser['pid']) == owned_browser)
        driver_matches = identity(process.pid) == owned_driver
        print('OWNED_BROWSER_RECHECK=' + str(browser_matches), flush=True)
        print('OWNED_DRIVER_RECHECK=' + str(driver_matches), flush=True)
        cleanup_error = None
        if session and browser_matches and driver_matches:
            try:
                request('DELETE', f'/session/{session}')
            except (OSError, RuntimeError) as error:
                cleanup_error = error
        elif session:
            cleanup_error = AssertionError('owned process identity changed before closing browser session')
        if process.poll() is None:
            if identity(process.pid) == owned_driver:
                process.terminate()
                process.wait(timeout=10)
            else:
                cleanup_error = AssertionError('owned driver identity changed before closing')
        print('OWNED_DRIVER_EXITED=' + str(process.poll() is not None), flush=True)
        if owned_browser:
            def browser_exited():
                current = identity(owned_browser['pid'])
                if not current or current['start'] != owned_browser['start']:
                    return True
                try:
                    stat = (Path('/proc') / str(owned_browser['pid']) / 'stat').read_text().rsplit(')', 1)[1].split()
                    return stat[0] == 'Z'
                except FileNotFoundError:
                    return True

            wait_for(browser_exited, 10, 'owned browser still running after session close')
            print('OWNED_BROWSER_EXITED=True', flush=True)
        if cleanup_error:
            raise cleanup_error


if __name__ == '__main__':
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
    driver = shutil.which('chromedriver')
    if not driver and os.environ.get('CHROMEWEBDRIVER'):
        candidate = Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'
        if candidate.is_file():
            driver = str(candidate)
    if not chrome or not driver:
        print('OFFLINE_BROWSER_SMOKE=NOT-RUN: preinstalled Chrome/ChromeDriver not found')
        raise SystemExit(78)
    else:
        try:
            with tempfile.TemporaryDirectory(prefix='s955-browser-') as path:
                smoke(Path(path), chrome, driver)
        except UnsupportedRenderer as error:
            print(f'OFFLINE_BROWSER_SMOKE=NOT-RUN: {error}')
            raise SystemExit(78) from None
