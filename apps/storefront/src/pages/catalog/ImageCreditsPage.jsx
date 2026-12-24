import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import { catalogueSource } from '../../data/api/catalog.js';
import { useImageCredits } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

/**
 * Attribution for every photograph. Most images are CC BY-SA or CC BY, which require the creator to be
 * credited, the licence named and a link to the source. This page is linked from the footer and from every
 * product gallery.
 */
export default function ImageCreditsPage() {
  const t = useT();
  const query = useImageCredits();
  return (
    <>
      <PageMeta title={t('catalog.credits.title')} description={t('catalog.credits.metaDescription')} />
      <PageHeader
        eyebrow={t('catalog.credits.eyebrow')}
        title={t('catalog.credits.title')}
        description={catalogueSource === 'api'
          ? t('catalog.credits.bodyLive')
          : t('catalog.credits.bodyDemo')}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('catalog.credits.title') }]}
      />
      <div className="container-page py-10">
        <p className="max-w-prose text-small text-brown-muted">
          {t('catalog.credits.thanks')}
        </p>
        <div className="mt-6">
          <QueryBoundary query={query} errorTitle={t('common.loadError.credits')} skeleton={<TextSkeleton lines={8} />}>
            {(credits) => (
              <>
                <p className="mb-3 text-small text-brown-muted">{t('catalog.credits.count', { count: credits.length })}</p>
                <div className="overflow-x-auto rounded-lg border border-line bg-white">
                  <table className="w-full min-w-[40rem] text-left text-small">
                    <caption className="sr-only">{t('catalog.credits.caption')}</caption>
                    <thead className="border-b border-line bg-ivory text-caption uppercase text-brown-muted">
                      <tr>
                        <th scope="col" className="px-4 py-3">{t('catalog.credits.photograph')}</th>
                        <th scope="col" className="px-4 py-3">{t('catalog.credits.creator')}</th>
                        <th scope="col" className="px-4 py-3">{t('catalog.credits.licence')}</th>
                        <th scope="col" className="px-4 py-3">{t('catalog.credits.usedFor')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {credits.map((c) => (
                        <tr key={c.key} className="align-top">
                          <td className="px-4 py-3">
                            {c.source ? (
                              <a href={c.source} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-pink underline underline-offset-4 hover:text-pink-600">
                                {c.title}<ExternalLink className="size-3.5" aria-label={t('catalog.credits.newTab')} />
                              </a>
                            ) : <span className="font-medium text-ink">{c.title}</span>}
                          </td>
                          <td className="px-4 py-3 text-ink">{c.author}</td>
                          <td className="px-4 py-3">
                            {c.licenseUrl ? <a href={c.licenseUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4 hover:text-pink">{c.license}</a> : c.license}
                          </td>
                          <td className="px-4 py-3">
                            {c.products.length ? c.products.map((p, i) => (
                              <span key={p.id}>{i > 0 && ', '}<Link to={`/products/${p.slug}`} className="underline underline-offset-4 hover:text-pink">{p.title}</Link></span>
                            )) : <span className="text-brown-muted">{t('catalog.credits.homePage')}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </QueryBoundary>
        </div>
      </div>
    </>
  );
}
