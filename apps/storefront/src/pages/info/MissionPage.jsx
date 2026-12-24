import { Check } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import NextSteps from '../../components/info/NextSteps.jsx';
import SectionHeading from '../../components/layout/SectionHeading.jsx';
import Reveal from '../../components/ui/Reveal.jsx';
import { iconMap } from '../../components/ui/iconMap.js';
import { useMissionContent } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

export default function MissionPage() {
  const t = useT();
  const query = useMissionContent();
  return (
    <InfoPage eyebrow={t('pages.mission.eyebrow')} title={t('pages.mission.title')} description={t('pages.mission.description')} query={query}>
      {(c) => (
        <>
          <section aria-labelledby="mission-statement" className="container-page pt-section-sm">
            <Reveal className="rounded-lg bg-leaf p-6 text-white md:p-10">
              <h2 id="mission-statement" className="text-eyebrow uppercase text-gold">{t('pages.mission.statement')}</h2>
              <p className="mt-3 max-w-3xl text-h2 !text-white">{c.statement}</p>
            </Reveal>
          </section>

          <section aria-labelledby="pillars-title" className="container-page pt-section">
            <SectionHeading id="pillars-title" eyebrow={t('pages.mission.pillarsEyebrow')} title={t('pages.mission.pillarsTitle')} />
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {c.pillars.map((p) => {
                const Icon = iconMap[p.icon];
                return (
                  <li key={p.title} className="rounded-lg border border-line bg-white p-5 shadow-card">
                    <span className="grid size-11 place-items-center rounded-full bg-pink-50 text-pink"><Icon className="size-5" aria-hidden="true" /></span>
                    <h3 className="mt-3 text-h4">{p.title}</h3>
                    <p className="mt-1 text-small text-brown-muted">{p.text}</p>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="principles-title" className="container-page pt-section">
            <SectionHeading id="principles-title" eyebrow={t('pages.mission.principlesEyebrow')} title={t('pages.mission.principlesTitle')} />
            <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
              {c.principles.map((p) => (
                <div key={p.title} className="border-l-4 border-gold pl-4">
                  <dt className="text-h4">{p.title}</dt>
                  <dd className="mt-1 text-small text-brown-muted">{p.text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="commitments-title" className="container-page pt-section">
            <div className="rounded-lg bg-gold-50 p-6 md:p-8">
              <h2 id="commitments-title" className="text-h3">{t('pages.mission.commitments')}</h2>
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {c.commitments.map((line) => (
                  <li key={line} className="flex items-start gap-2 text-brown"><Check className="mt-1 size-4 shrink-0 text-leaf" aria-hidden="true" />{line}</li>
                ))}
              </ul>
              <p className="mt-5 text-small text-brown-muted">{c.honestNote}</p>
            </div>
          </section>

          <NextSteps
            items={[
              { to: '/about', label: t('pages.mission.nextAbout'), text: t('pages.mission.nextAboutText') },
              { to: '/become-a-seller', label: t('pages.mission.nextSeller'), text: t('pages.mission.nextSellerText') },
              { to: '/shop', label: t('pages.shopHandmade'), text: t('pages.mission.nextShopText') },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
