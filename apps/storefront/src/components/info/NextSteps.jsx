import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useT } from '../../i18n/useT.js';

/** A short row of "where next" cards, so no informational page is a dead end. */
export default function NextSteps({ title, items }) {
  const t = useT();
  return (
    <section aria-labelledby="next-steps-title" className="container-page pt-section">
      <h2 id="next-steps-title" className="text-h3">{title ?? t('account.info.nextTitle')}</h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <li key={item.to}>
            <Link to={item.to} className="group flex h-full flex-col rounded-lg border border-line bg-white p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift">
              <span className="font-semibold text-brown">{item.label}</span>
              <span className="mt-1 flex-1 text-small text-brown-muted">{item.text}</span>
              <span className="mt-3 inline-flex items-center gap-1.5 text-small font-medium text-pink">
                {t('account.info.open')} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
