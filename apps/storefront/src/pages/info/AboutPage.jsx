import CraftArt from '../../components/art/CraftArt.jsx';
import { ArchFrame } from '../../components/art/Ornaments.jsx';
import InfoPage from '../../components/info/InfoPage.jsx';
import NextSteps from '../../components/info/NextSteps.jsx';
import SectionHeading from '../../components/layout/SectionHeading.jsx';
import Reveal from '../../components/ui/Reveal.jsx';
import { iconMap } from '../../components/ui/iconMap.js';
import { useAboutContent } from '../../hooks/queries.js';

export default function AboutPage() {
  const query = useAboutContent();
  return (
    <InfoPage
      eyebrow="Our story"
      title="About Sakhi Cart"
      description="Empowering Indian women through commerce, visibility and opportunity."
      query={query}
    >
      {(c) => (
        <>
          <section aria-labelledby="story-title" className="container-page pt-section-sm">
            <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
              <Reveal>
                <h2 id="story-title" className="text-h2">Why Sakhi Cart exists</h2>
                <p className="mt-4 text-body-lg text-brown">{c.intro}</p>
                {c.story.map((p) => <p key={p} className="mt-4 max-w-prose text-brown-muted">{p}</p>)}
              </Reveal>
              <Reveal className="mx-auto w-full max-w-sm" aria-hidden="true">
                <ArchFrame className="aspect-[4/5] w-full shadow-lift" ringClassName="ring-pink">
                  <CraftArt pattern="kantha" palette="pink" scale={1.3} decorative />
                </ArchFrame>
              </Reveal>
            </div>
          </section>

          <section aria-labelledby="focus-title" className="container-page pt-section">
            <SectionHeading id="focus-title" eyebrow="Who we work with" title="Artisans, groups and entrepreneurs" description="Sakhi Cart is for women who make things, and for the people who want to buy them." />
            <ul className="grid gap-5 md:grid-cols-3">
              {c.focus.map((f) => {
                const Icon = iconMap[f.icon];
                return (
                  <li key={f.title} className="rounded-lg border border-line bg-white p-6 shadow-card">
                    <span className="grid size-12 place-items-center rounded-full bg-pink-50 text-pink"><Icon className="size-6" aria-hidden="true" /></span>
                    <h3 className="mt-4 text-h4">{f.title}</h3>
                    <p className="mt-2 text-small text-brown-muted">{f.text}</p>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="craft-title" className="pt-section">
            <div className="bg-gold-50 py-section-sm">
              <div className="container-page grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
                <div className="relative h-56 overflow-hidden rounded-lg md:h-72" aria-hidden="true">
                  <CraftArt pattern="ikat" palette="saffron" scale={1.4} decorative framed={false} />
                </div>
                <div>
                  <h2 id="craft-title" className="text-h2">{c.craft.title}</h2>
                  {c.craft.text.map((p) => <p key={p} className="mt-4 max-w-prose text-brown-muted">{p}</p>)}
                </div>
              </div>
            </div>
          </section>

          <section aria-labelledby="why-title" className="container-page pt-section">
            <SectionHeading id="why-title" eyebrow="Why it matters" title="Why support women entrepreneurs" />
            <ul className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              {c.reasons.map((r, i) => (
                <li key={r.title} className="flex gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-leaf text-small font-semibold text-white" aria-hidden="true">{i + 1}</span>
                  <div>
                    <h3 className="text-h4">{r.title}</h3>
                    <p className="mt-1 text-small text-brown-muted">{r.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="demo-title" className="container-page pt-section">
            <div className="rounded-lg border border-gold bg-white p-5 text-small text-brown-muted">
              <h2 id="demo-title" className="text-h4 text-brown">A note on this demo</h2>
              <p className="mt-2">The sellers, stories, reviews and figures you see on this site are samples written for the demonstration. Product photographs are openly licensed images that illustrate each craft. Real makers, real stories and real photographs will replace them with the makers’ consent.</p>
            </div>
          </section>

          <NextSteps
            title="Keep exploring"
            items={[
              { to: '/our-mission', label: 'Our mission', text: 'What we are building Sakhi Cart to do.' },
              { to: '/meet-our-sakhis', label: 'Meet our Sakhis', text: 'Sample profiles of the groups behind the catalogue.' },
              { to: '/shop', label: 'Shop handmade', text: 'Browse the sample catalogue by category, craft or region.' },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
