import unittest
from dataclasses import replace
from datetime import timedelta

from app.store import Repository, Signature, Snapshot, is_valid, meta_document, now
from tests.fakes import CURATED

SIGNATURE = Signature(CURATED, 100, None)
SNAPSHOT = Snapshot({"m1": []}, {"u1": [], "u2": []}, {"ids": []}, SIGNATURE, now(), {})


class ValidityTest(unittest.TestCase):
    def setUp(self):
        self.meta = meta_document(SNAPSHOT)

    def test_matching_artifacts_are_valid(self):
        self.assertTrue(is_valid(self.meta, SIGNATURE, 1, 2))

    def test_changes_in_reviews_do_not_invalidate(self):
        changed = Signature(CURATED, 101, CURATED)
        self.assertTrue(is_valid(self.meta, changed, 1, 2))
        self.assertNotEqual(Signature.from_doc(self.meta["fingerprint"]), changed)

    def test_vote_change_alters_fingerprint(self):
        self.assertNotEqual(SIGNATURE, replace(SIGNATURE, reviews_max_updated_at=CURATED))

    def test_invalid_cases(self):
        other_curation = replace(SIGNATURE, curation_completed_at=CURATED + timedelta(seconds=1))
        self.assertFalse(is_valid(None, SIGNATURE, 1, 2))
        self.assertFalse(is_valid(self.meta, other_curation, 1, 2))
        self.assertFalse(is_valid(self.meta, SIGNATURE, 0, 2))
        self.assertFalse(is_valid(self.meta, SIGNATURE, 1, 1))
        self.assertFalse(is_valid({**self.meta, "schemaVersion": 0}, SIGNATURE, 1, 2))

    def test_load_skips_collections_when_meta_missing(self):
        class FailIfRead:
            def find(self, *_args, **_kwargs):
                raise AssertionError("No debería leer la colección si recs_meta no coincide")

        class FakeDb:
            recs_meta = type("Meta", (), {"find_one": staticmethod(lambda _q: None)})()
            recs_similar = FailIfRead()
            recs_user = FailIfRead()

        self.assertIsNone(Repository(FakeDb()).load(SIGNATURE))


if __name__ == "__main__":
    unittest.main()
