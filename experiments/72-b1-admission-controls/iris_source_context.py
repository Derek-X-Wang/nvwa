"""Admit the exact V4 iris-color successor and replay the unchanged door-query checks."""
import hashlib
import json
from types import SimpleNamespace

EXP72 = 'experiments/72-b1-admission-controls'
ID = 'nvwa-v4-iris-color-source-context-v1'
PREDECESSOR = 'cdefa648bd4899034193f02b9e0d2567e4b05453'
MANIFEST = f'{EXP72}/input-context-v4-iris-color-v1.json'
HELPER = f'{EXP72}/iris_source_context.py'
TEST = f'{EXP72}/test_iris_context.py'
RETAINED = f'{EXP72}/fixtures/pre-v4-iris-color'


def need(ok, detail):
    if not ok:
        raise ValueError('V4 iris-color exact source: ' + detail)


def verify(root, travel, contact, fit, door, integration, door_raw, raw):
    data = json.loads(raw)
    before, after = data['before'], data['after']
    changed = {name for name, pin in before.items() if pin is not None}
    added = before.keys() - changed
    need(set(data) == {'format', 'predecessor_context', 'predecessor_commit', 'before', 'after'}
         and data['format'] == ID and data['predecessor_context'] == door.ID
         and data['predecessor_commit'] == PREDECESSOR and before.keys() == after.keys()
         and all(before[name] != pin for name, pin in after.items()), 'manifest schema or delta')
    v15, previous = travel.expected(integration)
    need(v15.file(root, MANIFEST).read_bytes() == raw, 'candidate manifest identity')
    need(v15.inventory(root, RETAINED) == {f'{RETAINED}/{name}' for name in changed},
         'predecessor fixture inventory')

    def prior_file(base, name):
        if base == root and name in changed:
            return v15.file(root, f'{RETAINED}/{name}')
        return v15.file(base, name)

    prior = SimpleNamespace(NAME=v15.NAME, file=prior_file, inventory=v15.inventory, pin=v15.pin)
    prior_travel = SimpleNamespace(NAME=travel.NAME, expected=lambda _: (prior, previous),
                                   verify_files=travel.verify_files)
    _, expected = door.verify(root, prior_travel, contact, fit, integration, door_raw)
    need(not (added | {MANIFEST}) & expected.keys(), 'unexpected predecessor addition')
    digest = hashlib.sha256(raw).hexdigest()
    for name, pin in after.items():
        if name in changed:
            need(v15.pin(prior_file(root, name)) == before[name] == expected.get(name),
                 'predecessor bytes: ' + name)
        path = v15.file(root, name)
        if name in door.ENTRY_POINTS:
            expected[name] = fit.template_pin(path, pin, 'IRIS_MANIFEST_SHA', digest)
        else:
            need(v15.pin(path) == pin, 'source bytes mismatch: ' + name)
            expected[name] = pin
    expected[MANIFEST] = v15.pin(v15.file(root, MANIFEST))
    return ID, expected
