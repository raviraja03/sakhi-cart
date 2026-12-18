import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import Badge from '../../components/ui/Badge.jsx';
import { usePolicy } from '../../hooks/queries.js';

/**
 * One layout for every policy: a table of contents and readable sections. The built-in drafts (data/demo/policies.js)
 * also carry a visible DRAFT notice and the decisions still open; a version published in the admin panel (legally
 * approved) replaces the draft and shows its version and effective date instead.
 */
function PolicyPage({ slug, title }) {
  const query = usePolicy(slug);
  return (
    <InfoPage
      eyebrow="Policies"
      title={title}
      description={query.data?.summary}
      crumbs={[]}
      query={query}
      notFoundWhat="policy"
    >
      {(policy) => (
        <div className="container-page py-10">
          {policy.published ? (
            <p className="mb-8 text-small text-brown-muted">{policy.meta.status}{policy.meta.updated && <> · In effect from {policy.meta.updated}</>}</p>
          ) : (
          <div role="note" className="mb-8 flex gap-3 rounded-lg border border-gold bg-gold-50 p-4 text-small text-brown">
            <FileText className="mt-0.5 size-5 shrink-0 text-marigold-text" aria-hidden="true" />
            <div>
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                <Badge tone="solid-brown" size="sm">Draft</Badge> {policy.meta.status}
                <span className="font-normal text-brown-muted">· Last updated {policy.meta.updated}</span>
              </p>
              <p className="mt-1 text-brown-muted">{policy.meta.notice}</p>
            </div>
          </div>
          )}

          <div className="grid gap-10 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-14">
            <nav aria-label="On this page" className="lg:sticky lg:top-28 lg:self-start">
              <p className="text-eyebrow uppercase text-pink">On this page</p>
              <ul className="mt-3 space-y-1 border-l border-line">
                {policy.sections.map((s) => (
                  <li key={s.id}><a href={`#${s.id}`} className="-ml-px block min-h-8 border-l-2 border-transparent py-1 pl-3 text-small text-brown-muted hover:border-pink hover:text-pink">{s.heading}</a></li>
                ))}
                {!policy.published && <li><a href="#decisions" className="-ml-px block min-h-8 border-l-2 border-transparent py-1 pl-3 text-small text-brown-muted hover:border-pink hover:text-pink">Still to be decided</a></li>}
              </ul>
            </nav>

            <article className="max-w-3xl">
              {policy.sections.map((s) => (
                <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-28 border-b border-line py-6 first:pt-0">
                  <h2 id={`${s.id}-h`} className="text-h3">{s.heading}</h2>
                  {s.paragraphs.map((p) => <p key={p} className="mt-3 text-brown-muted">{p}</p>)}
                  {s.items && (
                    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-brown-muted marker:text-pink">
                      {s.items.map((i) => <li key={i}>{i}</li>)}
                    </ul>
                  )}
                </section>
              ))}

              {!policy.published && (
              <section id="decisions" aria-labelledby="decisions-h" className="scroll-mt-28 py-6">
                <h2 id="decisions-h" className="text-h3">Still to be decided</h2>
                <p className="mt-3 text-brown-muted">These points are not settled. This draft deliberately makes no promise about them. They need approval from Sakhi Cart before the live marketplace launches.</p>
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-brown marker:text-pink">
                  {policy.decisions.map((d) => <li key={d}>{d}</li>)}
                </ul>
              </section>
              )}

              <aside aria-labelledby="related-h" className="mt-4 rounded-lg bg-white p-5 shadow-card">
                <h2 id="related-h" className="text-h4">Other policies</h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {policy.related.map((r) => (
                    <li key={r.to}><Link to={r.to} className="inline-flex min-h-9 items-center rounded-full border border-brown/25 px-3.5 text-small text-brown hover:border-pink hover:text-pink">{r.title}</Link></li>
                  ))}
                </ul>
                <p className="mt-4 text-small text-brown-muted">Questions? Visit the <Link to="/faq" className="text-pink underline underline-offset-4">FAQ</Link> or <Link to="/contact" className="text-pink underline underline-offset-4">contact us</Link>.</p>
              </aside>
            </article>
          </div>
        </div>
      )}
    </InfoPage>
  );
}

export const ShippingPolicyPage = () => <PolicyPage slug="shipping-policy" title="Shipping &amp; Delivery Policy" />;
export const CancellationPolicyPage = () => <PolicyPage slug="cancellation-policy" title="Cancellation Policy" />;
export const ReturnsPolicyPage = () => <PolicyPage slug="returns-and-exchange" title="Returns &amp; Exchange Policy" />;
export const RefundPolicyPage = () => <PolicyPage slug="refund-policy" title="Refund Policy" />;
export const PrivacyPolicyPage = () => <PolicyPage slug="privacy-policy" title="Privacy Policy" />;
export const TermsPage = () => <PolicyPage slug="terms" title="Terms &amp; Conditions" />;
export const GrievancePage = () => <PolicyPage slug="grievance-redressal" title="Grievance Redressal" />;
export const SellerAgreementPage = () => <PolicyPage slug="seller-agreement" title="Seller Agreement" />;
