import { Outlet, ScrollRestoration, useNavigation } from 'react-router-dom';
import AnnouncementBar from '../../components/layout/AnnouncementBar.jsx';
import BottomNav from '../../components/layout/BottomNav.jsx';
import Footer from '../../components/layout/Footer.jsx';
import Header from '../../components/layout/Header.jsx';
import QuickViewProvider from '../../components/product/QuickViewProvider.jsx';
import { liveData } from '../../data/api/source.js';
import ShopSync from '../../features/shop/ShopSync.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Scroll restoration. React Router gives the entry of every full page load the same key ("default"), so by default the
 * position saved for one page was restored on the next full load of ANY page in the tab (opening a link after scrolling
 * a product page jumped the new page down: a large layout shift). Those entries are keyed by URL instead, and a fresh
 * visit (not a reload or Back/Forward) forgets the URL's old position before the router reads it, so it starts at the
 * top. In-app navigation keeps the per-entry keys (Back restores the position).
 */
const SCROLL_STORAGE_KEY = 'sakhi-cart-scroll';
const scrollKey = (location) => (location.key === 'default' ? location.pathname + location.search : location.key);
if (typeof window !== 'undefined') {
  try {
    const navType = performance.getEntriesByType?.('navigation')[0]?.type;
    if (navType === 'navigate') {
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_STORAGE_KEY) || '{}');
      delete saved[window.location.pathname + window.location.search];
      sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(saved));
    }
  } catch {
    // Storage blocked: the router then cannot restore positions either.
  }
}

/** Public storefront shell: skip link, announcement, header, page outlet, footer, mobile bottom navigation. */
export default function MainLayout() {
  const t = useT();
  const navigation = useNavigation();
  const loading = navigation.state === 'loading';

  return (
    <QuickViewProvider>
    <div className="flex min-h-dvh flex-col pb-[var(--bottom-nav-h)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-md focus:bg-pink focus:px-4 focus:py-2 focus:text-white"
      >
        {t('nav.skipToContent')}
      </a>

      {/* Route-change progress indicator (lazy pages). */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[90] h-0.5 overflow-hidden">
        {loading && <div className="h-full w-full bg-pink animate-progress" />}
      </div>

      {liveData && <ShopSync />}
      <AnnouncementBar />
      <Header />
      {/* At least one screen tall: while a page loads, the footer stays below the fold instead of showing and then
          being pushed down by the content (the main source of layout shift found in the responsive audit). */}
      <main id="main-content" tabIndex={-1} className="min-h-[100svh] flex-1 outline-none">
        <Outlet />
      </main>
      <Footer />
      <BottomNav />
      <ScrollRestoration getKey={scrollKey} storageKey={SCROLL_STORAGE_KEY} />
    </div>
    </QuickViewProvider>
  );
}
