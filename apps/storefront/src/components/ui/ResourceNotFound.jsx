import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { categories } from '../../constants/navigation.js';
import Button from './Button.jsx';
import EmptyState from './EmptyState.jsx';
import PageMeta from '../layout/PageMeta.jsx';
import { useT } from '../../i18n/useT.js';

/** Shown when a slug in the URL does not match anything (e.g. /category/nonsense). */
export default function ResourceNotFound({ what = 'page', backTo = '/shop', backLabel }) {
  const t = useT();
  const kind = ['page', 'product', 'category', 'subcategory', 'collection', 'seller', 'region', 'district', 'craft', 'order', 'article', 'story', 'policy'].includes(what) ? what : 'page';
  return (
    <section className="container-page py-section-sm">
      <PageMeta title={t(`common.notFound.metaTitle.${kind}`)} noindex />
      <EmptyState
        className="py-12"
        icon={Compass}
        title={t('common.notFound.heading', { what: t(`common.notFound.what.${kind}`) })}
        description={t('common.notFound.body')}
        action={
          <>
            <Button as={Link} to={backTo}>{backLabel ?? t('common.browseShop')}</Button>
            <Button as={Link} to="/" variant="secondary">{t('common.goHome')}</Button>
          </>
        }
      />
      <ul className="mx-auto mt-2 flex max-w-2xl flex-wrap justify-center gap-2">
        {categories.map((c) => (
          <li key={c.slug}>
            <Link to={c.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{t.or(c.labelKey, c.name)}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
