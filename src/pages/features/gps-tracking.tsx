import heroBrand from "@/components/landing/CateringHomeBrand.module.css";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  CheckCircle,
  Bell,
  Navigation,
  Clock
} from "lucide-react";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import Head from "next/head";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { EASE, btnPress } from "@/components/motion/marketing";

export default function GPSTrackingPage() {
  const features = [
    "Live GPS tracking for all active deliveries",
    "Client-facing tracking portal with ETA",
    "Automatic notifications at each stage",
    "Driver route optimization",
    "Delivery proof of arrival with photos",
    "Complete delivery history and analytics"
  ];

  const benefits = [
    {
      icon: Navigation,
      title: "Live Location Sharing",
      description: "Drivers share GPS location automatically. No manual updates needed."
    },
    {
      icon: Bell,
      title: "Smart Notifications",
      description: "Automatic alerts when driver departs, arrives, and completes delivery"
    },
    {
      icon: Clock,
      title: "Accurate ETAs",
      description: "Real-time arrival estimates based on traffic and route conditions"
    }
  ];

  return (
    <MarketingBrand>
      <Head>
        <title>GPS tracking for real-time delivery - CateringMS</title>
        <meta name="description" content="Live GPS tracking for catering deliveries. Clients track their order in real-time, drivers share location automatically, and admin monitors all deliveries from one dashboard." />
        <meta name="keywords" content="GPS tracking catering, delivery tracking, real-time location, driver tracking, catering delivery management" />
        <link rel="canonical" href="https://cateringms.com/features/gps-tracking" />
      </Head>

      <Header branded />

      <div className="font-body min-h-screen bg-stone-50 text-stone-900">
        {/* ===================== HERO ===================== */}
        <section className={heroBrand.marketingHero}>

          <div className={visitorContainer + " relative py-10 sm:py-12 lg:py-16"}>
            <Stagger className="mx-auto max-w-3xl text-center" gap={0.07}>
              <StaggerItem>
                <h1 className="text-balance font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Track every delivery in{" "}
                  <em className="font-semibold not-italic text-[var(--brand-accent)]">real time</em>
                </h1>
              </StaggerItem>

              <StaggerItem>
                <p className="mx-auto mt-6 max-w-2xl text-balance text-lg leading-relaxed text-[var(--ink-200)] sm:text-xl">
                  Share delivery progress with your clients and keep your team up to date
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
                    See It In Action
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
                Complete Delivery Visibility
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-stone-600">
                From kitchen to venue, track every step of the delivery journey. Clients see live updates, drivers get optimized routes, and admin monitors everything from one dashboard.
              </p>
              <Stagger className="mt-8 space-y-4" gap={0.06}>
                {features.map((feature, i) => (
                  <StaggerItem key={i}>
                    <div className="flex items-start gap-3">
                      <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" />
                      <span className="text-stone-700">{feature}</span>
                    </div>
                  </StaggerItem>
                ))}
              </Stagger>
            </Reveal>

            {/* Editorial stat panel - solid figure, no gradient text. */}
            <Reveal delay={0.05}>
              <aside className="rounded-[20px] border border-[#e6e0d6] bg-white p-5 sm:p-7"><h3 className="font-display text-xl font-bold">In your workspace</h3><p className="mt-3 leading-relaxed text-[#5e5850]">See assigned deliveries, check the handoff and review progress for each job.</p></aside>
            </Reveal>
          </div>
        </section>

        {/* ===================== BENEFITS ===================== */}
        <section className="bg-white py-10 sm:py-12 lg:py-16">
          <div className={visitorContainer}>
            <Reveal className="mb-6 max-w-3xl sm:mb-8">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-5xl">
                Tracking that runs itself
              </h2>
            </Reveal>

            {/* Numbered flow - the stages are an ordered journey, so the numbers earn their place. */}
            <Stagger className="grid gap-6 md:grid-cols-3">
              {benefits.map((benefit, i) => (
                <StaggerItem key={i}>
                  <div className={`flex h-full flex-col rounded-2xl border border-stone-200 bg-white p-7 shadow-sm transition-[border-color,box-shadow] duration-300 ${EASE} hover:border-amber-200 hover:shadow-md`}>
                    <div className="flex items-center justify-between">
                      <benefit.icon className="h-7 w-7 text-brand-primary" />
                      <span className="font-display text-3xl font-semibold tabular-nums text-[var(--brand-link)]">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="mb-2 mt-5 text-xl font-semibold text-stone-900">{benefit.title}</h3>
                    <p className="leading-relaxed text-stone-600">{benefit.description}</p>
                  </div>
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
                Your Clients Deserve Delivery Peace of Mind
              </h2>
              <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-[var(--linen-600)] sm:text-xl">
                Stop fielding tracking calls. Give clients the Uber-style experience they expect with real-time GPS tracking.
              </p>
              <div className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className={`group h-12 w-full rounded-full bg-brand-primary px-9 text-base font-semibold text-white hover:bg-[var(--brand-primary-hover)] sm:w-auto ${btnPress}`}
                  >
                    Enable GPS Tracking Today
                    <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </Reveal>

          <Reveal className="mt-12 text-center">
            <p className="text-stone-600">
              Read about{" "}
              <Link href="/blog/delivery-and-logistics-nightmares" className="font-medium text-[var(--brand-link)] underline underline-offset-2">
                GPS tracking benefits for catering businesses
              </Link>
            </p>
          </Reveal>
        </section>

        <LandingFooter branded />
      </div>
    </MarketingBrand>
  );
}
