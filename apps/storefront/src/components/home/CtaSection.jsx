import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import CraftArt from '../art/CraftArt.jsx';
import { ArchFrame } from '../art/Ornaments.jsx';
import Button from '../ui/Button.jsx';
import Reveal from '../ui/Reveal.jsx';

function CtaCard({ tone, eyebrow, title, text, bullets, cta, secondary, art }) {
  const dark = tone === 'green';
  return (
    <div className={`relative flex h-full flex-col overflow-hidden rounded-lg p-6 md:p-8 ${dark ? 'bg-leaf text-white' : 'bg-marigold-50 text-ink'}`}>
      <span className="motif-dots absolute inset-0 opacity-10" aria-hidden="true" />
      <div className="relative grid flex-1 items-center gap-6 sm:grid-cols-[minmax(0,1fr)_7.5rem]">
        <div>
          <p className={`text-eyebrow uppercase ${dark ? 'text-gold' : 'text-marigold-text'}`}>{eyebrow}</p>
          <h2 className={`mt-2 text-h2 ${dark ? '!text-white' : ''}`}>{title}</h2>
          <p className={`mt-3 ${dark ? 'text-white/90' : 'text-brown-muted'}`}>{text}</p>
          <ul className="mt-4 space-y-2">
            {bullets.map((b) => (
              <li key={b} className="flex items-start gap-2 text-small">
                <Check className={`mt-0.5 size-4 shrink-0 ${dark ? 'text-gold' : 'text-leaf'}`} aria-hidden="true" />
                {b}
              </li>
            ))}
          </ul>
        </div>
        <ArchFrame className="hidden aspect-[3/4] w-full sm:block" ringClassName={dark ? 'ring-gold' : 'ring-marigold'}>
          <CraftArt pattern={art.pattern} palette={art.palette} decorative />
        </ArchFrame>
      </div>
      <div className="relative mt-6 flex flex-wrap gap-3">
        <Button as={Link} to={cta.to} variant={dark ? 'accent' : 'primary'} rightIcon={ArrowRight}>{cta.label}</Button>
        {secondary && (
          <Button as={Link} to={secondary.to} variant="ghost" className={dark ? '!text-white hover:!bg-white/10' : ''}>{secondary.label}</Button>
        )}
      </div>
    </div>
  );
}

/** Become a Seller + Corporate / Bulk Orders calls to action. */
export default function CtaSection() {
  return (
    <section aria-label="Sell with us and corporate orders" className="container-page pt-section">
      <Reveal as="div" className="grid gap-5 lg:grid-cols-2">
        <CtaCard
          tone="green"
          eyebrow="Sell with us"
          title="Become a Seller"
          text="Are you a woman entrepreneur, a Self Help Group or an artisan collective? Reach customers across India with your own storefront and story."
          bullets={['A storefront with your story, location and craft', 'Support through application and onboarding', 'Products reviewed before they go live']}
          cta={{ to: '/become-a-seller', label: 'Become a Seller' }}
          secondary={{ to: '/seller-agreement', label: 'Seller terms' }}
          art={{ pattern: 'bandhani', palette: 'gold' }}
        />
        <CtaCard
          tone="gold"
          eyebrow="Corporate & bulk orders"
          title="Gifting for teams and events"
          text="Festive hampers, wedding favours and corporate gifts, made by hand. Tell us what you need and we will come back with a quote."
          bullets={['Quantities from small teams to large events', 'Customisation and branding notes welcome', 'A dedicated enquiry and quotation process']}
          cta={{ to: '/corporate-enquiry', label: 'Send an enquiry' }}
          secondary={{ to: '/collections/festive-gifting', label: 'Browse gifting ideas' }}
          art={{ pattern: 'blockprint', palette: 'saffron' }}
        />
      </Reveal>
    </section>
  );
}
