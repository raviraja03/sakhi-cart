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

const navLinkClass = ({ isActive }) =>
  cn(
    'inline-flex min-h-11 items-center rounded px-3 text-small font-medium transition-colors hover:text-pink',
    isActive ? 'text-pink' : 'text-brown',
  );

/**
 * Reusable site header with LIVE cart and wishlist counts.
 *
 *  < lg : menu, square logo, search toggle, wishlist, cart  (+ drawer navigation)
 *  ≥ lg : wide logo, search, account / wishlist / cart, nav row with mega-menu
 *
 * The cart icon opens the mini-cart drawer rather than navigating away.
 */
export default function Header() {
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

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white">
      <div className="container-page flex min-h-16 items-center gap-2 py-2 lg:min-h-0 lg:gap-6 lg:py-2.5">
        <IconButton icon={Menu} label="Open menu" className="lg:hidden" onClick={() => setMenuOpen(true)} />

        <Link to="/" aria-label="Sakhi Cart — home" className="shrink-0 rounded">
          <Logo variant="square" priority className="h-12 rounded-md lg:hidden" />
          <Logo variant="wide" priority className="hidden h-[88px] lg:block" />
        </Link>

        <SearchBar id="header-search" onSearch={handleSearch} onNavigate={handleNavigate} className="mx-4 hidden max-w-2xl flex-1 lg:block" />

        <div className="ml-auto flex items-center gap-0.5">
          <IconButton
            icon={searchOpen ? X : Search}
            label={searchOpen ? 'Close search' : 'Search'}
            className="lg:hidden"
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((o) => !o)}
          />
          <IconButton as={Link} to="/account" icon={UserRound} label="Account" className="hidden sm:inline-flex" />
          <IconButton as={Link} to="/wishlist" icon={Heart} label="Wishlist" count={wishlistCount} />
          <IconButton icon={ShoppingBag} label="Cart" count={cartCount} aria-haspopup="dialog" onClick={() => setCartOpen(true)} />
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
        <nav aria-label="Primary" className="container-page flex items-center justify-between">
          <ul className="flex items-center">
            {primaryNav.map((item) => (
              <li key={item.name}>
                {item.mega ? (
                  <MegaMenu label={item.name} />
                ) : (
                  <NavLink to={item.to} className={navLinkClass}>
                    {item.name}
                  </NavLink>
                )}
              </li>
            ))}
          </ul>
          <Link
            to="/become-a-seller"
            className="inline-flex min-h-9 items-center rounded-md border border-leaf px-4 text-small font-medium text-leaf transition-colors hover:bg-leaf hover:text-white"
          >
            Become a Seller
          </Link>
        </nav>
      </div>

      <MobileNav open={menuOpen} onClose={() => setMenuOpen(false)} onSearch={handleSearch} onNavigate={handleNavigate} onOpenCart={() => setCartOpen(true)} />
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </header>
  );
}
