import { VisitorMasthead } from "@/components/landing/VisitorMasthead";
import { PolicyLayout } from "@/components/landing/PolicyContents";
import Link from "next/link";
import Head from "next/head";
import { Shield } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import { Reveal } from "@/components/motion/Reveal";
import { EASE, Eyebrow } from "@/components/motion/marketing";

const POLICY_SECTIONS = [
  {
    "id": "introduction",
    "label": "1. Introduction"
  },
  {
    "id": "information-we-collect",
    "label": "2. Information We Collect"
  },
  {
    "id": "how-we-use-your-information",
    "label": "3. How We Use Your Information"
  },
  {
    "id": "how-we-share-your-information",
    "label": "4. How We Share Your Information"
  },
  {
    "id": "data-security",
    "label": "5. Data Security"
  },
  {
    "id": "data-retention",
    "label": "6. Data Retention"
  },
  {
    "id": "your-privacy-rights",
    "label": "7. Your Privacy Rights"
  },
  {
    "id": "children-s-privacy",
    "label": "8. Children's Privacy"
  },
  {
    "id": "international-data-transfers",
    "label": "9. International Data Transfers"
  },
  {
    "id": "third-party-links",
    "label": "10. Third-Party Links"
  },
  {
    "id": "marketing-communications",
    "label": "11. Marketing Communications"
  },
  {
    "id": "popia-compliance-south-africa",
    "label": "12. POPIA Compliance (South Africa)"
  },
  {
    "id": "changes-to-this-privacy-policy",
    "label": "13. Changes to This Privacy Policy"
  },
  {
    "id": "contact-us",
    "label": "14. Contact Us"
  }
];

