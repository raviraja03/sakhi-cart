import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Info, Quote } from 'lucide-react';
import { catalogueSource } from '../../data/api/catalog.js';
import { useHomeContent, useImpactSummary } from '../../hooks/queries.js';
import CraftArt from '../art/CraftArt.jsx';
import JournalCard from '../journal/JournalCard.jsx';
import { ArchFrame } from '../art/Ornaments.jsx';
import SectionHeading from '../layout/SectionHeading.jsx';
import Badge from '../ui/Badge.jsx';
import { iconMap } from '../ui/iconMap.js';
import Logo from '../ui/Logo.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { Skeleton, TextSkeleton } from '../ui/Skeleton.jsx';
import { useT } from '../../i18n/useT.js';

// ---- Mission ------------------------------------------------------------------------------

export function MissionSection() {
  const t = useT();
  const query = useHomeContent();
  return (
    <section aria-labelledby="mission-title" className="container-page pt-section">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <Reveal className="relative mx-auto w-full max-w-[15rem] xs:max-w-xs sm:max-w-md" aria-hidden="true">
          <ArchFrame className="aspect-[4/5] w-full shadow-lift" ringClassName="ring-leaf">
            <CraftArt pattern="blockprint" palette="saffron" scale={1.4} decorative />
          </ArchFrame>
          <div className="absolute -bottom-6 -right-2 w-[46%] rounded-lg bg-white p-2 shadow-lift sm:-right-6">
            <Logo variant="square" sizes="(min-width: 640px) 12rem, 7rem" className="h-auto w-full rounded-md" />
          </div>
        </Reveal>

        <Reveal>
          <SectionHeading
            id="mission-title"
            eyebrow={t('home.mission.eyebrow')}
            title={t('home.mission.title')}
            description={t('home.mission.body')}
            className="!mb-6"
          />
          <QueryBoundary
            query={query}
            errorTitle={t('common.error.section')}
            skeleton={<TextSkeleton lines={6} />}
          >
            {(content) => (
              <ul className="grid gap-5 sm:grid-cols-2">
                {content.missionPillars.map((p) => {
                  const Icon = iconMap[p.icon];
                  return (
                    <li key={p.title} className="flex gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-pink-50 text-pink"><Icon className="size-5" aria-hidden="true" /></span>
                      <div>
                        <h3 className="text-h4">{p.title}</h3>
                        <p className="mt-1 text-small text-brown-muted">{p.text}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </QueryBoundary>
          <Link to="/about" className="group mt-7 inline-flex items-center gap-1.5 text-small font-semibold text-pink underline-offset-4 hover:underline coarse:min-h-tap">
            {t('home.mission.readStory')} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}

// ---- How it works -------------------------------------------------------------------------

export function HowItWorksSection() {
  const t = useT();
  const query = useHomeContent();
  return (
    <section aria-labelledby="how-title" className="container-page pt-section">
      <SectionHeading
        id="how-title"
        eyebrow={t('home.how.eyebrow')}
        title={t('home.how.title')}
        description={t('home.how.body')}
        align="center"
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.error.section')}
        skeleton={<div className="grid gap-6 md:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-36 rounded-lg" />)}</div>}
      >
        {(content) => (
          <Reveal as="ol" className="relative grid gap-5 sm:gap-8 md:grid-cols-5 md:gap-4">
            {/* connector line behind the step circles (desktop) */}
            <span className="absolute left-[10%] right-[10%] top-8 hidden border-t-2 border-dashed border-gold md:block" aria-hidden="true" />
            {content.howItWorks.map((step, i) => {
              const Icon = iconMap[step.icon];
              return (
                <li key={step.title} className="relative flex gap-4 md:flex-col md:items-center md:text-center">
                  <span className="relative grid size-16 shrink-0 place-items-center rounded-full bg-white text-pink shadow-card ring-4 ring-ivory">
                    <Icon className="size-7" aria-hidden="true" />
                    <span className="absolute -right-1 -top-1 grid size-6 place-items-center rounded-full bg-pink text-caption font-semibold text-white">{i + 1}</span>
                  </span>
                  <div>
                    <h3 className="text-h4">{step.title}</h3>
                    <p className="mt-1 text-small text-brown-muted">{step.text}</p>
                  </div>
                </li>
              );
            })}
          </Reveal>
        )}
      </QueryBoundary>
    </section>
  );
}

// ---- Impact -------------------------------------------------------------------------------

/** Counts up once when scrolled into view. Shows the final value by default (fail-safe). */
function CountUp({ value }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(value);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (node.getBoundingClientRect().top < window.innerHeight) return undefined;

    let frame;
    setShown(0);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min((now - start) / 1200, 1);
        setShown(Math.round(value * (1 - (1 - t) ** 3)));
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    });
    observer.observe(node);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);

  return <span ref={ref}>{shown}</span>;
}

export function ImpactSection() {
  const t = useT();
  const query = useImpactSummary();
  const live = catalogueSource === 'api';
  return (
    <section aria-labelledby="impact-title" className="pt-section">
      <div className="relative overflow-hidden bg-brown py-section-sm text-ivory">
        <div className="motif-jaali absolute inset-0" aria-hidden="true" />
        <div className="container-page relative">
          <SectionHeading
            id="impact-title"
            eyebrow={t('home.impact.eyebrow')}
            title={live ? t('home.impact.titleLive') : t('home.impact.titleDemo')}
            description={live ? t('home.impact.bodyLive') : t('home.impact.bodyDemo')}
            align="center"
            tone="dark"
          />
          <QueryBoundary
            query={query}
            errorTitle={t('common.loadError.figures')}
            skeleton={<div className="grid grid-cols-2 gap-6 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-lg !bg-white/10" />)}</div>}
          >
            {(impact) => (
              <>
                <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
                  {impact.figures.map((f) => (
                    <li key={f.key} className="rounded-lg border border-white/15 bg-white/5 px-4 py-6 text-center backdrop-blur-[1px]">
                      <p className="text-display !text-gold"><CountUp value={f.value} /></p>
                      <p className="mt-1 text-small text-ivory/85">{t.or(`home.impact.${live ? 'figures' : 'figuresDemo'}.${f.key}`, f.label, { count: f.value })}</p>
                    </li>
                  ))}
                </ul>
                <p className="mx-auto mt-6 flex max-w-xl items-start justify-center gap-2 text-center text-caption text-ivory/80">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {live ? t('home.impact.noteLive') : t('home.impact.noteDemo')}
                </p>
              </>
            )}
          </QueryBoundary>
        </div>
      </div>
    </section>
  );
}

