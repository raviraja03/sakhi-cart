import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Heart, PackageSearch, Search, ShoppingBag } from 'lucide-react';
import { brandSwatches } from '../styles/tokens.js';
import { categories } from '../constants/navigation.js';
import PageMeta from '../components/layout/PageMeta.jsx';
import PageHeader from '../components/layout/PageHeader.jsx';
import Badge from '../components/ui/Badge.jsx';
import Breadcrumbs from '../components/ui/Breadcrumbs.jsx';
import Button from '../components/ui/Button.jsx';
import Checkbox from '../components/ui/Checkbox.jsx';
import Drawer from '../components/ui/Drawer.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import FormField from '../components/ui/FormField.jsx';
import IconButton from '../components/ui/IconButton.jsx';
import Input from '../components/ui/Input.jsx';
import Modal from '../components/ui/Modal.jsx';
import Select from '../components/ui/Select.jsx';
import { CategoryCardSkeleton, ProductCardSkeleton, Skeleton, TextSkeleton } from '../components/ui/Skeleton.jsx';
import Textarea from '../components/ui/Textarea.jsx';
import { useToast } from '../components/ui/toast/useToast.js';
import CategoryCard from '../components/content/CategoryCard.jsx';
import PriceBlock from '../components/product/PriceBlock.jsx';
import ProductCard from '../components/product/ProductCard.jsx';

// Clearly-labelled sample data for the style guide only (not catalogue data).
const sampleProducts = [
  {
    slug: 'sample-handloom-saree', title: 'Sample handloom cotton saree', sellerName: 'Sample SHG',
    pricePaise: 189900, comparePricePaise: 229900, isNew: true, placeholderTone: 'pink',
    provenance: { handmade: true, gi: { status: 'verified' }, odop: { status: 'unverified' } },
  },
  {
    slug: 'sample-terracotta-planter', title: 'Sample hand-painted terracotta planter', sellerName: 'Sample Artisan Group',
    pricePaise: 34900, stockStatus: 'low_stock', placeholderTone: 'orange',
    provenance: { handmade: true, odop: { status: 'verified' } },
  },
  {
    slug: 'sample-millet-cookies', title: 'Sample ragi and jaggery cookies', sellerName: 'Sample Women’s Collective',
    pricePaise: 24900, placeholderTone: 'green', provenance: { shg: { status: 'verified' } },
  },
  {
    slug: 'sample-bamboo-basket', title: 'Sample woven bamboo basket', sellerName: 'Sample SHG',
    pricePaise: 59900, stockStatus: 'out_of_stock', placeholderTone: 'gold', provenance: { handmade: true },
  },
];

const spacingSteps = [1, 2, 3, 4, 6, 8, 12, 16];
const breakpoints = [
  ['xs', '480px', 'Large phones'],
  ['sm', '640px', 'Small tablets'],
  ['md', '768px', 'Tablets'],
  ['lg', '1024px', 'Laptops (desktop header)'],
  ['xl', '1280px', 'Desktops'],
  ['2xl', '1536px', 'Wide screens'],
];

