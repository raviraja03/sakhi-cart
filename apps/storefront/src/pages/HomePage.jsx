import PageMeta from '../components/layout/PageMeta.jsx';
import StructuredData from '../components/layout/StructuredData.jsx';
import { siteStructuredData } from '../lib/structuredData.js';
import CategorySection from '../components/home/CategorySection.jsx';
import CtaSection from '../components/home/CtaSection.jsx';
import HeroCarousel from '../components/home/HeroCarousel.jsx';
import HeroSection from '../components/home/HeroSection.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';
import { liveData } from '../data/api/source.js';
import IdentitySection from '../components/home/IdentitySection.jsx';
import NewsletterSection from '../components/home/NewsletterSection.jsx';
import { BestSellersSection, FestiveSection, NewArrivalsSection } from '../components/home/ProductSections.jsx';
import RegionalSection from '../components/home/RegionalSection.jsx';
import DistrictSection from '../components/home/DistrictSection.jsx';
import SakhisSection from '../components/home/SakhisSection.jsx';
import { HowItWorksSection, ImpactSection, JournalSection, MissionSection, TestimonialsSection } from '../components/home/StorySections.jsx';
import { useHomepageCms } from '../hooks/queries.js';
import { useT } from '../i18n/useT.js';

/** Homepage sections by their key in the admin panel (Content > Homepage sections). The default order is this one. */
const SECTIONS = {
  hero: HeroSection,
  categories: CategorySection,
  identity: IdentitySection,
  best_sellers: BestSellersSection,
  regional: RegionalSection,
  districts: DistrictSection,
  sakhis: SakhisSection,
  new_arrivals: NewArrivalsSection,
  festive: FestiveSection,
  mission: MissionSection,
  how_it_works: HowItWorksSection,
  impact: ImpactSection,
  testimonials: TestimonialsSection,
  journal: JournalSection,
  cta: CtaSection,
  newsletter: NewsletterSection,
};
const DEFAULT_ORDER = Object.keys(SECTIONS);

/**
 * Live HOME_HERO banners show as a carousel (Phase 3); with none (and in the demo, which has no CMS) the standard hero
 * stays. While the live banners load, a placeholder the size of the carousel holds the space, so the page does not jump
 * when they arrive (it only moves if the store turns out to have no live banner).
 */
function Hero({ banners, loading }) {
  const t = useT();
  if (loading) {
    return (
      <section aria-busy="true" aria-label={t('home.carousel.loading')} className="bg-ivory">
        <div className="container-page py-3 sm:py-5 lg:py-6">
          <div className="overflow-hidden rounded-xl bg-white shadow-card">
            <Skeleton className="aspect-[3/2] w-full md:aspect-[2/1] lg:aspect-[8/3] short:!aspect-[3/1]" />
            {/* On phones the slide text (two-line heading, two-line description, button) and the controls sit below the picture. */}
            <div className="px-4 pb-1 pt-4 sm:px-5 md:hidden">
              <Skeleton className="h-7 w-5/6" />
              <Skeleton className="mt-1.5 h-7 w-2/3" />
              <Skeleton className="mt-2.5 h-4 w-full" />
              <Skeleton className="mt-1.5 h-4 w-4/5" />
              <Skeleton className="mt-3 h-11 w-44" />
            </div>
            <div className="h-14 md:hidden" />
          </div>
        </div>
      </section>
    );
  }
  return banners.length ? <HeroCarousel banners={banners} /> : <HeroSection />;
}

/**
 * Homepage (PRD §18). Announcement bar, header and footer come from the shared layout.
 * With the live catalogue, the admin panel decides which sections show and in what order, and the live hero banners
 * become the banner carousel. Until that loads (or if it fails) the default homepage is shown.
 * Each data-driven section loads independently and handles its own loading / error / empty states.
 */
export default function HomePage() {
  const t = useT();
  const cms = useHomepageCms();
  const order = cms.data ? cms.data.sections.filter((key) => SECTIONS[key]) : DEFAULT_ORDER;
  const heroBanners = cms.data?.banners.filter((b) => b.placement === 'HOME_HERO') ?? [];
  return (
    <>
      <PageMeta description={t('home.metaDescription')} />
      <StructuredData data={siteStructuredData()} />
      {order.map((key) => {
        const Section = SECTIONS[key];
        if (key === 'hero') return <Hero key={key} banners={heroBanners} loading={liveData && cms.isPending} />;
        return <Section key={key} config={cms.data?.config?.[key]} />;
      })}
    </>
  );
}
