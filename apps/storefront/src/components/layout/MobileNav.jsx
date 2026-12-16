import { Link } from 'react-router-dom';
import { ChevronDown, Heart, ShoppingBag, UserRound } from 'lucide-react';
import Drawer from '../ui/Drawer.jsx';
import Logo from '../ui/Logo.jsx';
import SearchBar from './SearchBar.jsx';
import { collectionLinks, identityLinks } from '../../constants/navigation.js';
import { useNavCategories } from '../../hooks/useNavCategories.js';

function NavLink({ to, onClose, children }) {
  return (
    <Link to={to} onClick={onClose} className="flex min-h-11 items-center rounded px-2 text-body text-brown hover:bg-gold-50 hover:text-pink">
      {children}
    </Link>
  );
}

function Group({ title, children }) {
  return (
    <details className="group border-b border-line py-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded px-2 text-body font-medium text-brown [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="pb-2 pl-2">{children}</div>
    </details>
  );
}

/** Mobile / tablet navigation drawer. */
export default function MobileNav({ open, onClose, onSearch, onNavigate, onOpenCart }) {
  const categories = useNavCategories();
  return (
    <Drawer open={open} onClose={onClose} side="left" title="Menu">
      <div className="-mx-1 space-y-4">
        <div className="flex items-center gap-3 px-1">
          <Logo variant="square" className="h-14 rounded-md" />
          <p className="text-small text-brown-muted">Empowering Indian women through commerce, visibility and opportunity.</p>
        </div>

        <SearchBar
          id="mobile-nav-search"
          onSearch={(q) => { onSearch(q); onClose(); }}
          onNavigate={(to) => { onNavigate(to); onClose(); }}
        />

        <nav aria-label="Mobile">
          <NavLink to="/shop" onClose={onClose}>Shop All</NavLink>
          <Group title="Categories">
            {categories.map((c) => <NavLink key={c.slug} to={c.to} onClose={onClose}>{c.name}</NavLink>)}
          </Group>
          <Group title="Shop by identity">
            {identityLinks.map((l) => <NavLink key={l.to} to={l.to} onClose={onClose}>{l.name}</NavLink>)}
          </Group>
          <Group title="Collections">
            {collectionLinks.map((l) => <NavLink key={l.to} to={l.to} onClose={onClose}>{l.name}</NavLink>)}
          </Group>
          <NavLink to="/meet-our-sakhis" onClose={onClose}>Meet Our Sakhis</NavLink>
          <NavLink to="/corporate-enquiry" onClose={onClose}>Corporate Gifting</NavLink>
          <NavLink to="/about" onClose={onClose}>About Sakhi Cart</NavLink>
          <NavLink to="/contact" onClose={onClose}>Contact Us</NavLink>
        </nav>

        <div className="grid grid-cols-3 gap-2 border-t border-line pt-4">
          {[
            { to: '/account', label: 'Account', icon: UserRound },
            { to: '/wishlist', label: 'Wishlist', icon: Heart },
          ].map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} onClick={onClose} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-md bg-ivory text-caption font-medium text-brown hover:bg-gold-50">
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => { onClose(); onOpenCart(); }}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-md bg-ivory text-caption font-medium text-brown hover:bg-gold-50"
          >
            <ShoppingBag className="size-5" aria-hidden="true" />
            Cart
          </button>
        </div>

        <Link
          to="/become-a-seller"
          onClick={onClose}
          className="flex min-h-11 items-center justify-center rounded-md bg-leaf px-4 text-body font-medium text-white hover:bg-leaf-600"
        >
          Become a Seller
        </Link>
      </div>
    </Drawer>
  );
}
