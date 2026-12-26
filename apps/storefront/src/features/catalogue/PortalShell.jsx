import { Link, NavLink } from 'react-router-dom';
import { BarChart3, Boxes, FileText, LayoutDashboard, Package, RotateCcw, ShoppingBag, Store, Tag, Wallet } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import { useT } from '../../i18n/useT.js';
import { cn } from '../../lib/cn.js';
import { useSellerAuthStore } from '../auth/authStore.js';
import { useSellerMembership } from './helpers.js';
import RequireAuth from '../auth/RequireAuth.jsx';

// Each area shows only when the member's role allows it. The API enforces the same rules.
const SELLER_LINKS = [
  { to: '/seller', text: 'Home', icon: LayoutDashboard },
  { to: '/seller/orders', text: 'Orders', icon: ShoppingBag, permission: 'seller_orders.manage' },
  { to: '/seller/returns', text: 'Returns', icon: RotateCcw, permission: 'seller_orders.manage' },
  { to: '/seller/products', text: 'Products', icon: Package, permission: 'seller_products.manage' },
  { to: '/seller/inventory', text: 'Stock', icon: Boxes, permission: 'seller_inventory.manage' },
  // Phase 5. The portal's other labels are English (Phase 1 decision); new labels follow the visitor's language.
  { to: '/seller/gi-verification', textKey: 'gi.nav', icon: Tag, permission: 'seller_products.manage' },
  { to: '/seller/earnings', text: 'Earnings', icon: Wallet, permission: 'seller_finance.view' },
  { to: '/seller/reports', text: 'Reports', icon: BarChart3 },
  { to: '/seller/profile', text: 'Store profile', icon: Store, permission: 'seller_profile.manage' },
  { to: '/seller/application', text: 'Application', icon: FileText, ownerOnly: true },
];

export function sellerLinksFor(membership) {
  if (membership?.status !== 'ACTIVE') return SELLER_LINKS.filter((l) => l.ownerOnly);
  return SELLER_LINKS.filter((l) => (!l.permission || membership.permissions?.includes(l.permission)) && (!l.ownerOnly || membership.role === 'OWNER'));
}

const navClass = ({ isActive }) =>
  cn(
    'flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pink',
    isActive ? 'bg-pink-50 text-pink-600' : 'text-brown hover:bg-brown-50',
  );

function PortalNav({ links, user, onSignOut, label }) {
  const t = useT();
  return (
    <div className="mb-6 border-b border-line pb-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-small text-brown-muted">
        <span>Signed in as <strong className="text-brown">{user?.fullName}</strong></span>
        <Button size="sm" variant="neutral" onClick={onSignOut}>Sign out</Button>
      </div>
      {/* One row that scrolls sideways on a phone, wraps on wider screens. */}
      <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 md:mx-0 md:overflow-visible md:px-0">
        <ul className="flex gap-1 md:flex-wrap">
          {links.map(({ to, text, textKey, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end={to === '/seller'} className={navClass}>
                <Icon className="size-4" aria-hidden="true" />
                {textKey ? t(textKey) : text}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function SellerFrame({ children, permission }) {
  const user = useSellerAuthStore((s) => s.user);
  const signOut = useSellerAuthStore((s) => s.signOut);
  const membership = useSellerMembership();
  const active = membership?.status === 'ACTIVE';
  const allowed = !permission || membership?.permissions?.includes(permission);
  return (
    <div className="container-page py-8">
      <PortalNav links={sellerLinksFor(membership)} user={user} onSignOut={() => signOut()} label="Seller portal" />
      {!active ? (
        <DemoNotice title="Your seller account is not active yet">
          You can start selling after your application is approved. <Link to="/seller/application" className="text-pink underline underline-offset-4">See your application</Link>.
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

/** Previous / next pager for seller tables. */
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

/** Status shown as words with an icon (never colour alone). `meta` comes from portalLabels / catalogue labels. */
export function StatusTag({ meta, fallback, size = 'md' }) {
  const Icon = meta?.icon;
  const tones = { neutral: 'bg-brown-50 text-brown', pink: 'bg-pink-50 text-pink-600', green: 'bg-leaf-50 text-leaf', orange: 'bg-marigold-50 text-marigold-text', gold: 'bg-gold-50 text-brown' };
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-sm font-medium leading-none', size === 'sm' ? 'px-1.5 py-1 text-[11px]' : 'px-2 py-1.5 text-caption', tones[meta?.tone ?? 'neutral'])}>
      {Icon && <Icon className={size === 'sm' ? 'size-3' : 'size-3.5'} aria-hidden="true" />}
      {meta?.label ?? fallback}
    </span>
  );
}

/** Tabs that filter a list, each with its count. */
export function FilterTabs({ tabs, value, counts, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
      {tabs.map(([key, text]) => {
        const selected = value === key;
        const n = counts?.(key);
        return (
          <button key={key || 'all'} type="button" role="tab" aria-selected={selected} onClick={() => onChange(key)}
            className={cn('shrink-0 rounded-full border px-3 py-1.5 text-small', selected ? 'border-pink bg-pink-50 font-medium text-pink-600' : 'border-line bg-white text-brown hover:bg-brown-50')}>
            {text}{n !== undefined && n !== null && <span className="text-brown-muted"> ({n})</span>}
          </button>
        );
      })}
    </div>
  );
}
