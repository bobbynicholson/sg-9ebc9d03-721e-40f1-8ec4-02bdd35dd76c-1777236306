import heroBrand from "@/components/landing/CateringHomeBrand.module.css";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  CheckCircle,
  AlertCircle,
  TrendingDown,
  RefreshCw
} from "lucide-react";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { btnPress } from "@/components/motion/marketing";
import Head from "next/head";

export default function InventoryManagementPage() {
  const features = [
    "Real-time stock level tracking",
    "Automatic expiry date alerts",
    "Equipment availability calendar",
    "Cleaning schedule integration",
    "Purchase history and supplier tracking",
    "Waste reduction analytics"
  ];

  const benefits = [
    {
      icon: AlertCircle,
      title: "Expiry Alerts",
      description: "Get notified 7, 3, and 1 day before items expire so you can use them in time"
    },
    {
      icon: RefreshCw,
      title: "Equipment Tracking",
      description: "See what's available, in use, or being cleaned at any time"
    },
    {
      icon: TrendingDown,
      title: "Waste Reduction",
      description: "Analytics show what's being wasted so you can order smarter"
    }
  ];

  return (
    <MarketingBrand>
      <Head>
        <title>Inventory & Equipment Tracking - CateringMS</title>
        <meta name="description" content="Complete inventory management with automatic expiry alerts, equipment availability tracking, and waste reduction." />
        <meta name="keywords" content="catering inventory management, food tracking, equipment management, expiry alerts, waste reduction, stock control" />
        <link rel="canonical" href="https://cateringms.com/features/inventory-management" />
      </Head>

      <Header branded />

      <div className="font-body min-h-screen bg-stone-50 text-stone-900">
        {/* ===================== HERO ===================== */}
        <section className={heroBrand.marketingHero}>

          <div className={visitorContainer + " relative py-10 sm:py-12 lg:py-16"}>
            <Stagger className="mx-auto max-w-3xl text-center" gap={0.07}>
              <StaggerItem>
                <h1 className="text-balance font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Never run out or throw away{" "}
                  <em className="font-semibold not-italic text-[var(--brand-accent)]">food again</em>
                </h1>
              </StaggerItem>

              <StaggerItem>
                <p className="mx-auto mt-6 max-w-2xl text-balance text-lg leading-relaxed text-[var(--ink-200)] sm:text-xl">
                  Track every ingredient and piece of equipment with automatic expiry alerts and availability monitoring.
                </p>
              </StaggerItem>

              <StaggerItem className="mx-auto mt-8 flex max-w-md flex-col items-stretch justify-center gap-3 sm:max-w-none sm:flex-row sm:items-center">
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className={`group h-12 w-full rounded-full bg-gradient-to-b from-amber-700 to-amber-800 px-8 text-base font-semibold text-white shadow-lg shadow-amber-900/25 hover:from-amber-800 hover:to-amber-900 hover:shadow-xl hover:shadow-amber-900/30 sm:w-auto ${btnPress}`}
                  >
                    Talk to our team
                    <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Button>
                </Link>
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    variant="outline"
                    className={`h-12 w-full rounded-full border-stone-300 bg-white px-8 text-base font-semibold text-stone-700 hover:border-stone-400 hover:bg-stone-50 sm:w-auto ${btnPress}`}
                  >
                    See Demo
                  </Button>
                </Link>
              </StaggerItem>
            </Stagger>
          </div>
        </section>

        {/* ===================== OVERVIEW ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <div className="grid items-center gap-12 md:grid-cols-2">
            <Reveal>
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
                Know exactly what you have, when you have it
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-stone-600">
                Stop guessing what's in stock. Track ingredients, equipment, and supplies in real-time with automatic alerts before anything expires or runs out.
              </p>
              <Stagger className="mt-8 space-y-4" gap={0.06}>
                {features.map((feature, i) => (
                  <StaggerItem key={i} className="flex items-start gap-3">
                    <CheckCircle className="mt-0.5 h-6 w-6 shrink-0 text-brand-primary" />
                    <span className="text-stone-700">{feature}</span>
                  </StaggerItem>
                ))}
              </Stagger>
            </Reveal>

            {/* Editorial stat panel - solid figure, no gradient text. */}
            <Reveal delay={0.05}>
              <aside className="rounded-[20px] border border-[#e6e0d6] bg-white p-5 sm:p-7"><h3 className="font-display text-xl font-bold">In your workspace</h3><p className="mt-3 leading-relaxed text-[#5e5850]">Record stock and equipment, track what goes out, and check what comes back.</p></aside>
            </Reveal>
          </div>
        </section>

        {/* ===================== BENEFITS ===================== */}
        <section className="bg-white py-10 sm:py-12 lg:py-16">
          <div className={visitorContainer}>
            <Reveal className="mb-6 max-w-3xl sm:mb-8">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-5xl">
                Everything you need to stay ahead of stock
              </h2>
            </Reveal>

            {/* Hairline-divided row - the icons lead, no repeated gradient chips. */}
            <Stagger className="grid gap-x-10 gap-y-12 sm:grid-cols-3 sm:divide-x sm:divide-stone-200">
              {benefits.map((benefit, i) => (
                <StaggerItem key={i} className="sm:px-8 sm:first:pl-0 sm:last:pr-0">
                  <benefit.icon className="h-8 w-8 text-brand-primary" />
                  <h3 className="mb-2 mt-5 text-xl font-semibold text-stone-900">{benefit.title}</h3>
                  <p className="leading-relaxed text-stone-600">{benefit.description}</p>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        </section>

        {/* ===================== CTA ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-[var(--linen-200)] bg-[var(--ember-50)] px-5 py-10 text-center sm:px-12 sm:py-14">
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-[var(--ink-950)] sm:text-4xl md:text-5xl">
                Stop throwing money in the bin
              </h2>
              <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-[var(--linen-600)] sm:text-xl">
                Food waste kills your margins. CateringMS tracks expiry dates and helps you use ingredients before they go bad.
              </p>
              <div className="mt-8 flex justify-center">
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className={`group h-12 w-full rounded-full bg-brand-primary px-9 text-base font-semibold text-white hover:bg-[var(--brand-primary-hover)] sm:w-auto ${btnPress}`}
                  >
                    Start Saving Money Today
                    <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </Reveal>

          <Reveal className="mt-12 text-center">
            <p className="text-stone-600">
              Learn more about{" "}
              <Link href="/blog/managing-equipment-like-a-pro" className="font-medium text-[var(--brand-link)] underline underline-offset-2">
                inventory management best practices
              </Link>
            </p>
          </Reveal>
        </section>

        <LandingFooter branded />
      </div>
    </MarketingBrand>
  );
}
