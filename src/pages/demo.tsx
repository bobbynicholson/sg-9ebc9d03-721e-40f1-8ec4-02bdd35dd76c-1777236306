import { VisitorMasthead } from "@/components/landing/VisitorMasthead";
import { visitorContainer, VisitorActions } from "@/components/landing/VisitorGuide";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  LayoutDashboard,
  Truck,
  ChefHat,
  ShoppingCart,
  Sparkles,
  Users,
  Check,
  ArrowRight,
} from "lucide-react";
import Link from "next/link";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { EASE, cardBase, btnPress } from "@/components/motion/marketing";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand, DEMO_REQUEST_PATH } from "@/components/landing/MarketingBrand";
import { LandingHeader } from "@/components/landing/LandingHeader";

interface DemoPortal {
  id: string;
  name: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  features: string[];
}

const DEMO_PORTALS: DemoPortal[] = [
  {
    id: "admin",
    name: "Admin Portal",
    description: "Complete business management dashboard for catering company owners and managers",
    icon: LayoutDashboard,
    features: [
      "Manage leads and quotes",
      "View all orders and calendar",
      "Team management and assignments",
      "Financial dashboard and reports",
      "Equipment and inventory tracking",
      "Email automation and templates"
    ],
  },
  {
    id: "driver",
    name: "Driver Portal",
    description: "Delivery and logistics management for drivers and waitstaff",
    icon: Truck,
    features: [
      "View assigned deliveries",
      "GPS route tracking",
      "Delivery confirmation",
      "Equipment collection tracking",
      "Real-time notifications",
      "Earnings and hours tracking"
    ],
  },
  {
    id: "kitchen",
    name: "Kitchen Portal",
    description: "Food preparation and kitchen operations management",
    icon: ChefHat,
    features: [
      "Daily prep lists",
      "Recipe management",
      "Stock and ingredients tracking",
      "Duty shift management",
      "Equipment readiness tracking",
      "Order timeline coordination"
    ],
  },
  {
    id: "shopping",
    name: "Shopping Portal",
    description: "Procurement and inventory management for shopping team",
    icon: ShoppingCart,
    features: [
      "Supplier management",
      "Purchase orders",
      "Inventory tracking",
      "Stock level alerts",
      "Cost management",
      "Delivery scheduling"
    ],
  },
  {
    id: "cleaning",
    name: "Cleaning Portal",
    description: "Equipment cleaning and maintenance tracking",
    icon: Sparkles,
    features: [
      "Equipment cleaning schedules",
      "Duty assignment tracking",
      "Equipment verification",
      "Broken equipment dashboard",
      "Cleaning workflow tracker",
      "Maintenance logs"
    ],
  },
  {
    id: "client",
    name: "Client Portal",
    description: "Customer-facing portal for clients to manage their orders",
    icon: Users,
    features: [
      "View order history",
      "Track deliveries",
      "Payment schedules",
      "Invoice downloads",
      "Event details",
      "Support tickets"
    ],
  }
];

export default function DemoPage() {
  return (
    <MarketingBrand>
      <LandingHeader branded />

      <main>
      <VisitorMasthead eyebrow="Live demo" title="Book a live CateringMS demo" description="Walk through a catering job with our team, from quoting and kitchen prep to delivery and client follow-up. Let us know which roles you want to see." />
      <section className="border-b border-stone-200 bg-white">
        <div className={visitorContainer + " grid items-center gap-2 py-4 sm:py-6 lg:grid-cols-[1fr_1fr] lg:gap-6"}>
          <div className="min-w-0"><VisitorActions label="Start here" actions={[{ label: "Request a live demo", href: DEMO_REQUEST_PATH }, { label: "Watch the team walkthrough", href: "/#product-tour" }, { label: "See team portals", href: "#demo-roles" }]} /></div>
          <Reveal className="min-w-0" delay={0.05}>
            <Alert className="border-amber-200 bg-amber-50 text-left">
              <AlertDescription className="text-stone-800">
                <strong className="font-semibold text-stone-900">Demo access:</strong> Public demo logins are temporarily disabled while we verify the demo workspace is isolated from live integrations and company data. <Link href={DEMO_REQUEST_PATH} className="font-semibold underline">Request a guided walkthrough</Link>.
              </AlertDescription>
            </Alert>
          </Reveal>
        </div>
      </section>

      {/* ===================== PORTAL CARDS ===================== */}
      <section id="demo-roles" className={visitorContainer + " scroll-mt-28 py-10 sm:py-12 lg:py-16"}>
        <Reveal className="mb-6 max-w-3xl sm:mb-8">
          <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
            One platform, every role connected
          </h2>
          <p className="mt-4 text-pretty text-lg text-stone-700">
            Explore the tools available to each role. Contact us to arrange a secure walkthrough.
          </p>
        </Reveal>

        <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {DEMO_PORTALS.map((portal) => {
            const Icon = portal.icon;

            return (
              <StaggerItem key={portal.id}>
                <Card className={`${cardBase} flex h-full flex-col border-stone-200 hover:border-amber-200`}>
                  <CardHeader>
                    <div className="mb-4 flex items-center gap-3">
                      <Icon className="h-7 w-7 flex-shrink-0 text-brand-primary" />
                      <CardTitle className="font-display text-xl text-stone-900">{portal.name}</CardTitle>
                    </div>
                    <CardDescription className="text-sm leading-relaxed text-stone-600">
                      {portal.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col">
                    {/* Features */}
                    <div className="mb-6">
                      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-500">
                        Key Features
                      </h3>
                      <ul className="space-y-2">
                        {portal.features.slice(0, 4).map((feature, idx) => (
                          <li key={idx} className="flex items-start gap-2 text-sm text-stone-700">
                            <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand-primary" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Public credentials stay out of the client bundle. */}
                    <div className="mb-4 mt-auto rounded-xl border border-stone-200 bg-stone-50 p-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">Guided demo</h3>
                      <p className="mt-2 text-sm leading-relaxed text-stone-700">
                        We&apos;ll walk you through this workspace without sharing reusable public login credentials.
                      </p>
                    </div>

                    <Link href={DEMO_REQUEST_PATH}>
                      <Button className={`w-full bg-brand-primary text-primary-foreground hover:bg-[var(--brand-primary-hover)] ${btnPress}`}>
                        Request a guided demo
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              </StaggerItem>
            );
          })}
        </Stagger>
      </section>

      {/* ===================== FINAL CTA ===================== */}
      <section className="px-4 pb-12 sm:px-6 sm:pb-16 lg:px-8">
        <Reveal className="mx-auto max-w-6xl rounded-3xl border border-[var(--linen-200)] bg-[var(--ember-50)] px-5 py-10 text-center sm:px-12 sm:py-14">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-[var(--ink-950)] sm:text-4xl">
              Ready to Transform Your Catering Business?
            </h2>
            <p className="mx-auto mt-5 max-w-2xl text-pretty text-lg text-[var(--linen-600)]">
              Our team will help set up your company workspace and show you the right plan for your operation.
            </p>
            <div className="mt-8 flex justify-center">
              <Link href={DEMO_REQUEST_PATH}>
                <Button size="lg" className={`group h-12 rounded-full bg-brand-primary px-9 text-base font-semibold text-primary-foreground shadow-lg hover:bg-[var(--brand-primary-hover)] ${btnPress}`}>
                  Talk to our team
                  <ArrowRight className={`ml-2 h-5 w-5 transition-transform duration-200 ${EASE} group-hover:translate-x-0.5`} />
                </Button>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>
      </main>
      <LandingFooter branded />
    </MarketingBrand>
  );
}
