import { VisitorMasthead } from "@/components/landing/VisitorMasthead";
import { visitorContainer } from "@/components/landing/VisitorGuide";
import { useState, useEffect } from "react";
import { getRegionFromPath, getRegionCurrency, type MarketRegion } from "@/lib/geoLocation";
import { getAllPricingOptions, calculateAnnualSavings, formatPrice, applyLivePlans, type LivePlan } from "@/lib/pricingCalculator";
import Head from "next/head";
import Link from "next/link";
import { Header } from "@/components/Header";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { MarketingBrand, LeadButtons } from "@/components/landing/MarketingBrand";
import { Check, ArrowRight, ChevronDown } from "lucide-react";
import { hasSupabaseSessionHint } from "@/lib/auth/sessionHint";

// Pricing rendering is driven by getAllPricingOptions() + applyLivePlans()
// pulling from /api/platform/pricing-plans (single source of truth in
// platform_pricing_plans). The hard-coded PRICING_PLANS / convertCurrency /
// formatCurrency that used to live here have been removed - they were
// stale copies of the same data and never wired into the JSX.

export default function PricingPage({ initialRegion = "za" }: { initialRegion?: MarketRegion }) {
  const [region, setRegion] = useState<MarketRegion>(initialRegion);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annually">("monthly");
  const [livePlans, setLivePlans] = useState<LivePlan[] | null>(null);
  // When a signed-in company views pricing, the plan CTA takes them
  // straight to checkout (upgrade). Logged-out prospects register first.
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    // Only browsers that may hold a session load the auth client to confirm
    // it; anonymous visitors skip the download entirely.
    if (!hasSupabaseSessionHint()) return;
    import("@/integrations/supabase/client")
      .then(({ supabase }) => supabase.auth.getSession())
      .then(({ data }) => setLoggedIn(!!data.session))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setRegion(getRegionFromPath(window.location.pathname));

    // The baked-in prices are ready for the first render. Refresh them in the
    // background so a slow pricing API can never hold the whole page on a spinner.
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6000);
    fetch("/api/platform/pricing-plans", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (Array.isArray(data?.plans) && data.plans.length) setLivePlans(data.plans);
      })
      .catch(() => {
        // Keep the built-in pricing options available when the API is offline.
      })
      .finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const pricingOptions = applyLivePlans(getAllPricingOptions(region), livePlans, region);
  const currency = getRegionCurrency(region);
  const pricingTitle = region === "us"
    ? "US pricing | CateringMS"
    : region === "uk"
      ? "UK pricing | CateringMS"
      : region === "eu"
        ? "European pricing | CateringMS"
        : "CateringMS pricing | Plans for catering teams";
  const currencyNote =
    region === "za" ? "All prices in South African Rand (ZAR)"
    : region === "us" ? "All prices in US Dollars (USD)"
    : region === "uk" ? "All prices in British Pounds (GBP)"
    : region === "eu" ? "All prices in Euros (EUR)"
    : "All prices in South African Rand (ZAR)";

  const faqs = [
    {
      question: "Why is the South African pricing more affordable?",
      body: (
        <>
          <p className="mb-4 leading-relaxed text-stone-600">
            This is a question close to our hearts. We're not charging US and UK customers more; we're intentionally charging our fellow South Africans less.
          </p>
          <p className="mb-4 leading-relaxed text-stone-600">
            CateringMS was born from the struggles of running a catering business right here in South Africa. We know the challenges of tight margins, and we also know that many of the powerful tools and APIs that make this platform possible are priced in dollars. The volatile Rand makes it incredibly difficult for local small and medium-sized businesses to invest in the technology they need to grow.
          </p>
          <p className="font-medium leading-relaxed text-stone-700">
            Our mission is to give South African caterers access to something amazing that can genuinely transform their businesses. We believe this tool will help level the playing field, and our pricing reflects that commitment. The international pricing is still well below market value for comparable solutions, but our SA price is set to empower our local industry first.
          </p>
        </>
      ),
    },
    {
      question: "What happens if I exceed my plan limits?",
      body: (
        <p className="leading-relaxed text-stone-600">
          You'll receive a notification when approaching your limits. You can easily upgrade to the next tier at any time. Your new plan will be prorated based on your current billing cycle.
        </p>
      ),
    },
    {
      question: "Can I cancel my subscription anytime?",
      body: (
        <p className="leading-relaxed text-stone-600">
          Yes! You can cancel your subscription at any time from your account settings. Your access will continue until the end of your current billing period. No refunds for partial months.
        </p>
      ),
    },
    {
      question: "Do you offer discounts for annual billing?",
      body: (
        <p className="leading-relaxed text-stone-600">
          Yes! Save 15% by paying annually instead of monthly. Annual subscriptions also receive priority support and early access to new features.
        </p>
      ),
    },
    {
      question: "What payment methods do you accept?",
      body: (
        <p className="leading-relaxed text-stone-600">
          We accept all major credit cards (Visa, Mastercard) via PayFast, Stripe, and other secure payment processors. All transactions are processed in ZAR.
        </p>
      ),
    },
  ];

  return (
    <MarketingBrand>
      <Head>
        <title>{pricingTitle}</title>
        <meta name="description" content="Compare CateringMS plans for quotes, payments, kitchen operations and delivery management." />
      </Head>
      <Header branded />

      <main>
      <VisitorMasthead eyebrow="Pricing" title="Choose a plan for the way you cater" description="Compare plans for your team, from your first catering jobs to multiple kitchens." />
      <div className={visitorContainer + " space-y-7 pb-10 pt-7 sm:space-y-8 sm:pb-14 sm:pt-9"}>
        <section id="plan-comparison" aria-labelledby="plans-title" className="scroll-mt-24">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[var(--brand-link)]">Compare plans</p>
              <h2 id="plans-title" className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[var(--ink-950)] sm:text-3xl">Plans and pricing</h2>
              <p className="mt-2 text-sm text-[var(--linen-600)]">{currencyNote}. <Link href="/page/regions" className="font-semibold text-[var(--brand-link)] underline underline-offset-4">Change region</Link></p>
            </div>
            <div role="group" aria-label="Billing cycle" className="inline-flex max-w-full items-center gap-1 rounded-xl border border-[var(--linen-200)] bg-white p-1">
              <button type="button" aria-pressed={billingCycle === "monthly"} onClick={() => setBillingCycle("monthly")} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-[var(--ink-950)] transition-colors hover:bg-[var(--linen-100)] aria-pressed:bg-[var(--ink-950)] aria-pressed:text-white sm:px-4">Monthly</button>
              <button type="button" aria-pressed={billingCycle === "annually"} onClick={() => setBillingCycle("annually")} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-[var(--ink-950)] transition-colors hover:bg-[var(--linen-100)] aria-pressed:bg-[var(--ink-950)] aria-pressed:text-white sm:px-4">
                Annually <span className="whitespace-nowrap rounded-md bg-[var(--linen-100)] px-1.5 py-1 text-[0.7rem] font-bold leading-none text-[var(--brand-link)]">Save 15%</span>
              </button>
            </div>
          </div>

          <div className="grid items-stretch gap-4 md:grid-cols-3 lg:gap-5">
            {pricingOptions.map((plan, index) => {
              const annualSavings = calculateAnnualSavings(plan.basePrice);
              const displayPrice = billingCycle === "annually"
                ? formatPrice(annualSavings.annualPrice / 12, currency)
                : plan.displayPrice;
              const highlighted = index === 1;
              const checkoutPlanId = plan.id === "pro" ? "professional" : plan.id;
              const cycleParam = billingCycle === "annually" ? "annual" : "monthly";
              const href = loggedIn
                ? `/subscription/checkout?plan=${checkoutPlanId}&cycle=${cycleParam}`
                : "/company-signup";

              return <article aria-labelledby={`plan-${plan.id}`} key={plan.id} className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white ${highlighted ? "border-[var(--brand-link)] shadow-md" : "border-[var(--linen-200)]"}`}>
                <div className={`h-1 ${highlighted ? "bg-brand-primary" : "bg-[var(--linen-200)]"}`} aria-hidden="true" />
                <div className="flex flex-1 flex-col p-4 lg:p-6">
                  <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1.5">
                    <h3 id={`plan-${plan.id}`} className="min-w-0 break-words font-display text-xl font-bold tracking-tight text-[var(--ink-950)]">{plan.name}</h3>
                    {highlighted && <span className="rounded-full bg-[var(--linen-100)] px-2 py-1 text-[0.66rem] font-bold uppercase tracking-wide text-[var(--brand-link)]">Most popular</span>}
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-display text-3xl font-extrabold tracking-tight text-[var(--ink-950)] lg:text-[2.5rem]">{displayPrice}</span>
                    <span className="text-sm text-[var(--linen-600)]">/ month</span>
                  </div>
                  <p className="mt-1 text-sm text-[var(--linen-600)]">Billed {billingCycle === "annually" ? "annually" : "monthly"}</p>
                  {billingCycle === "annually" && <p className="mt-1 text-sm font-semibold text-[var(--brand-link)]">Save {formatPrice(annualSavings.savings, currency)} per year</p>}

                  <dl className="mt-4 grid grid-cols-2 gap-2">
                    <div className="min-w-0 rounded-lg bg-[var(--linen-100)] p-2.5">
                      <dt className="text-xs font-medium leading-snug text-[var(--linen-600)]">Active clients</dt>
                      <dd className="mt-1 text-sm font-bold text-[var(--ink-950)]">{plan.limits.activeClients === 999999 ? "Unlimited" : `Up to ${plan.limits.activeClients}`}</dd>
                    </div>
                    <div className="min-w-0 rounded-lg bg-[var(--linen-100)] p-2.5">
                      <dt className="text-xs font-medium leading-snug text-[var(--linen-600)]">Orders per quarter</dt>
                      <dd className="mt-1 text-sm font-bold text-[var(--ink-950)]">{plan.limits.ordersPerQuarter === 999999 ? "Unlimited" : `Up to ${plan.limits.ordersPerQuarter}`}</dd>
                    </div>
                  </dl>

                  <Link href={href} className={`mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-center text-sm font-bold transition-colors ${highlighted ? "border-transparent bg-brand-primary text-primary-foreground hover:bg-[var(--brand-primary-hover)]" : "border-[var(--linen-200)] text-[var(--ink-950)] hover:border-[var(--brand-link)] hover:bg-[var(--linen-50)]"}`}>
                    {loggedIn ? "Choose this plan" : "Start free trial"}<ArrowRight aria-hidden="true" size={16} className="shrink-0" />
                  </Link>

                  <div className="mt-4 border-t border-[var(--linen-200)] pt-3">
                    <p className="mb-2 text-sm font-bold text-[var(--ink-950)]">What’s included</p>
                    <ul className="space-y-2">
                      {plan.features.map((feature, featureIndex) => <li key={featureIndex} className="flex items-start gap-2 text-sm leading-snug text-[var(--linen-600)]"><Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--brand-link)]" />{feature}</li>)}
                    </ul>
                  </div>
                </div>
              </article>;
            })}
          </div>
        </section>
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--linen-200)] bg-[var(--linen-100)] p-4 sm:px-6 sm:py-5"><div><h2 className="font-display text-2xl font-bold">Custom</h2><p className="mt-1 text-[#5e5850]">Running multiple kitchens or need a plan for a larger team? Talk through your setup with us.</p></div><Link href="/contact?subject=demo#contact-form" className="inline-flex min-h-11 items-center rounded-lg border border-[var(--linen-200)] bg-white px-4 text-sm font-bold text-[var(--brand-link)] hover:border-[var(--brand-link)]">Book a live demo</Link></section>

        <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_1fr] lg:gap-5">
          <section aria-labelledby="pricing-policy" className="rounded-2xl border border-[var(--linen-200)] bg-white p-4 sm:p-6">
            <h2 id="pricing-policy" className="scroll-mt-28 font-display text-2xl font-semibold tracking-tight text-stone-900">Pricing policy</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-600">
              Base pricing is set in ZAR. International pricing reflects regional market rates.
            </p>

            <dl className="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-stone-900">Currency Display</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">Prices shown in {currency}. All payments are processed in ZAR (South African Rand). {region !== "za" && "USD, GBP, and EUR are approximate conversions for reference only."}</dd>
              </div>

              <div>
                <dt className="font-semibold text-stone-900">USD-Pegged Pricing</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">Our ZAR pricing is pegged to USD rates. We reserve the right to adjust ZAR prices to maintain USD equivalency if significant currency fluctuations occur (exceeding 15% over 90 days). You will receive 30 days advance notice of any price changes.</dd>
              </div>

              <div>
                <dt className="font-semibold text-stone-900">Billing Limits</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">Pricing is based on whichever limit is reached first: Active Clients OR Orders per Quarter. For example, Starter plan includes up to 50 active clients OR up to 50 orders per quarter.</dd>
              </div>

              <div>
                <dt className="font-semibold text-stone-900">Free Trial</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">Our platform team applies a 14-day trial when setting up an approved company workspace. No credit card is required to start.</dd>
              </div>

              <div className="sm:col-span-2">
                <dt className="font-semibold text-stone-900">Contact Information</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">
                  All support and billing inquiries are handled from our South African office:
                  <br />
                  <strong className="text-stone-900">CateringMS</strong> (A product of Skylight Digital)
                  <br />
                  17 Swalle Street, Golden Acre, South Africa
                  <br />
                  Tel: 083 652 5755
                </dd>
              </div>
            </dl>
          </section>
        <section id="pricing-faqs" aria-labelledby="pricing-faq-title" className="scroll-mt-24 rounded-2xl border border-[var(--linen-200)] bg-white p-4 sm:p-6">
          <h2 id="pricing-faq-title" className="font-display text-2xl font-bold tracking-tight text-[var(--ink-950)]">Frequently asked questions</h2>
          <div className="mt-3 divide-y divide-[var(--linen-200)]">
            {faqs.map(faq => <details key={faq.question} className="group">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded py-2.5 text-sm font-semibold text-[var(--ink-950)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                {faq.question}<ChevronDown aria-hidden="true" size={16} className="shrink-0 text-[var(--brand-link)] transition-transform group-open:rotate-180" />
              </summary>
              <div className="pb-4 pr-3 text-sm">{faq.body}</div>
            </details>)}
          </div>
        </section>
        </div>
        <section className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-[var(--linen-200)] bg-[var(--ember-50)] px-5 py-6 text-[var(--ink-950)] sm:px-7 lg:px-8">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold sm:text-2xl">Find the right setup for your team</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--linen-600)]">No credit card required &middot; Cancel anytime &middot; 14-day free trial</p>
          </div>
          <LeadButtons />
        </section>
      </div>
      </main>

      <LandingFooter branded regionPrefix={region === "us" || region === "uk" || region === "eu" ? region : ""} />
    </MarketingBrand>
  );
}
