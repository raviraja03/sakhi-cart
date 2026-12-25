import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import Button from '../ui/Button.jsx';
import { useLanguage, useT } from '../../i18n/useT.js';
import { cn } from '../../lib/cn.js';
import { bannerSrcSet, localizeBanner } from '../../lib/bannerText.js';

/** Internal links use the router; anything else (an https:// link set in the admin panel) is an ordinary link. */
const isInternal = (url) => typeof url === 'string' && url.startsWith('/') && !url.startsWith('//');
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// One box per breakpoint, so the page never moves while pictures load (CLS): phones 3:2 with the text below the
// picture; tablets 2:1 and desktops 8:3 with the text over the picture; landscape phones 3:1 so the slide fits the screen.
const FRAME = 'relative aspect-[3/2] md:aspect-[2/1] lg:aspect-[8/3] short:!aspect-[3/1]';
// The container is at most 80rem wide with gutters: the picture is never drawn wider than 1216px.
const SIZES = '(min-width: 1280px) 1216px, 100vw';

/**
 * One banner. The phone picture (if the admin uploaded one) is used below 768px; otherwise the main picture is cropped
 * to the box. Only the first slide's picture loads straight away, with high priority (it is the page's largest image);
 * the others load lazily as they come near.
 */
function Slide({ banner, index, total, active, multiple }) {
  const t = useT();
  const { lang } = useLanguage();
  const text = localizeBanner(banner, lang);
  const desktop = banner.imageUrl ?? banner.mobileImageUrl;
  const desktopSet = banner.imageUrl ? bannerSrcSet(banner.imageSmallUrl, banner.imageUrl) : bannerSrcSet(banner.mobileImageSmallUrl, banner.mobileImageUrl);
  const mobileSet = banner.mobileImageUrl ? (bannerSrcSet(banner.mobileImageSmallUrl, banner.mobileImageUrl) ?? banner.mobileImageUrl) : null;
  const hasImage = Boolean(desktop);
  const first = index === 0;
  const link = banner.linkUrl;
  const ctaText = text.ctaLabel?.text ?? t('home.hero.shopNow');
  const ctaLang = text.ctaLabel?.lang;

  return (
    <div
      role={multiple ? 'group' : undefined}
      aria-roledescription={multiple ? t('home.carousel.slide') : undefined}
      aria-label={multiple ? t('home.carousel.slideLabel', { n: index + 1, total }) : undefined}
      inert={multiple && !active ? true : undefined}
      className="relative w-full shrink-0 snap-start snap-always"
    >
      <div className={cn(FRAME, 'overflow-hidden bg-gradient-to-br from-pink-50 via-ivory to-gold-50')}>
        {hasImage ? (
          <picture>
            {mobileSet && <source media="(max-width: 767px)" srcSet={mobileSet} sizes="100vw" />}
            <img
              src={desktop}
              srcSet={desktopSet ?? undefined}
              sizes={desktopSet ? SIZES : undefined}
              alt={text.alt?.text ?? ''}
              lang={text.alt?.lang}
              width={1600}
              height={600}
              loading={first ? 'eager' : 'lazy'}
              fetchPriority={first ? 'high' : undefined}
              decoding={first ? 'auto' : 'async'}
              className="absolute inset-0 size-full object-cover"
            />
          </picture>
        ) : (
          <div className="motif-dots absolute inset-0 opacity-[0.15]" aria-hidden="true" />
        )}
        {hasImage && <div className="absolute inset-0 hidden bg-gradient-to-r from-brown/85 via-brown/50 to-transparent md:block" aria-hidden="true" />}
      </div>

      <div
        className={cn(
          'px-4 pb-1 pt-4 sm:px-5 md:absolute md:inset-y-0 md:left-0 md:flex md:w-[62%] md:flex-col md:justify-center md:p-8 lg:w-[58%] lg:p-10 xl:p-12 short:md:py-4',
          hasImage ? 'md:text-ivory' : 'md:text-brown',
        )}
      >
        {text.heading && (
          <h2 lang={text.heading.lang} className={cn('text-h3 text-brown sm:text-h2 md:line-clamp-3 md:shrink-0 xl:text-h1 short:md:text-h3', hasImage && 'md:text-white')}>
            {text.heading.text}
          </h2>
        )}
        {text.description && (
          <p lang={text.description.lang} className={cn('mt-1.5 line-clamp-2 text-small text-brown-muted sm:text-body md:mt-3 md:line-clamp-3 md:shrink-0 lg:line-clamp-2 lg:text-body-lg xl:line-clamp-3 short:md:line-clamp-2', hasImage && 'md:text-ivory/90')}>
            {text.description.text}
          </p>
        )}
        {link && (
          <div className="mt-3 md:mt-6 md:shrink-0 short:md:mt-3">
            {isInternal(link)
              ? <Button as={Link} to={link} rightIcon={ArrowRight} className="md:min-h-12 md:px-7" lang={ctaLang}>{ctaText}</Button>
              : <Button as="a" href={link} rightIcon={ArrowRight} className="md:min-h-12 md:px-7" lang={ctaLang}>{ctaText}</Button>}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Homepage banner carousel (client feedback, Phase 3): the live HOME_HERO banners from the admin panel, in their order.
 * Swipe is the browser's own horizontal scrolling with scroll snapping (no library, no touch handlers); previous/next
 * buttons, dots and the arrow, Home and End keys move between slides. Slides that are not shown are `inert`, so Tab
 * only reaches the visible slide. There is no autoplay. With reduced motion, slides change without the sliding animation.
 * A single banner is shown without carousel controls.
 */
export default function HeroCarousel({ banners }) {
  const t = useT();
  const { lang } = useLanguage();
  const trackRef = useRef(null);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState('');
  const total = banners.length;
  const multiple = total > 1;

  // The slide that fills the track after a swipe or a programmatic scroll.
  const onScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    setActive(Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth))));
  };

  const goTo = (i) => {
    const n = (i + total) % total;
    const el = trackRef.current;
    // The slide's own offset: slides can be a fraction of a pixel wide, and n * clientWidth would leave a sliver of the previous one.
    const slide = el?.children[n];
    el?.scrollTo?.({ left: slide ? slide.offsetLeft : n * el.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
    setActive(n);
    setStatus(t('home.carousel.slideLabel', { n: n + 1, total }));
  };

  const onKeyDown = (e) => {
    if (!multiple || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: total - 1 }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    goTo(target);
  };

  const headingOf = (b) => localizeBanner(b, lang).heading?.text ?? '';

  return (
    <section
      aria-roledescription={multiple ? t('home.carousel.roledescription') : undefined}
      aria-label={t('home.carousel.label')}
      onKeyDown={onKeyDown}
      className="bg-ivory"
    >
      {/* The page's main heading; each slide's heading is an h2. */}
      <h1 className="sr-only">{t('home.carousel.pageTitle')}</h1>
      <div className="container-page py-3 sm:py-5 lg:py-6">
        <div className="relative overflow-hidden rounded-xl bg-white shadow-card">
          <div ref={trackRef} onScroll={multiple ? onScroll : undefined} className="scrollbar-none relative flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
            {banners.map((b, i) => <Slide key={b.id} banner={b} index={i} total={total} active={i === active} multiple={multiple} />)}
          </div>

          {multiple && (
            <div className="flex items-center justify-center gap-1 px-2 pb-2 pt-1 md:absolute md:bottom-4 md:right-4 md:rounded-full md:bg-white/90 md:p-1 md:shadow-card md:backdrop-blur-sm">
              <button type="button" onClick={() => goTo(active - 1)} aria-label={t('home.carousel.previous')} className="grid size-10 place-items-center rounded-full text-brown hover:bg-pink-50 hover:text-pink coarse:size-11">
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <div className="flex items-center">
                {banners.map((b, i) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-label={t('home.carousel.goTo', { n: i + 1, total, title: headingOf(b) })}
                    aria-current={i === active ? 'true' : undefined}
                    className="group grid size-6 place-items-center coarse:size-11"
                  >
                    <span className={cn('block h-2 rounded-full transition-all duration-300 motion-reduce:transition-none', i === active ? 'w-6 bg-pink' : 'w-2 bg-brown/30 group-hover:bg-brown/60')} />
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => goTo(active + 1)} aria-label={t('home.carousel.next')} className="grid size-10 place-items-center rounded-full text-brown hover:bg-pink-50 hover:text-pink coarse:size-11">
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
      {/* Announces the slide only after the visitor moves the carousel (nothing moves on its own). */}
      <p aria-live="polite" className="sr-only">{status}</p>
    </section>
  );
}
