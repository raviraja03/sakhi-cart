import { Link } from 'react-router-dom';
import { ArrowRight, MapPin } from 'lucide-react';
import { useDistricts } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';
import CraftArt from '../art/CraftArt.jsx';
import { OrnamentDivider } from '../art/Ornaments.jsx';
import DistrictBrowser, { DistrictGridSkeleton } from '../districts/DistrictBrowser.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';

// The state comes from the homepage section's config ({ "state": "rajasthan" }); Rajasthan is only the fallback
// (client feedback, Phase 4), so another state can be highlighted later without a code change.
const DEFAULT_STATE = 'rajasthan';

/**
 * "Explore products by district" on the homepage: a block-print panel that introduces the idea, and a searchable list
 * of the state's districts with real product counts (a district without products says so; nothing is made up).
 * The section hides itself when the state has no districts, or when the state is not in the catalogue (404): that is
 * missing data, not something the visitor can act on. Other failures still show the usual error with a retry.
 */
export default function DistrictSection({ config } = {}) {
  const t = useT();
  const state = typeof config?.state === 'string' && config.state ? config.state : DEFAULT_STATE;
  const query = useDistricts({ state });
  const districts = query.data ?? [];
  const stateName = t.taxonomy('region', state, districts[0]?.state.name ?? state);
  const withProducts = districts.filter((d) => d.productCount > 0).length;
  if (query.isSuccess && districts.length === 0) return null;
  if (query.isError && query.error?.status === 404) return null;

  return (
    <section aria-labelledby="districts-title" className="container-page pt-section">
      <div className="overflow-hidden rounded-xl border border-line bg-white shadow-card lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className="relative isolate overflow-hidden bg-brown px-5 py-6 text-ivory sm:px-7 sm:py-8 lg:px-8 lg:py-10">
          <div aria-hidden="true" className="absolute inset-0 -z-10 opacity-[0.12]">
            <CraftArt pattern="blockprint" palette="gold" framed={false} scale={1.6} decorative />
          </div>
          <p className="text-eyebrow uppercase text-gold">{t('districts.section.eyebrow')}</p>
          <h2 id="districts-title" className="mt-2 text-h2 !text-ivory">{t('districts.section.title')}</h2>
          <OrnamentDivider tone="gold" className="mt-3" />
          <p className="mt-3 text-small text-ivory/85 sm:text-body">{t('districts.section.body')}</p>
          {query.isSuccess && (
            <div className="mt-4 space-y-1.5">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-ivory/10 px-3 py-1 text-small font-medium text-gold">
                <MapPin className="size-4" aria-hidden="true" /> {t('districts.section.stateLine', { state: stateName, count: districts.length })}
              </p>
              {withProducts > 0 && <p className="text-caption text-ivory/80">{t('districts.section.withProducts', { count: withProducts })}</p>}
            </div>
          )}
          <Link to="/districts" className="group mt-4 inline-flex min-h-tap items-center gap-1.5 rounded text-small font-medium text-gold underline-offset-4 hover:underline lg:mt-6">
            {t('districts.section.viewAll')}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>

        <div className="min-w-0 p-4 sm:p-6 lg:p-8">
          <QueryBoundary
            query={query}
            errorTitle={t('districts.section.loadError')}
            skeleton={(
              <div>
                <Skeleton className="h-11 w-full rounded-md sm:max-w-sm" />
                <DistrictGridSkeleton count={8} label={t('districts.section.loading')} className="mt-4 lg:hidden" />
                <DistrictGridSkeleton count={12} label={t('districts.section.loading')} className="mt-4 hidden lg:grid" />
              </div>
            )}
          >
            {(list) => <DistrictBrowser districts={list} stateName={stateName} initialCount={8} initialCountLg={12} />}
          </QueryBoundary>
        </div>
      </div>
    </section>
  );
}
