import { createBrowserRouter } from 'react-router-dom';

import ConnectRedirect from '@screens/ConnectRedirect';
import Home from '@screens/Home';
import InviteRedirect from '@screens/InviteRedirect';
import ErrorBoundary from '@ui/ErrorBoundary';
import Layout from '@ui/Layout';
import Loading from '@ui/Loading';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    errorElement: <ErrorBoundary />,
    children: [
      {
        index: true,
        element: <Home />,
      },
      {
        path: 'connect',
        element: <ConnectRedirect />,
      },
      {
        path: 'invite/:channelId/:inviteCode',
        element: <InviteRedirect />,
      },
      {
        path: 'about',
        HydrateFallback: Loading,
        lazy: async () => {
          const { default: About } = await import('@screens/About');
          return { Component: About };
        },
      },
      {
        path: 'privacy-policy',
        HydrateFallback: Loading,
        lazy: async () => {
          const { default: PrivacyPolicy } = await import('@screens/PrivacyPolicy');
          return { Component: PrivacyPolicy };
        },
      },
      {
        // Sign-in gated; loads Firebase only here, so the public pages never download it.
        path: 'admin',
        HydrateFallback: Loading,
        lazy: async () => {
          const { default: Admin } = await import('@screens/Admin');
          return { Component: Admin };
        },
      },
      {
        path: 'data-deletion',
        HydrateFallback: Loading,
        lazy: async () => {
          const { default: DataDeletion } = await import('@screens/DataDeletion');
          return { Component: DataDeletion };
        },
      },
    ],
  },
]);
