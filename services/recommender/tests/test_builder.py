import unittest
from dataclasses import replace
from datetime import timedelta

from app.builder import Builder
from tests.fakes import CURATED, FakeRepository


class BuilderTest(unittest.TestCase):
    def setUp(self):
        self.calls = []

    def builder(self, repository):
        def content(_movies):
            self.calls.append("content")
            return {"m1": ["m2"]}, {"ids": ["m1"]}, {}

        def collaborative(_reviews):
            self.calls.append("collaborative")
            return {"u1": ["m2"]}, {}

        return Builder(repository, 600, content, collaborative)

    def warm(self, status="READY"):
        """Repositorio con artefactos ya persistidos, como tras un primer arranque."""
        repository = FakeRepository()
        self.builder(repository).reconcile()
        repository.state["status"] = status
        repository.history.clear()
        self.calls.clear()
        return repository

    def test_waits_while_catalog_is_not_curated(self):
        repository = FakeRepository(status="CLEANING", curated=False)
        self.assertEqual(self.builder(repository).reconcile(), "waiting")
        self.assertEqual((self.calls, repository.history), ([], []))

    def test_cold_start_persists_before_ready(self):
        repository = FakeRepository()
        self.assertEqual(self.builder(repository).reconcile(), "full")
        self.assertEqual(repository.history, ["save_full", "READY"])

    def test_warm_start_loads_without_training(self):
        repository = self.warm()
        self.assertEqual(self.builder(repository).reconcile(), "loaded")
        self.assertEqual((self.calls, repository.history), ([], []))

    def test_loaded_artifacts_with_indexing_status_become_ready(self):
        repository = self.warm(status="INDEXING")
        self.builder(repository).reconcile()
        self.assertEqual((self.calls, repository.history), ([], ["READY"]))

    def test_duplicate_event_is_ignored(self):
        repository = FakeRepository()
        builder = self.builder(repository)
        builder.reconcile()
        self.calls.clear()
        snapshot = builder.snapshot
        self.assertEqual(builder.reconcile(), "current")
        self.assertIs(builder.snapshot, snapshot)
        self.assertEqual(self.calls, [])

    def test_new_reviews_retrain_only_collaborative_and_stay_ready(self):
        repository = self.warm()
        repository.current = replace(repository.current, reviews_count=101)
        builder = self.builder(repository)
        self.assertEqual(builder.reconcile(), "retrained")
        self.assertEqual(self.calls, ["collaborative"])
        self.assertEqual(repository.history, ["save_collaborative"])
        self.assertEqual(builder.snapshot.fingerprint, repository.current)

    def test_changed_vote_with_same_count_retrains(self):
        repository = self.warm()
        builder = self.builder(repository)
        builder.reconcile()
        repository.current = replace(repository.current, reviews_max_updated_at=CURATED + timedelta(hours=1))
        self.assertEqual(builder.reconcile(), "retrained")
        self.assertEqual(builder.reconcile(), "current")
        self.assertEqual(self.calls, ["collaborative"])

    def test_new_reviews_while_indexing_retrain_before_ready(self):
        repository = self.warm(status="INDEXING")
        repository.current = replace(repository.current, reviews_count=101)
        self.builder(repository).reconcile()
        self.assertEqual(repository.history, ["save_collaborative", "READY"])

    def test_missing_artifacts_with_ready_status_go_back_to_indexing(self):
        repository = self.warm()
        repository.stored = repository.meta = None
        self.assertEqual(self.builder(repository).reconcile(), "full")
        self.assertEqual(repository.history, ["INDEXING", "save_full", "READY"])

    def test_artifacts_from_another_curation_are_rebuilt(self):
        repository = self.warm()
        repository.current = replace(repository.current, curation_completed_at=CURATED + timedelta(days=1))
        self.assertEqual(self.builder(repository).reconcile(), "full")

    def test_incomplete_artifacts_are_rebuilt(self):
        repository = self.warm()
        repository.meta["counts"]["similar"] += 1
        self.assertEqual(self.builder(repository).reconcile(), "full")

    def test_failed_build_keeps_indexing(self):
        repository = FakeRepository()

        def broken(_movies):
            raise RuntimeError("boom")

        with self.assertRaises(RuntimeError):
            Builder(repository, 600, broken).reconcile()
        self.assertEqual(repository.state["status"], "INDEXING")


if __name__ == "__main__":
    unittest.main()
