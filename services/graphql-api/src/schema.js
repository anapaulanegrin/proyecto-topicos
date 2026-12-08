export const typeDefs = `#graphql
  enum SystemLifecycleStatus {
    INITIALIZING
    CLEANING
    INDEXING
    READY
  }

  enum MovieSortBy {
    POPULARITY
    RATING
    YEAR_DESC
    TITLE_ASC
  }

  type SystemStatus {
    status: SystemLifecycleStatus!
    curationCompleted: Boolean!
    progress: Int
    stageDetail: String
  }

  type UserProfile {
    userId: String!
    userName: String!
  }

  type ImdbInfo {
    id: Int
    rating: Float
    votes: Int
  }

  type AwardsInfo {
    wins: Int
    nominations: Int
    text: String
  }

  type MovieSummary {
    id: ID!
    title: String!
    year: Int
    genres: [String!]!
    poster: String
    rated: String
    imdb: ImdbInfo
    communityRating: Float
    reviewCount: Int!
  }

  type MoviePage {
    items: [MovieSummary!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
  }

  type Review {
    id: ID!
    userId: String!
    userName: String!
    rating: Int!
    comment: String!
    date: String!
    source: String!
  }

  type ReviewPage {
    items: [Review!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
  }

  type UserReviewItem {
    id: ID!
    movieId: ID!
    movieTitle: String!
    movieYear: Int
    moviePoster: String
    movieImdbId: Int
    rating: Int!
    comment: String!
    date: String!
    source: String!
  }

  type UserReviewPage {
    items: [UserReviewItem!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
  }

  type MovieDetail {
    id: ID!
    title: String!
    year: Int
    runtime: Int
    rated: String
    genres: [String!]!
    directors: [String!]!
    cast: [String!]!
    writers: [String!]!
    countries: [String!]!
    languages: [String!]!
    plot: String
    fullplot: String
    poster: String
    metacritic: Int
    imdb: ImdbInfo
    awards: AwardsInfo
    communityRating: Float
    reviews(page: Int = 1, limit: Int = 10, prioritizeUserId: String): ReviewPage!
    similarMovies(limit: Int = 10): [MovieSummary!]!
  }

  type AuditMetrics {
    moviesDeduplicated: Int!
    yearsNormalized: Int!
    runtimesFixed: Int!
    genresNormalized: Int!
    imdbRatingsFixed: Int!
    imdbVotesNormalized: Int!
    titlesTrimmed: Int!
    spamReviewsPurged: Int!
    datesNormalized: Int!
    orphanReviewsRemoved: Int!
    duplicateVotesResolved: Int!
    ratingsCastFromString: Int!
    usersAnonymized: Int!
    ratingsImputedByLlm: Int!
    ratingsUnresolved: Int!
  }

  type AuditSummary {
    moviesInitial: Int!
    moviesFinal: Int!
    reviewsInitial: Int!
    reviewsFinal: Int!
    metrics: AuditMetrics!
    completedAt: String
  }

  type AuditDetail {
    id: ID!
    entityType: String!
    entityId: String!
    category: String!
    before: String
    after: String
    justification: String
  }

  type AuditDetailPage {
    items: [AuditDetail!]!
    total: Int!
    page: Int!
    limit: Int!
    totalPages: Int!
  }

  type TranslatedReview {
    id: ID!
    comment: String!
  }

  type TranslatedMovie {
    movieId: ID!
    originalTitle: String!
    targetLang: String!
    plot: String
    fullplot: String
    reviews: [TranslatedReview!]!
  }

  type SubmitAck {
    accepted: Boolean!
    eventId: String!
    message: String!
  }

  input ChatTurnInput {
    role: String!
    content: String!
  }

  type CinephileReply {
    answer: String!
    suggestedMovies: [MovieSummary!]!
  }

  type Query {
    systemStatus: SystemStatus!
    users(search: String, limit: Int = 50): [UserProfile!]!
    genres: [String!]!
    movies(
      search: String
      genre: String
      sortBy: MovieSortBy = POPULARITY
      page: Int = 1
      limit: Int = 20
    ): MoviePage!
    movie(id: ID!): MovieDetail
    recommendedMovies(userId: String!, limit: Int = 12): [MovieSummary!]!
    userReviews(userId: String!, page: Int = 1, limit: Int = 15): UserReviewPage!
    auditSummary: AuditSummary!
    auditDetails(category: String, page: Int = 1, limit: Int = 25): AuditDetailPage!
    translateMovie(
      movieId: ID!
      targetLang: String = "es"
      reviewsPage: Int = 1
      reviewsLimit: Int = 10
      prioritizeUserId: String
    ): TranslatedMovie!
  }

  type Mutation {
    submitReview(
      userId: String!
      userName: String!
      movieId: ID!
      rating: Int!
      comment: String!
    ): SubmitAck!
    askCinephile(
      message: String!
      userId: String
      history: [ChatTurnInput!]
    ): CinephileReply!
  }
`;
