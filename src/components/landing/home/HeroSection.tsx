import Link from "next/link";
import { ArrowRight, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductPreview } from "@/components/landing/ProductPreview";
import { amberBtn, heroOutlineBtn } from "./shared";
import brand from "../CateringHomeBrand.module.css";
import layout from "./HomeLayout.module.css";
import { TourTrigger } from "./ProductTour";

const BOOKING_STEPS = [
  "Quotes and client changes",
  "Deposits, balances and invoices",
  "Kitchen prep and shopping",
  "Delivery and event-day updates",
];

export function HeroSection({ branded = false }: { branded?: boolean } = {}) {
  return (
    <section className={branded ? brand.marketingHero + " text-white" : "relative isolate overflow-hidden bg-stone-950 text-white"}>
      {!branded && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(75%_80%_at_50%_0%,rgba(245,158,11,0.12),transparent)]" />}

      <div className={branded ? "relative " + layout.container + " " + layout.hero : "relative mx-auto max-w-7xl px-4 pb-16 pt-12 md:pb-20 md:pt-16"}>
        <div className={branded ? layout.heroGrid : "grid items-center gap-10 lg:grid-cols-12"}>
          <div className={branded ? layout.heroEntranceCopy + " min-w-0" : "lg:col-span-7"}>
            {!branded && <span aria-hidden className="mb-6 block h-1 w-14 rounded-full bg-amber-500" />}
            {branded && <div className="mb-5 flex flex-wrap items-center gap-x-2.5 gap-y-2">
              <span className={brand.marketingHeroAccent} aria-hidden="true"><i /><i /><i /></span>
              <p className="text-xs font-bold uppercase tracking-[0.17em] text-[var(--brand-accent)]">From kitchen to client and back</p>
            </div>}
            <h1 className={branded ? "font-display text-balance " + layout.heroHeading : "text-balance font-display text-4xl font-medium leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-[clamp(3.25rem,5vw,4.5rem)]"}>
              {branded ? "Run every catering job from one clear plan." : "Every catering booking, in one place"}
            </h1>

            <p className={"mt-4 text-pretty text-base leading-relaxed sm:text-lg " + (branded ? layout.heroCopy + " text-[var(--ink-200)]" : "max-w-2xl text-stone-200")}>
              {branded ? "Quotes, kitchen prep, stock, equipment, drivers and invoices in one place. Your whole team is always in the loop." : "Create quotes, track payments, plan kitchen prep and coordinate delivery, so everyone knows what happens next."}
            </p>

            <div className={branded ? layout.heroActions + " mt-6" : "mt-6 flex max-w-md flex-col items-stretch gap-3 min-[360px]:max-w-none min-[360px]:flex-row min-[360px]:items-center"}>
              <Button
                asChild
                size="lg"
                className={branded ? brand.primary + " group min-h-12 rounded-full text-center font-semibold" : `group w-full px-4 min-[360px]:w-auto sm:px-6 ${amberBtn}`}
              >
                <Link href={branded ? "/company-signup" : "/contact"}>
                  {branded ? "Start free trial" : "Talk to our team"}
                  <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className={branded ? "min-h-12 rounded-full border-[#8a8174] bg-white text-center font-semibold text-[var(--ink-950)] hover:border-[var(--brand-link)] hover:bg-[var(--ember-50)] hover:text-[var(--brand-link)]" : `px-4 min-[360px]:w-auto sm:px-6 ${heroOutlineBtn}`}
              >
                <Link href={branded ? "/contact?subject=demo#contact-form" : "/demo"}>{branded ? "Book a live demo" : "Explore the demo"}</Link>
              </Button>
            </div>

            <div className={branded ? layout.heroAssurances : "mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-stone-300"}>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle className={"h-4 w-4 " + (branded ? "text-[var(--green-400)]" : "text-amber-400")} aria-hidden="true" />
                {branded ? "Built in South Africa" : "No credit card required"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle className={"h-4 w-4 " + (branded ? "text-[var(--green-400)]" : "text-amber-400")} aria-hidden="true" />
                {branded ? "We help you set up" : "Platform-managed setup"}
              </span>
            </div>
          </div>

          {branded ? <div className={layout.heroMedia + " " + layout.heroEntranceMedia}><TourTrigger /></div> : <aside className="lg:col-span-5" aria-labelledby="booking-flow-title">
            <h2 id="booking-flow-title" className="mb-4 font-display text-2xl font-medium tracking-tight text-white sm:text-3xl">
              One booking, from quote to event day
            </h2>
            <ul className="divide-y divide-white/10 border-y border-white/10">
              {BOOKING_STEPS.map((item) => (
                <li key={item} className="flex items-center gap-3 py-3 text-sm text-stone-200 sm:text-base">
                  <CheckCircle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>}
        </div>

        {!branded && <div className="mt-12 md:mt-16"><ProductPreview /></div>}
      </div>
    </section>
  );
}
