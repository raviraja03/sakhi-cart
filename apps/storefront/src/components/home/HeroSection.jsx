import { Link } from 'react-router-dom';
import { ArrowRight, Hand, MapPinned, Tag, Users } from 'lucide-react';
import Button from '../ui/Button.jsx';
import { ArchFrame } from '../art/Ornaments.jsx';
import vaseImg from '../../assets/products/bluepottery-vase-sm.webp';
import ikatImg from '../../assets/products/ikat-saree.webp';
import peacockImg from '../../assets/products/madhubani-peacock-sm.webp';

const chips = [
  { to: '/handmade', label: 'Handmade', icon: Hand, tone: 'text-leaf' },
  { to: '/odop', label: 'ODOP', icon: MapPinned, tone: 'text-marigold-text' },
  { to: '/gi-tag', label: 'GI Tag', icon: Tag, tone: 'text-pink' },
  { to: '/shg-products', label: 'SHG Products', icon: Users, tone: 'text-brown' },
];

/**
 * Three arches (jharokha windows) filled with real, openly licensed craft photographs, with floating cards.
 * Credits for these photos are on /image-credits.
 */
function ArchPhoto({ src, srcSet, focus }) {
  return <img src={src} srcSet={srcSet} sizes={srcSet ? "(min-width: 1024px) 280px, 50vw" : undefined} alt="" decoding="async" fetchPriority="high" style={{ objectPosition: focus }} className="size-full object-cover" />;
}

function HeroComposition({ centre }) {
  return (
    <div className="relative mx-auto aspect-[5/6] w-full max-w-[34rem]" aria-hidden="true">
      {/* soft backdrop shapes */}
      <div className="absolute -right-4 top-6 size-[78%] rounded-full bg-pink-50" />
      <div className="absolute left-2 top-0 size-[46%] rounded-full border-2 border-dashed border-gold/70" />

      {/* centre arch */}
      <ArchFrame className="absolute inset-x-[24%] bottom-0 top-[6%] shadow-lift" ringClassName="ring-pink">
        <ArchPhoto src={centre?.src ?? ikatImg} srcSet={centre?.srcSet} focus="50% 40%" />
      </ArchFrame>
      {/* left arch */}
      <ArchFrame className="absolute bottom-[6%] left-[1%] h-[52%] w-[30%] shadow-card" ringClassName="ring-leaf">
        <ArchPhoto src={vaseImg} focus="50% 35%" />
      </ArchFrame>
      {/* right arch */}
      <ArchFrame className="absolute bottom-[12%] right-[1%] h-[60%] w-[30%] shadow-card" ringClassName="ring-gold">
        <ArchPhoto src={peacockImg} focus="50% 40%" />
      </ArchFrame>

      {/* floating cards */}
      <div className="float-slow absolute left-[-2%] top-[10%] max-w-[44%] rounded-lg bg-white p-3 shadow-lift">
        <p lang="hi" className="text-small font-semibold leading-snug text-brown">भारतीय महिला शक्ति की अपनी ऑनलाइन बाजार</p>
      </div>
      <div className="float-slower absolute bottom-[1%] right-[3%] flex items-center gap-3 rounded-lg bg-white px-3.5 py-2.5 shadow-lift">
        {[Hand, MapPinned, Tag, Users].map((Icon, i) => (
          <span key={i} className={['text-leaf', 'text-marigold-text', 'text-pink', 'text-brown'][i]}><Icon className="size-5" /></span>
        ))}
      </div>
    </div>
  );
}

/** Internal links use the router; anything else (an absolute URL set in the admin panel) is an ordinary link. */
const isInternal = (url) => typeof url === 'string' && url.startsWith('/') && !url.startsWith('//');

/**
 * banner: an optional live HOME_HERO banner from the admin panel. Its title becomes the eyebrow, its subtitle the
 * paragraph, its link the main button and its image the centre photograph. The brand headline stays.
 */
export default function HeroSection({ banner = null }) {
  const link = banner?.linkUrl ?? null;
  const centre = banner?.imageUrl ? { src: banner.imageUrl, srcSet: banner.imageSmallUrl ? `${banner.imageSmallUrl} 600w, ${banner.imageUrl} 1600w` : undefined } : null;
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-ivory">
      <div className="motif-dots pointer-events-none absolute inset-y-0 left-0 hidden w-1/3 opacity-[0.12] lg:block" aria-hidden="true" />
      <div className="container-page relative grid items-center gap-10 py-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-8 lg:py-16">
        <div>
          <p className="flex items-center gap-2 text-eyebrow uppercase text-pink">
            <span className="h-px w-8 bg-pink" aria-hidden="true" />
            {banner?.title ?? 'Empowering Indian women'}
          </p>
          <h1 id="hero-title" className="mt-4 text-display">
            Made by <span className="text-pink">women.</span>
            <br />
            Rooted in <span className="text-leaf">tradition.</span>
          </h1>
          <p className="mt-5 max-w-prose text-body-lg text-brown-muted">
            {banner?.subtitle || 'Sakhi Cart brings handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India straight to you, with the story of every maker.'}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {link && !isInternal(link)
              ? <Button as="a" href={link} size="lg" rightIcon={ArrowRight}>Shop Now</Button>
              : <Button as={Link} to={link ?? '/shop'} size="lg" rightIcon={ArrowRight}>Shop Now</Button>}
            <Button as={Link} to="/meet-our-sakhis" size="lg" variant="neutral">Explore Our Sakhis</Button>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2" aria-label="Browse by identity">
            {chips.map(({ to, label, icon: Icon, tone }) => (
              <li key={to}>
                <Link to={to} className="group inline-flex min-h-9 items-center gap-1.5 text-small font-medium text-brown hover:text-pink">
                  <Icon className={`size-4 ${tone}`} aria-hidden="true" />
                  <span className="underline-offset-4 group-hover:underline">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <HeroComposition centre={centre} />
      </div>
    </section>
  );
}
