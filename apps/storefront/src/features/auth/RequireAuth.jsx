import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import PageLoading from '../../components/ui/PageLoading.jsx';
import { useAuthStore } from './authStore.js';

/**
 * Sends signed-out visitors to the sign-in page. This is a convenience for the person using the site, NOT a security
 * control: the API refuses every request without a valid session, whatever this component renders.
 */
export default function RequireAuth({ children }) {
  const status = useAuthStore((s) => s.status);
  const restore = useAuthStore((s) => s.restore);
  const location = useLocation();
  useEffect(() => { restore(); }, [restore]);

  if (status === 'loading') return <PageLoading />;
  if (status !== 'authenticated') return <Navigate to="/sign-in" replace state={{ from: `${location.pathname}${location.search}` }} />;
  return children;
}
