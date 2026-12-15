import { createBrowserRouter } from 'react-router-dom';
import { RequirePermission, RequireSession } from './auth/Guards.jsx';
import SignInPage from './auth/SignInPage.jsx';
import { EmptyState } from './components/ui/feedback.jsx';
import AdminLayout from './layout/AdminLayout.jsx';
import { MODULE_ROUTES } from './modules/routes.js';

/** Lazy route whose page is wrapped in a permission check (`any`: at least one of these permissions). */
const page = ({ path, load, any = [] }) => ({
  path,
  lazy: async () => {
    const { default: Page } = await load();
    return { Component: () => <RequirePermission any={any}><Page /></RequirePermission> };
  },
});

export const routes = [
  { path: '/sign-in', element: <SignInPage /> },
  {
    path: '/',
    element: <RequireSession><AdminLayout /></RequireSession>,
    children: [
      ...MODULE_ROUTES.map(page),
      { path: '*', element: <EmptyState title="Page not found" description="Use the menu to find what you need." /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
