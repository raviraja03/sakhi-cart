import { useMemo } from 'react';
import { BadgeCheck, Hand, Info, MapPinned, Tag, Users } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';

/**
 * Handmade, ODOP, GI Tag and SHG Products pages. Each lists VERIFIED products only (the filter is part of
 * the fixed scope, so it cannot be removed) and explains the label in plain language.
 */
const IDENTITIES = {
  handmade: {
    identity: 'handmade',
    icon: Hand,
    path: '/handmade',
    title: 'Handmade products',
    eyebrow: 'Handmade',
    description: 'Shaped, woven, painted or finished by hand, in small batches. No two pieces are exactly alike.',
    meaning: 'Handmade means the product is made largely by hand, rather than mass-produced by machine. Small variations in colour, texture and size are part of the character.',
  },
  odop: {
    identity: 'odop',
    icon: MapPinned,
    path: '/odop',
    title: 'ODOP products',
    eyebrow: 'One District One Product',
    description: 'Products that carry the speciality their district is known for.',
    meaning: 'One District One Product (ODOP) is an Indian government initiative that highlights a signature product or craft from each district to help local producers reach wider markets.',
  },
  gi: {
    identity: 'gi',
    icon: Tag,
    path: '/gi-tag',
    title: 'GI-tagged products',
    eyebrow: 'Geographical Indication',
    description: 'Products whose quality and reputation are tied to the place they come from.',
    meaning: 'A Geographical Indication (GI) tag identifies goods that originate from a specific place and whose qualities or reputation are linked to that origin, such as a regional weaving or painting tradition.',
  },
  shg: {
    identity: 'shg',
    icon: Users,
    path: '/shg-products',
    title: 'SHG products',
    eyebrow: 'Self Help Groups',
    description: 'Made by Self Help Groups. Buying here supports women-led enterprises directly.',
    meaning: 'A Self Help Group (SHG) is a community group, often of women, that saves and works together on livelihoods. SHG products are made or prepared by such a group.',
  },
};

export default function IdentityPage({ kind }) {
  const cfg = IDENTITIES[kind];
  const Icon = cfg.icon;
  const scope = useMemo(() => ({ identity: cfg.identity }), [cfg.identity]);

  return (
    <>
      <PageMeta title={cfg.title} description={cfg.description} />
      <PageHeader
        eyebrow={cfg.eyebrow}
        title={cfg.title}
        description={cfg.description}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Shop', to: '/shop' }, { label: cfg.title }]}
      >
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="flex gap-3 rounded-lg bg-ivory p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-pink"><Icon className="size-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-h4">What does it mean?</h2>
              <p className="mt-1 text-small text-brown-muted">{cfg.meaning}</p>
            </div>
          </div>
          <div className="flex gap-3 rounded-lg bg-ivory p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-leaf"><BadgeCheck className="size-5" aria-hidden="true" /></span>
            <div>
              <h2 className="text-h4">How we show it</h2>
              <p className="mt-1 text-small text-brown-muted">
                Sakhi Cart lists a product here only when the claim has been verified with evidence, never on a seller’s say-so.
              </p>
              <p className="mt-2 flex items-start gap-1.5 text-caption text-brown-muted">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                In this demo the labels are sample values for illustration and do not describe real products.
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
