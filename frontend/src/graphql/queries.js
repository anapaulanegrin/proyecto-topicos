import { gql } from '@apollo/client';

export const MOVIE_SUMMARY_FRAGMENT = gql`
  fragment MovieSummaryFields on MovieSummary {
    id
    title
    year
    genres
    poster
    rated
    imdb {
      id
      rating
      votes
    }
    communityRating
    reviewCount
  }
`;

export const GET_SYSTEM_STATUS = gql`
  query GetSystemStatus {
    systemStatus {
      status
      progress
      stageDetail
    }
  }
`;

export const GET_USERS = gql`
  query GetUsers($search: String, $limit: Int = 50) {
    users(search: $search, limit: $limit) {
      userId
      userName
    }
  }
`;

export const GET_GENRES = gql`
  query GetGenres {
    genres
  }
`;

export const GET_MOVIES = gql`
  query GetMovies(
    $search: String
    $genre: String
    $sortBy: MovieSortBy = POPULARITY
    $page: Int = 1
    $limit: Int = 20
  ) {
    movies(search: $search, genre: $genre, sortBy: $sortBy, page: $page, limit: $limit) {
      items {
        ...MovieSummaryFields
      }
      total
      page
      limit
      totalPages
    }
  }
  ${MOVIE_SUMMARY_FRAGMENT}
`;

export const GET_MOVIE_DETAIL = gql`
  query GetMovieDetail($id: ID!, $similarLimit: Int = 10) {
    movie(id: $id) {
      id
      title
      year
      runtime
      rated
      genres
      directors
      cast
      writers
      countries
      languages
      plot
      fullplot
      poster
      metacritic
      imdb {
        id
        rating
        votes
      }
      awards {
        wins
        nominations
        text
      }
      communityRating
      similarMovies(limit: $similarLimit) {
        ...MovieSummaryFields
      }
    }
  }
  ${MOVIE_SUMMARY_FRAGMENT}
`;

export const GET_MOVIE_REVIEWS = gql`
  query GetMovieReviews($id: ID!, $page: Int = 1, $limit: Int = 10, $prioritizeUserId: String) {
    movie(id: $id) {
      id
      communityRating
      reviews(page: $page, limit: $limit, prioritizeUserId: $prioritizeUserId) {
        items {
          id
          userId
          userName
          rating
          comment
          date
          source
        }
        total
        page
        limit
        totalPages
      }
    }
  }
`;

export const GET_RECOMMENDED_MOVIES = gql`
  query GetRecommendedMovies($userId: String!, $limit: Int = 12) {
    recommendedMovies(userId: $userId, limit: $limit) {
      ...MovieSummaryFields
    }
  }
  ${MOVIE_SUMMARY_FRAGMENT}
`;

export const GET_USER_REVIEWS = gql`
  query GetUserReviews($userId: String!, $page: Int = 1, $limit: Int = 15) {
    userReviews(userId: $userId, page: $page, limit: $limit) {
      items {
        id
        movieId
        movieTitle
        movieYear
        moviePoster
        movieImdbId
        rating
        comment
        date
        source
      }
      total
      page
      limit
      totalPages
    }
  }
`;

export const GET_AUDIT_SUMMARY = gql`
  query GetAuditSummary {
    auditSummary {
      moviesInitial
      moviesFinal
      reviewsInitial
      reviewsFinal
      completedAt
      metrics {
        moviesDeduplicated
        yearsNormalized
        runtimesFixed
        genresNormalized
        imdbRatingsFixed
        imdbVotesNormalized
        titlesTrimmed
        spamReviewsPurged
        datesNormalized
        orphanReviewsRemoved
        duplicateVotesResolved
        ratingsCastFromString
        usersAnonymized
        ratingsImputedByLlm
        ratingsUnresolved
      }
    }
  }
`;

export const GET_AUDIT_DETAILS = gql`
  query GetAuditDetails($category: String, $page: Int = 1, $limit: Int = 25) {
    auditDetails(category: $category, page: $page, limit: $limit) {
      items {
        id
        entityType
        entityId
        category
        before
        after
        justification
      }
      total
      page
      limit
      totalPages
    }
  }
`;

export const TRANSLATE_MOVIE = gql`
  query TranslateMovie(
    $movieId: ID!
    $targetLang: String = "es"
    $reviewsPage: Int = 1
    $reviewsLimit: Int = 10
    $prioritizeUserId: String
  ) {
    translateMovie(
      movieId: $movieId
      targetLang: $targetLang
      reviewsPage: $reviewsPage
      reviewsLimit: $reviewsLimit
      prioritizeUserId: $prioritizeUserId
    ) {
      movieId
      originalTitle
      targetLang
      plot
      fullplot
      reviews {
        id
        comment
      }
    }
  }
`;
