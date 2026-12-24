import { Link } from 'react-router-dom';
import { ArrowRight, MapPin } from 'lucide-react';
import CraftArt from '../art/CraftArt.jsx';
import Badge from '../ui/Badge.jsx';
import Button from '../ui/Button.jsx';
import { initials } from '../../lib/text.js';
import { useT } from '../../i18n/useT.js';

/** Cover for a seller: an illustrative craft photo when there is one, otherwise the generated craft pattern. */
export function SellerCover({ seller, sizes = '(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw', className = 'size-full' }) {
  const image = seller.coverImage;
  if (image?.src) {
    return (
      <img
        src={image.src}
        srcSet={image.srcSet}
        sizes={sizes}
        alt=""
        loading="lazy"
        decoding="async"
        width={image.width}
        height={image.height}
        style={image.focus ? { objectPosition: image.focus } : undefined}
        className={`${className} object-cover`}
      />
    );
  }
  return <CraftArt pattern={seller.art.pattern} palette={seller.art.palette} decorative framed={false} className={className} />;
}

/** Seller profile picture: their uploaded picture, or a labelled initials placeholder. */
export function SellerAvatar({ seller, className }) {
  const t = useT();
  // The seller's own profile picture when they have uploaded one (live data), otherwise their initials.
  if (seller.logoImage?.src) return <img src={seller.logoImage.src} alt={seller.displayName} className={`${className} object-cover`} loading="lazy" />;
  return (
    <span role="img" aria-label={t('product.seller.photoPlaceholder', { name: seller.displayName })} className={className}>
      {initials(seller.displayName)}
    </span>
  );
}

/** Seller / SHG profile card: cover, profile image, name, region, craft, short story and a link to their products. */
export default function SakhiCard({ seller }) {
  const t = useT();
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-lg border border-line bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
      {/* The avatar overlaps the cover's edge, so it sits OUTSIDE the overflow-hidden cover box. */}
      <div className="relative">
        <div className="h-36 overflow-hidden bg-brown-50">
          <div className="size-full transition-transform duration-700 group-hover:scale-105">
            <SellerCover seller={seller} />
          </div>
        </div>
        <Badge tone="solid-brown" size="sm" className="absolute right-2 top-2">{t('cart.cards.sampleGroup')}</Badge>
        <SellerAvatar seller={seller} className="absolute -bottom-7 left-5 grid size-16 place-items-center rounded-full bg-ivory text-h4 font-semibold text-pink ring-4 ring-white" />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-10">
        <h3 className="text-h4">{seller.displayName}</h3>
        <p className="mt-1 flex items-center gap-1 text-caption text-brown-muted">
          <MapPin className="size-3.5" aria-hidden="true" /> {seller.district}, {t.taxonomy('region', seller.regionSlug, seller.regionName)}
        </p>
        <p className="mt-3 text-small font-medium text-brown">{seller.tagline}</p>
        <p className="mt-2 line-clamp-3 flex-1 text-small text-brown-muted">{seller.story}</p>
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t('catalog.seller.crafts')}>
          {seller.crafts.map((c) => <li key={c.slug}><Badge tone="gold" size="sm">{c.name}</Badge></li>)}
        </ul>
        <Button as={Link} to={`/sellers/${seller.slug}`} variant="secondary" size="sm" className="mt-4" rightIcon={ArrowRight} aria-label={t('cart.cards.exploreBy', { name: seller.displayName })}>
          {t('cart.cards.exploreProducts')}
        </Button>
      </div>
    </article>
  );
}
