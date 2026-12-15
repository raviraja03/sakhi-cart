import { Link, NavLink } from 'react-router-dom';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import { cn } from '../../lib/cn.js';
import { useAdminAuthStore, useSellerAuthStore } from '../auth/authStore.js';
import { useSellerMembership } from './helpers.js';
import RequireAuth from '../auth/RequireAuth.jsx';

const navClass = ({ isActive }) =>
  cn('rounded-md px-3 py-2 text-small font-medium transition-colors', isActive ? 'bg-pink-50 text-pink-600' : 'text-brown hover:bg-brown-50');

function PortalNav({ links, user, onSignOut, label }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
      <nav aria-label={label}>
        <ul className="flex flex-wrap gap-1">
          {links.map(([to, text]) => <li key={to}><NavLink to={to} end={to.split('/').length <= 2} className={navClass}>{text}</NavLink></li>)}
        </ul>
      </nav>
      <div className="flex items-center gap-3 text-small text-brown-muted">
        <span>Signed in as <strong className="text-brown">{user?.fullName}</strong></span>
        <Button size="sm" variant="neutral" onClick={onSignOut}>Sign out</Button>
      </div>
    </div>
  );
}

const SELLER_LINKS = [['/seller/products', 'Products'], ['/seller/inventory', 'Stock'], ['/seller/profile', 'Profile'], ['/seller/application', 'Application']];

function SellerFrame({ children, permission }) {
  const user = useSellerAuthStore((s) => s.user);
  const signOut = useSellerAuthStore((s) => s.signOut);
  const membership = useSellerMembership();
  const active = membership?.status === 'ACTIVE';
  const allowed = !permission || membership?.permissions?.includes(permission);
  return (
    <div className="container-page py-8">
      <PortalNav links={SELLER_LINKS} user={user} onSignOut={() => signOut()} label="Seller portal" />
      {!active ? (
        <DemoNotice title="Your seller account is not active yet">
          You can add products after your application is approved. <Link to="/seller/application" className="text-pink underline underline-offset-4">See your application</Link>.
        </DemoNotice>
      ) : !allowed ? (
        <DemoNotice title="Not available for your role">Ask the account owner to give you access to this area.</DemoNotice>
      ) : children}
    </div>
  );
}

export function SellerPage({ title, description, permission, children }) {
  return (
    <InfoPage noindex eyebrow="Seller portal" title={title} description={description}>
      {() => (
        <RequireAuth useStore={useSellerAuthStore} signInPath="/seller/sign-in">
          <SellerFrame permission={permission}>{children}</SellerFrame>
        </RequireAuth>
      )}
    </InfoPage>
  );
}

const ADMIN_LINKS = [['/admin/products', 'Product review'], ['/admin/catalogue', 'Categories, crafts and regions'], ['/admin/collections', 'Collections'], ['/admin/sellers', 'Seller applications']];

function AdminFrame({ children }) {
  const user = useAdminAuthStore((s) => s.user);
  const signOut = useAdminAuthStore((s) => s.signOut);
  return (
    <div className="container-page py-8">
      <PortalNav links={ADMIN_LINKS} user={user} onSignOut={() => signOut()} label="Administration" />
      {children}
    </div>
  );
}

export function AdminPage({ title, description, children }) {
  return (
    <InfoPage noindex eyebrow="Staff only" title={title} description={description}>
      {() => (
        <RequireAuth useStore={useAdminAuthStore} signInPath="/admin/sign-in">
          <AdminFrame>{children}</AdminFrame>
        </RequireAuth>
      )}
    </InfoPage>
  );
}

/** Previous / next pager for admin and seller tables. */
export function Pager({ pagination, page, onPage }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center gap-3 text-small">
      <Button size="sm" variant="neutral" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span>Page {pagination.page} of {pagination.totalPages}</span>
      <Button size="sm" variant="neutral" disabled={page >= pagination.totalPages} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  );
}
