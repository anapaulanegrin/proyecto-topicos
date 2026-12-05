import unittest

from app.baseline import compute_baseline


def movie(movie_id, rating, votes):
    return {"_id": movie_id, "imdb": {"rating": rating, "votes": votes}}


class BaselineTest(unittest.TestCase):
    def test_invalid_movies_are_excluded_from_ranking_and_constants(self):
        valid = [movie("a", 8.0, 1000), movie("b", 6.0, 100)]
        invalid = [movie("c", None, 999999), movie("d", 10.0, None), movie("e", 10.0, 0), {"_id": "f"}]
        result = compute_baseline(valid + invalid)
        self.assertEqual(result.c, 7.0)
        self.assertEqual(result.m, compute_baseline(valid).m)
        self.assertEqual(result.excluded, 4)
        self.assertEqual(set(result.ids), {"a", "b"})

    def test_few_votes_do_not_dominate(self):
        movies = [movie("tiny", 10.0, 5), movie("big", 8.5, 500000), movie("mid", 5.0, 300000)]
        self.assertEqual(compute_baseline(movies).ids[0], "big")

    def test_empty_catalog(self):
        self.assertEqual(compute_baseline([]).ids, [])


if __name__ == "__main__":
    unittest.main()
