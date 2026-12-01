import PageMeta from '../components/layout/PageMeta.jsx';
import CategorySection from '../components/home/CategorySection.jsx';
import CtaSection from '../components/home/CtaSection.jsx';
import HeroSection from '../components/home/HeroSection.jsx';
import IdentitySection from '../components/home/IdentitySection.jsx';
import NewsletterSection from '../components/home/NewsletterSection.jsx';
import { BestSellersSection, FestiveSection, NewArrivalsSection } from '../components/home/ProductSections.jsx';
import RegionalSection from '../components/home/RegionalSection.jsx';
import SakhisSection from '../components/home/SakhisSection.jsx';
import { HowItWorksSection, ImpactSection, JournalSection, MissionSection, TestimonialsSection } from '../components/home/StorySections.jsx';

/**
 * Homepage (PRD §18). Announcement bar, header and footer come from the shared layout.
 * Each data-driven section loads independently and handles its own loading / error / empty states.
 */
export default function HomePage() {
  return (
    <>
      <PageMeta description="Handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India. Meet the makers behind every piece." />
      <HeroSection />
      <CategorySection />
      <IdentitySection />
      <BestSellersSection />
      <RegionalSection />
      <SakhisSection />
      <NewArrivalsSection />
      <FestiveSection />
      <MissionSection />
      <HowItWorksSection />
      <ImpactSection />
      <TestimonialsSection />
      <JournalSection />
      <CtaSection />
      <NewsletterSection />
    </>
  );
}
