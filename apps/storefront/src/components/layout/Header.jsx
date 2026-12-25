import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Heart, Menu, Search, ShoppingBag, UserRound, X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { primaryNav } from '../../constants/navigation.js';
import { selectCartCount, useCartStore } from '../../features/cart/cartStore.js';
import { selectWishlistCount, useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import CartDrawer from '../cart/CartDrawer.jsx';
import IconButton from '../ui/IconButton.jsx';
import Logo from '../ui/Logo.jsx';
import MegaMenu from './MegaMenu.jsx';
import MobileNav from './MobileNav.jsx';
import SearchBar from './SearchBar.jsx';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import { useT } from '../../i18n/useT.js';

const navLinkClass = ({ isActive }) =>
  cn(
    'inline-flex min-h-11 items-center rounded px-3 text-small font-medium transition-colors hover:text-pink',
    isActive ? 'text-pink' : 'text-brown',
  );

/**
 * Reusable site header with LIVE cart and wishlist counts.
 *
 *  < lg : menu, square logo, search toggle, language, account, cart  (+ drawer navigation; wishlist, categories and
 *          the rest are in the bottom navigation, BottomNav.jsx)
 *  ≥ lg : wide logo, search, language / account / wishlist / cart, nav row with mega-menu
 *
 * The cart icon opens the mini-cart drawer rather than navigating away.
 */
export default function Header() {
  const t = useT();
  const navigate = useNavigate();
  const cartCount = useCartStore(selectCartCount);
  const wishlistCount = useWishlistStore(selectWishlistCount);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const handleSearch = (query) => {
    setSearchOpen(false);
    navigate(`/search?q=${encodeURIComponent(query)}`);
  };
  const handleNavigate = (to) => {
    setSearchOpen(false);
    navigate(to);
  };

  // Landscape phones (short:) are too short for a sticky header and the bottom bar together: there it scrolls away.
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white short:static">
      <div className="container-page flex min-h-16 items-center gap-2 py-2 lg:min-h-0 lg:gap-6 lg:py-2.5">
        <IconButton icon={Menu} label={t('nav.openMenu')} className="lg:hidden" onClick={() => setMenuOpen(true)} />

        <Link to="/" aria-label={t('nav.homeLabel')} className="shrink-0 rounded">
          <Logo variant="square" priority sizes="48px" className="h-11 rounded-md xs:h-12 lg:hidden" />
          <Logo variant="wide" priority sizes="132px" className="hidden h-[88px] lg:block" />
        </Link>

        <SearchBar id="header-search" onSearch={handleSearch} onNavigate={handleNavigate} className="mx-4 hidden max-w-2xl flex-1 lg:block" />

        <div className="ml-auto flex items-center gap-0.5">
          <IconButton
            icon={searchOpen ? X : Search}
            label={searchOpen ? t('nav.closeSearch') : t('nav.search')}
            className="lg:hidden"
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((o) => !o)}
          />
          <LanguageSwitcher />
          <IconButton as={Link} to="/account" icon={UserRound} label={t('nav.account')} />
          <IconButton as={Link} to="/wishlist" icon={Heart} label={t('nav.wishlist')} count={wishlistCount} className="hidden lg:inline-flex" />
          <IconButton icon={ShoppingBag} label={t('nav.cart')} count={cartCount} aria-haspopup="dialog" onClick={() => setCartOpen(true)} />
        </div>
      </div>

      {searchOpen && (
        <div className="border-t border-line bg-white pb-5 pt-3 lg:hidden">
          <div className="container-page">
            <SearchBar id="header-search-mobile" autoFocus onSearch={handleSearch} onNavigate={handleNavigate} />
          </div>
        </div>
      )}

      <div className="relative hidden border-t border-line lg:block">
        <nav aria-label={t('nav.primary')} className="container-page flex items-center justify-between">
          <ul className="flex items-center">
            {primaryNav.map((item) => (
              <li key={item.name}>
                {item.mega ? (
                  <MegaMenu label={t(item.labelKey)} />
                ) : (
                  <NavLink to={item.to} className={navLinkClass}>
                    {t(item.labelKey)}
                  </NavLink>
                )}
              </li>
            ))}
          </ul>
          <Link
            to="/become-a-seller"
            className="inline-flex min-h-9 coarse:min-h-tap items-center rounded-md border border-leaf px-4 text-small font-medium text-leaf transition-colors hover:bg-leaf hover:text-white"
          >
            {t('nav.becomeSeller')}
          </Link>
        </nav>
      </div>

      <MobileNav open={menuOpen} onClose={() => setMenuOpen(false)} onSearch={handleSearch} onNavigate={handleNavigate} onOpenCart={() => setCartOpen(true)} />
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </header>
  );
}
