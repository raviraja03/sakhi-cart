import PageMeta from '../components/layout/PageMeta.jsx';
import StructuredData from '../components/layout/StructuredData.jsx';
import { siteStructuredData } from '../lib/structuredData.js';
import CategorySection from '../components/home/CategorySection.jsx';
import CtaSection from '../components/home/CtaSection.jsx';
import HeroSection from '../components/home/HeroSection.jsx';
import IdentitySection from '../components/home/IdentitySection.jsx';
import NewsletterSection from '../components/home/NewsletterSection.jsx';
import { BestSellersSection, FestiveSection, NewArrivalsSection } from '../components/home/ProductSections.jsx';
import RegionalSection from '../components/home/RegionalSection.jsx';
import SakhisSection from '../components/home/SakhisSection.jsx';
import { HowItWorksSection, ImpactSection, JournalSection, MissionSection, TestimonialsSection } from '../components/home/StorySections.jsx';
import { useHomepageCms } from '../hooks/queries.js';

/** Homepage sections by their key in the admin panel (Content > Homepage sections). The default order is this one. */
const SECTIONS = {
  hero: HeroSection,
  categories: CategorySection,
  identity: IdentitySection,
  best_sellers: BestSellersSection,
  regional: RegionalSection,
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
 * Homepage (PRD §18). Announcement bar, header and footer come from the shared layout.
 * With the live catalogue, the admin panel decides which sections show and in what order, and a live hero banner
 * supplies the hero's message, link and photograph. Until that loads (or if it fails) the default homepage is shown.
 * Each data-driven section loads independently and handles its own loading / error / empty states.
 */
export default function HomePage() {
  const cms = useHomepageCms();
  const order = cms.data ? cms.data.sections.filter((key) => SECTIONS[key]) : DEFAULT_ORDER;
  const heroBanner = cms.data?.banners.find((b) => b.placement === 'HOME_HERO') ?? null;
  return (
    <>
      <PageMeta description="Handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India. Meet the makers behind every piece." />
      <StructuredData data={siteStructuredData()} />
      {order.map((key) => {
        const Section = SECTIONS[key];
        return key === 'hero' ? <Section key={key} banner={heroBanner} /> : <Section key={key} config={cms.data?.config?.[key]} />;
      })}
    </>
  );
}
