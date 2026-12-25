import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { footerGroups, legalLinks } from '../../constants/navigation.js';
import Logo from '../ui/Logo.jsx';
import { ScallopEdge } from '../art/Ornaments.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * One link group. On phones (below sm) the heading is a button that shows or hides the links, so the footer is a short
 * list of five headings instead of about two screens of links; from sm up the links are always shown.
 */
function FooterGroup({ group }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const title = t(group.titleKey);
  return (
    <div className="border-b border-white/15 sm:border-0">
      <h2 className="text-eyebrow uppercase text-gold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-12 w-full items-center justify-between gap-3 text-left uppercase sm:hidden"
        >
          {title}
          <ChevronDown className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
        <span className="hidden sm:inline">{title}</span>
      </h2>
      <ul id={listId} className={cn('space-y-0.5 pb-3 sm:mt-4 sm:block sm:pb-0', open ? 'block' : 'hidden')}>
        {group.links.map((link) => (
          <li key={link.to}>
            <Link to={link.to} className="inline-flex min-h-8 items-center text-small text-ivory/85 underline-offset-4 hover:text-white hover:underline coarse:min-h-tap">
              {t.or(link.labelKey, link.name)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Reusable site footer: brand, five link groups, seller CTA and legal links. */
export default function Footer() {
  const t = useT();
  return (
    <footer className="mt-section">
      <ScallopEdge className="text-brown" />
      <div className="bg-brown text-ivory">
        <div className="container-page py-section-sm">
          <div className="grid gap-8 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
            <div className="max-w-sm">
              {/* The artwork has a white background, so it sits on a white panel rather than being recoloured. */}
              <div className="inline-block rounded-lg bg-white p-3">
                <Logo variant="wide" sizes="(min-width: 640px) 168px, 120px" className="h-20 sm:h-28" />
              </div>
              <p className="mt-5 text-small text-ivory/85">{t('nav.tagline')}</p>
              <p lang="hi" className="mt-2 text-small text-gold">{t('nav.taglineHindi')}</p>
              <Link
                to="/become-a-seller"
                className="mt-5 inline-flex min-h-11 items-center rounded-md bg-gold px-5 text-small font-semibold text-brown transition-colors hover:bg-white"
              >
                {t('nav.becomeSeller')}
              </Link>
            </div>

            <nav aria-label={t('nav.footer')} className="grid border-t border-white/15 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-8 sm:border-0 xl:grid-cols-5">
              {footerGroups.map((group) => <FooterGroup key={group.title} group={group} />)}
            </nav>
          </div>
        </div>

        <div className="border-t border-white/15">
          <div className="container-page flex flex-col gap-3 py-5 text-caption text-ivory/70 lg:flex-row lg:items-center lg:justify-between">
            <p>{t('nav.footerCopyright', { year: new Date().getFullYear() })}</p>
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {legalLinks.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="underline-offset-4 hover:text-white hover:underline coarse:inline-flex coarse:min-h-tap coarse:items-center">{t(l.labelKey)}</Link>
                </li>
              ))}
            </ul>
            <p>{t('nav.footerDemo')}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
