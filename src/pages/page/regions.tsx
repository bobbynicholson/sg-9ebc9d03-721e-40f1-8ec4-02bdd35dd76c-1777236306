import Link from "next/link";
import { ArrowRight, Building2, MapPin, Network, Route } from "lucide-react";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { visitorCard, visitorContainer, visitorLink, visitorSection, VisitorCards, VisitorSectionHeading } from "@/components/landing/VisitorGuide";

const areas = [
  { name: "Cape Town", province: "Western Cape" },
  { name: "Cape Winelands", province: "Western Cape" },
  { name: "Johannesburg", province: "Gauteng" },
  { name: "Pretoria", province: "Gauteng" },
  { name: "Durban", province: "KwaZulu-Natal" },
  { name: "Garden Route", province: "Western Cape" },
];

const setups = [
  {
    icon: Building2,
    title: "Multiple kitchens",
    detail: "Organise bookings by region so teams can plan local prep, stock and assignments. Keep booking details together as the job moves from kitchen to delivery.",
  },
  {
    icon: Route,
    title: "Delivery areas",
    detail: "Set up regions around where your teams work. Use each region to record its location and delivery area so staff know which branch handles a booking.",
  },
  {
    icon: Network,
    title: "Branches and franchises",
    detail: "Plan which branch should handle each area and who needs access locally or across regions. Bring your branch list and staffing model to a demo so we can walk through the setup and confirm which plan fits.",
  },
];

export default function RegionsPage() {
  return (
    <MarketingPage title="Plan across kitchens and delivery areas" eyebrow="Regions" description="Whether you run one kitchen, several branches or a franchise network, organise the work around the places and teams that actually handle it." showActions={false}>
      <section aria-labelledby="sa-areas" className={visitorSection + " grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-12"}>
        <div>
          <VisitorSectionHeading id="sa-areas" eyebrow="South Africa" title="Set up around your service area." description="Use these examples to start planning your own regions. They are not fixed delivery boundaries or a list of CateringMS offices." />
          <Link href="/pricing" className={visitorLink}><span className="underline">View South Africa pricing</span><ArrowRight size={16} aria-hidden="true" /></Link>
        </div>
        <ul aria-label="Example South African service areas" className="grid gap-3 min-[440px]:grid-cols-2">
          {areas.map(({ name, province }) => (
            <li key={name} className="flex min-w-0 items-start gap-3 rounded-xl border border-[var(--linen-200)] bg-white p-3.5 sm:p-4">
              <MapPin className="mt-0.5 shrink-0 text-[var(--brand-link)]" size={19} aria-hidden="true" />
              <div>
                <p className="font-bold text-[var(--ink-950)]">{name}</p>
                <p className="mt-0.5 text-sm text-[var(--linen-600)]">{province}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <div className="border-y border-[var(--linen-200)] bg-[var(--linen-100)]">
        <section aria-labelledby="regional-setup" className={visitorSection}>
          <VisitorSectionHeading id="regional-setup" eyebrow="Multi-location operations" title="From one kitchen to a branch network." description="Decide what stays with each branch and what managers need to see across locations." />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {setups.map(({ icon: Icon, title, detail }) => (
              <article key={title} className={visitorCard}>
                <Icon className="mb-4 text-[var(--brand-link)]" size={23} aria-hidden="true" />
                <h3 className="font-display text-xl font-bold">{title}</h3>
                <p className="mt-3 leading-relaxed text-[var(--linen-600)]">{detail}</p>
              </article>
            ))}
          </div>
          <Link href="/contact?subject=sales#contact-form" className={visitorLink + " mt-5"}><span className="underline">Discuss your multi-location setup</span><ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
      </div>
      <section aria-labelledby="region-availability" className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
        <VisitorSectionHeading id="region-availability" eyebrow="Regional sites" title="Choose your market." description="View the product and pricing pages for your market." />
        <VisitorCards label="Regional pricing and information" items={[
          { title: "South Africa", copy: "See base pricing in South African rand.", action: { label: "View South Africa pricing", href: "/pricing" } },
          { title: "United Kingdom", copy: "Read the UK overview and view regional pricing.", action: { label: "Explore the UK site", href: "/uk" } },
          { title: "United States", copy: "Read the US overview and view regional pricing.", action: { label: "Explore the US site", href: "/us" } },
          { title: "Europe", copy: "Read the EU overview and view regional pricing.", action: { label: "Explore the EU site", href: "/eu" } },
        ]} />
      </section>
    </MarketingPage>
  );
}
