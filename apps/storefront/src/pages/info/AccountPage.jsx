import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Heart, LifeBuoy, MapPin, PackageSearch, ShoppingBag } from 'lucide-react';
import { liveData } from '../../data/api/source.js';
import { authEnabled } from '../../data/auth/authClient.js';
import { authedRequest, useAuthStore } from '../../features/auth/authStore.js';
import InfoPage from '../../components/info/InfoPage.jsx';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import { selectCartCount, useCartStore } from '../../features/cart/cartStore.js';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { useInbox } from '../../features/account/accountApi.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { formatDateTime, formatINR } from '../../lib/format.js';
import { useT } from '../../i18n/useT.js';

function SignInPanel() {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const restore = useAuthStore((s) => s.restore);
  useEffect(() => { restore(); }, [restore]);
  if (!authEnabled || status === 'loading') return null;
  return (
    <p className="mb-6 rounded-lg border border-line bg-white p-4 text-small text-brown-muted">
      {status === 'authenticated'
        ? t.rich('enquiry.account.signedIn', { profile: (s) => <Link to="/account/profile" className="text-pink underline underline-offset-4">{s}</Link> }, { name: user.fullName })
        : t.rich('enquiry.account.signInPrompt', { signin: (s) => <Link to="/sign-in" className="text-pink underline underline-offset-4">{s}</Link>, signup: (s) => <Link to="/sign-up" className="text-pink underline underline-offset-4">{s}</Link> })}
    </p>
  );
}

