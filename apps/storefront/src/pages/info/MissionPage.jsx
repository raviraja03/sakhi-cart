import { Check } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import NextSteps from '../../components/info/NextSteps.jsx';
import SectionHeading from '../../components/layout/SectionHeading.jsx';
import Reveal from '../../components/ui/Reveal.jsx';
import { iconMap } from '../../components/ui/iconMap.js';
import { useMissionContent } from '../../hooks/queries.js';

export default function MissionPage() {
  const query = useMissionContent();
  return (
    <InfoPage eyebrow="What we stand for" title="Our Mission" description="Visibility, fair access and a trusted place to sell, for the women who make." query={query}>
      {(c) => (
        <>
          <section aria-labelledby="mission-statement" className="container-page pt-section-sm">
            <Reveal className="rounded-lg bg-leaf p-6 text-white md:p-10">
              <h2 id="mission-statement" className="text-eyebrow uppercase text-gold">Our mission</h2>
              <p className="mt-3 max-w-3xl text-h2 !text-white">{c.statement}</p>
            </Reveal>
          </section>

          <section aria-labelledby="pillars-title" className="container-page pt-section">
            <SectionHeading id="pillars-title" eyebrow="How it shows up" title="What every product and seller stands on" />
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
            <SectionHeading id="principles-title" eyebrow="Our principles" title="How we intend to work" />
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
              <h2 id="commitments-title" className="text-h3">What you can expect from us</h2>
              <ul className="mt-4 grid gap-3 md:grid-cols-2">
                {c.commitments.map((t) => (
                  <li key={t} className="flex items-start gap-2 text-brown"><Check className="mt-1 size-4 shrink-0 text-leaf" aria-hidden="true" />{t}</li>
                ))}
              </ul>
              <p className="mt-5 text-small text-brown-muted">{c.honestNote}</p>
            </div>
          </section>

          <NextSteps
            items={[
              { to: '/about', label: 'About Sakhi Cart', text: 'The story behind the marketplace.' },
              { to: '/become-a-seller', label: 'Become a seller', text: 'Tell us about your group or craft.' },
              { to: '/shop', label: 'Shop handmade', text: 'Browse products by their makers.' },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
