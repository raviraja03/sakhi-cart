import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { categories } from '../../constants/navigation.js';
import Button from './Button.jsx';
import EmptyState from './EmptyState.jsx';
import PageMeta from '../layout/PageMeta.jsx';

/** Shown when a slug in the URL does not match anything (e.g. /category/nonsense). */
export default function ResourceNotFound({ what = 'page', backTo = '/shop', backLabel = 'Browse the shop' }) {
  return (
    <section className="container-page py-section-sm">
      <PageMeta title={`${what[0].toUpperCase()}${what.slice(1)} not found`} noindex />
      <EmptyState
        className="py-12"
        icon={Compass}
        title={`We couldn't find that ${what}`}
        description="The link may be old or mistyped. Try one of these instead."
        action={
          <>
            <Button as={Link} to={backTo}>{backLabel}</Button>
            <Button as={Link} to="/" variant="secondary">Go to home</Button>
          </>
        }
      />
      <ul className="mx-auto mt-2 flex max-w-2xl flex-wrap justify-center gap-2">
        {categories.map((c) => (
          <li key={c.slug}>
            <Link to={c.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{c.name}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
