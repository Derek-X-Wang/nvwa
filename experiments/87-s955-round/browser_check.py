"""Hosted-only keyboard interaction with the preinstalled Chromium WebDriver.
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
        print('WEB NOT-RUN: preinstalled browser or driver unavailable; no installation attempted.')
        return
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
        value = execute('return window.roundEvidence && window.roundEvidence()')
        if value:
            require(not value['failure'], value['failure'])
            require(value['coverage']['ticks'] == value['tick'] + 1, 'browser coverage missing a step')
        return value

    def wait_for(predicate, label):
        deadline = time.monotonic() + 100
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
        page = Path(__file__).with_name('round.html').resolve().as_uri()
        request('POST', session + '/url', {'url': page})
        start = wait_for(lambda v: v['tick'] >= 3, 'initial')
        require(start['target'] == 2.4 and start['report']['minimum'] > .39, 'initial bodies not clear')
        require(execute('return document.location.protocol') == 'file:', 'not single-open file')
        require(execute('return performance.getEntriesByType("resource").length') == 0, 'external resource requested')
        require(execute('return navigator.onLine') is False, 'browser was not offline')
        element = request('POST', session + '/element', {'using': 'css selector', 'value': '#separation'})
        element_id = next(iter(element.values()))
        keys = session + '/element/' + element_id + '/value'
        # WebDriver native range keyboard interaction, not a direct solver call.
        request('POST', keys, {'text': '\ue011', 'value': ['\ue011']})  # Home -> compress
        touch = wait_for(lambda v: v['target'] == 1.54 and abs(v['separation'] - 1.54) < 1e-10, 'inward slider')
        held = wait_for(lambda v: v['tick'] >= touch['tick'] + 65, 'hold')
        require(held['report']['minimum'] < .002 and held['report']['contacts'] > 0, 'no contact')
        require(held['report']['nearSpan'][0] < .04 and min(held['report']['nearSpan'][1:]) > .3, 'no flattened contact region')
        for body in held['report']['bodies']:
            require(body['extent'][0] < -.08 and min(body['extent'][1:]) > .02, 'no flatten/bulge')
        require('1.54' in execute('return document.getElementById("target").value'), 'target label incorrect')
        request('POST', keys, {'text': '\ue010', 'value': ['\ue010']})  # End -> release
        apart = wait_for(lambda v: v['target'] == 2.4 and abs(v['separation'] - 2.4) < 1e-10, 'reverse slider')
        final = wait_for(lambda v: v['tick'] >= apart['tick'] + 65, 'recovery')
        require(final['report']['minimum'] > .35, 'release clearance failed')
        for body in final['report']['bodies']:
            require(body['residual'] < .005 and max(abs(x) for x in body['extent']) < .005, 'release residual too large')
        coverage = final['coverage']
        require(coverage['inverted'] == coverage['crossBody'] == coverage['self'] == 0, 'invalid discrete state')
        require(coverage['minGap'] >= -1e-9 and coverage['maxVolume'] < .05, 'gap or volume error')
        require(final['checkedMinJ'] > 1e-6, 'invalid prediction or correction sweep')
        for phase, sample in [('initial', start), ('target reached', touch), ('held', held), ('reversed target reached', apart), ('recovered', final)]:
            print('WEB_STATE', phase, json.dumps(sample), flush=True)
        require(execute('return document.getElementById("error").textContent') == '', 'visible error')
        require(execute('return document.getElementById("scene").getContext("2d") !== null'), 'canvas missing')
        print('WEB VERIFIED: offline file, actual range Home/End, reversal, every solved step measured; no images or screenshots.')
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