function Section({ id, title, description, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-44 border-b border-line py-section-sm last:border-b-0">
      <h2 id={`${id}-title`} className="text-h2">{title}</h2>
      {description && <p className="mt-2 max-w-prose text-brown-muted">{description}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Sub({ title, children }) {
  return (
    <div className="mt-8 first:mt-0">
      <h3 className="mb-3 text-eyebrow uppercase text-brown-muted">{title}</h3>
      {children}
    </div>
  );
}

export default function StyleGuidePage() {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerSide, setDrawerSide] = useState(null);
  const [wishlisted, setWishlisted] = useState({});
  const [formValues, setFormValues] = useState({ email: '', note: '' });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  function submitDemoForm(e) {
    e.preventDefault();
    const next = {};
    if (!/^\S+@\S+\.\S+$/.test(formValues.email)) next.email = 'Enter a valid email address.';
    if (formValues.note.trim().length < 10) next.note = 'Please write at least 10 characters.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSubmitting(true);
    setTimeout(() => {
      setSubmitting(false);
      toast.success('Validation passed. Nothing was sent: this is a design-system demo.', { title: 'Form valid' });
    }, 900);
  }

  return (
    <>
      <PageMeta title="Design system" description="Sakhi Cart design tokens and reusable components." />
      <PageHeader
        eyebrow="Design system"
        title="Sakhi Cart style guide"
        description="Brand tokens and reusable components used across the storefront. Internal reference page for Milestone 1."
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Design system' }]}
      />

      <div className="container-page">
        <Section id="colour" title="1. Colour tokens" description="Single source of truth: src/styles/tokens.js. Marigold and Gold fail contrast as text on white, so use them as fills with brown text.">
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-7">
            {brandSwatches.map((s) => (
              <li key={s.token} className="overflow-hidden rounded-lg border border-line bg-white">
                <div className="h-20 border-b border-line" style={{ backgroundColor: s.hex }} />
                <div className="p-3">
                  <p className="text-small font-semibold text-brown">{s.name}</p>
                  <p className="text-caption text-brown-muted">{s.hex}</p>
                  <p className="mt-1 text-caption text-brown-muted">{s.use}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-small text-brown-muted">Body text: #292929 · Secondary text: brown-muted · Hairlines: line</p>
        </Section>

        <Section id="typography" title="2. Typography" description="Poppins for English; Noto Sans Devanagari for Hindi. Display and headings scale fluidly between mobile and desktop.">
          <div className="space-y-5">
            <p className="text-display">Display heading</p>
            <p className="text-h1">Heading 1: Handcrafted with care</p>
            <p className="text-h2">Heading 2: Rooted in tradition</p>
            <p className="text-h3">Heading 3: Designed for today</p>
            <p className="text-h4">Heading 4: Empowering artisans</p>
            <p className="text-body-lg">Body large: Discover products made by women-led Self Help Groups across India.</p>
            <p className="text-body">Body: Every purchase supports a maker, a family and a craft tradition.</p>
            <p className="text-small">Small: Handmade items may vary slightly in colour and texture.</p>
            <p className="text-caption">Caption: Shipping calculated at checkout</p>
            <p className="text-eyebrow uppercase text-pink">Eyebrow label</p>
            <p lang="hi" className="text-h3">भारतीय महिला शक्ति की अपनी ऑनलाइन बाजार</p>
            <p lang="hi" className="text-body">हस्तनिर्मित, ओडीओपी, जीआई टैग और एसएचजी उत्पाद: भारत की महिला उद्यमियों से सीधे आपके घर तक।</p>
          </div>
        </Section>

        <Section id="spacing" title="3. Spacing &amp; 4. Breakpoints" description="Tailwind's 4px base unit, plus fluid section, gutter and container tokens. Layouts are mobile-first.">
          <div className="grid gap-10 lg:grid-cols-2">
            <ul className="space-y-2">
              {spacingSteps.map((n) => (
                <li key={n} className="flex items-center gap-3 text-small">
                  <span className="w-24 shrink-0 text-brown-muted">{`${n} · ${n * 4}px`}</span>
                  <span className="h-3 rounded-sm bg-pink" style={{ width: `${n * 4}px` }} />
                </li>
              ))}
              <li className="pt-2 text-caption text-brown-muted">
                Fluid tokens: <code>section</code>, <code>section-sm</code>, <code>gutter</code> · Container max: 80rem
              </li>
            </ul>
            <table className="w-full text-left text-small">
              <caption className="sr-only">Responsive breakpoints</caption>
              <thead className="border-b border-line text-caption uppercase text-brown-muted">
                <tr><th className="py-2 pr-4">Prefix</th><th className="py-2 pr-4">Min width</th><th className="py-2">Typical use</th></tr>
              </thead>
              <tbody>
                {breakpoints.map(([k, w, use]) => (
                  <tr key={k} className="border-b border-line/60">
                    <td className="py-2 pr-4 font-medium text-brown">{k}</td><td className="py-2 pr-4">{w}</td><td className="py-2 text-brown-muted">{use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="buttons" title="5. Buttons &amp; CTAs" description="All interactive sizes meet a 44px touch target. Loading and disabled states are built in.">
          <Sub title="Variants">
            <div className="flex flex-wrap items-center gap-3">
              <Button>Primary</Button>
              <Button variant="accent">Accent (Buy Now)</Button>
              <Button variant="green">Green</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="neutral">Neutral</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="link">Text link</Button>
            </div>
          </Sub>
          <Sub title="Sizes, icons and states">
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">Small</Button>
              <Button>Medium</Button>
              <Button size="lg" rightIcon={ArrowRight}>Large with icon</Button>
              <Button leftIcon={ShoppingBag}>Add to cart</Button>
              <Button loading>Loading</Button>
              <Button disabled>Disabled</Button>
              <IconButton icon={Heart} label="Wishlist" />
              <IconButton icon={ShoppingBag} label="Cart" count={3} />
            </div>
            <div className="mt-4 max-w-xs"><Button fullWidth variant="accent">Full-width CTA</Button></div>
          </Sub>
        </Section>

        <Section id="forms" title="6. Form controls" description="Every control has a visible label, hint and error wired with ARIA. Try submitting the form empty.">
          <div className="grid gap-10 lg:grid-cols-2">
            <form onSubmit={submitDemoForm} noValidate className="space-y-5">
              <FormField label="Email address" required error={errors.email} hint="We'll only use this to reply to you.">
                {(f) => (
                  <Input type="email" autoComplete="email" value={formValues.email} onChange={(e) => setFormValues({ ...formValues, email: e.target.value })} placeholder="you@example.com" {...f} />
                )}
              </FormField>
              <FormField label="Search in" required>
                {(f) => (
                  <Select defaultValue="" {...f}>
                    <option value="" disabled>Choose a category</option>
                    {categories.map((c) => <option key={c.slug}>{c.name}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField label="Message" required error={errors.note}>
                {(f) => <Textarea value={formValues.note} onChange={(e) => setFormValues({ ...formValues, note: e.target.value })} {...f} />}
              </FormField>
              <Button type="submit" loading={submitting}>Validate form</Button>
            </form>
            <div className="space-y-6">
              <Sub title="Search field with icon">
                <FormField label="Search">{(f) => <Input icon={Search} placeholder="Search products" {...f} />}</FormField>
              </Sub>
              <Sub title="Checkbox and radio">
                <div className="space-y-3">
                  <Checkbox label="Handmade only" defaultChecked />
                  <Checkbox label="In stock only" description="Hide products that are currently unavailable" />
                  <Checkbox type="radio" name="sort" label="Newest first" defaultChecked />
                  <Checkbox type="radio" name="sort" label="Price: low to high" />
                  <Checkbox label="Disabled option" disabled />
                </div>
              </Sub>
              <Sub title="Disabled input">
                <FormField label="Order number">{(f) => <Input disabled value="Available after checkout" readOnly {...f} />}</FormField>
              </Sub>
            </div>
          </div>
        </Section>

        <Section id="product-cards" title="7. Product cards" description="Image-first 4:5 card. Classification badges appear only when verified; unverified claims (see the first card's ODOP) render nothing. Sample data, placeholder imagery.">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-4 md:gap-x-5">
            {sampleProducts.map((p) => (
              <li key={p.slug}>
                <ProductCard
                  product={p}
                  wishlisted={!!wishlisted[p.slug]}
                  onToggleWishlist={() => setWishlisted((w) => ({ ...w, [p.slug]: !w[p.slug] }))}
                  onAddToCart={() => toast.info('Cart is wired up in Phase 1.6.', { title: p.title })}
                />
              </li>
            ))}
          </ul>
          <Sub title="Price block"><div className="flex flex-wrap gap-8"><PriceBlock pricePaise={129900} /><PriceBlock pricePaise={129900} comparePricePaise={159900} /><PriceBlock size="lg" pricePaise={49950} /></div></Sub>
        </Section>

        <Section id="category-cards" title="8. Category cards">
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
            {categories.slice(0, 4).map((c, i) => (
              <li key={c.slug}><CategoryCard category={{ ...c, count: 12 + i * 7, tone: ['gold', 'pink', 'green', 'orange'][i] }} /></li>
            ))}
          </ul>
        </Section>

        <Section id="badges" title="9. Badges &amp; labels">
          <div className="flex flex-wrap items-center gap-2">
            <Badge>Neutral</Badge><Badge tone="pink">Pink</Badge><Badge tone="green">Green</Badge><Badge tone="orange">Orange</Badge><Badge tone="gold">Gold</Badge>
            <Badge tone="solid-pink">Solid pink</Badge><Badge tone="solid-green">New</Badge><Badge tone="solid-gold">20% off</Badge><Badge tone="solid-brown">Made to order</Badge>
          </div>
        </Section>

        <Section id="navigation" title="10. Navigation components" description="Header (announcement strip, search, account / wishlist / cart, mega-menu) and footer are live on this page. Resize the window to see the desktop header, tablet and mobile drawer behaviours.">
          <ul className="grid gap-4 md:grid-cols-3">
            {[
              ['Announcement strip', 'Dismissible; admin-controlled later.'],
              ['Header', 'Square logo + drawer below 1024px; wide logo, search and nav row above.'],
              ['Mega-menu', 'Click, hover and keyboard accessible; Escape closes.'],
              ['Mobile drawer', 'Accordion groups, search and quick links.'],
              ['Skip link', 'Press Tab on page load to reveal.'],
              ['Footer', 'Four link groups, seller CTA, brand statement.'],
            ].map(([t, d]) => (
              <li key={t} className="rounded-lg border border-line bg-white p-4"><p className="font-medium text-brown">{t}</p><p className="mt-1 text-small text-brown-muted">{d}</p></li>
            ))}
          </ul>
        </Section>

        <Section id="breadcrumbs" title="11. Breadcrumbs">
          <Breadcrumbs items={[{ label: 'Home', to: '/' }, { label: 'Home Décor', to: '/category/home-decor' }, { label: 'Hand-painted terracotta planter' }]} />
        </Section>

        <Section id="overlays" title="12. Modals &amp; drawers" description="Built on the native dialog element: focus trapping, Escape to close, backdrop click, focus return.">
          <div className="flex flex-wrap gap-3">
            <Button variant="neutral" onClick={() => setModalOpen(true)}>Open modal</Button>
            <Button variant="neutral" onClick={() => setDrawerSide('right')}>Right drawer (cart)</Button>
            <Button variant="neutral" onClick={() => setDrawerSide('left')}>Left drawer (menu)</Button>
            <Button variant="neutral" onClick={() => setDrawerSide('bottom')}>Bottom sheet (mobile)</Button>
          </div>
          <Modal
            open={modalOpen}
            onClose={() => setModalOpen(false)}
            title="Delivery PIN code"
            footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button><Button onClick={() => setModalOpen(false)}>Check</Button></div>}
          >
            <FormField label="PIN code" hint="6 digits">{(f) => <Input inputMode="numeric" maxLength={6} {...f} />}</FormField>
          </Modal>
          <Drawer
            open={drawerSide !== null}
            side={drawerSide ?? 'right'}
            onClose={() => setDrawerSide(null)}
            title="Drawer panel"
            footer={<Button fullWidth onClick={() => setDrawerSide(null)}>Done</Button>}
          >
            <p className="text-brown-muted">Drawers host the mobile menu, filters and the mini-cart.</p>
          </Drawer>
        </Section>

        <Section id="toasts" title="13. Toast notifications" description="Success and info are polite live regions; errors are announced immediately. Auto-dismiss, max three visible.">
          <div className="flex flex-wrap gap-3">
            <Button variant="green" onClick={() => toast.success('Added to your wishlist.', { title: 'Saved' })}>Success toast</Button>
            <Button variant="secondary" onClick={() => toast.error('We could not complete that. Please try again.', { title: 'Something went wrong' })}>Error toast</Button>
            <Button variant="neutral" onClick={() => toast.info('Delivery estimates are indicative in this demo.')}>Info toast</Button>
          </div>
        </Section>

        <Section id="skeletons" title="14. Loading skeletons">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-4 md:gap-x-5">
            <li><ProductCardSkeleton /></li><li><ProductCardSkeleton /></li>
            <li><CategoryCardSkeleton /></li>
            <li className="space-y-3"><Skeleton className="h-10 w-full" /><TextSkeleton lines={4} /></li>
          </ul>
        </Section>

        <Section id="states" title="15. Empty &amp; error states">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-lg border border-line bg-white">
              <EmptyState icon={PackageSearch} title="No products found" description="Try removing a filter or searching for something different." action={<Button variant="secondary">Clear all filters</Button>} />
            </div>
            <div className="rounded-lg border border-line bg-white">
              <ErrorState onRetry={() => toast.info('Retry clicked.')} />
            </div>
          </div>
          <p className="mt-6 text-small text-brown-muted">
            See also the <Link to="/this-page-does-not-exist" className="text-pink underline underline-offset-4">404 page</Link>.
          </p>
        </Section>
      </div>
    </>
  );
}
