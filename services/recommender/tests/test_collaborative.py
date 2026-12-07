import random
import unittest

import numpy as np

from app.collaborative import candidate_movies, fit_svd, named_ratings, recommend_users, score_matrix


def reviews():
    rng = random.Random(7)
    rows = [
        {"user_id": f"u{u}", "movie_id": f"m{m}", "rating": rng.randint(1, 5)}
        for u in range(30)
        for m in rng.sample(range(40), 15)
    ]
    # Una película con una sola reseña y reseñas anónimas que no deben contar
    rows.append({"user_id": "u0", "movie_id": "rara", "rating": 5})
    rows += [{"user_id": "", "movie_id": "anonima", "rating": 5} for _ in range(50)]
    return rows


class CollaborativeTest(unittest.TestCase):
    def test_anonymous_reviews_are_ignored(self):
        ratings = named_ratings(reviews())
        self.assertNotIn("", set(ratings.user))
        self.assertNotIn("anonima", candidate_movies(ratings, 5))
        self.assertNotIn("rara", candidate_movies(ratings, 5))

    def test_vectorized_scores_match_predict(self):
        ratings = named_ratings(reviews())
        model = fit_svd(ratings)
        users, movies, scores = score_matrix(model, candidate_movies(ratings, 5), bias_penalty=0.0)
        for u, m in ((0, 0), (3, 5), (10, 2)):
            expected = model.predict(users[u], movies[m], clip=False).est
            self.assertAlmostEqual(scores[u, m], expected, places=6)

    def test_bias_penalty_removes_part_of_item_bias(self):
        ratings = named_ratings(reviews())
        model = fit_svd(ratings)
        candidates = candidate_movies(ratings, 5)
        _, movies, full = score_matrix(model, candidates, bias_penalty=0.0)
        _, _, half = score_matrix(model, candidates, bias_penalty=0.5)
        bias = [model.bi[model.trainset.to_inner_iid(m)] for m in movies]
        np.testing.assert_allclose(full[0] - half[0], 0.5 * np.array(bias))

    def test_excludes_seen_and_is_reproducible(self):
        data = reviews()
        first, candidates = recommend_users(data, min_reviews=5)
        self.assertEqual(first, recommend_users(data, min_reviews=5)[0])
        self.assertNotIn("", first)
        self.assertGreater(candidates, 0)
        for user, ids in first.items():
            seen = {r["movie_id"] for r in data if r["user_id"] == user}
            self.assertFalse(seen & set(ids))
            self.assertLessEqual(len(ids), 30)

    def test_no_named_reviews(self):
        self.assertEqual(recommend_users([]), ({}, 0))


if __name__ == "__main__":
    unittest.main()
