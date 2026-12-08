import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client';

const graphqlUri = import.meta.env.VITE_GRAPHQL_URL || 'http://localhost:4000/graphql';

export const apolloClient = new ApolloClient({
  link: new HttpLink({
    uri: graphqlUri,
  }),
  cache: new InMemoryCache({
    typePolicies: {
      MovieDetail: {
        keyFields: ['id'],
      },
      MovieSummary: {
        keyFields: ['id'],
      },
    },
  }),
  defaultOptions: {
    watchQuery: {
      errorPolicy: 'all',
    },
    query: {
      errorPolicy: 'all',
    },
  },
});
