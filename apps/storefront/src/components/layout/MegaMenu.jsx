import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { collectionLinks, identityLinks } from '../../constants/navigation.js';
import { useNavCategories } from '../../hooks/useNavCategories.js';
import { useT } from '../../i18n/useT.js';

function Column({ title, children }) {
  return (
    <div>
      <p className="mb-3 text-eyebrow uppercase text-pink">{title}</p>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

function MenuLink({ to, onNavigate, children, hint }) {
  return (
    <li>
      <Link to={to} onClick={onNavigate} className="group -mx-2 block rounded px-2 py-1.5 hover:bg-gold-50">
        <span className="text-body text-brown group-hover:text-pink">{children}</span>
        {hint && <span className="block text-caption text-brown-muted">{hint}</span>}
      </Link>
    </li>
  );
}

/**
 * Desktop "Shop" mega-menu: opens on click / keyboard, and on hover for pointer
 * users. Escape and outside clicks close it; link clicks close it via onNavigate.
 */
export default function MegaMenu({ label }) {
  const t = useT();
  const categories = useNavCategories();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onPointer = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div
      ref={wrapRef}
      onMouseEnter={(e) => e.nativeEvent.pointerType !== 'touch' && setOpen(true)}
      onMouseLeave={close}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'inline-flex min-h-11 items-center gap-1 rounded px-3 text-small font-medium text-brown hover:text-pink',
          open && 'text-pink',
        )}
      >
        {label}
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute inset-x-0 top-full z-30 border-b border-t border-line bg-white shadow-lift animate-fade-in"
        >
          <div className="container-page grid grid-cols-4 gap-8 py-8">
            <Column title={t('nav.groups.shopByCategory')}>
              {categories.map((c) => (
                <MenuLink key={c.slug} to={c.to} onNavigate={close}>
                  {t.or(c.labelKey, c.name)}
                </MenuLink>
              ))}
            </Column>
            <Column title={t('nav.groups.shopByIdentity')}>
              {identityLinks.map((l) => (
                <MenuLink key={l.to} to={l.to} onNavigate={close} hint={t(l.hintKey)}>
                  {t(l.labelKey)}
                </MenuLink>
              ))}
            </Column>
            <Column title={t('nav.groups.collections')}>
              {collectionLinks.map((l) => (
                <MenuLink key={l.to} to={l.to} onNavigate={close}>
                  {t(l.labelKey)}
                </MenuLink>
              ))}
            </Column>
            <div className="relative overflow-hidden rounded-lg bg-ivory p-6">
              <span className="motif-dots absolute inset-0 opacity-20" aria-hidden="true" />
              <div className="relative">
                <p className="text-eyebrow uppercase text-leaf">{t('nav.mega.eyebrow')}</p>
                <p className="mt-2 text-h4">{t('nav.mega.title')}</p>
                <p className="mt-2 text-small text-brown-muted">
                  {t('nav.mega.body')}
                </p>
                <Link
                  to="/meet-our-sakhis"
                  onClick={close}
                  className="mt-4 inline-block text-small font-medium text-pink underline underline-offset-4 hover:text-pink-600"
                >
                  {t('nav.mega.cta')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
