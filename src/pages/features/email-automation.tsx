import heroBrand from "@/components/landing/CateringHomeBrand.module.css";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  CheckCircle,
  Zap,
  RefreshCw,
  TrendingUp
} from "lucide-react";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand } from "@/components/landing/MarketingBrand";
import Head from "next/head";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { EASE, btnPress } from "@/components/motion/marketing";

export default function EmailAutomationPage() {
  return (
    <MarketingBrand>
      <Head>
        <title>Email automation and follow-ups - CateringMS</title>
        <meta name="description" content="Automated email sequences for quote follow-ups, post-event reviews, and 12-month after-sales campaigns. Keep follow-up and review requests alongside the job." />
        <meta name="keywords" content="email automation, quote follow-ups, after sales, email marketing, catering automation, client nurture" />
        <link rel="canonical" href="https://cateringms.com/features/email-automation" />
      </Head>

      <Header branded />

      <div className="font-body min-h-screen bg-stone-50 text-stone-900">
        {/* ===================== HERO ===================== */}
        <section className={heroBrand.marketingHero}>

          <div className={visitorContainer + " relative py-10 sm:py-12 lg:py-16"}>
            <Stagger className="mx-auto max-w-3xl text-center" gap={0.07}>
              <StaggerItem>
                <h1 className="text-balance font-display text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                  Never miss a{" "}
                  <em className="font-semibold not-italic text-[var(--brand-accent)]">follow-up</em>{" "}
                  again
                </h1>
              </StaggerItem>

              <StaggerItem>
                <p className="mx-auto mt-6 max-w-2xl text-balance text-lg leading-relaxed text-[var(--ink-200)] sm:text-xl">
                  Automated email sequences that nurture leads, convert quotes, and bring clients back for more bookings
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
                    See Examples
                  </Button>
                </Link>
              </StaggerItem>
            </Stagger>
          </div>
        </section>

        {/* ===================== FEATURE + STAT ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-2 md:gap-12">
            <Reveal>
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
                Set It and Forget It Marketing
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-stone-600">
                Automated emails go out at the perfect time without you lifting a finger. Quote follow-ups, event reminders, review requests, and long-term nurture campaigns all run automatically.
              </p>
              <Stagger className="mt-8 space-y-3" gap={0.05}>
                {[
                  "Quote follow-ups at day 3, 7, and 14",
                  "Post-event review requests",
                  "12-month after-sales nurture campaign",
                  "Event reminder emails (14, 7, 3, 1 day before)",
                  "Fully customizable email templates",
                  "Track open rates and conversions"
                ].map((feature, i) => (
                  <StaggerItem key={i}>
                    <div className="flex items-start gap-3">
                      <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" />
                      <span className="text-base text-stone-700">{feature}</span>
                    </div>
                  </StaggerItem>
                ))}
              </Stagger>
            </Reveal>

            {/* Editorial stat panel - solid figure, no gradient text. */}
            <Reveal delay={0.05}>
              <aside className="rounded-[20px] border border-[#e6e0d6] bg-white p-5 sm:p-7"><h3 className="font-display text-xl font-bold">In your workspace</h3><p className="mt-3 leading-relaxed text-[#5e5850]">Schedule follow-up messages, manage templates and keep a record of what was sent.</p></aside>
            </Reveal>
          </div>
        </section>

        {/* ===================== BENEFITS ===================== */}
        <section className="bg-white py-10 sm:py-12 lg:py-16">
          <div className={visitorContainer}>
            <Reveal className="mb-6 max-w-3xl sm:mb-8">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-stone-900 md:text-5xl">
                Follow-ups that run themselves
              </h2>
            </Reveal>

            {/* Varied layout: one wide lead card + two stacked supporting cards. */}
            <div className="grid gap-6 lg:grid-cols-3">
              <Reveal className="lg:col-span-2">
                <div className="flex h-full flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50 p-8">
                  <div>
                    <Zap className="h-8 w-8 text-brand-primary" />
                    <h3 className="mt-5 font-display text-2xl font-semibold text-stone-900">Instant follow-ups</h3>
                    <p className="mt-3 max-w-md leading-relaxed text-stone-700">
                      Quote sent? Follow-up emails go out automatically at day 3, 7, and 14 while the booking is still warm.
                    </p>
                  </div>
                </div>
              </Reveal>

              <Stagger className="grid gap-6" gap={0.08}>
                {[
                  {
                    icon: RefreshCw,
                    title: "12-month nurture",
                    description: "Keep clients engaged for a full year after their event with smart campaigns"
                  },
                  {
                    icon: TrendingUp,
                    title: "Higher conversions",
                    description: "Follow up on outstanding quotes with reusable email templates"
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

        {/* ===================== CTA + BLOG LINK ===================== */}
        <section className={visitorContainer + " py-10 sm:py-12 lg:py-16"}>
          <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-[var(--linen-200)] bg-[var(--ember-50)] px-5 py-10 text-center sm:px-12 sm:py-14">
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-balance font-display text-3xl font-semibold tracking-tight text-[var(--ink-950)] sm:text-4xl md:text-5xl">
                Stop Losing Clients to Manual Follow-Ups
              </h2>
              <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-[var(--linen-600)] sm:text-xl">
                Most quotes need 3-5 follow-ups to convert. Manual follow-ups are inconsistent and time-consuming. Automation does it perfectly, every time.
              </p>
              <div className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
                <Link href="/contact" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    className={`group h-12 w-full rounded-full bg-brand-primary px-9 text-base font-semibold text-white hover:bg-[var(--brand-primary-hover)] sm:w-auto ${btnPress}`}
                  >
                    Automate Your Follow-Ups Today
                    <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </Reveal>

          <Reveal className="mt-12 text-center">
            <p className="text-base text-stone-600">
              Read about{" "}
              <Link href="/blog/automating-client-communication" className="font-medium text-[var(--brand-link)] underline underline-offset-2">email automation strategies</Link>
            </p>
          </Reveal>
        </section>

        <LandingFooter branded />
      </div>
    </MarketingBrand>
  );
}
