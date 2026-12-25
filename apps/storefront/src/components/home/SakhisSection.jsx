import { Users } from 'lucide-react';
import { useSellers } from '../../hooks/queries.js';
import SectionHeading from '../layout/SectionHeading.jsx';
import SakhiCard from '../sellers/SakhiCard.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useT } from '../../i18n/useT.js';

export default function SakhisSection() {
  const t = useT();
  const query = useSellers({ limit: 4 });
  return (
    <section aria-labelledby="sakhis-title" className="pt-section">
      <div className="bg-white py-section-sm">
        <div className="container-page">
          <SectionHeading
            id="sakhis-title"
            eyebrow={t('home.sakhis.eyebrow')}
            title={t('home.sakhis.title')}
            description={t('home.sakhis.body')}
            action={{ to: '/meet-our-sakhis', label: t('home.sakhis.viewAll') }}
          />
          <QueryBoundary
            query={query}
            errorTitle={t('common.loadError.sellers')}
            skeleton={<div className="rail-mobile grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-96 rounded-lg" />)}</div>}
            isEmpty={(d) => d.length === 0}
            empty={<EmptyState icon={Users} title={t('home.sakhis.empty')} />}
          >
            {(sellers) => (
              <Reveal as="ul" className="rail-mobile grid gap-5 [--rail-item:78%] sm:grid-cols-2 lg:grid-cols-4">
                {sellers.map((s) => <li key={s.id}><SakhiCard seller={s} /></li>)}
              </Reveal>
            )}
          </QueryBoundary>
        </div>
      </div>
    </section>
  );
}