// ---- Testimonials -------------------------------------------------------------------------

export function TestimonialsSection() {
  const t = useT();
  const query = useHomeContent();
  // There are no real customer testimonials yet when the live catalogue is used: the section is left out, not invented.
  if (catalogueSource === 'api' || (query.data && query.data.testimonials.length === 0)) return null;
  return (
    <section aria-labelledby="testimonials-title" className="container-page pt-section">
      <SectionHeading
        id="testimonials-title"
        eyebrow={t('home.testimonials.eyebrow')}
        title={t('home.testimonials.title')}
        description={t('home.testimonials.body')}
        align="center"
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.testimonials')}
        skeleton={<div className="rail-mobile grid gap-5 [--rail-item:85%] md:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-56 rounded-lg" />)}</div>}
      >
        {(content) => (
          <Reveal as="ul" className="rail-mobile grid gap-5 [--rail-item:85%] md:grid-cols-3">
            {content.testimonials.map((item) => (
              <li key={item.id}>
                <figure className="relative flex h-full flex-col rounded-lg border border-line bg-white p-6 shadow-card">
                  <Badge tone="gold" size="sm" className="absolute right-4 top-4">{t('home.testimonials.sample')}</Badge>
                  <Quote className="size-8 text-pink/30" aria-hidden="true" />
                  <blockquote className="mt-3 flex-1 text-body text-ink">{item.text}</blockquote>
                  <figcaption className="mt-5 border-t border-line pt-4">
                    <p className="text-small font-semibold text-brown">{item.name}</p>
                    <p className="text-caption text-brown-muted">{t('home.testimonials.about', { place: item.place, product: item.product })}</p>
                  </figcaption>
                </figure>
              </li>
            ))}
          </Reveal>
        )}
      </QueryBoundary>
    </section>
  );
}

// ---- Journal ------------------------------------------------------------------------------

export function JournalSection() {
  const t = useT();
  const query = useHomeContent();
  return (
    <section aria-labelledby="journal-title" className="container-page pt-section">
      <SectionHeading
        id="journal-title"
        eyebrow={t('home.journal.eyebrow')}
        title={t('home.journal.title')}
        description={t('home.journal.body')}
        action={{ to: '/journal', label: t('home.journal.viewAll') }}
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.stories')}
        skeleton={<div className="rail-mobile grid gap-5 [--rail-item:80%] md:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-80 rounded-lg" />)}</div>}
      >
        {(content) => (
          <Reveal as="ul" className="rail-mobile grid gap-5 [--rail-item:80%] md:grid-cols-3">
            {content.journal.map((post) => (
              <li key={post.slug}><JournalCard post={post} /></li>
            ))}
          </Reveal>
        )}
      </QueryBoundary>
    </section>
  );
}
