import unittest

from app.content import build_similar, name_token, soup


def movie(movie_id, director, plot, genres=("Drama",)):
    return {"_id": movie_id, "directors": [director], "cast": [], "genres": list(genres), "plot": plot}


CATALOG = [
    movie("a", "Todd Phillips", "a clown descends into madness"),
    movie("b", "Todd Phillips", "a clown descends into madness again"),
    movie("c", "Todd Phillips", "a clown descends into madness forever"),
    movie("d", "Ana Pérez", "space pirates chase a comet", ("Sci-Fi",)),
    movie("e", "Ana Pérez", "space pirates chase another comet", ("Sci-Fi",)),
]


class ContentTest(unittest.TestCase):
    def test_names_and_genres_become_single_tokens(self):
        self.assertEqual(name_token("Todd Phillips"), "toddphillips")
        self.assertEqual(name_token("Sci-Fi"), "scifi")
        self.assertEqual(name_token("Ana Pérez"), "anaperez")
        self.assertIn("toddphillips", soup(CATALOG[0]))

    def test_excludes_itself_and_repeats(self):
        similar, vocabulary = build_similar(CATALOG, {}, 6.0)
        self.assertGreater(vocabulary, 0)
        for movie_id, ids in similar.items():
            self.assertNotIn(movie_id, ids)
            self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(similar["d"][0], "e")

    def test_rating_reorders_candidates_and_missing_wr_uses_c(self):
        high, _ = build_similar(CATALOG, {"b": 1.0, "c": 9.0}, 6.0)
        self.assertLess(high["a"].index("c"), high["a"].index("b"))
        # Sin WR, "b" pesa C = 6 y supera a "c" con WR 1
        missing, _ = build_similar(CATALOG, {"c": 1.0}, 6.0)
        self.assertLess(missing["a"].index("b"), missing["a"].index("c"))

    def test_block_size_does_not_change_result(self):
        self.assertEqual(build_similar(CATALOG, {}, 6.0, block_size=2)[0], build_similar(CATALOG, {}, 6.0)[0])


if __name__ == "__main__":
    unittest.main()
