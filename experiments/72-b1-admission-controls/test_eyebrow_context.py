"""Check both source selectors against the eyebrow001 successor and its iris predecessor."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import tempfile
import unittest

import door_query_source_context as door
import eyebrow_source_context as brow
import iris_source_context as iris
from test_contact_fit_context import replace_entry
from test_contact_target_context import ROOT, gates, link_iris_source, load, source_names


class EyebrowContext(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.live = gates(ROOT)
        cls.receipts = [gate(ROOT) for gate in cls.live]
        temp = tempfile.TemporaryDirectory(prefix='nvwa-eyebrow001-')
        cls.addClassCleanup(temp.cleanup)
        workspace = Path(temp.name).resolve()
        cls.candidate = workspace / 'eyebrow001'
        cls.prior = workspace / 'iris'
        for name in source_names(ROOT, cls.receipts):
            path = cls.candidate / name
            path.parent.mkdir(parents=True, exist_ok=True)
            os.link(ROOT / name, path)
        link_iris_source(cls.prior, cls.receipts)

    def test_delta_reaches_both_selectors_and_export_closure(self):
        first, second = self.receipts
        self.assertEqual((first['id'], second[0]), (brow.ID, brow.ID))
        self.assertEqual(first['current_rust_execution'], 'NOT-RUN')
        policy = json.loads((ROOT / brow.MANIFEST).read_bytes())
        self.assertEqual(policy['predecessor_commit'], brow.PREDECESSOR)
        closure = load(ROOT / door.EXP73 / 'build.py').closure()
        for name in policy['after'].keys() | {brow.MANIFEST}:
            raw = (ROOT / name).read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            self.assertEqual((first['files'][name], closure[name]), (digest, digest), name)
            self.assertEqual(second[1][name], {'sha256': digest, 'bytes': len(raw)}, name)
        old = [gate(self.prior) for gate in gates(self.prior)]
        self.assertEqual((old[0]['id'], old[1][0]), (iris.ID, iris.ID))
        self.assertEqual([gate(self.prior) for gate in self.live], old)
        entries = json.loads((ROOT / brow.ASSET_DIR / 'SOURCE.json').read_bytes())['source_entries']
        self.assertEqual({Path(name).name for name in entries},
                         {Path(name).name for name in brow.ORIGINALS})
        for entry, pin in entries.items():
            self.assertEqual(pin, second[1][f'{brow.ASSET_DIR}/{Path(entry).name}'])

    def test_both_selectors_reject_asset_control_and_product_drift(self):
        source = 'crates/nvwa-core/src/appearance.rs'
        texture = f'{brow.ASSET_DIR}/eyebrow001.png'
        for tree, name, replacement, reason in (
            (self.candidate, texture, None, 'eyebrow asset inventory'),
            (self.candidate, texture, b'changed texture', 'source bytes mismatch'),
            (self.candidate, brow.ASSET_DIR + '/extra.png', b'extra', 'eyebrow asset inventory'),
            (self.candidate, source, self.prior / source, 'source bytes mismatch'),
            (self.candidate, brow.MANIFEST, b'{}', 'candidate manifest identity'),
            (self.candidate, brow.HELPER, b'# changed', 'source bytes mismatch'),
            (self.candidate, 'crates/nvwa-core/src/extra_brow.rs', b'// extra', 'Rust source inventory mismatch'),
            (self.prior, source, ROOT / source, 'source bytes mismatch'),
            (self.prior, texture, ROOT / texture, 'missing/nonregular: .*input-context-v4-eyebrow001'),
        ):
            with replace_entry(tree, name) as path:
                if isinstance(replacement, Path):
                    os.link(replacement, path)
                elif replacement is not None:
                    path.write_bytes(replacement)
                for label, gate in zip(('72', '73'), self.live):
                    with self.subTest(selector=label, path=name), self.assertRaisesRegex(ValueError, reason):
                        gate(tree)
        with replace_entry(self.candidate, texture) as path:
            path.symlink_to(ROOT / texture)
            for gate in self.live:
                with self.assertRaisesRegex(ValueError, 'nonregular asset tree node'):
                    gate(self.candidate)

    def test_waist_gates_reject_each_orphan_eyebrow_product(self):
        policy = json.loads((ROOT / brow.MANIFEST).read_bytes())
        new_rust = {name for name, pin in policy['before'].items()
                    if pin is None and name.startswith('crates/') and name.endswith('.rs')}
        for experiment in (brow.EXP72, door.EXP73):
            cohort = load(ROOT / experiment / 'test_waist_context.py').WaistSourceContext
            self.addCleanup(cohort.doClassCleanups)
            cohort.setUpClass()
            case = cohort()
            if experiment == door.EXP73:
                # The isolated historical waist fixture needs its pre-V15 vendor sources.
                for leaf in ('morphs.rs', 'template.rs'):
                    name = 'vendor/humentity/src/' + leaf
                    raw = (ROOT / 'scripts/b1-inputs-pre-v15' / leaf).read_bytes()
                    self.assertEqual(hashlib.sha256(raw).hexdigest(), case.files[name]['sha256'])
                    (case.waist_root / name).write_bytes(raw)
            case.gate()
            for name in sorted(new_rust | brow.ASSETS):
                with self.subTest(experiment=experiment, path=name), replace_entry(case.waist_root, name) as path:
                    os.link(ROOT / name, path)
                    with self.assertRaisesRegex((AssertionError, ValueError),
                                                'eyebrow001 product requires the complete V4 source context'):
                        case.invoke_gate()
            case.gate()

    def test_history_authenticates_eyebrow_entry_points(self):
        history = runpy.run_path(str(ROOT / 'scripts/check-v15-history.py'))
        check = history['check_eyebrow_bootstrap']
        check(self.candidate)
        for name in door.ENTRY_POINTS | {brow.HELPER, 'scripts/check-v15-live73.py'}:
            with self.subTest(path=name), replace_entry(self.candidate, name) as path:
                path.write_bytes((ROOT / name).read_bytes() + b'\n')
                with self.assertRaisesRegex(history['ReplayError'], 'unverified eyebrow001 entry point'):
                    check(self.candidate)
