import heroBrand from "@/components/landing/CateringHomeBrand.module.css";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowRight, CheckCircle, TrendingUp, Clock, Target } from "lucide-react";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import Head from "next/head";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { EASE, btnPress } from "@/components/motion/marketing";

export default function LeadManagementPage() {
  return (
    <MarketingBrand>
      <Head>
        <title>Lead management and quote generation - CateringMS</title>
        <meta name="description" content="Track catering enquiries, prepare itemised quotes, and see which quotes become bookings." />
        <meta name="keywords" content="catering lead management, quote generation, lead tracking, sales pipeline, catering CRM" />
        <link rel="canonical" href="https://cateringms.com/features/lead-management" />
      </Head>

      <Header branded />

      <div className="font-body min-h-screen bg-stone-50 text-stone-900">
        {/* ===================== HERO ===================== */}
        <section className={heroBrand.marketingHero}>

          <div className={visitorContainer + " relative py-10 sm:py-12 lg:py-16"}>
            <Stagger className="mx-auto max-w-3xl text-center" gap={0.07}>
              <StaggerItem>
                <h1 className="text-balance font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Turn more leads into{" "}
                  <em className="font-semibold not-italic text-[var(--brand-accent)]">paying clients</em>
                </h1>
              </StaggerItem>

              <StaggerItem>
                <p className="mx-auto mt-6 max-w-2xl text-balance text-lg leading-relaxed text-[var(--ink-200)] sm:text-xl">
                  Capture leads automatically, generate quotes in 60 seconds, and increase conversions with smart follow-ups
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
                    Schedule Demo
                  </Button>
                </Link>
              </StaggerItem>
            </Stagger>
          </div>
        </section>

        {/* ===================== NEVER LOSE A LEAD ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <div className="grid items-center gap-12 md:grid-cols-2">
            <Reveal>
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
                Never Lose a Lead Again
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-stone-600">
                Every inquiry matters. CateringMS captures leads from your website, phone calls, and manual entry, then automatically guides them through your sales pipeline.
              </p>
              <Stagger className="mt-8 space-y-4" gap={0.06}>
                {[
                  "Automatic lead capture from website forms",
                  "Generate professional quotes in under 60 seconds",
                  "Automated follow-up email sequences",
                  "Real-time conversion tracking",
                  "Smart lead scoring and prioritization",
                  "Complete lead history and communication log"
                ].map((feature, i) => (
                  <StaggerItem key={i} className="flex items-start gap-3">
                    <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" />
                    <span className="text-stone-700">{feature}</span>
                  </StaggerItem>
                ))}
              </Stagger>
            </Reveal>

            {/* Editorial stat panel - solid figure, no gradient text, no big-number cliché. */}
            <Reveal delay={0.05}>
              <aside className="rounded-[20px] border border-[#e6e0d6] bg-white p-5 sm:p-7"><h3 className="font-display text-xl font-bold">In your workspace</h3><p className="mt-3 leading-relaxed text-[#5e5850]">Review enquiries, send quotes and see what the client has accepted.</p></aside>
            </Reveal>
          </div>
        </section>

        {/* ===================== BENEFITS ===================== */}
        <section className="bg-white py-10 sm:py-12 lg:py-16">
          <div className={visitorContainer}>
            <Reveal className="mb-6 max-w-3xl sm:mb-8">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-5xl">
                Respond faster, convert more
              </h2>
            </Reveal>

            {/* Varied layout: one wide lead card + two stacked supporting cards. */}
            <div className="grid gap-6 lg:grid-cols-3">
              <Reveal className="lg:col-span-2">
                <div className="flex h-full flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50 p-8">
                  <div>
                    <Clock className="h-8 w-8 text-brand-primary" />
                    <h3 className="mt-5 font-display text-2xl font-semibold text-stone-900">Itemised quotes</h3>
                    <p className="mt-3 max-w-md leading-relaxed text-stone-700">
                      Generate professional, itemized quotes faster than your competitors can answer the phone.
                    </p>
                  </div>
                </div>
              </Reveal>

              <Stagger className="grid gap-6" gap={0.08}>
                {[
                  {
                    icon: Target,
                    title: "Smart follow-ups",
                    description: "Automated sequences at day 3, 7, and 14 with personalized messaging"
                  },
                  {
                    icon: TrendingUp,
                    title: "Real-time analytics",
                    description: "See exactly where leads drop off and optimize your conversion funnel"
                  }
                ].map((benefit, i) => (
                  <StaggerItem key={i}>
                    <div className={`flex h-full gap-4 rounded-2xl border border-stone-200 bg-white p-7 shadow-sm transition-[border-color,box-shadow] duration-300 ${EASE} hover:border-amber-200 hover:shadow-md`}>
                      <benefit.icon className="h-7 w-7 shrink-0 text-brand-primary" />
                      <div>
                        <h3 className="text-lg font-semibold text-stone-900">{benefit.title}</h3>
                        <p className="mt-1.5 leading-relaxed text-stone-600">{benefit.description}</p>
                      </div>
                    </div>
                  </StaggerItem>
                ))}
              </Stagger>
            </div>
          </div>
        </section>

        {/* ===================== CTA ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-[var(--linen-200)] bg-[var(--ember-50)] px-5 py-10 text-center sm:px-12 sm:py-14">
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-[var(--ink-950)] sm:text-4xl md:text-5xl">
                Stop Losing Leads to Slow Responses
              </h2>
              <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-[var(--linen-600)] sm:text-xl">
                The faster you respond, the higher your conversion rate. CateringMS helps you respond to every lead within minutes, not hours.
              </p>
              <div className="mt-8 flex justify-center">
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className={`group h-12 w-full rounded-full bg-brand-primary px-9 text-base font-semibold text-white hover:bg-[var(--brand-primary-hover)] sm:w-auto ${btnPress}`}
                  >
                    Start Converting More Leads Today
                    <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </Reveal>

          <Reveal className="mt-12 text-center">
            <p className="text-stone-600">
              See how other catering businesses are{" "}
              <Link href="/blog/maximizing-catering-profits" className="font-medium text-[var(--brand-link)] underline underline-offset-2">improving their quote conversion rates</Link>
            </p>
          </Reveal>
        </section>

        <LandingFooter branded />
      </div>
    </MarketingBrand>
  );
}
