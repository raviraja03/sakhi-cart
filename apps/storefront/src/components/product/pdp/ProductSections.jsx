import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronDown, Hand, Info, MapPin, MapPinned, Star, Tag, Truck, Undo2, Users } from 'lucide-react';
import { cn } from '../../../lib/cn.js';
import { formatDate, formatWeight } from '../../../lib/format.js';
import { isCompleteGi, isVerified } from '../../../lib/provenance.js';
import { useProductReviews } from '../../../hooks/queries.js';
import Badge from '../../ui/Badge.jsx';
import Button from '../../ui/Button.jsx';
import QueryBoundary from '../../ui/QueryBoundary.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { initials } from '../../../lib/text.js';
import { useT } from '../../../i18n/useT.js';
import { useSellerLocation } from '../../../hooks/useSellerLocation.js';

/** Section wrapper with a consistent heading. */
export function Section({ id, title, children, className }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('scroll-mt-44 border-t border-line py-8 first:border-t-0 first:pt-0', className)}>
      <h2 id={`${id}-title`} className="text-h3">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Craft, material, dimensions, care and origin in one scannable table. */
export function SpecsTable({ product }) {
  const t = useT();
  const s = (k) => t(`product.specs.${k}`);
  const rows = [
    [s('craft'), <Link key="c" to={`/crafts/${product.craftSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600 coarse:inline-block coarse:-my-3 coarse:py-3">{product.craftName}</Link>],
    [s('materials'), product.materials.join(', ') || null],
    [s('colour'), product.colour],
    [s('dimensions'), product.dimensions],
    [s('weight'), formatWeight(product.weightGrams)],
    [s('care'), product.careInstructions],
    // Origin is where the product comes from (its state), not where the seller lives.
    [s('origin'), product.regionSlug
      ? <Link key="o" to={`/regions/${product.regionSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600 coarse:inline-block coarse:-my-3 coarse:py-3">{t.taxonomy('region', product.regionSlug, product.regionName)}</Link>
      : product.regionName || null],
    [s('madeBy'), <Link key="s" to={`/sellers/${product.sellerSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600 coarse:inline-block coarse:-my-3 coarse:py-3">{product.sellerName}</Link>],
    [s('sku'), product.sku],
  ].filter(([, value]) => value);

  return (
    <dl className="divide-y divide-line rounded-lg border border-line bg-white">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-small font-medium text-brown-muted">{label}</dt>
          <dd className="text-small text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Handmade / ODOP / GI / SHG details. Only VERIFIED claims are shown as claims. A product that is not
 * handmade says so plainly. In this demo all values are samples, and the section says that too.
 */
export function ProvenanceSection({ product }) {
  const t = useT();
  const location = useSellerLocation(product);
  const c = (k, vars) => t(`product.claims.${k}`, vars);
  const p = product.provenance;
  const items = [];
  if (isVerified(p.handmade)) {
    items.push({ key: 'handmade', icon: Hand, tone: 'text-leaf', title: c('handmadeTitle'), text: c('handmadeText') });
  } else {
    items.push({ key: 'not-handmade', icon: Info, tone: 'text-brown-muted', title: c('notHandmadeTitle'), text: c('notHandmadeText') });
  }
  if (isVerified(p.odop)) {
    items.push({ key: 'odop', icon: MapPinned, tone: 'text-marigold-text', title: c('odopTitle'), text: c('odopText', { place: location }) });
  }
  if (isVerified(p.gi)) {
    // Phase 5: the live API publishes the verified GI details (only for an approved claim that is still valid).
    // The section needs the actual values, not just a `gi` object: a GI name and an origin (place or state). The API
    // already leaves out GI claims without them; an incomplete one is never shown as verified here either.
    const giEntry = product.verifiedProvenance?.find((v) => v.type === 'GI');
    const gi = giEntry?.gi;
    if (isCompleteGi(gi)) {
      const origin = [gi.originPlace, gi.originRegion ? t.taxonomy('region', gi.originRegion.slug, gi.originRegion.name) : null].filter(Boolean).join(', ');
      const reference = giEntry.referenceCode;
      items.push({
        key: 'gi', icon: Tag, tone: 'text-pink', wide: true, title: t('gi.pdp.title'), text: t('gi.pdp.what'),
        details: [
          gi.name && [t('gi.pdp.name'), gi.name],
          origin && [t('gi.pdp.origin'), origin],
          reference && [t('gi.pdp.reference'), reference],
          gi.verifiedAt && [t('gi.pdp.status'), t('gi.pdp.statusValue', { date: formatDate(gi.verifiedAt) })],
          gi.validUntil && [t('gi.pdp.validUntil'), formatDate(gi.validUntil)],
        ].filter(Boolean),
        note: t('gi.pdp.disclaimer'),
      });
    } else if (!giEntry) {
      // Demo catalogue only (no verifiedProvenance): the generic GI text. An incomplete live GI claim shows nothing.
      items.push({ key: 'gi', icon: Tag, tone: 'text-pink', title: c('giTitle'), text: c('giText', { craft: product.craftName, region: product.regionName }) });
    }
  }
  if (isVerified(p.shg)) {
    items.push({ key: 'shg', icon: Users, tone: 'text-brown', title: c('shgTitle'), text: c('shgText', { seller: product.sellerName }) });
  }

  return (
    <div>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map(({ key, icon: Icon, tone, title, text, wide, details, note }) => (
          <li key={key} className={cn('flex gap-3 rounded-lg border border-line bg-white p-4', wide && 'md:col-span-2')} {...(key === 'gi' && details && { 'data-testid': 'gi-verified' })}>
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-ivory', tone)}><Icon className="size-5" aria-hidden="true" /></span>
            <div>
              <h3 className="flex items-center gap-1.5 text-h4">{title}{key !== 'not-handmade' && <BadgeCheck className="size-4 text-leaf" aria-label={c('verified')} />}</h3>
              <p className="mt-1 text-small text-brown-muted">{text}</p>
              {details?.length > 0 && (
                <dl className="mt-3 grid gap-x-6 gap-y-2 text-small sm:grid-cols-2">
                  {details.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-caption text-brown-muted">{label}</dt>
                      <dd className="break-words font-medium text-brown">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {note && <p className="mt-3 text-caption text-brown-muted">{note}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-1.5 text-caption text-brown-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {c('demoNote')}
      </p>
    </div>
  );
}


/** The seller's identity and story, linking to their storefront. */
export function SellerCard({ seller, product }) {
  const t = useT();
  const location = useSellerLocation(product);
  return (
    <aside aria-label={t('product.seller.label')} className="rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="flex items-center gap-3">
        <span role="img" aria-label={t('product.seller.photoPlaceholder', { name: product.sellerName })} className="grid size-14 shrink-0 place-items-center rounded-full bg-ivory text-h4 font-semibold text-pink">{initials(product.sellerName)}</span>
        <div className="min-w-0">
          <h3 className="text-h4">{product.sellerName}</h3>
          <p className="flex items-center gap-1 text-caption text-brown-muted"><MapPin className="size-3.5" aria-hidden="true" /> {location}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {/* The seller type in the visitor's language, as on the seller page; an unmapped type keeps the label it came with. */}
        {seller?.groupTypeLabel && <Badge tone="gold" size="sm">{t.taxonomy('groupType', seller.groupType, seller.groupTypeLabel)}</Badge>}
        <Badge tone="solid-brown" size="sm">{t('product.seller.sample')}</Badge>
      </div>
      {seller?.tagline && <p className="mt-3 text-small font-medium text-brown">{seller.tagline}</p>}
      {seller?.story && <p className="mt-2 text-small text-brown-muted">{seller.story}</p>}
      <Button as={Link} to={`/sellers/${product.sellerSlug}`} variant="secondary" size="sm" className="mt-4 h-auto !whitespace-normal py-2 text-center" fullWidth>
        {t('product.seller.visit', { name: product.sellerName })}
      </Button>
    </aside>
  );
}

function Disclosure({ icon: Icon, title, children }) {
  return (
    <details className="group border-b border-line last:border-b-0">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-small font-semibold text-brown [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2"><Icon className="size-4 text-pink" aria-hidden="true" /> {title}</span>
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-4 pb-4 text-small text-brown-muted">{children}</div>
    </details>
  );
}

/**
 * Shipping, cancellation and returns summary (PRD §8.3). Charges, timelines and windows are NOT fixed yet
 * (PRD §11), so this states what is known and says plainly what will be confirmed before launch.
 */
export function ShippingReturns({ product }) {
  const t = useT();
  const s = (k, vars) => t(`product.shippingReturns.${k}`, vars);
  return (
    <div className="rounded-lg border border-line bg-white">
      <Disclosure icon={Truck} title={s('shippingTitle')}>
        <p>{s('shippingBody')}</p>
        {product.stockStatus === 'made_to_order' && (
          <p className="mt-2 font-medium text-brown">{product.leadTimeDays ? s('madeToOrderDays', { count: product.leadTimeDays }) : s('madeToOrder')}</p>
        )}
        <p className="mt-2"><Link to="/shipping-policy" className="text-pink underline underline-offset-4 coarse:inline-flex coarse:min-h-tap coarse:items-center">{s('shippingPolicy')}</Link></p>
      </Disclosure>
      <Disclosure icon={Undo2} title={s('returnsTitle')}>
        <p>{s('returnsBody')}</p>
        <p className="mt-2">{s('returnsPending')}</p>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <Link to="/returns-and-exchange" className="text-pink underline underline-offset-4 coarse:inline-block coarse:-my-3 coarse:py-3">{s('returnsLink')}</Link>
          <Link to="/refund-policy" className="text-pink underline underline-offset-4 coarse:inline-block coarse:-my-3 coarse:py-3">{s('refundsLink')}</Link>
          <Link to="/cancellation-policy" className="text-pink underline underline-offset-4 coarse:inline-block coarse:-my-3 coarse:py-3">{s('cancellationLink')}</Link>
        </p>
      </Disclosure>
    </div>
  );
}

function Stars({ value }) {
  return (
    <span className="inline-flex" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-4', n <= Math.round(value) ? 'fill-gold text-gold' : 'text-brown/25')} />)}
    </span>
  );
}

/** Sample ratings and reviews. Everything here is demo content and labelled as such. */
export function ReviewsSection({ slug }) {
  const t = useT();
  const query = useProductReviews(slug);
  return (
    <QueryBoundary
      query={query}
      errorTitle={t('common.loadError.reviews')}
      skeleton={<div className="space-y-3"><Skeleton className="h-16 w-full max-w-sm" /><Skeleton className="h-24 w-full" /></div>}
    >
      {({ rating, reviews, isDemo }) => (!isDemo || !rating) ? (
        <p className="rounded-lg bg-ivory p-4 text-small text-brown-muted">{t('product.reviews.none')}</p>
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-4 rounded-lg bg-ivory p-4">
            <p className="text-display !text-brown">{rating.average.toFixed(1)}</p>
            <div>
              <Stars value={rating.average} />
              <p className="mt-1 text-small text-brown-muted">{t('product.reviews.basedOn', { count: rating.count })}</p>
            </div>
            <Badge tone="solid-brown" size="sm" className="ml-auto">{t('product.reviews.demoData')}</Badge>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-caption text-brown-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t('product.reviews.demoNote')}
          </p>
          <ul className="mt-4 space-y-4">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-lg border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} />
                  <span className="sr-only">{t('product.reviews.outOf', { rating: r.rating })}</span>
                  <h3 className="text-small font-semibold text-brown">{r.title}</h3>
                  <Badge tone="gold" size="sm">{t('product.reviews.sample')}</Badge>
                </div>
                <p className="mt-2 text-small text-ink">{r.body}</p>
                <p className="mt-2 text-caption text-brown-muted">{r.author}, {r.place} · {new Date(r.date).toLocaleDateString(t.locale, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </QueryBoundary>
  );
}
