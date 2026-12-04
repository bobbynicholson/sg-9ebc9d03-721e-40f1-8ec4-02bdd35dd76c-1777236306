import { MarketingPage } from "@/components/landing/MarketingPage";
import { VisitorCards, visitorSection } from "@/components/landing/VisitorGuide";

export default function CookiesPage() {
  return <MarketingPage title="Cookies and browser settings" eyebrow="Legal" description="Find our information on cookies and learn where to manage site data on your device." showActions={false}>
    <div className={visitorSection}>
      <VisitorCards label="Cookies and site data" items={[
        { title: "Read the cookie information", copy: "The Privacy Policy explains cookies and tracking technologies alongside our other data practices.", action: { label: "Go to cookies in the Privacy Policy", href: "/privacy#cookies-and-tracking" } },
        { title: "Manage site data in your browser", copy: "Open your browser settings and look for cookies, site data, or site permissions. You can review or remove the data stored for this site. Clearing it may sign you out." },
        { title: "Ask about browser storage", copy: "If you have questions about what is stored or how it is used, send our team a message.", action: { label: "Contact the team", href: "/contact#contact-form" } },
      ]} />
    </div>
  </MarketingPage>;
}
