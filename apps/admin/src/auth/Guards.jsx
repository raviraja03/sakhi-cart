import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { EmptyState, Skeleton } from '../components/ui/feedback.jsx';
import { useAuth } from './authStore.js';

/** Sends signed-out visitors to sign in. Convenience only: the API refuses every unauthorised request. */
export function RequireSession({ children }) {
  const status = useAuth((s) => s.status);
  const restore = useAuth((s) => s.restore);
  const location = useLocation();
  useEffect(() => { restore(); }, [restore]);
  if (status === 'loading') return <div className="p-8"><Skeleton className="h-8 w-48" /></div>;
  if (status !== 'authenticated') return <Navigate to="/sign-in" replace state={{ from: `${location.pathname}${location.search}` }} />;
  return children;
}

/** Shows the page only when the user holds at least one of `any`. */
export function RequirePermission({ any = [], children }) {
  const permissions = useAuth((s) => s.user?.permissions ?? []);
  if (any.length && !any.some((p) => permissions.includes(p))) {
    return <EmptyState icon={ShieldOff} title="You do not have access to this area" description="Ask a super admin if you need it. Your roles decide what you can see." />;
  }
  return children;
}
