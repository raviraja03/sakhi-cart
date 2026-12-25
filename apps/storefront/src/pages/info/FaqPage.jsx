import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import Button from '../../components/ui/Button.jsx';
import { useFaq } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

/** A native <details> accordion: keyboard and screen reader support come for free, and it works without JS. */
function FaqList({ groups }) {
  const t = useT();
  const { hash } = useLocation();
  const target = decodeURIComponent(hash.replace(/^#/, ''));
  // Following /faq#some-question (for example from the Contact page) opens that question and scrolls to it.
  // The details elements are otherwise uncontrolled, so visitors can open and close the rest freely.
  useEffect(() => {
    if (target) document.getElementById(target)?.scrollIntoView({ block: 'center' });
  }, [target]);

  return (
    <div className="container-page py-10">
      <nav aria-label={t('pages.faq.topics')} className="mb-8">
        <ul className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <li key={g.id}><a href={`#group-${g.id}`} className="inline-flex min-h-9 coarse:min-h-tap items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{g.title}</a></li>
          ))}
        </ul>
      </nav>

      <div className="max-w-3xl space-y-10">
        {groups.map((g) => (
          <section key={g.id} id={`group-${g.id}`} aria-labelledby={`h-${g.id}`} className="scroll-mt-28">
            <h2 id={`h-${g.id}`} className="text-h3">{g.title}</h2>
            <div className="mt-4 divide-y divide-line rounded-lg border border-line bg-white shadow-card">
              {g.items.map((item) => (
                <details
                  key={item.id}
                  id={item.id}
                  open={item.id === target || undefined}
                  className="group scroll-mt-28"
                >
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3.5 font-medium text-brown marker:content-none hover:text-pink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink/40 [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <ChevronDown className="size-5 shrink-0 text-brown-muted transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <div className="px-5 pb-5 text-brown-muted">
                    {item.a.map((p) => <p key={p} className="max-w-prose">{p}</p>)}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>

      <section aria-labelledby="faq-help" className="mt-12 max-w-3xl rounded-lg bg-gold-50 p-6">
        <h2 id="faq-help" className="text-h4">{t('pages.faq.still')}</h2>
        <p className="mt-1 text-small text-brown-muted">{t('pages.faq.stillBody')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button as={Link} to="/contact">{t('pages.faq.contact')}</Button>
          <Button as={Link} to="/shipping-policy" variant="neutral">{t('pages.faq.shipping')}</Button>
          <Button as={Link} to="/refund-policy" variant="neutral">{t('pages.faq.refund')}</Button>
        </div>
      </section>
    </div>
  );
}

export default function FaqPage() {
  const t = useT();
  const query = useFaq();
  return (
    <InfoPage
      eyebrow={t('pages.faq.eyebrow')}
      title={t('pages.faq.title')}
      description={t('pages.faq.description')}
      query={query}
    >
      {(data) => <FaqList groups={data.groups} />}
    </InfoPage>
  );
}
