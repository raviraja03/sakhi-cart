import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useRegions } from '../../hooks/queries.js';
import CraftArt from '../art/CraftArt.jsx';
import SectionHeading from '../layout/SectionHeading.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useT } from '../../i18n/useT.js';

function RegionCard({ region, large }) {
  const t = useT();
  const names = region.crafts.map((c) => t.taxonomy('craft', c.slug, c.name));
  const name = t.taxonomy('region', region.slug, region.name);
  return (
    <Link
      to={`/regions/${region.slug}`}
      className={cn('group relative block overflow-hidden rounded-lg shadow-card transition-shadow hover:shadow-lift', large ? 'min-h-72 lg:col-span-2 lg:row-span-2' : 'min-h-44')}
    >
      <div className="absolute inset-0 transition-transform duration-700 group-hover:scale-105">
        {region.image?.src ? (
          <img src={region.image.src} srcSet={region.image.srcSet} sizes={large ? '(min-width: 1024px) 50vw, (min-width: 640px) 50vw, 80vw' : '(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 80vw'} alt="" loading="lazy" decoding="async" style={region.image.focus ? { objectPosition: region.image.focus } : undefined} className="size-full object-cover" />
        ) : (
          <CraftArt pattern={region.art.pattern} palette={region.art.palette} scale={large ? 1.5 : 1.1} decorative />
        )}
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-brown/95 via-brown/80 to-transparent p-4 pt-16 text-ivory md:p-5">
        {/* Solid chip: gold text must not sit directly on a busy pattern. */}
        <p className="inline-flex items-center gap-1 rounded-sm bg-brown px-2 py-1 text-eyebrow uppercase text-gold"><MapPin className="size-3.5" aria-hidden="true" /> {t('home.regional.products', { count: region.productCount })}</p>
        <h3 className={cn('mt-1 font-semibold !text-ivory', large ? 'text-h2' : 'text-h4')}>{name}</h3>
        <p className="mt-1 line-clamp-2 text-small text-ivory/85">{names.join(' · ')}</p>
        <span className="mt-2 inline-flex items-center gap-1 text-small font-medium text-gold">
          {t('home.regional.explore', { name })} <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

export default function RegionalSection() {
  const t = useT();
  const query = useRegions();
  return (
    <section aria-labelledby="regional-title" className="container-page pt-section">
      <SectionHeading
        id="regional-title"
        eyebrow={t('home.regional.eyebrow')}
        title={t('home.regional.title')}
        description={t('home.regional.body')}
        action={{ to: '/collections/regional-treasures', label: t('home.regional.viewAll') }}
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.regions')}
        skeleton={<div className="rail-mobile grid gap-4 [--rail-item:80%] lg:grid-cols-4"><Skeleton className="min-h-72 rounded-lg lg:col-span-2 lg:row-span-2" />{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="min-h-44 rounded-lg" />)}</div>}
        isEmpty={(d) => d.length === 0}
      >
        {(regions) => (
          <Reveal className="rail-mobile grid gap-3 [--rail-item:80%] sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
            {regions.slice(0, 5).map((r, i) => <RegionCard key={r.slug} region={r} large={i === 0} />)}
          </Reveal>
        )}
      </QueryBoundary>
    </section>
  );
}
