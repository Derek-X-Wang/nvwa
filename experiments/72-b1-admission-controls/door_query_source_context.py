"""Extend the contact-fit source context with the exact door-query delta."""
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

EXP72 = 'experiments/72-b1-admission-controls'
EXP73 = 'experiments/73-high-poly-eyes'
ID = 'nvwa-door-query-source-context-v1'
PREDECESSOR = '49c72c64db80d1df55ea632598e7cf701adadb69'
MANIFEST = f'{EXP72}/input-context-door-query-v1.json'
HELPER = f'{EXP72}/door_query_source_context.py'
TEST = f'{EXP72}/test_door_query_context.py'
RETAINED = f'{EXP72}/fixtures/pre-door-query'
ENTRY_POINTS = {
    f'{EXP72}/run.py', f'{EXP73}/frozen_context.py', 'scripts/check-v15-history.py',
}
PRODUCT_ADDITIONS = {
    'crates/nvwa-cli/src/motion_query/door_query.rs',
    'crates/nvwa-runtime/src/b1/door_measurement.rs',
}
CHANGED = ENTRY_POINTS | {
    'Cargo.lock', 'crates/nvwa-cli/Cargo.toml', 'crates/nvwa-cli/src/main.rs',
    'crates/nvwa-cli/src/motion_query.rs', 'crates/nvwa-cli/tests/reference_motion.rs',
    'crates/nvwa-runtime/src/b1.rs', 'crates/nvwa-runtime/src/b1/foot_clearance.rs',
    'crates/nvwa-runtime/src/b1/sole_measurement.rs', 'crates/nvwa-runtime/src/lib.rs',
    'docs/CLI-SUPPORT.md', 'scripts/check-v15-live73.py',
    f'{EXP72}/test_contact_fit_context.py', f'{EXP72}/test_contact_target_context.py',
    f'{EXP73}/build.py',
}
ADDED = PRODUCT_ADDITIONS | {HELPER, TEST} | {f'{RETAINED}/{name}' for name in CHANGED}


def need(ok, detail):
    if not ok:
        raise ValueError('door-query exact source: ' + detail)


def records(raw, fit):
    data = json.loads(raw)
    need(set(data) == {'format', 'predecessor_context', 'predecessor_commit', 'before', 'after'}
         and data['format'] == ID and data['predecessor_context'] == fit.ID
         and data['predecessor_commit'] == PREDECESSOR
         and data['before'].keys() == data['after'].keys() == CHANGED | ADDED
         and {name for name, pin in data['before'].items() if pin is None} == ADDED
         and all(pin != data['after'][name] for name, pin in data['before'].items()),
         'manifest schema, predecessor or delta')
    return data


def verify(root, travel, contact, fit, integration, raw):
    data = records(raw, fit)
    v15, previous = travel.expected(integration)
    need(v15.file(root, MANIFEST).read_bytes() == raw, 'candidate manifest identity')
    need(v15.inventory(root, RETAINED) == {f'{RETAINED}/{name}' for name in CHANGED},
         'predecessor fixture inventory')

    # Reuse every contact-fit check against its predecessor view. Only the
    # declared replacements and the two new Rust files differ in that view.
    def prior_file(base, name):
        if base == root and name in CHANGED:
            return v15.file(root, f'{RETAINED}/{name}')
        return v15.file(base, name)

    def prior_inventory(base, prefix):
        actual = v15.inventory(base, prefix)
        return actual - PRODUCT_ADDITIONS if base == root else actual

    prior_view = SimpleNamespace(NAME=v15.NAME, file=prior_file, inventory=prior_inventory, pin=v15.pin)
    prior_travel = SimpleNamespace(NAME=travel.NAME, expected=lambda _: (prior_view, previous),
                                   verify_files=travel.verify_files)
    _, expected = fit.verify(root, prior_travel, contact, integration)
    need(not (ADDED | {MANIFEST}) & expected.keys(), 'unexpected predecessor addition')
    digest = hashlib.sha256(raw).hexdigest()
    for name, before in data['before'].items():
        after = data['after'][name]
        path = v15.file(root, name)
        if name in CHANGED:
            need(v15.pin(prior_file(root, name)) == before == expected.get(name, before),
                 'predecessor bytes: ' + name)
        if name in ENTRY_POINTS:
            expected[name] = fit.template_pin(path, after, 'DOOR_MANIFEST_SHA', digest)
        else:
            need(v15.pin(path) == after, 'source bytes mismatch: ' + name)
            expected[name] = after
    expected[MANIFEST] = v15.pin(v15.file(root, MANIFEST))
    return ID, expected
