import Head from "next/head";
import { LandingHomeContent } from "@/components/landing/LandingHomeContent";
import { FAQS } from "@/components/landing/home/FaqSection";

const SITE_URL = "https://cateringms.com";
const BRAND_IMAGE = `${SITE_URL}/cateringms-full-logo.png`;

// ---- Structured data ----
const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "CateringMS",
  legalName: "CateringMS (A product of Skylight Digital)",
  url: SITE_URL,
  logo: BRAND_IMAGE,
  description: "Catering logistics software for teams in South Africa",
  address: { "@type": "PostalAddress", streetAddress: "17 Swalle Street", addressLocality: "Golden Acre", addressCountry: "ZA" },
  contactPoint: { "@type": "ContactPoint", telephone: "+27-83-652-5755", contactType: "customer support", areaServed: "ZA", availableLanguage: ["English", "Afrikaans"] },
};

const localBusinessSchema = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": SITE_URL,
  name: "CateringMS",
  image: BRAND_IMAGE,
  telephone: "+27-83-652-5755",
  address: { "@type": "PostalAddress", streetAddress: "17 Swalle Street", addressLocality: "Golden Acre", addressCountry: "ZA" },
  geo: { "@type": "GeoCoordinates", latitude: "-33.9249", longitude: "18.4241" },
  url: SITE_URL,
  openingHoursSpecification: { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "08:00", closes: "17:00" },
};

const softwareSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "CateringMS",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, iOS, Android",
  description: "Complete catering management platform with lead management, GPS tracking, inventory control, and automated email follow-ups",
};

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
};

export default function HomePage() {
  return (
    <>
      <Head>
        <title>CateringMS: catering logistics software</title>
        <meta name="description" content="Manage quotes, kitchen prep, stock, equipment, drivers and invoices from one plan." />
        <meta name="keywords" content="catering software South Africa, catering management system, SA catering business, event catering management" />
        <link rel="canonical" href={SITE_URL} />

        {/* Open Graph */}
        <meta property="og:title" content="CateringMS - South African Catering Management Software" />
        <meta property="og:description" content="One plan for catering quotes, prep, equipment and delivery." />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={SITE_URL} />
        <meta property="og:site_name" content="CateringMS" />
        <meta property="og:locale" content="en_ZA" />
        <meta property="og:image" content={BRAND_IMAGE} />
        <meta property="og:image:alt" content="CateringMS logo" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:image" content={BRAND_IMAGE} />

        {/* JSON-LD Schema */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      </Head>

      <LandingHomeContent branded />
    </>
  );
}
