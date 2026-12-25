import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { useCategories } from '../../hooks/queries.js';
import CategoryCard from '../content/CategoryCard.jsx';
import SectionHeading from '../layout/SectionHeading.jsx';
import Button from '../ui/Button.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import QueryBoundary from '../ui/QueryBoundary.jsx';
import Reveal from '../ui/Reveal.jsx';
import { CategoryCardSkeleton } from '../ui/Skeleton.jsx';
import { useT } from '../../i18n/useT.js';

export default function CategorySection() {
  const t = useT();
  const query = useCategories();
  return (
    <section aria-labelledby="categories-title" className="container-page pt-section">
      <SectionHeading
        id="categories-title"
        eyebrow={t('home.categories.eyebrow')}
        title={t('home.categories.title')}
        description={t('home.categories.body')}
        action={{ to: '/shop', label: t('home.categories.shopAll') }}
      />
      <QueryBoundary
        query={query}
        errorTitle={t('common.loadError.categories')}
        skeleton={<ul className="rail-mobile grid grid-cols-2 gap-3 [--rail-item:40%] md:grid-cols-4 md:gap-5">{Array.from({ length: 8 }, (_, i) => <li key={i}><CategoryCardSkeleton /></li>)}</ul>}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState icon={LayoutGrid} title={t('home.categories.empty')} action={<Button as={Link} to="/shop">{t('home.categories.shopAll')}</Button>} />}
      >
        {(categories) => (
          <Reveal as="ul" className="rail-mobile grid grid-cols-2 gap-3 [--rail-item:40%] md:grid-cols-4 md:gap-5">
            {categories.map((c) => (
              <li key={c.slug}>
                <CategoryCard category={{ name: t.taxonomy('category', c.slug, c.name), to: `/category/${c.slug}`, image: c.image, art: c.art, count: c.productCount }} />
              </li>
            ))}
          </Reveal>
        )}
      </QueryBoundary>
    </section>
  );
}
