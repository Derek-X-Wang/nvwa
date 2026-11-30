"""Exercise both production selectors with complete and mixed door-query sources."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest

import door_query_source_context as door
from test_contact_fit_context import replace_entry
from test_contact_target_context import ROOT, gates, link_contact_fit_source, load, source_names


class DoorQueryContext(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.live = gates(ROOT)
        cls.receipts = [gate(ROOT) for gate in cls.live]
        temp = tempfile.TemporaryDirectory(prefix='nvwa-door-query-')
        cls.addClassCleanup(temp.cleanup)
        workspace = Path(temp.name).resolve()
        cls.candidate = workspace / 'door-query'
        cls.prior = workspace / 'contact-fit'
        for name in source_names(ROOT, cls.receipts):
            path = cls.candidate / name
            path.parent.mkdir(parents=True, exist_ok=True)
            os.link(ROOT / name, path)
        link_contact_fit_source(cls.prior, cls.receipts)

    def test_exact_successor_and_predecessor(self):
        first, second = [gate(self.candidate) for gate in self.live]
        self.assertEqual([first, second], self.receipts)
        self.assertEqual((first['id'], second[0]), (door.ID, door.ID))
        self.assertEqual(first['current_rust_execution'], 'NOT-RUN')
        policy = json.loads((self.candidate / door.MANIFEST).read_bytes())
        self.assertEqual(policy['predecessor_commit'], '49c72c64db80d1df55ea632598e7cf701adadb69')
        for name in door.PRODUCT_ADDITIONS | {door.MANIFEST, 'Cargo.lock', 'crates/nvwa-cli/Cargo.toml'}:
            raw = (ROOT / name).read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            self.assertEqual(first['files'][name], digest)
            self.assertEqual(second[1][name], {'bytes': len(raw), 'sha256': digest})
        old = [gate(self.prior) for gate in gates(self.prior)]
        self.assertEqual((old[0]['id'], old[1][0]),
                         ('nvwa-contact-fit-source-context-v1', 'nvwa-contact-fit-source-context-v1'))
        self.assertEqual([gate(self.prior) for gate in self.live], old)

    def test_rejects_unknown_missing_and_mixed_sources(self):
        rogue = 'crates/nvwa-runtime/src/b1/unknown_door.rs'
        cli = 'crates/nvwa-cli/Cargo.toml'
        module = 'crates/nvwa-cli/src/motion_query/door_query.rs'
        scenarios = (
            (self.candidate, rogue, b'// unexpected Rust source\n', 'Rust source inventory mismatch'),
            (self.candidate, module, None, 'missing/nonregular'),
            (self.candidate, cli, self.prior / cli, 'source bytes mismatch'),
            (self.candidate, door.MANIFEST, b'{}', 'candidate manifest identity'),
            (self.prior, module, ROOT / module, 'missing/nonregular: .*input-context-door-query-v1.json'),
        )
        for tree, name, replacement, reason in scenarios:
            with replace_entry(tree, name) as path:
                if isinstance(replacement, Path):
                    os.link(replacement, path)
                elif replacement is not None:
                    path.write_bytes(replacement)
                for label, gate in zip(('72', '73'), self.live):
                    with self.subTest(selector=label, path=name), self.assertRaisesRegex(ValueError, reason):
                        gate(tree)

    def test_export_closure_binds_the_complete_door_query_cohort(self):
        build_path = f'{door.EXP73}/build.py'
        closure = load(ROOT / build_path).closure()
        for name in door.ADDED | {door.MANIFEST, build_path}:
            with self.subTest(path=name):
                self.assertEqual(closure.get(name), hashlib.sha256((ROOT / name).read_bytes()).hexdigest())

    def test_history_authenticates_each_new_entry_point_before_execution(self):
        history = runpy.run_path(str(ROOT / 'scripts/check-v15-history.py'))
        check = history['check_door_bootstrap']
        check(self.candidate)
        for name in door.ENTRY_POINTS | {door.HELPER, 'scripts/check-v15-live73.py'}:
            with self.subTest(path=name), replace_entry(self.candidate, name) as path:
                path.write_bytes((ROOT / name).read_bytes() + b'\n')
                with self.assertRaisesRegex(history['ReplayError'], 'unverified door-query entry point'):
                    check(self.candidate)
