import unittest

from app.api import clamp_limit, for_user, similar_to
from app.store import Signature, Snapshot, now

SNAPSHOT = Snapshot(
    similar={"m1": ["m2", "m3"]},
    users={"u1": ["m1", "m2", "m3"]},
    baseline={"ids": ["m9", "m8"]},
    fingerprint=Signature(None, 0, None),
    built_at=now(),
    metrics={},
)


def nothing_seen(_user):
    return set()


class ApiTest(unittest.TestCase):
    def test_limit_is_clamped(self):
        self.assertEqual([clamp_limit(v) for v in (None, "abc", "100", "0", "-3", "5")], [12, 12, 30, 1, 1, 5])

    def test_user_with_history(self):
        result = for_user(SNAPSHOT, "u1", 12, lambda _: {"m2"})
        self.assertEqual((result.movie_ids, result.strategy), (["m1", "m3"], "svd"))

    def test_unknown_user_gets_filtered_baseline(self):
        result = for_user(SNAPSHOT, "nuevo", 12, lambda _: {"m9"})
        self.assertEqual((result.movie_ids, result.strategy), (["m8"], "baseline"))

    def test_seen_lookup_failure_serves_unfiltered(self):
        def broken(_user):
            raise TimeoutError

        self.assertEqual(for_user(SNAPSHOT, "u1", 2, broken).movie_ids, ["m1", "m2"])

    def test_similar(self):
        self.assertEqual(similar_to(SNAPSHOT, "m1", 1).movie_ids, ["m2"])
        unknown = similar_to(SNAPSHOT, "no-es-un-id", 12)
        self.assertEqual((unknown.movie_ids, unknown.strategy), ([], "content"))

    def test_before_ready(self):
        self.assertEqual(for_user(None, "u1", 12, nothing_seen).movie_ids, [])
        self.assertEqual(similar_to(None, "m1", 12).movie_ids, [])


if __name__ == "__main__":
    unittest.main()
