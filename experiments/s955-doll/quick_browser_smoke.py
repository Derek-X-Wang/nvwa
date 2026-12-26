"""Hosted-only, cold file navigation and in-memory comparison against S955."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import struct
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import zlib

from browser_smoke import UnsupportedRenderer, identity, pixels, wait_for


ROOT = Path(__file__).resolve().parent
BASELINE_SHA = '19209eb573d3b7310a378a69af053bd15bcf6aaa'
STAGES = [
    ('initial', 0, '0.00 s', 'Static gravity + settling'),
    ('static', 20, '1.00 s', 'Static gravity + settling'),
    ('turn', 80, '4.00 s', 'Slow turn + settling'),
    ('arm_raise', 140, '7.00 s', 'Arm raise + settling'),
    ('end', 180, '9.00 s', 'Arm raise + settling'),
]
INTERPOLATED = [
    ('static_interpolated', 20.25, '1.01 s', STAGES[1][3]),
    ('turn_interpolated', 80.25, '4.01 s', STAGES[2][3]),
    ('raise_interpolated', 140.25, '7.01 s', STAGES[3][3]),
]


def decoded_pixels(png):
    """Unfilter the screenshot into RGB bytes for comparison in memory."""
    assert png[:8] == b'\x89PNG\r\n\x1a\n'
    pos, blocks = 8, []
    while pos < len(png):
        length, name = struct.unpack_from('>I4s', png, pos)
        data = png[pos + 8:pos + 8 + length]
        if name == b'IHDR':
            width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', data)
        elif name == b'IDAT':
            blocks.append(data)
        elif name == b'IEND':
            break
        pos += length + 12
    assert depth == 8 and color in (2, 6) and not (compression or filtering or interlace)
    channels = 3 if color == 2 else 4
    stride = width * channels
    raw = zlib.decompress(b''.join(blocks))
    assert len(raw) == height * (stride + 1)
    previous = bytearray(stride)
    rgb = bytearray()
    for y in range(height):
        start = y * (stride + 1)
        kind, row = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        assert 0 <= kind <= 4
        if kind:
            for x in range(stride):
                a = row[x - channels] if x >= channels else 0
                b = previous[x]
                c = previous[x - channels] if x >= channels else 0
                if kind == 1:
                    predictor = a
                elif kind == 2:
                    predictor = b
                elif kind == 3:
                    predictor = (a + b) // 2
                else:
                    p = a + b - c
                    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                    predictor = a if pa <= pb and pa <= pc else b if pb <= pc else c
                row[x] = (row[x] + predictor) & 255
        if channels == 3:
            rgb.extend(row)
        else:
            for x in range(0, stride, channels):
                rgb.extend(row[x:x + 3])
        previous = row
    return width, height, rgb


def compare_images(quick, original, label):
    if quick == original:
        mean, fraction = 0.0, 0.0
    else:
        w, h, a = decoded_pixels(quick)
        ow, oh, b = decoded_pixels(original)
        assert (w, h) == (ow, oh), 'canvas size differs from baseline'
        error = 0
        changed = 0
        for i in range(0, len(a), 3):
            delta = [abs(a[i + k] - b[i + k]) for k in range(3)]
            error += sum(delta)
            changed += max(delta) > 8
        mean = error / len(a)
        fraction = changed / (w * h)
    print(f'FRAME_COMPARE stage={label} mean_channel_error={mean:.8f} fraction_over_8={fraction:.8f}', flush=True)
    # The same shaders, viewport and trajectory should agree to within tiny
    # raster differences if the two V8 versions round an analytic value apart.
    assert mean <= .5 and fraction <= .005, 'rendered frame differs from baseline tolerance'


def replace_script(page, element_id, transform):
    pattern = rf'(<script type="application/json" id="{element_id}">)(.*?)(</script>)'
    result, count = re.subn(pattern, lambda m: m[1] + transform(m[2]) + m[3], page, flags=re.S)
    assert count == 1, 'missing or duplicate embedded replay component'
    return result


def make_negative_pages(page, tmp):
    source = page.read_text(encoding='utf-8')
    corrupt = tmp / 'corrupt.html'
    corrupt.write_text(replace_script(source, 'replay-data', lambda payload: '!' + payload), encoding='utf-8')

    def stale_identity(payload):
        metadata = json.loads(payload)
        metadata['sourceSha'] = '0' * 40
        return json.dumps(metadata, separators=(',', ':'))

    stale = tmp / 'stale.html'
    stale.write_text(replace_script(source, 'replay-identity', stale_identity), encoding='utf-8')

    # Rehash a syntactically valid payload with an unsupported version so
    # validation must fail at the schema check, after integrity has passed.
    revised_digest = None

    def unsupported_schema(payload):
        nonlocal revised_digest
        assert payload.count('"version":1') == 1, 'missing unique replay schema version'
        revised = payload.replace('"version":1', '"version":2')
        revised_digest = hashlib.sha256(revised.encode('utf-8')).hexdigest()
        return revised

    def revised_identity(payload):
        metadata = json.loads(payload)
        metadata['payloadSha256'] = revised_digest
        return json.dumps(metadata, separators=(',', ':'))

    schema = tmp / 'schema.html'
    revised = replace_script(source, 'replay-data', unsupported_schema)
    schema.write_text(replace_script(revised, 'replay-identity', revised_identity), encoding='utf-8')
    return [('corrupt', corrupt, 'payload checksum mismatch'), ('stale', stale, 'stale replay source'),
            ('schema', schema, 'unsupported replay schema')]


def original_bundle(tmp):
    """Render from the exact accepted source, independently of quickplay."""
    files = ['s939-cloth-touch/cloth.js', 's955-doll/doll.js', 's955-doll/audit.js',
             's955-doll/viewer.js', 's955-doll/replay.html', 's955-doll/bundle.py']
    source = tmp / 'original-source'
    for name in files:
        destination = source / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        with destination.open('wb') as output:
            subprocess.run(['git', 'show', f'{BASELINE_SHA}:experiments/{name}'], stdout=output, check=True)
    page = tmp / 'baseline.html'
    subprocess.run(['python3', '-B', str(source / 's955-doll/bundle.py'), str(page), BASELINE_SHA], check=True)
    return page


def smoke(tmp, chrome, driver):
    page = tmp / 'quick.html'
    source_sha = os.environ['GITHUB_SHA']
    # The baker's output is a local file. Its stdout is restricted to scalar
    # receipts by its own contract; the browser never emits page/geometry data.
    build = subprocess.run(['python3', '-B', str(ROOT / 'quick_bundle.py'), str(page), source_sha])
    assert build.returncode == 0 and page.is_file(), 'ephemeral quick bundle failed'
    baseline = original_bundle(tmp)
    negative_pages = make_negative_pages(page, tmp)
    profile = tmp / 'chrome-profile'
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    command = [driver, f'--port={port}', '--allowed-ips=127.0.0.1']
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    owned_driver = identity(process.pid)
    if not owned_driver:
        raise UnsupportedRenderer('preinstalled ChromeDriver failed to start')
    session, owned_browser = None, None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    ledger = [owned_driver]

    def record():
        (tmp / 'owned-processes.json').write_text(json.dumps(ledger, default=lambda b: b.decode(errors='replace')))

    def request(method, path, data=None):
        payload = json.dumps(data).encode() if data is not None else None
        req = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=payload, method=method,
                                     headers={'Content-Type': 'application/json'})
        try:
            with opener.open(req, timeout=30) as response:
                return json.load(response)['value']
        except urllib.error.HTTPError:
            # A remote exception can contain a page source or other data.
            raise RuntimeError('ChromeDriver request failed') from None

    def ready_driver():
        if process.poll() is not None:
            raise UnsupportedRenderer('preinstalled ChromeDriver exited before session startup')
        try:
            return request('GET', '/status')['ready']
        except OSError:
            return False

    try:
        record()
        wait_for(ready_driver, 10, 'ChromeDriver startup timed out')
        # The runner's launcher may exec the driver after Popen returns. Keep
        # the PID/start identity of our child and record its settled command
        # only once its dedicated local port is ready.
        settled_driver = identity(process.pid)
        assert (settled_driver and settled_driver['start'] == owned_driver['start'] and
                settled_driver['command']), 'ChromeDriver process ownership could not be established'
        owned_driver = settled_driver
        ledger[0] = owned_driver
        record()
        result = request('POST', '/session', {'capabilities': {'alwaysMatch': {
            'browserName': 'chrome', 'goog:chromeOptions': {'binary': chrome, 'args': [
                '--headless=new', '--window-size=1280,1000', '--disable-dev-shm-usage',
                '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
                '--disable-background-networking', '--disable-component-update', '--disable-sync',
                '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND',
                f'--user-data-dir={profile}',
            ]},
        }}})
        session = result['sessionId']
        browser_pid = result['capabilities'].get('goog:processID')
        if isinstance(browser_pid, int):
            candidate = identity(browser_pid)
            if candidate and os.fsencode(f'--user-data-dir={profile}') in candidate['command']:
                owned_browser = candidate
                ledger.append(owned_browser)
                record()
        assert owned_browser, 'Chrome process ownership could not be established'
        prefix = f'/session/{session}'

        def script(source):
            return request('POST', prefix + '/execute/sync', {'script': source, 'args': []})

        def navigate(path):
            request('POST', prefix + '/url', {'url': path.as_uri()})
            assert request('GET', prefix + '/url') == path.as_uri(), 'browser did not navigate to the local file'

        def find(selector):
            result = request('POST', prefix + '/element', {'using': 'css selector', 'value': selector})
            return result['element-6066-11e4-a52e-4f735466cecf']

        def screenshot():
            return base64.b64decode(request('GET', prefix + f'/element/{find("#scene")}/screenshot'))

        def click(selector):
            request('POST', prefix + f'/element/{find(selector)}/click', {})

        def state():
            # Never return the replay payload or a vertex/frame array.
            return script("""const $=id=>document.getElementById(id), e=window.DollReplayEvidence;
                const gl=$('scene').getContext('webgl'), p=gl&&gl.getParameter(gl.CURRENT_PROGRAM);
                return {stage:$('stage').textContent, ready:!$('play').disabled, scrub:!$('time').disabled,
                    button:$('play').textContent, clock:$('clock').textContent,
                    end:Number($('time').max), result:$('result').textContent,
                    stats:['body','self','neck','hem','speed'].map(id=>$(id).textContent),
                    linked:!!(p&&gl.getProgramParameter(p,gl.LINK_STATUS)&&!gl.isContextLost()),
                    evidence:e?{mode:e.mode,samples:e.sampleCount,solveCalls:e.solveCalls,
                        firstPaintMs:e.firstPaintMs,readyMs:e.readyMs}:null,
                    noSolver:typeof window.DollAudit==='undefined'&&typeof window.DollCloth?.Doll==='undefined'&&
                        typeof window.ClothTouch?.projectDistance==='undefined'&&typeof window.ClothTouch?.projectSelfContacts==='undefined',
                    resources:performance.getEntriesByType('resource').length, online:navigator.onLine};""")

        def ready():
            s = state()
            if s['stage'] == 'WebGL unavailable in this browser.':
                raise UnsupportedRenderer('Chrome created no WebGL context with SwiftShader')
            assert not s['stage'].startswith(('WebGL initialization failed:', 'Replay stopped:', 'Replay data rejected:')), 'replay initialization failed'
            return s if s['ready'] and s['scrub'] and s['linked'] else None

        def check_baked(s):
            evidence = s['evidence']
            assert evidence and evidence['mode'] == 'baked' and evidence['samples'] == 181
            assert evidence['solveCalls'] == 0 and s['noSolver'], 'solver reachable from baked viewer'
            assert s['resources'] == 0 and not s['online'], 'file replay did not stay offline'

        def check_complete(s):
            assert s['result'].count('PASS') == 3 and 'STOP' not in s['result'], 'staged replay did not pass all three stages'
            assert s['end'] == 180, 'incorrect replay sample count'

        # File navigation while the browser's network is explicitly offline.
        request('POST', prefix + '/goog/cdp/execute', {'cmd': 'Network.enable', 'params': {}})
        request('POST', prefix + '/goog/cdp/execute', {'cmd': 'Network.emulateNetworkConditions', 'params': {
            'offline': True, 'latency': 0, 'downloadThroughput': 0, 'uploadThroughput': 0,
        }})
        cold = time.monotonic()
        navigate(page)
        s = wait_for(ready, 3, 'quick replay did not enable Play after navigating')
        ready_wall = time.monotonic() - cold
        check_baked(s)
        check_complete(s)
        assert s['clock'] == '0.00 s' and s['stage'] == STAGES[0][3]
        initial = screenshot()
        first_wall = time.monotonic() - cold
        click_started = time.monotonic()
        click('#play')
        running = wait_for(lambda: (frame if (frame := state())['button'] == 'Pause' else None), 3, 'Play did not start')
        usable_wall = time.monotonic() - cold
        click_wall = time.monotonic() - click_started
        e = s['evidence']
        first_motion = running if running['clock'] != '0.00 s' else wait_for(
            lambda: (frame if (frame := state())['clock'] != '0.00 s' else None), 3, 'Play produced no timeline motion')
        motion_wall = time.monotonic() - click_started
        cold_motion_wall = time.monotonic() - cold
        check_baked(running)
        check_baked(first_motion)
        print(f'PLAY click_to_pause_ms={click_wall*1000:.1f} click_to_motion_ms={motion_wall*1000:.1f}', flush=True)
        for label, lower, upper, expected in [
            ('static', .25, 2.5, STAGES[1][3]), ('turn', 2.75, 5.5, STAGES[2][3]),
            ('arm_raise', 5.75, 9.0, STAGES[3][3]),
        ]:
            def reached():
                frame = state()
                elapsed = float(frame['clock'].split()[0])
                assert elapsed <= upper, 'playback skipped stage observation window'
                return frame if elapsed >= lower else None
            frame = wait_for(reached, 15, 'playback did not reach stage')
            check_baked(frame)
            assert frame['stage'] == expected, 'incorrect playback stage'
            print(f'PLAY_STAGE={label}', flush=True)
        end = wait_for(lambda: (frame if (frame := state())['button'] == 'Replay' else None), 20, 'replay did not complete')
        assert end['clock'] == '9.00 s' and end['stage'] == STAGES[-1][3]
        check_baked(end)
        check_complete(end)
        print(f'PLAY_END seconds=9.00 wall_ms={(time.monotonic()-click_started)*1000:.1f} solve_calls=0', flush=True)
        # Validate the previously captured cold screenshot after the playback
        # measurements so CPU PNG decoding cannot inflate the Play timings.
        pixels(initial)
        print(f'COLD_NAVIGATION ready_ms={ready_wall*1000:.1f} first_nonblank_ms={first_wall*1000:.1f} '
              f'play_usable_ms={usable_wall*1000:.1f} actual_motion_ms={cold_motion_wall*1000:.1f} first_paint_js_ms={e["firstPaintMs"]:.1f} '
              f'ready_js_ms={e["readyMs"]:.1f}', flush=True)
        assert 0 <= e['firstPaintMs'] <= 3000 and 0 <= e['readyMs'] <= 3000
        assert max(ready_wall, first_wall, usable_wall, cold_motion_wall) <= 3, 'cold navigation exceeded 3 seconds'

        def checkpoints():
            images, stats = [], []
            for label, index, clock, stage in STAGES + INTERPOLATED:
                script(f"const t=document.getElementById('time');t.step='any';t.value='{index}';"
                       "t.dispatchEvent(new Event('input'));t.step='1';return true;")
                frame = state()
                assert frame['clock'] == clock and frame['stage'] == stage, 'scrub did not reach expected stage/time'
                image = screenshot()
                pixels(image)
                images.append(image)
                stats.append(frame['stats'])
            return images, stats

        # Revisit exact timeline samples after playback, then run the original
        # solver-backed page in the same renderer, viewport and offline mode.
        quick_images, quick_stats = checkpoints()
        compare_images(initial, quick_images[0], 'cold_initial')
        quick_result = end['result']
        original_start = time.monotonic()
        navigate(baseline)
        original = wait_for(ready, 240, 'original offline replay did not enable Play')
        print(f'ORIGINAL_NAVIGATION ready_ms={(time.monotonic()-original_start)*1000:.1f}', flush=True)
        check_complete(original)
        assert not original['noSolver'], 'baseline page did not exercise original solver'
        assert original['resources'] == 0 and not original['online'] and original['result'] == quick_result
        original_images, original_stats = checkpoints()
        assert quick_stats == original_stats, 'stage readouts differ from the original replay'
        for (label, _, _, _), quick, live in zip(STAGES + INTERPOLATED, quick_images, original_images):
            compare_images(quick, live, label)
        assert len(set(quick_images)) >= 4, 'baked checkpoints did not visually change'

        for label, invalid, reason in negative_pages:
            navigate(invalid)
            rejected = wait_for(lambda: (frame if (frame := state())['stage'].startswith('Replay data rejected:') else None),
                                3, 'invalid replay data did not fail closed')
            assert not rejected['ready'] and not rejected['scrub'] and rejected['noSolver'] and rejected['resources'] == 0 and not rejected['online']
            assert rejected['stage'] == f'Replay data rejected: {reason}', 'invalid replay rejected for unexpected reason'
            print(f'DATA_REJECTED={label}', flush=True)
        print('QUICK_OFFLINE_BROWSER_SMOKE=PASS', flush=True)
    finally:
        if session and owned_browser and identity(owned_browser['pid']) == owned_browser and identity(process.pid) == owned_driver:
            try:
                request('DELETE', f'/session/{session}')
            except (OSError, RuntimeError):
                pass
        if process.poll() is None and identity(process.pid) == owned_driver:
            process.terminate()
            process.wait(timeout=10)


if __name__ == '__main__':
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable')
    driver = shutil.which('chromedriver')
    if not driver and os.environ.get('CHROMEWEBDRIVER'):
        candidate = Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'
        if candidate.is_file():
            driver = str(candidate)
    if not chrome or not driver:
        print('QUICK_OFFLINE_BROWSER_SMOKE=NOT-RUN: preinstalled Chrome/ChromeDriver not found')
        raise SystemExit(78)
    try:
        with tempfile.TemporaryDirectory(prefix='s974-quickplay-') as path:
            smoke(Path(path), chrome, driver)
    except UnsupportedRenderer:
        print('QUICK_OFFLINE_BROWSER_SMOKE=NOT-RUN: browser renderer unavailable')
        raise SystemExit(78) from None
