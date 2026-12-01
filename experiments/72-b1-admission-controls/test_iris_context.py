"""Check the complete iris successor and both sides of its admission boundary."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest

import door_query_source_context as door
import iris_source_context as iris
from test_contact_fit_context import replace_entry
from test_contact_target_context import ROOT, gates, link_door_source, link_iris_source, load


class IrisColorContext(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.live = gates(ROOT)
        current = [gate(ROOT) for gate in cls.live]
        temp = tempfile.TemporaryDirectory(prefix='nvwa-iris-color-')
        cls.addClassCleanup(temp.cleanup)
        workspace = Path(temp.name).resolve()
        cls.candidate = workspace / 'iris'
        cls.prior = workspace / 'door'
        link_iris_source(cls.candidate, current)
        cls.receipts = [gate(cls.candidate) for gate in gates(cls.candidate)]
        link_door_source(cls.prior, current)

    def test_exact_successor_and_door_predecessor(self):
        a, b = [gate(self.candidate) for gate in self.live]
        self.assertEqual([a, b], self.receipts)
        self.assertEqual((a['id'], b[0]), (iris.ID, iris.ID))
        self.assertEqual(a['current_rust_execution'], 'NOT-RUN')
        policy = json.loads((self.candidate / iris.MANIFEST).read_bytes())
        self.assertEqual(policy['predecessor_commit'], 'cdefa648bd4899034193f02b9e0d2567e4b05453')
        closure = load(self.candidate / door.EXP73 / 'build.py').closure()
        for name in policy['after'].keys() | {iris.MANIFEST}:
            digest = hashlib.sha256((self.candidate / name).read_bytes()).hexdigest()
            self.assertEqual((a['files'][name], b[1][name]['sha256'], closure[name]), (digest,) * 3)
        old = [gate(self.prior) for gate in gates(self.prior)]
        self.assertEqual((old[0]['id'], old[1][0]), (door.ID, door.ID))
        self.assertEqual([gate(self.prior) for gate in self.live], old)

    def test_reject_missing_mixed_and_unknown_sources(self):
        appearance = 'crates/nvwa-core/src/appearance.rs'
        for tree, name, replacement, reason in (
            (self.candidate, appearance, self.prior / appearance, 'source bytes mismatch'),
            (self.candidate, appearance, None, 'Rust source inventory mismatch'),
            (self.candidate, iris.HELPER, b'# different helper', 'source bytes mismatch'),
            (self.candidate, iris.MANIFEST, b'{}', 'candidate manifest identity'),
            (self.candidate, 'crates/nvwa-core/src/unknown_iris.rs', b'// extra', 'Rust source inventory mismatch'),
            (self.prior, appearance, self.candidate / appearance, 'source bytes mismatch'),
            (self.prior, iris.HELPER, self.candidate / iris.HELPER, 'missing/nonregular: .*input-context-v4-iris-color'),
        ):
            with replace_entry(tree, name) as path:
                if isinstance(replacement, Path):
                    os.link(replacement, path)
                elif replacement is not None:
                    path.write_bytes(replacement)
                for label, gate in zip(('72', '73'), self.live):
                    with self.subTest(selector=label, path=name), self.assertRaisesRegex(ValueError, reason):
                        gate(tree)

    def test_history_authenticates_new_entry_points(self):
        history = runpy.run_path(str(ROOT / 'scripts/check-v15-history.py'))
        check = history['check_iris_bootstrap']
        check(self.candidate)
        for name in door.ENTRY_POINTS | {iris.HELPER, 'scripts/check-v15-live73.py'}:
            raw = (self.candidate / name).read_bytes()
            with self.subTest(path=name), replace_entry(self.candidate, name) as path:
                path.write_bytes(raw + b'\n')
                with self.assertRaisesRegex(history['ReplayError'], 'unverified iris-color entry point'):
                    check(self.candidate)
