import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import { TextSkeleton } from '../../components/ui/Skeleton.jsx';
import { catalogueSource } from '../../data/api/catalog.js';
import { useImageCredits } from '../../hooks/queries.js';

/**
 * Attribution for every photograph. Most images are CC BY-SA or CC BY, which require the creator to be
 * credited, the licence named and a link to the source. This page is linked from the footer and from every
 * product gallery.
 */
export default function ImageCreditsPage() {
  const query = useImageCredits();
  return (
    <>
      <PageMeta title="Image credits" description="Credits and licences for the photographs used on Sakhi Cart." />
      <PageHeader
        eyebrow="Credits"
        title="Image credits"
        description={catalogueSource === 'api'
          ? 'Credits and licences for the openly licensed photographs on Sakhi Cart. Photographs that sellers took themselves are not listed.'
          : 'The photographs on this demo site are openly licensed images from Wikimedia Commons. They illustrate each craft and are not photos of any seller’s actual stock.'}
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Image credits' }]}
      />
      <div className="container-page py-10">
        <p className="max-w-prose text-small text-brown-muted">
          Thank you to the photographers and institutions listed below. Each image is shown under its own licence. Where a licence
          is CC BY-SA, resized copies used here are shared under the same licence. Real maker photography will replace these images.
        </p>
        <div className="mt-6">
          <QueryBoundary query={query} errorTitle="We could not load the credits" skeleton={<TextSkeleton lines={8} />}>
            {(credits) => (
              <>
                <p className="mb-3 text-small text-brown-muted">{credits.length} photographs</p>
                <div className="overflow-x-auto rounded-lg border border-line bg-white">
                  <table className="w-full min-w-[40rem] text-left text-small">
                    <caption className="sr-only">Photograph credits</caption>
                    <thead className="border-b border-line bg-ivory text-caption uppercase text-brown-muted">
                      <tr>
                        <th scope="col" className="px-4 py-3">Photograph</th>
                        <th scope="col" className="px-4 py-3">Creator</th>
                        <th scope="col" className="px-4 py-3">Licence</th>
                        <th scope="col" className="px-4 py-3">Used for</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {credits.map((c) => (
                        <tr key={c.key} className="align-top">
                          <td className="px-4 py-3">
                            {c.source ? (
                              <a href={c.source} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-pink underline underline-offset-4 hover:text-pink-600">
                                {c.title}<ExternalLink className="size-3.5" aria-label="(opens in a new tab)" />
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
                            )) : <span className="text-brown-muted">Home page</span>}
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
