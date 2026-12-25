import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Heart, House, LayoutGrid, ShoppingBag, UserRound } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { identityLinks } from '../../constants/navigation.js';
import { selectCartCount, useCartStore } from '../../features/cart/cartStore.js';
import { selectWishlistCount, useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { useBottomBar } from '../../hooks/useBottomBar.js';
import { useNavCategories } from '../../hooks/useNavCategories.js';
import { activeItem, bottomNavHidden } from './bottomNavRoutes.js';
import Drawer from '../ui/Drawer.jsx';
import { useT } from '../../i18n/useT.js';

function Count({ value }) {
  if (!value) return null;
  return (
    <span aria-hidden="true" className="absolute -right-2.5 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-pink px-1 text-[11px] font-semibold leading-[18px] text-white">
      {value > 99 ? '99+' : value}
    </span>
  );
}

const itemClass = (active) =>
  cn(
    'relative flex min-h-tap min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 pb-1 pt-1.5 text-xs font-medium leading-tight transition-colors short:flex-row short:gap-1.5 short:py-0',
    active ? 'text-pink' : 'text-brown hover:text-pink',
  );

/**
 * App-style bottom navigation for phones and tablets (below the lg breakpoint, where the desktop header nav is
 * hidden). It only links to existing routes; "Categories" opens a sheet with the category links rather than a new
 * page. While it is shown its height is reserved (useBottomBar), so page content and toasts stay above it.
 */
export default function BottomNav() {
  const t = useT();
  const { pathname } = useLocation();
  const cartCount = useCartStore(selectCartCount);
  const wishlistCount = useWishlistStore(selectWishlistCount);
  const categories = useNavCategories();
  const [sheetOpen, setSheetOpen] = useState(false);
  const hidden = bottomNavHidden(pathname);
  const active = activeItem(pathname);

  useBottomBar('nav', !hidden);

  if (hidden) return null;
  const closeSheet = () => setSheetOpen(false);

  const withCount = (label, count) => (count > 0 ? t('common.countLabel', { label, count: t('common.items', { count }) }) : label);
  const links = [
    { key: 'home', to: '/', icon: House, label: t('nav.bottom.home') },
    { key: 'categories' },
    { key: 'wishlist', to: '/wishlist', icon: Heart, label: t('nav.bottom.wishlist'), count: wishlistCount },
    { key: 'account', to: '/account', icon: UserRound, label: t('nav.bottom.account') },
    { key: 'cart', to: '/cart', icon: ShoppingBag, label: t('nav.bottom.cart'), count: cartCount },
  ];

  return (
    <>
      <nav
        aria-label={t('nav.bottom.label')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-4px_16px_-8px_rgba(84,40,23,0.18)] backdrop-blur supports-[backdrop-filter]:bg-white/90 lg:hidden"
      >
        <ul className="mx-auto flex h-[3.75rem] max-w-xl items-stretch short:h-12">
          {links.map((item) => {
            const isActive = active === item.key;
            if (item.key === 'categories') {
              return (
                <li key="categories" className="flex min-w-0 flex-auto">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={sheetOpen}
                    onClick={() => setSheetOpen(true)}
                    className={itemClass(isActive)}
                  >
                    <LayoutGrid className="size-[22px]" strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />
                    <span className="max-w-full truncate">{t('nav.bottom.categories')}</span>
                  </button>
                </li>
              );
            }
            const Icon = item.icon;
            return (
              <li key={item.key} className="flex min-w-0 flex-auto">
                <Link
                  to={item.to}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={withCount(item.label, item.count)}
                  className={itemClass(isActive)}
                >
                  <span className="relative">
                    <Icon className={cn('size-[22px]', isActive && item.key === 'wishlist' && 'fill-pink')} strokeWidth={isActive ? 2.25 : 1.75} aria-hidden="true" />
                    <Count value={item.count} />
                  </span>
                  <span aria-hidden="true" className="max-w-full truncate">{item.label}</span>
                  {isActive && <span aria-hidden="true" className="absolute inset-x-1/4 top-0 h-0.5 rounded-full bg-pink" />}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <Drawer open={sheetOpen} onClose={() => setSheetOpen(false)} side="bottom" title={t('nav.bottom.categoriesTitle')}>
        <div className="-mx-5 -mt-4">
          <ul className="grid grid-cols-1 xs:grid-cols-2">
            <li>
              <Link to="/shop" onClick={closeSheet} className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-5 font-semibold text-pink">
                {t('nav.links.shopAll')}
                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </li>
            {categories.map((c) => (
              <li key={c.slug}>
                <Link to={c.to} onClick={closeSheet} className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-5 text-brown hover:bg-gold-50 hover:text-pink">
                  <span className="min-w-0">{t.or(c.labelKey, c.name)}</span>
                  <ChevronRight className="size-4 shrink-0 text-brown/40" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <h3 className="px-5 pb-2 pt-5 text-eyebrow uppercase text-brown-muted">{t('nav.groups.shopByIdentity')}</h3>
          <ul className="grid grid-cols-2 gap-2 px-5">
            {identityLinks.map((l) => (
              <li key={l.to}>
                <Link to={l.to} onClick={closeSheet} className="flex min-h-12 items-center justify-center rounded-md border border-line px-3 text-center text-small font-medium text-brown hover:border-pink hover:text-pink">
                  {t(l.labelKey)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Drawer>
    </>
  );
}
