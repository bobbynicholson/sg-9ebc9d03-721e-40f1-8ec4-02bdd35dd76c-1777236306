import { MarketingPage } from "@/components/landing/MarketingPage";
import { VisitorCards, visitorSection } from "@/components/landing/VisitorGuide";

export default function SecurityPage() {
  return <MarketingPage title="Security and account access" eyebrow="Trust centre" description="See how workspace access is managed and where to go for privacy questions or account concerns." showActions={false}>
    <div className={visitorSection}>
      <VisitorCards label="Security topics" items={[
        { title: "Give the right people access", copy: "Staff sign in with the email on their invitation. Company administrators manage who can access the workspace. People with multiple assigned roles choose a portal after signing in.", action: { label: "Find role and setup guides", href: "/page/how-to" } },
        { title: "Understand your data", copy: "Read the Privacy Policy for how we handle personal information and how to reach us with data questions.", action: { label: "Read the Privacy Policy", href: "/privacy" } },
        { title: "Raise a concern", copy: "If you believe your account is at risk or need information for a security review, contact our team. Never include a password or sign-in code.", action: { label: "Contact the team", href: "/contact#contact-form" } },
      ]} />
    </div>
  </MarketingPage>;
}
