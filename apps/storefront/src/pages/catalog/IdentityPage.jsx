import { useMemo } from 'react';
import { BadgeCheck, Hand, Info, MapPinned, Tag, Users } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Handmade, ODOP, GI Tag and SHG Products pages. Each lists VERIFIED products only (the filter is part of
 * the fixed scope, so it cannot be removed) and explains the label in plain language.
 */
const IDENTITIES = {
  handmade: {
    identity: 'handmade',
    icon: Hand,
    path: '/handmade',
  },
  odop: {
    identity: 'odop',
    icon: MapPinned,
    path: '/odop',
  },
  gi: {
    identity: 'gi',
    icon: Tag,
    path: '/gi-tag',
  },
  shg: {
    identity: 'shg',
    icon: Users,
    path: '/shg-products',
  },
};

export default function IdentityPage({ kind }) {
  const t = useT();
  const cfg = IDENTITIES[kind];
  const text = (k) => t(`catalog.identity.${kind}.${k}`);
  const title = text('title');
  const Icon = cfg.icon;
  const scope = useMemo(() => ({ identity: cfg.identity }), [cfg.identity]);

  return (
    <>
      <PageMeta title={title} description={text('description')} />
      <PageHeader
        eyebrow={text('eyebrow')}
        title={title}
        description={text('description')}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('nav.groups.shop'), to: '/shop' }, { label: title }]}
      >
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="flex gap-3 rounded-lg bg-ivory p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-pink"><Icon className="size-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-h4">{t('catalog.identity.meaningTitle')}</h2>
              <p className="mt-1 text-small text-brown-muted">{text('meaning')}</p>
            </div>
          </div>
          <div className="flex gap-3 rounded-lg bg-ivory p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-leaf"><BadgeCheck className="size-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-h4">{t('catalog.identity.howTitle')}</h2>
              <p className="mt-1 text-small text-brown-muted">
                {t('catalog.identity.howBody')}
              </p>
              <p className="mt-2 flex items-start gap-1.5 text-caption text-brown-muted">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {t('catalog.identity.demoNote')}
              </p>
            </div>
          </div>
        </div>
      </PageHeader>
      <CatalogListing scope={scope} hide={['identity']} />
    </>
  );
}

export const HandmadePage = () => <IdentityPage kind="handmade" />;
export const OdopPage = () => <IdentityPage kind="odop" />;
export const GiTagPage = () => <IdentityPage kind="gi" />;
export const ShgPage = () => <IdentityPage kind="shg" />;
