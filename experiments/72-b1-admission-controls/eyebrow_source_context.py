"""Authenticate the optional eyebrow001 sources and replay the complete iris predecessor."""
import hashlib
import json
from types import SimpleNamespace

EXP72 = 'experiments/72-b1-admission-controls'
ID = 'nvwa-v4-eyebrow001-source-context-v1'
PREDECESSOR = 'ad1dc42a50b8812346376f6cd3b6addb329f27a4'
MANIFEST = f'{EXP72}/input-context-v4-eyebrow001-v1.json'
HELPER = f'{EXP72}/eyebrow_source_context.py'
TEST = f'{EXP72}/test_eyebrow_context.py'
RETAINED = f'{EXP72}/fixtures/pre-v4-eyebrow001'
ASSET_DIR = 'assets/appearances/eyebrow001'
ORIGINALS = {f'{ASSET_DIR}/eyebrow001.{extension}' for extension in ('obj', 'mhclo', 'mhmat', 'png')}
ASSETS = ORIGINALS | {f'{ASSET_DIR}/SOURCE.json', f'{ASSET_DIR}/licenses/CC0-1.0.txt'}


def need(ok, detail):
    if not ok:
        raise ValueError('V4 eyebrow001 exact source: ' + detail)


def verify(root, travel, contact, fit, door, iris, integration, door_raw, iris_raw, raw):
    data = json.loads(raw)
    before, after = data['before'], data['after']
    changed = {name for name, pin in before.items() if pin is not None}
    added = before.keys() - changed
    need(set(data) == {'format', 'predecessor_context', 'predecessor_commit', 'before', 'after'}
         and data['format'] == ID and data['predecessor_context'] == iris.ID
         and data['predecessor_commit'] == PREDECESSOR and before.keys() == after.keys()
         and ASSETS <= added and all(before[name] != pin for name, pin in after.items()),
         'manifest schema or delta')
    v15, previous = travel.expected(integration)
    need(v15.file(root, MANIFEST).read_bytes() == raw, 'candidate manifest identity')
    need(v15.inventory(root, ASSET_DIR) == ASSETS, 'eyebrow asset inventory')
    need(v15.inventory(root, RETAINED) == {f'{RETAINED}/{name}' for name in changed},
         'predecessor fixture inventory')

    def prior_file(base, name):
        if base == root and name in changed:
            return v15.file(root, f'{RETAINED}/{name}')
        return v15.file(base, name)

    def prior_inventory(base, prefix):
        actual = v15.inventory(base, prefix)
        return actual - added if base == root and prefix.startswith('crates/') else actual

    prior = SimpleNamespace(NAME=v15.NAME, file=prior_file, inventory=prior_inventory, pin=v15.pin)
    prior_travel = SimpleNamespace(NAME=travel.NAME, expected=lambda _: (prior, previous),
                                   verify_files=travel.verify_files)
    _, expected = iris.verify(root, prior_travel, contact, fit, door, integration, door_raw, iris_raw)
    need(not (added | {MANIFEST}) & expected.keys(), 'unexpected predecessor addition')
    digest = hashlib.sha256(raw).hexdigest()
    for name, pin in after.items():
        if name in changed:
            # Some build and packaging paths first enter the selectors in this release.
            need(v15.pin(prior_file(root, name)) == before[name] == expected.get(name, before[name]),
                 'predecessor bytes: ' + name)
        path = v15.file(root, name)
        if name in door.ENTRY_POINTS:
            expected[name] = fit.template_pin(path, pin, 'EYEBROW_MANIFEST_SHA', digest)
        else:
            need(v15.pin(path) == pin, 'source bytes mismatch: ' + name)
            expected[name] = pin
    expected[MANIFEST] = v15.pin(v15.file(root, MANIFEST))
    return ID, expected