function Overview() {
  const t = useT();
  const cartCount = useCartStore((s) => s.lines.reduce((n, l) => n + l.quantity, 0));
  const wishlistCount = useWishlistStore((s) => s.items.length);
  const orders = useOrderStore((s) => s.orders);

  const cards = [
    { to: '/cart', icon: ShoppingBag, label: t('enquiry.account.cart'), value: cartCount, text: t('common.items', { count: cartCount }) },
    { to: '/wishlist', icon: Heart, label: t('enquiry.account.wishlist'), value: wishlistCount, text: t('enquiry.account.savedProducts', { count: wishlistCount }) },
    { to: '/track-order', icon: PackageSearch, label: t('enquiry.account.demoOrders'), value: orders.length, text: t('enquiry.account.recorded', { count: orders.length }) },
  ];

  return (
    <div className="container-page py-10">
      <DemoNotice title={t('enquiry.account.demoTitle')} className="mb-8">
        {t('enquiry.account.demoBody')}
      </DemoNotice>

      <ul className="grid gap-5 sm:grid-cols-3">
        {cards.map(({ to, icon: Icon, label, text }) => (
          <li key={to}>
            <Link to={to} className="group flex h-full items-center gap-4 rounded-lg border border-line bg-white p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-pink-50 text-pink"><Icon className="size-6" aria-hidden="true" /></span>
              <span>
                <span className="block font-semibold text-brown group-hover:text-pink">{label}</span>
                <span className="block text-small text-brown-muted">{text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <section aria-labelledby="orders-title" className="mt-10 max-w-3xl">
        <h2 id="orders-title" className="text-h3">{t('enquiry.account.demoOrdersTitle')}</h2>
        {orders.length === 0 ? (
          <p className="mt-3 rounded-lg border border-line bg-white p-5 text-brown-muted">
            {t.rich('enquiry.account.noDemoOrders', { shop: (s) => <Link to="/shop" className="text-pink underline underline-offset-4">{s}</Link> })}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-white shadow-card">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium text-brown">{o.number}</p>
                  <p className="text-small text-brown-muted">{formatDateTime(o.placedAt)} · {formatINR(o.totals.totalPaise)} · {t('enquiry.account.notCollected')}</p>
                </div>
                <Link to={`/order-confirmation/${o.id}`} className="text-small font-medium text-pink underline-offset-4 hover:underline coarse:-mx-2 coarse:inline-flex coarse:min-h-tap coarse:items-center coarse:px-2">{t('enquiry.account.view')}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}


/** The customer's real orders (none until checkout is live) and the demo orders placed in this browser. */
function LiveOrders() {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const demoOrders = useOrderStore((s) => s.orders);
  const orders = useQuery({
    queryKey: ['me', 'orders'],
    queryFn: () => authedRequest('/me/orders?page=1&pageSize=20'),
    enabled: status === 'authenticated',
  });
  return (
    <section aria-labelledby="orders-title" className="mt-10 max-w-3xl">
      <h2 id="orders-title" className="text-h3">{t('enquiry.account.orders')}</h2>
      {status !== 'authenticated' ? (
        <p className="mt-3 rounded-lg border border-line bg-white p-5 text-brown-muted">
          {t.rich('enquiry.account.signInToSee', { signin: (s) => <Link to="/sign-in" className="text-pink underline underline-offset-4">{s}</Link> })}
        </p>
      ) : (
        <div className="mt-4">
          <QueryBoundary query={orders} errorTitle={t('enquiry.account.ordersError')} skeleton={<TextSkeleton lines={3} />}>
            {(list) => (list.length === 0 ? (
              <p className="rounded-lg border border-line bg-white p-5 text-brown-muted">
                {t.rich('enquiry.account.noOrders', { shop: (s) => <Link to="/shop" className="text-pink underline underline-offset-4">{s}</Link> })}
              </p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-white shadow-card">
                {list.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div>
                      <p className="font-medium text-brown">{o.orderNumber}</p>
                      <p className="text-small text-brown-muted">
                        {formatDateTime(o.placedAt ?? o.createdAt)} · {formatINR(o.totalMinor)} · {t.or(`enquiry.account.status.${o.status}`, o.status)}
                      </p>
                    </div>
                    <Link to={`/account/orders/${o.id}`} className="text-small font-medium text-pink underline-offset-4 hover:underline coarse:-mx-2 coarse:inline-flex coarse:min-h-tap coarse:items-center coarse:px-2">{t('enquiry.account.view')}</Link>
                  </li>
                ))}
              </ul>
            ))}
          </QueryBoundary>
        </div>
      )}
      {demoOrders.length > 0 && (
        <>
          <h3 className="mt-8 text-h4">{t('enquiry.account.inBrowser')}</h3>
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white shadow-card">
            {demoOrders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium text-brown">{o.number}</p>
                  <p className="text-small text-brown-muted">{formatDateTime(o.placedAt)} · {formatINR(o.totals.totalPaise)} · {t('enquiry.account.notCollected')}</p>
                </div>
                <Link to={`/order-confirmation/${o.id}`} className="text-small font-medium text-pink underline-offset-4 hover:underline coarse:-mx-2 coarse:inline-flex coarse:min-h-tap coarse:items-center coarse:px-2">{t('enquiry.account.view')}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function LiveOverview() {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const cartCount = useCartStore(selectCartCount);
  const wishlistCount = useWishlistStore((s) => s.items.length);
  const signedIn = status === 'authenticated';
  const unread = useInbox({ unread: true }).data?.unread ?? 0;
  const cards = [
    { to: '/cart', icon: ShoppingBag, label: t('enquiry.account.cart'), text: t('common.items', { count: cartCount }) },
    { to: '/wishlist', icon: Heart, label: t('enquiry.account.wishlist'), text: t(signedIn ? 'enquiry.account.savedProducts' : 'enquiry.account.savedInBrowser', { count: wishlistCount }) },
    { to: '/account/profile', icon: MapPin, label: t('enquiry.account.profile'), text: signedIn ? t('enquiry.account.profileText') : t('enquiry.account.profileSignIn') },
    ...(signedIn ? [
      { to: '/account/notifications', icon: Bell, label: t('enquiry.account.notifications'), text: unread === 0 ? t('enquiry.account.nothingNew') : t('enquiry.account.unread', { count: unread }) },
      { to: '/account/support', icon: LifeBuoy, label: t('enquiry.account.help'), text: t('enquiry.account.helpText') },
    ] : []),
  ];
  return (
    <div className="container-page py-10">
      <SignInPanel />
      <ul className="grid gap-5 sm:grid-cols-3">
        {cards.map(({ to, icon: Icon, label, text }) => (
          <li key={to}>
            <Link to={to} className="group flex h-full items-center gap-4 rounded-lg border border-line bg-white p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-pink-50 text-pink"><Icon className="size-6" aria-hidden="true" /></span>
              <span>
                <span className="block font-semibold text-brown group-hover:text-pink">{label}</span>
                <span className="block text-small text-brown-muted">{text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {status === 'anonymous' && (
        <div className="mt-6 flex flex-wrap gap-3">
          <Button as={Link} to="/sign-in">{t('enquiry.account.signIn')}</Button>
          <Button as={Link} to="/sign-up" variant="secondary">{t('enquiry.account.create')}</Button>
        </div>
      )}
      <LiveOrders />
    </div>
  );
}

export default function AccountPage() {
  const t = useT();
  if (liveData) {
    return (
      <InfoPage noindex eyebrow={t('enquiry.account.eyebrow')} title={t('enquiry.account.title')} description={t('enquiry.account.description')}>
        {() => <LiveOverview />}
      </InfoPage>
    );
  }
  return (
    <InfoPage noindex eyebrow={t('enquiry.account.eyebrow')} title={t('enquiry.account.titleDemo')} description={t('enquiry.account.descriptionDemo')}>
      {() => <Overview />}
    </InfoPage>
  );
}
