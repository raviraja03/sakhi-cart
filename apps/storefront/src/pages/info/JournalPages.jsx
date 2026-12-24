import { Link, useParams } from 'react-router-dom';
import { Clock } from 'lucide-react';
import CraftArt from '../../components/art/CraftArt.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import NextSteps from '../../components/info/NextSteps.jsx';
import JournalCard from '../../components/journal/JournalCard.jsx';
import Badge from '../../components/ui/Badge.jsx';
import { useJournal, useJournalPost } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

export function JournalPage() {
  const t = useT();
  const query = useJournal();
  return (
    <InfoPage eyebrow={t('pages.journal.eyebrow')} title={t('pages.journal.title')} description={t('pages.journal.description')} query={query}>
      {(posts) => (
        <div className="container-page py-10">
          <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {posts.map((post) => <li key={post.slug}><JournalCard post={post} /></li>)}
          </ul>
          <p className="mt-8 text-small text-brown-muted">{t('pages.journal.demoNote')}</p>
        </div>
      )}
    </InfoPage>
  );
}

export function JournalPostPage() {
  const t = useT();
  const { slug } = useParams();
  const query = useJournalPost(slug);
  const post = query.data;
  return (
    <InfoPage
      eyebrow={post?.category ?? t('pages.journal.eyebrow')}
      title={post?.title ?? t('pages.journal.story')}
      description={post?.excerpt}
      crumbs={[{ label: t('pages.journal.eyebrow'), to: '/journal' }]}
      query={query}
      notFoundWhat="story"
      notFoundTo="/journal"
    >
      {(p) => (
        <>
          <div className="container-page py-8">
            <div className="relative h-40 overflow-hidden rounded-lg md:h-60" aria-hidden="true">
              {p.image?.src
                ? <img src={p.image.src} srcSet={p.image.srcSet} sizes="(min-width: 1024px) 960px, 100vw" alt="" className="size-full object-cover" />
                : <CraftArt pattern={p.art.pattern} palette={p.art.palette} scale={1.3} decorative framed={false} />}
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-small text-brown-muted">
              <Badge tone="pink" size="sm">{p.category}</Badge>
              <span className="inline-flex items-center gap-1"><Clock className="size-4" aria-hidden="true" /> {t('cart.cards.minRead', { count: p.readMinutes })}</span>
            </div>
            <article className="mt-4 max-w-prose">
              {p.body.map((s, i) => (
                <section key={`${i}-${s.h}`} className="mb-6">
                  {s.h && <h2 className="text-h3">{s.h}</h2>}
                  {s.p && <p className={s.h ? 'mt-2 text-body-lg text-brown-muted' : 'text-body-lg text-brown-muted'}>{s.p}</p>}
                </section>
              ))}
              {p.seller && (
                <p className="mt-8 rounded-lg border border-line bg-white p-5 text-body">
                  {t.rich('pages.journal.aboutSeller', { link: (s) => <Link to={`/sellers/${p.seller.slug}`} className="font-medium text-pink underline underline-offset-4">{s}</Link> }, { name: p.seller.displayName })}
                </p>
              )}
            </article>
          </div>
          <NextSteps
            title={t('pages.journal.more')}
            items={[
              ...p.more.map((m) => ({ to: `/journal/${m.slug}`, label: m.title, text: m.excerpt })),
              { to: '/journal', label: t('pages.journal.all'), text: t('pages.journal.allText') },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
