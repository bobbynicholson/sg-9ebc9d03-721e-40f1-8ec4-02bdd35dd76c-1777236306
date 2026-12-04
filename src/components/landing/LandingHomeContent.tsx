import layout from "./home/HomeLayout.module.css";
import { MarketingBrand } from "./MarketingBrand";
import { HomeProblem, HomeSetup } from "./home/BriefSections";
import { ProductTour } from "./home/ProductTour";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { HeroSection } from "@/components/landing/home/HeroSection";
import { SocialProofSection } from "@/components/landing/home/SocialProofSection";
import { ServicesSection } from "@/components/landing/home/ServicesSection";
import { MenuSection } from "@/components/landing/home/MenuSection";
import { WhySection } from "@/components/landing/home/WhySection";
import { TestimonialsSection } from "@/components/landing/home/TestimonialsSection";
import { GallerySection } from "@/components/landing/home/GallerySection";
import { StatementSection } from "@/components/landing/home/StatementSection";
import { ProcessSection } from "@/components/landing/home/ProcessSection";
import { FaqSection } from "@/components/landing/home/FaqSection";
import { FinalCtaSection } from "@/components/landing/home/FinalCtaSection";

/** Shared marketing page composition for the default and regional URLs. */
export function LandingHomeContent({ includeLocalProof = true, regionPrefix = "", branded = false }: {
  branded?: boolean;
  includeLocalProof?: boolean;
  regionPrefix?: "" | "us" | "uk" | "eu";
}) {
  if (branded) return (
    <MarketingBrand>
      <LandingHeader branded />
      <main className={layout.home}>
        <HeroSection branded />
        <HomeProblem />
        <ProcessSection branded />
        <ProductTour />
        <HomeSetup pricingPath={regionPrefix ? "/" + regionPrefix + "/pricing" : "/pricing"} />
        <FaqSection branded />
        <FinalCtaSection branded />
      </main>
      <LandingFooter branded regionPrefix={regionPrefix} />
    </MarketingBrand>
  );
  return (
    <div className="font-body min-h-screen bg-stone-50 text-stone-900">
      <LandingHeader branded={branded} />
      <HeroSection branded={branded} />
      {includeLocalProof && !branded && <SocialProofSection />}
      <ServicesSection />
      {!branded && <MenuSection />}
      <WhySection />
      {includeLocalProof && !branded && <TestimonialsSection />}
      <GallerySection />
      <StatementSection />
      <ProcessSection branded={branded} />
      <FaqSection />
      <FinalCtaSection branded={branded} />
      <LandingFooter regionPrefix={regionPrefix} branded={branded} />
    </div>
  );
}
