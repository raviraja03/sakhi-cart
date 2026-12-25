import { Link } from 'react-router-dom';
import { ChevronDown, Heart, ShoppingBag, UserRound } from 'lucide-react';
import Drawer from '../ui/Drawer.jsx';
import Logo from '../ui/Logo.jsx';
import SearchBar from './SearchBar.jsx';
import { collectionLinks, identityLinks } from '../../constants/navigation.js';
import { useNavCategories } from '../../hooks/useNavCategories.js';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import { useT } from '../../i18n/useT.js';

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
  const t = useT();
  const categories = useNavCategories();
  return (
    <Drawer open={open} onClose={onClose} side="left" title={t('nav.menu')}>
      <div className="-mx-1 space-y-4">
        <div className="flex items-center gap-3 px-1">
          <Logo variant="square" sizes="56px" className="h-14 rounded-md" />
          <p className="text-small text-brown-muted">{t('nav.tagline')}</p>
        </div>

        <div>
          <p className="mb-2 px-1 text-small font-medium text-brown">{t('nav.language.label')}</p>
          <LanguageSwitcher variant="block" className="px-1" />
        </div>

        <SearchBar
          id="mobile-nav-search"
          onSearch={(q) => { onSearch(q); onClose(); }}
          onNavigate={(to) => { onNavigate(to); onClose(); }}
        />

        <nav aria-label={t('nav.mobile')}>
          <NavLink to="/shop" onClose={onClose}>{t('nav.links.shopAll')}</NavLink>
          <Group title={t('nav.groups.categories')}>
            {categories.map((c) => <NavLink key={c.slug} to={c.to} onClose={onClose}>{t.or(c.labelKey, c.name)}</NavLink>)}
          </Group>
          <Group title={t('nav.groups.shopByIdentity')}>
            {identityLinks.map((l) => <NavLink key={l.to} to={l.to} onClose={onClose}>{t(l.labelKey)}</NavLink>)}
          </Group>
          <Group title={t('nav.groups.collections')}>
            {collectionLinks.map((l) => <NavLink key={l.to} to={l.to} onClose={onClose}>{t(l.labelKey)}</NavLink>)}
          </Group>
          <NavLink to="/meet-our-sakhis" onClose={onClose}>{t('nav.links.meetOurSakhis')}</NavLink>
          <NavLink to="/corporate-enquiry" onClose={onClose}>{t('nav.links.corporateGifting')}</NavLink>
          <NavLink to="/about" onClose={onClose}>{t('nav.links.aboutSakhiCart')}</NavLink>
          <NavLink to="/contact" onClose={onClose}>{t('nav.links.contactUs')}</NavLink>
        </nav>

        <div className="grid grid-cols-3 gap-2 border-t border-line pt-4">
          {[
            { to: '/account', label: t('nav.account'), icon: UserRound },
            { to: '/wishlist', label: t('nav.wishlist'), icon: Heart },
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
            {t('nav.cart')}
          </button>
        </div>

        <Link
          to="/become-a-seller"
          onClick={onClose}
          className="flex min-h-11 items-center justify-center rounded-md bg-leaf px-4 text-body font-medium text-white hover:bg-leaf-600"
        >
          {t('nav.becomeSeller')}
        </Link>
      </div>
    </Drawer>
  );
}