export default function PrivacyPage() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": "Privacy Policy - CateringMS",
    "description": "Privacy Policy for CateringMS Catering Management Platform. Learn how we collect, use, protect, and manage your personal information in compliance with POPIA.",
    "url": "https://cateringms.com/privacy",
    "inLanguage": "en-ZA",
    "isPartOf": {
      "@type": "WebSite",
      "name": "CateringMS",
      "url": "https://cateringms.com"
    },
    "publisher": {
      "@type": "Organization",
      "name": "CateringMS",
      "description": "A product of Skylight Digital",
      "url": "https://cateringms.com",
      "logo": {
        "@type": "ImageObject",
        "url": "https://cateringms.com/logo.png"
      },
      "address": {
        "@type": "PostalAddress",
        "streetAddress": "17 Swalle Street",
        "addressLocality": "Golden Acre",
        "addressCountry": "ZA"
      },
      "telephone": "+27836525755",
      "contactPoint": {
        "@type": "ContactPoint",
        "telephone": "+27836525755",
        "contactType": "customer service",
        "areaServed": "ZA",
        "availableLanguage": ["en"]
      }
    },
    "datePublished": "2025-10-12",
    "dateModified": new Date().toISOString().split('T')[0],
    "breadcrumb": {
      "@type": "BreadcrumbList",
      "itemListElement": [
        {
          "@type": "ListItem",
          "position": 1,
          "name": "Home",
          "item": "https://cateringms.com"
        },
        {
          "@type": "ListItem",
          "position": 2,
          "name": "Privacy Policy",
          "item": "https://cateringms.com/privacy"
        }
      ]
    }
  };

  return (
    <MarketingBrand>
      <Head>
        <title>Privacy policy - CateringMS</title>
        <meta name="description" content="Privacy Policy for CateringMS. Learn how we collect, use, protect, and manage your personal information in compliance with POPIA and international data protection laws." />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href="https://cateringms.com/privacy" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
        />
      </Head>

      <Header branded />

      <main className="min-h-screen bg-[#faf8f4]">
        <VisitorMasthead eyebrow="Legal" title="Privacy Policy" description="How CateringMS handles personal information and where to find your rights and contact options." />
        <PolicyLayout sections={POLICY_SECTIONS} related={{ href: "/page/cookies", label: "Cookies and browser settings" }}>
          <Card className={`border border-slate-200/70 shadow-xl shadow-slate-900/[0.04] transition-shadow duration-300 ${EASE} hover:shadow-2xl hover:shadow-slate-900/[0.06]`}>
            <Reveal>
              <CardHeader className="space-y-3 pb-8">
                <Eyebrow icon={Shield} className="w-fit border-slate-200 bg-slate-50 text-slate-700">
                  Privacy &amp; data protection
                </Eyebrow>
                <p className="text-sm text-slate-500">Last updated: {new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" })}</p>
                <p className="text-sm text-slate-600">
                  Learn about our <Link href="/features" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">secure platform features</Link> or read about <Link href="/blog/common-catering-problems-and-solutions" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">software benefits</Link> on our blog.
                </p>
              </CardHeader>
            </Reveal>
            <CardContent className="prose prose-slate max-w-none space-y-6 break-words px-4 prose-headings:tracking-tight prose-h2:scroll-mt-24 sm:px-7">
              <Reveal>
                <section>
                <h2 id="introduction" className="text-2xl font-semibold mb-4 scroll-mt-28">1. Introduction</h2>
                <p className="text-slate-700 leading-relaxed">
                  Welcome to the Catering Management Platform. We are committed to protecting your privacy and ensuring the security of your personal information. This Privacy Policy explains how we collect, use, disclose, and safeguard your data when you use our Service.
                </p>
                <p className="text-slate-700 leading-relaxed mt-3">
                  By using our Service, you consent to the data practices described in this policy. If you do not agree with our policies and practices, please do not use the Service. Learn more about <Link href="/features" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">our features</Link> and how we protect your data.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="information-we-collect" className="text-2xl font-semibold mb-4 scroll-mt-28">2. Information We Collect</h2>
                <h3 className="text-xl font-semibold mt-4 mb-2">2.1 Information You Provide</h3>
                <p className="text-slate-700 leading-relaxed mb-3">We collect information that you voluntarily provide when you:</p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700">
                  <li>Create an account (name, email, company name, phone number)</li>
                  <li>Subscribe to a plan (billing information processed by PayFast)</li>
                  <li>Use the Service (business data, customer information, orders, inventory)</li>
                  <li>Contact our support team (correspondence, feedback)</li>
                  <li>Participate in surveys or promotions</li>
                </ul>

                <h3 className="text-xl font-semibold mt-4 mb-2">2.2 Automatically Collected Information</h3>
                <p className="text-slate-700 leading-relaxed mb-3">When you use the Service, we automatically collect:</p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700">
                  <li>Device information (browser type, operating system, IP address)</li>
                  <li>Usage data (pages visited, features used, time spent)</li>
                  <li>Log data (access times, error logs, performance metrics)</li>
                  <li>Location data (if you enable GPS tracking features for drivers)</li>
                </ul>

                <h3 id="cookies-and-tracking" className="scroll-mt-28 text-xl font-semibold mt-4 mb-2">2.3 Cookies and Tracking Technologies</h3>
                <p className="text-slate-700 leading-relaxed">
                  We use cookies and similar tracking technologies to enhance your experience, analyze usage patterns, and improve the Service. You can control cookie settings through your browser preferences.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="how-we-use-your-information" className="text-2xl font-semibold mb-4 scroll-mt-28">3. How We Use Your Information</h2>
                <p className="text-slate-700 leading-relaxed mb-3">We use the collected information for the following purposes:</p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700">
                  <li><strong>Service Delivery:</strong> To provide, operate, and maintain the Service</li>
                  <li><strong>Account Management:</strong> To manage your account and subscription</li>
                  <li><strong>Communication:</strong> To send you notifications, updates, and support messages</li>
                  <li><strong>Payment Processing:</strong> To process subscription payments through PayFast</li>
                  <li><strong>Improvement:</strong> To analyze usage and improve features and functionality</li>
                  <li><strong>Security:</strong> To detect, prevent, and address technical issues and fraud</li>
                  <li><strong>Legal Compliance:</strong> To comply with legal obligations and enforce our Terms</li>
                  <li><strong>Marketing:</strong> To send promotional content (you can opt-out anytime)</li>
                </ul>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="how-we-share-your-information" className="text-2xl font-semibold mb-4 scroll-mt-28">4. How We Share Your Information</h2>
                <p className="text-slate-700 leading-relaxed mb-3">We do not sell your personal information. We may share your information in the following circumstances:</p>

                <h3 className="text-xl font-semibold mt-4 mb-2">4.1 Service Providers</h3>
                <p className="text-slate-700 leading-relaxed">
                  We work with third-party service providers who perform services on our behalf, including:
                </p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700 mt-2">
                  <li><strong>PayFast:</strong> Payment processing and subscription management</li>
                  <li><strong>Email Services:</strong> Transactional and marketing email delivery</li>
                  <li><strong>Hosting Providers:</strong> Cloud infrastructure and data storage</li>
                  <li><strong>Analytics:</strong> Usage analytics and performance monitoring</li>
                </ul>

                <h3 className="text-xl font-semibold mt-4 mb-2">4.2 Legal Requirements</h3>
                <p className="text-slate-700 leading-relaxed">
                  We may disclose your information if required by law, court order, or to protect our rights, property, or safety, or that of our users or the public.
                </p>

                <h3 className="text-xl font-semibold mt-4 mb-2">4.3 Business Transfers</h3>
                <p className="text-slate-700 leading-relaxed">
                  If we are involved in a merger, acquisition, or sale of assets, your information may be transferred as part of that transaction. We will notify you of any such change.
                </p>

                <h3 className="text-xl font-semibold mt-4 mb-2">4.4 With Your Consent</h3>
                <p className="text-slate-700 leading-relaxed">
                  We may share your information with third parties when you give us explicit consent to do so.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="data-security" className="text-2xl font-semibold mb-4 scroll-mt-28">5. Data Security</h2>
                <p className="text-slate-700 leading-relaxed mb-3">We implement industry-standard security measures to protect your information. Read more about <Link href="/blog/common-catering-problems-and-solutions" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">security benefits</Link> of our platform, including:</p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700">
                  <li>Encryption of data in transit (HTTPS/TLS)</li>
                  <li>Encryption of sensitive data at rest</li>
                  <li>Regular security audits and vulnerability assessments</li>
                  <li>Access controls and authentication requirements</li>
                  <li>Regular backups and disaster recovery procedures</li>
                </ul>
                <p className="text-slate-700 leading-relaxed mt-3">
                  However, no internet transmission or electronic storage is 100% secure. While we strive to protect your information, we cannot guarantee absolute security.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="data-retention" className="text-2xl font-semibold mb-4 scroll-mt-28">6. Data Retention</h2>
                <p className="text-slate-700 leading-relaxed">
                  We retain your personal information for as long as necessary to provide the Service and fulfill the purposes outlined in this Privacy Policy. When you cancel your account, we retain your data for 30 days to allow for account recovery. After this period, we permanently delete your data, except where required by law to retain it longer.
                </p>
                <p className="text-slate-700 leading-relaxed mt-3">
                  You can request deletion of your data at any time by contacting our support team. We will process your request within 30 days, subject to legal obligations.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="your-privacy-rights" className="text-2xl font-semibold mb-4 scroll-mt-28">7. Your Privacy Rights</h2>
                <p className="text-slate-700 leading-relaxed mb-3">Depending on your location, you may have the following rights:</p>
                <ul className="list-disc pl-6 space-y-2 text-slate-700">
                  <li><strong>Access:</strong> Request a copy of your personal information</li>
                  <li><strong>Correction:</strong> Request correction of inaccurate or incomplete data</li>
                  <li><strong>Deletion:</strong> Request deletion of your personal information</li>
                  <li><strong>Restriction:</strong> Request restriction of processing of your data</li>
                  <li><strong>Portability:</strong> Request transfer of your data to another service</li>
                  <li><strong>Objection:</strong> Object to processing of your data for marketing purposes</li>
                  <li><strong>Withdrawal:</strong> Withdraw consent where processing is based on consent</li>
                </ul>
                <p className="text-slate-700 leading-relaxed mt-3">
                  To exercise any of these rights, please contact us at privacy@cateringplatform.co.za. We will respond to your request within 30 days.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="children-s-privacy" className="text-2xl font-semibold mb-4 scroll-mt-28">8. Children's Privacy</h2>
                <p className="text-slate-700 leading-relaxed">
                  The Service is not intended for children under 18 years of age. We do not knowingly collect personal information from children. If you believe we have collected information from a child, please contact us immediately, and we will delete such information.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="international-data-transfers" className="text-2xl font-semibold mb-4 scroll-mt-28">9. International Data Transfers</h2>
                <p className="text-slate-700 leading-relaxed">
                  Your information may be transferred to and processed in countries other than South Africa. These countries may have different data protection laws. By using the Service, you consent to such transfers. We ensure appropriate safeguards are in place to protect your information in accordance with this Privacy Policy.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="third-party-links" className="text-2xl font-semibold mb-4 scroll-mt-28">10. Third-Party Links</h2>
                <p className="text-slate-700 leading-relaxed">
                  The Service may contain links to third-party websites or services. We are not responsible for the privacy practices of these third parties. We encourage you to review their privacy policies before providing any information.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="marketing-communications" className="text-2xl font-semibold mb-4 scroll-mt-28">11. Marketing Communications</h2>
                <p className="text-slate-700 leading-relaxed">
                  We may send you marketing emails about new features, promotions, and updates. You can opt out of marketing communications at any time by clicking the unsubscribe link in our emails or by adjusting your account settings. Note that you cannot opt out of transactional emails related to your account or subscription.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="popia-compliance-south-africa" className="text-2xl font-semibold mb-4 scroll-mt-28">12. POPIA Compliance (South Africa)</h2>
                <p className="text-slate-700 leading-relaxed">
                  We comply with the Protection of Personal Information Act (POPIA) of South Africa. We process your information lawfully, transparently, and for specific purposes. You have the right to file a complaint with the Information Regulator if you believe we have violated your privacy rights.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="changes-to-this-privacy-policy" className="text-2xl font-semibold mb-4 scroll-mt-28">13. Changes to This Privacy Policy</h2>
                <p className="text-slate-700 leading-relaxed">
                  We may update this Privacy Policy from time to time. We will notify you of material changes by email or through a prominent notice on the Service. The "Last updated" date at the top of this policy indicates when it was last revised. Your continued use of the Service after such notification constitutes acceptance of the updated Privacy Policy.
                </p>
                </section>
              </Reveal>

              <Reveal>
                <section>
                <h2 id="contact-us" className="text-2xl font-semibold mb-4 scroll-mt-28">14. Contact Us</h2>
                <p className="text-slate-700 leading-relaxed mb-4">
                  If you have questions, concerns, or requests regarding this Privacy Policy or our data practices, please contact us. You can also explore our <Link href="/pricing" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">pricing plans</Link> or read <Link href="/blog" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">helpful guides</Link> on our blog:
                </p>
                <div className={`p-4 bg-slate-50 rounded-xl border border-slate-200/70 transition-colors duration-300 ${EASE} hover:border-slate-200`}>
                  <p className="text-slate-700"><strong>Company:</strong> CateringMS (A product of Skylight Digital)</p>
                  <p className="text-slate-700"><strong>Address:</strong> 17 Swalle Street, Golden Acre, South Africa</p>
                  <p className="text-slate-700"><strong>Phone:</strong> 083 652 5755</p>
                  <p className="text-slate-700"><strong>Email:</strong> privacy@cateringms.com</p>
                  <p className="text-slate-700"><strong>Support:</strong> support@cateringms.com</p>
                </div>
                </section>
              </Reveal>

              <Reveal>
                <section className="mt-8 pt-6 border-t">
                <p className="text-sm text-slate-600">
                  By using the Catering Management Platform, you acknowledge that you have read, understood, and agree to this Privacy Policy. For more information, visit our <Link href="/" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">homepage</Link> or review our <Link href="/terms" className="text-slate-600 underline decoration-slate-200 underline-offset-2 transition-colors duration-150 hover:text-slate-700 hover:decoration-slate-400">Terms of Service</Link>.
                </p>
                </section>
              </Reveal>
            </CardContent>
          </Card>
        </PolicyLayout>
      </main>

      <LandingFooter branded />
    </MarketingBrand>
  );
}
