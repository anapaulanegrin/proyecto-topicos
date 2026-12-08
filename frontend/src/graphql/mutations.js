import { gql } from '@apollo/client';
import { MOVIE_SUMMARY_FRAGMENT } from './queries.js';

export const SUBMIT_REVIEW = gql`
  mutation SubmitReview(
    $userId: String!
    $userName: String!
    $movieId: ID!
    $rating: Int!
    $comment: String!
  ) {
    submitReview(
      userId: $userId
      userName: $userName
      movieId: $movieId
      rating: $rating
      comment: $comment
    ) {
      accepted
      eventId
      message
    }
  }
`;

export const ASK_CINEPHILE = gql`
  mutation AskCinephile($message: String!, $userId: String, $history: [ChatTurnInput!]) {
    askCinephile(message: $message, userId: $userId, history: $history) {
      answer
      suggestedMovies {
        ...MovieSummaryFields
      }
    }
  }
  ${MOVIE_SUMMARY_FRAGMENT}
`;
