import React from 'react';
import ReactDOM from 'react-dom/client';
import { ApolloProvider } from '@apollo/client';
import { BrowserRouter } from 'react-router-dom';
import { apolloClient } from './apollo/client.js';
import { SystemStatusProvider } from './context/SystemStatusContext.jsx';
import { UserProvider } from './context/UserContext.jsx';
import App from './App.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ApolloProvider client={apolloClient}>
      <BrowserRouter>
        <SystemStatusProvider>
          <UserProvider>
            <App />
          </UserProvider>
        </SystemStatusProvider>
      </BrowserRouter>
    </ApolloProvider>
  </React.StrictMode>
);
