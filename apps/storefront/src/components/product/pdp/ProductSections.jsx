import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronDown, Hand, Info, MapPin, MapPinned, Star, Tag, Truck, Undo2, Users } from 'lucide-react';
import { cn } from '../../../lib/cn.js';
import { formatWeight } from '../../../lib/format.js';
import { isVerified } from '../../../lib/provenance.js';
import { useProductReviews } from '../../../hooks/queries.js';
import Badge from '../../ui/Badge.jsx';
import Button from '../../ui/Button.jsx';
import QueryBoundary from '../../ui/QueryBoundary.jsx';
import { Skeleton } from '../../ui/Skeleton.jsx';
import { initials } from '../../../lib/text.js';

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
  const rows = [
    ['Craft', <Link key="c" to={`/crafts/${product.craftSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600">{product.craftName}</Link>],
    ['Materials', product.materials.join(', ') || null],
    ['Colour', product.colour],
    ['Dimensions', product.dimensions],
    ['Weight', formatWeight(product.weightGrams)],
    ['Care instructions', product.careInstructions],
    ['Origin', <Link key="o" to={`/regions/${product.regionSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600">{product.sellerLocation}</Link>],
    ['Made by', <Link key="s" to={`/sellers/${product.sellerSlug}`} className="text-pink underline underline-offset-4 hover:text-pink-600">{product.sellerName}</Link>],
    ['SKU', product.sku],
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
  const p = product.provenance;
  const items = [];
  if (isVerified(p.handmade)) {
    items.push({ key: 'handmade', icon: Hand, tone: 'text-leaf', title: 'Handmade', text: 'Made largely by hand in small batches. Slight variations in colour, texture and size are natural and are part of its character.' });
  } else {
    items.push({ key: 'not-handmade', icon: Info, tone: 'text-brown-muted', title: 'Not handmade', text: 'This product is not handmade. We label this clearly so you always know what you are buying.' });
  }
  if (isVerified(p.odop)) {
    items.push({ key: 'odop', icon: MapPinned, tone: 'text-marigold-text', title: 'ODOP: One District One Product', text: `Recognised as a signature product of ${product.sellerLocation}.` });
  }
  if (isVerified(p.gi)) {
    items.push({ key: 'gi', icon: Tag, tone: 'text-pink', title: 'Geographical Indication (GI)', text: `${product.craftName} is a craft tied to ${product.regionName}, with GI status.` });
  }
  if (isVerified(p.shg)) {
    items.push({ key: 'shg', icon: Users, tone: 'text-brown', title: 'Made by a Self Help Group', text: `Made by ${product.sellerName}, a women-led Self Help Group. Your purchase supports their enterprise.` });
  }

  return (
    <div>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map(({ key, icon: Icon, tone, title, text }) => (
          <li key={key} className="flex gap-3 rounded-lg border border-line bg-white p-4">
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-ivory', tone)}><Icon className="size-5" aria-hidden="true" /></span>
            <div>
              <h3 className="flex items-center gap-1.5 text-h4">{title}{key !== 'not-handmade' && <BadgeCheck className="size-4 text-leaf" aria-label="Verified" />}</h3>
              <p className="mt-1 text-small text-brown-muted">{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-1.5 text-caption text-brown-muted">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        In this demo, classification labels are sample values. In the live marketplace each is shown only with verified evidence.
      </p>
    </div>
  );
}


/** The seller's identity and story, linking to their storefront. */
export function SellerCard({ seller, product }) {
  return (
    <aside aria-label="About the seller" className="rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="flex items-center gap-3">
        <span role="img" aria-label={`${product.sellerName} (photo placeholder)`} className="grid size-14 shrink-0 place-items-center rounded-full bg-ivory text-h4 font-semibold text-pink">{initials(product.sellerName)}</span>
        <div className="min-w-0">
          <h3 className="text-h4">{product.sellerName}</h3>
          <p className="flex items-center gap-1 text-caption text-brown-muted"><MapPin className="size-3.5" aria-hidden="true" /> {product.sellerLocation}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {seller?.groupTypeLabel && <Badge tone="gold" size="sm">{seller.groupTypeLabel}</Badge>}
        <Badge tone="solid-brown" size="sm">Sample seller (demo)</Badge>
      </div>
      {seller?.tagline && <p className="mt-3 text-small font-medium text-brown">{seller.tagline}</p>}
      {seller?.story && <p className="mt-2 text-small text-brown-muted">{seller.story}</p>}
      <Button as={Link} to={`/sellers/${product.sellerSlug}`} variant="secondary" size="sm" className="mt-4" fullWidth>
        Visit {product.sellerName}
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
  return (
    <div className="rounded-lg border border-line bg-white">
      <Disclosure icon={Truck} title="Shipping and delivery">
        <p>Shipping charges and delivery times are calculated at checkout from your PIN code. Final rates and timelines will be confirmed before launch.</p>
        {product.stockStatus === 'made_to_order' && (
          <p className="mt-2 font-medium text-brown">This item is made to order{product.leadTimeDays ? `, taking about ${product.leadTimeDays} days before dispatch` : ''}. Made-to-order terms will be shown at checkout.</p>
        )}
        <p className="mt-2"><Link to="/shipping-policy" className="text-pink underline underline-offset-4">Read the shipping policy</Link></p>
      </Disclosure>
      <Disclosure icon={Undo2} title="Returns, exchanges and refunds">
        <p>Return eligibility depends on the product and will be shown here before you buy. Because handmade items vary naturally, minor variation is not a defect. Defective or misdescribed items are always covered.</p>
        <p className="mt-2">The return window, refund timelines and cancellation rules are pending business and legal approval.</p>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <Link to="/returns-and-exchange" className="text-pink underline underline-offset-4">Returns and exchange</Link>
          <Link to="/refund-policy" className="text-pink underline underline-offset-4">Refunds</Link>
          <Link to="/cancellation-policy" className="text-pink underline underline-offset-4">Cancellation</Link>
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
  const query = useProductReviews(slug);
  return (
    <QueryBoundary
      query={query}
      errorTitle="We could not load reviews"
      skeleton={<div className="space-y-3"><Skeleton className="h-16 w-full max-w-sm" /><Skeleton className="h-24 w-full" /></div>}
    >
      {({ rating, reviews, isDemo }) => (!isDemo || !rating) ? (
        <p className="rounded-lg bg-ivory p-4 text-small text-brown-muted">No reviews yet. Reviews from customers who bought this product will appear here.</p>
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-4 rounded-lg bg-ivory p-4">
            <p className="text-display !text-brown">{rating.average.toFixed(1)}</p>
            <div>
              <Stars value={rating.average} />
              <p className="mt-1 text-small text-brown-muted">Based on {rating.count} sample reviews</p>
            </div>
            <Badge tone="solid-brown" size="sm" className="ml-auto">Demo data</Badge>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-caption text-brown-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            These ratings and reviews are sample content for the demo. They are not from real customers.
          </p>
          <ul className="mt-4 space-y-4">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-lg border border-line bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} />
                  <span className="sr-only">{r.rating} out of 5</span>
                  <h3 className="text-small font-semibold text-brown">{r.title}</h3>
                  <Badge tone="gold" size="sm">Sample review</Badge>
                </div>
                <p className="mt-2 text-small text-ink">{r.body}</p>
                <p className="mt-2 text-caption text-brown-muted">{r.author}, {r.place} · {new Date(r.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </QueryBoundary>
  );
}
