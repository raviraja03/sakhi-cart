import { Users } from 'lucide-react';
import { useSellers } from '../../hooks/queries.js';
import SectionHeading from '../layout/SectionHeading.jsx';
import SakhiCard from '../sellers/SakhiCard.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';

export default function SakhisSection() {
  const query = useSellers({ limit: 4 });
  return (
    <section aria-labelledby="sakhis-title" className="pt-section">
      <div className="bg-white py-section-sm">
        <div className="container-page">
          <SectionHeading
            id="sakhis-title"
            eyebrow="The people behind it"
            title="Meet our Sakhis"
            description="Women-led groups, cooperatives and individual artisans. These are sample profiles for the demo: real stories and photographs will replace them."
            action={{ to: '/meet-our-sakhis', label: 'Meet all Sakhis' }}
          />
          <QueryBoundary
            query={query}
            errorTitle="We could not load sellers"
            skeleton={<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-96 rounded-lg" />)}</div>}
            isEmpty={(d) => d.length === 0}
            empty={<EmptyState icon={Users} title="No Sakhi profiles to show yet" />}
          >
            {(sellers) => (
              <Reveal as="ul" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {sellers.map((s) => <li key={s.id}><SakhiCard seller={s} /></li>)}
              </Reveal>
            )}
          </QueryBoundary>
        </div>
      </div>
    </section>
  );
}
