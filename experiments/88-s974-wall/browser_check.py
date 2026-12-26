"""Hosted-only wall page interaction with the preinstalled Chromium WebDriver.
No dependencies, screenshots, server, or browser output files are requested.
"""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import time
import urllib.request


def installed_driver():
    candidates = [shutil.which('chromedriver')]
    if os.environ.get('CHROMEWEBDRIVER'):
        candidates.append(str(Path(os.environ['CHROMEWEBDRIVER']) / 'chromedriver'))
    return next((p for p in candidates if p and Path(p).is_file()), None)


def process_identity(pid):
    """Linux PID, kernel start tick, parent PID and full command (no env)."""
    proc = Path('/proc') / str(pid)
    stat = (proc / 'stat').read_text().rsplit(')', 1)[1].split()
    cmd = (proc / 'cmdline').read_bytes().rstrip(b'\0').decode().split('\0')
    return {'pid': pid, 'startTick': stat[19], 'parent': int(stat[1]), 'command': cmd}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run():
    driver_binary = installed_driver()
    chrome = shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chromium-browser')
    if not driver_binary or not chrome:
        raise RuntimeError("WEB NOT-RUN: preinstalled browser or driver unavailable; no installation attempted.")
    print('BROWSER', subprocess.check_output([chrome, '--version'], text=True).strip())
    print('DRIVER', subprocess.check_output([driver_binary, '--version'], text=True).strip())
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    command = [driver_binary, f'--port={port}', '--allowed-ips=127.0.0.1']
    driver = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    owned = process_identity(driver.pid)
    print('OWNED DRIVER', json.dumps(owned), flush=True)
    session = None
    browser = None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def request(method, endpoint, data=None):
        body = json.dumps(data).encode() if data is not None else None
        req = urllib.request.Request(base + endpoint, data=body, method=method,
                                     headers={'Content-Type': 'application/json'})
        with opener.open(req, timeout=20) as response:
            return json.load(response)['value']

    def execute(script):
        return request('POST', session + '/execute/sync', {'script': script, 'args': []})

    def state():
        value = execute('return window.wallEvidence && window.wallEvidence()')
        if value:
            require(not value['failure'], value['failure'])
            require(value['coverage']['states'] == value['tick'] + 1, 'browser coverage missing a step')
        return value

    def wait_for(predicate, label):
        deadline = time.monotonic() + 150
        while time.monotonic() < deadline:
            value = state()
            if value and predicate(value):
                return value
            time.sleep(.20)
        raise RuntimeError('timeout at ' + label + ': ' + json.dumps(state()))

    try:
        for _ in range(50):
            try:
                if request('GET', '/status')['ready']:
                    break
            except (OSError, ValueError):
                pass
            time.sleep(.1)
        else:
            raise RuntimeError('owned driver failed to start')
        caps = request('POST', '/session', {'capabilities': {'alwaysMatch': {
            'browserName': 'chrome', 'goog:chromeOptions': {'binary': chrome, 'args': [
                '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
                '--window-size=1280,960', '--disable-background-networking', '--disable-sync',
                '--disable-extensions', '--no-first-run', '--no-default-browser-check', '--disk-cache-size=1',
            ]}}}})
        session = '/session/' + caps['sessionId']
        browser_pid = caps['capabilities'].get('goog:processID')
        if browser_pid:
            browser = process_identity(browser_pid)
            require(browser['parent'] == driver.pid, 'browser PID is not a direct child of owned driver')
            print('OWNED BROWSER', json.dumps(browser), flush=True)
        # The actual single-open file works with network disconnected through CDP.
        request('POST', session + '/goog/cdp/execute', {'cmd': 'Network.enable', 'params': {}})
        request('POST', session + '/goog/cdp/execute', {'cmd': 'Network.setCacheDisabled', 'params': {'cacheDisabled': True}})
        request('POST', session + '/goog/cdp/execute', {'cmd': 'Network.emulateNetworkConditions', 'params': {
            'offline': True, 'latency': 0, 'downloadThroughput': 0, 'uploadThroughput': 0}})
        page = Path(__file__).with_name('wall.html').resolve().as_uri()
        request('POST', session + '/url', {'url': page})
        start = wait_for(lambda v: v['tick'] >= 3, 'initial')
        require(start['target'] == 1 and start['report']['minimum'] > .02, 'initial bodies not clear')
        require(execute('return document.location.protocol') == 'file:', 'not offline file')
        expected = {page.replace('wall.html', f) for f in ('physics.js', 'ui.js')}
        scripts = execute('return Array.from(document.scripts, s=>s.src)')
        require(len(scripts) == 2 and set(scripts) == expected, 'unexpected script source')
        # Chromium can omit file:// resource timing entries. The live tick
        # check above proves execution of both exact local script elements.
        resources = execute('return performance.getEntriesByType("resource").map(r=>r.name)')
        require(set(resources) <= expected, 'unexpected resource path: ' + json.dumps(resources))
        require(execute('return navigator.onLine') is False, 'browser was not offline')

        def element(selector):
            result = request('POST', session + '/element', {'using': 'css selector', 'value': selector})
            return session + '/element/' + next(iter(result.values()))

        def key(code):
            request('POST', element('#growth') + '/value', {'text': code, 'value': [code]})

        def verify(state):
            coverage = state['coverage']
            require(coverage['inverted'] == coverage['crossBody'] == coverage['self'] == 0, 'invalid sampled geometry')
            require(coverage['anchorError'] == 0 and coverage['wallGap'] >= 0, 'wall/anchor violation')
            require(coverage['maxVolume'] < .05 and state['checkedMinJ'] > 1e-6, 'tet/volume bound')
            require(coverage['minGap'] is None or coverage['minGap'] >= -1e-9, 'negative gap')
            require(coverage['pairs'] == coverage['states'] * (state['report']['crossCandidates'] +
                    state['report']['selfCandidates']), 'pair visit accounting')

        key('\ue010')  # End -> maximum requested growth
        touch = wait_for(lambda v: v['target'] == 2.2 and abs(v['growth'] - 2.2) < 1e-10, 'grow')
        held = wait_for(lambda v: v['tick'] >= touch['tick'] + 90, 'hold')
        upper = held['report']['bodies'][1]
        require(held['report']['minimum'] < .002 and held['report']['contacts'] > 0, 'no contact')
        require(upper['extent'][0] < -.04 and min(upper['extent'][1:]) > .005, 'no compression/bulge')
        require(upper['lift'] > 0 and upper['contactLift'] > 0, 'no contact lift')
        require('220' in execute('return document.getElementById("target").value'), 'target label incorrect')
        key('\ue011')  # Home -> original rest volume
        apart = wait_for(lambda v: v['target'] == 1 and abs(v['growth'] - 1) < 1e-10, 'reverse')
        final = wait_for(lambda v: v['tick'] >= apart['tick'] + 150, 'recovery')
        require(final['report']['minimum'] > .02, 'release clearance failed')
        require(all(b['residual'] < .005 for b in final['report']['bodies']), 'release residual')
        verify(final)

        # Real select option interaction followed by the same actual slider.
        request('POST', element('#mode option[value="single"]') + '/click', {})
        wait_for(lambda v: v['mode'] == 'single' and v['tick'] >= 3, 'single initial')
        key('\ue010')
        reached = wait_for(lambda v: v['growth'] == 2.2, 'single growth')
        single = wait_for(lambda v: v['tick'] >= reached['tick'] + 90, 'single hold')
        require(len(single['report']['bodies']) == 1, 'single control still has upper body')
        require(single['report']['bodies'][0]['extent'][0] > held['report']['bodies'][0]['extent'][0],
                'single lower growth should exceed constrained axial growth')
        verify(single)

        request('POST', element('#mode option[value="no-growth"]') + '/click', {})
        wait_for(lambda v: v['mode'] == 'no-growth' and v['tick'] >= 3, 'no-growth initial')
        key('\ue010')
        stationary = wait_for(lambda v: v['target'] == 2.2 and v['tick'] >= 85, 'no-growth slider')
        require(stationary['growth'] == 1 and stationary['report']['minimum'] > .02, 'no-growth control moved')
        require(all(b['residual'] < 1e-8 for b in stationary['report']['bodies']), 'no-growth residual')
        verify(stationary)
        for phase, sample in [('initial', start), ('target reached', touch), ('held', held),
                              ('released', apart), ('recovered', final), ('single', single),
                              ('no-growth', stationary)]:
            print('WEB_STATE', phase, json.dumps(sample), flush=True)
        require(execute('return document.getElementById("error").textContent') == '', 'visible error')
        require(execute('return document.getElementById("scene").getContext("2d") !== null'), 'canvas missing')
        print('WEB VERIFIED: live offline range and control selection; every completed step measured; no screenshots.')
    finally:
        # Exact process identity, no name-based or process-group kills. The
        # WebDriver session owns its browser; closing that session closes it.
        if driver.poll() is None:
            require(process_identity(driver.pid) == owned, 'driver ownership changed; refusing to close')
            if session:
                if browser and Path(f'/proc/{browser["pid"]}').exists():
                    require(process_identity(browser['pid']) == browser, 'browser ownership changed; refusing to close')
                request('DELETE', session)
            if driver.poll() is None:
                require(process_identity(driver.pid) == owned, 'driver ownership changed; refusing to terminate')
                driver.terminate()
                driver.wait(timeout=10)
            print('OWNED DRIVER CLOSED', driver.pid, flush=True)


if __name__ == '__main__':
    run()
