import { visitorContainer } from "@/components/landing/VisitorGuide";
import Link from "next/link";
import { ArrowDown, ArrowUpRight, Check, Play } from "lucide-react";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { Photo, IMG } from "@/components/landing/home/shared";
import { LeadButtons } from "@/components/landing/MarketingBrand";

const STAGES = [
  { id: "kitchen", title: "Kitchen", photo: IMG.why, color: "var(--brand-secondary)", copy: "Get quotes, ingredients and equipment ready before prep starts.", cards: [
    { title: "Quotes", href: "/features/lead-management", items: ["Manage enquiries", "Send an itemised quote", "Turn an accepted quote into a booking"] },
    { title: "Kitchen prep", href: "/features/kitchen-management", items: ["See prep requirements", "Build shopping lists", "Share changes with staff"] },
    { title: "Stock and equipment", href: "/features/inventory-management", items: ["Check availability", "Track hire-in equipment", "Record returns"] }
  ] },
  { id: "delivery", title: "On the move", photo: IMG.services.corporate, color: "var(--brand-accent)", copy: "Give dispatch, service and delivery teams the same plan.", cards: [
    { title: "Dispatch and delivery", href: "/features/gps-tracking", items: ["Assign drivers", "Share load and delivery details", "Follow delivery progress"] },
    { title: "Service and closeout", items: ["Give staff event details", "Coordinate cleaning", "Check equipment back in"] }
  ] },
  { id: "client", title: "Client", photo: IMG.cta, color: "var(--brand-highlight)", copy: "Keep quotes, payments and event updates together after confirmation.", cards: [
    { title: "Client portal", items: ["Review quotes", "See payment information", "Follow event updates"] },
    { title: "Follow-up", href: "/features/email-automation", items: ["Send reminders", "Use email templates", "Follow up after the event"] }
  ] }
];
const ROLES = [["Admin","Quotes, bookings and assignments"],["Manager","Upcoming jobs and team priorities"],["Kitchen","Prep lists and booking changes"],["Shopping","What to buy and what’s in stock"],["Dispatch","Driver assignments and load details"],["Driver","Delivery details and handoffs"],["Event service","Service milestones and handovers"],["Cleaning","Tasks and equipment returns"],["Client","Quotes, payments and event updates"]];
const EVENTS = [["Weddings",IMG.services.weddings],["Corporate catering",IMG.services.corporate],["Private events",IMG.services.private],["Galas",IMG.services.gala]];
export default function FeaturesPage() {
  return <MarketingPage title="Every step of the job, on one plan" eyebrow="Features" description="From the first enquiry to the last crate back on the shelf, see what needs to happen next and who owns it." showActions={false}>
    <div className={visitorContainer + " space-y-8 py-7 sm:space-y-10 sm:py-9 lg:space-y-12 lg:py-11"}>
      <nav aria-label="Feature stages" className="rounded-2xl border border-[var(--linen-200)] bg-white p-3 sm:p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4">
          <p className="text-xs font-bold uppercase tracking-widest text-[var(--linen-600)]">Follow the workflow</p>
          <Link href="#team-roles" className="inline-flex min-h-10 items-center gap-1.5 rounded text-sm font-bold text-[var(--brand-link)] hover:underline">See team roles <ArrowDown aria-hidden="true" size={15} /></Link>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {STAGES.map((stage, index) => <Link key={stage.id} href={`#${stage.id}`} className="group flex min-h-12 items-center gap-2.5 rounded-xl border border-[var(--linen-200)] bg-[var(--linen-50)] px-3 py-2.5 text-sm font-bold text-[var(--ink-950)] hover:border-[var(--brand-link)] hover:bg-[var(--linen-100)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} />
            <span className="min-w-0 flex-1"><span className="mr-2 text-xs font-medium tabular-nums text-[var(--linen-600)]">0{index + 1}</span>{stage.title}</span>
            <ArrowDown size={15} aria-hidden="true" className="shrink-0 text-[var(--brand-link)]" />
          </Link>)}
        </div>
      </nav>

      <div className="space-y-4 sm:space-y-5">
        {STAGES.map((stage, index) => <section id={stage.id} aria-labelledby={`feature-stage-${stage.id}`} key={stage.id} className="grid scroll-mt-24 overflow-hidden rounded-2xl border border-[var(--linen-200)] bg-white lg:grid-cols-[minmax(12rem,1fr)_minmax(0,2.4fr)]">
          <div className={"flex min-h-36 flex-col justify-center border-b border-[var(--linen-200)] px-4 py-4 text-[var(--ink-950)] sm:px-5 sm:py-5 lg:border-b-0 lg:border-r lg:px-6 lg:py-6 " + ["bg-[#e4ede5]", "bg-[var(--saffron-50)]", "bg-[var(--ember-50)]"][index]}>
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[var(--linen-600)]">
              <span aria-hidden="true" className="h-0.5 w-6 rounded-full" style={{ backgroundColor: stage.color }} />Stage 0{index + 1}
            </div>
            <h2 id={`feature-stage-${stage.id}`} className="font-display text-2xl font-bold leading-tight sm:text-3xl">{stage.title}</h2>
            <p className="mt-1.5 max-w-[34ch] text-sm leading-relaxed text-[var(--linen-600)]">{stage.copy}</p>
          </div>
          <div className={`grid min-w-0 divide-y divide-[var(--linen-200)] sm:divide-x sm:divide-y-0 ${stage.cards.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            {stage.cards.map(card => <article key={card.title} className="flex min-w-0 flex-col p-4 lg:p-5">
              <h3 className="font-display text-lg font-bold leading-snug text-[var(--ink-950)]">{card.title}</h3>
              <ul className="mb-2 mt-2.5 space-y-2 text-sm leading-snug text-[var(--linen-600)]">
                {card.items.map(item => <li key={item} className="flex items-start gap-2"><Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--brand-link)]" />{item}</li>)}
              </ul>
              {card.href && <Link href={card.href} className="mt-auto inline-flex min-h-10 items-center gap-1.5 text-sm font-bold leading-snug text-[var(--brand-link)] hover:underline">
                Explore {card.title.toLowerCase()} <ArrowUpRight size={15} aria-hidden="true" className="shrink-0" />
              </Link>}
            </article>)}
          </div>
        </section>)}
      </div>

      <section id="team-roles" aria-labelledby="feature-roles-title" className="scroll-mt-24 rounded-2xl border border-[var(--linen-200)] bg-[var(--linen-100)] p-4 text-[var(--ink-950)] sm:p-6 lg:p-7">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--brand-link)]">Who does what</p>
            <h2 id="feature-roles-title" className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">Nine roles, one job record</h2>
          </div>
          <Link href="/#product-tour" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#8a8174] bg-white px-3.5 py-2 text-sm font-semibold text-[var(--brand-link)] hover:bg-[var(--ember-50)]">
            <Play size={15} aria-hidden="true" /> Watch the team walkthrough
          </Link>
        </div>
        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--linen-200)] bg-[var(--linen-200)] sm:grid-cols-3">
          {ROLES.map(([title, copy]) => <li key={title} className="min-w-0 bg-white px-3.5 py-3 last:col-span-2 sm:px-4 sm:py-3.5 sm:last:col-span-1">
            <h3 className="font-display text-base font-bold leading-snug">{title}</h3>
            <p className="mt-1 text-sm leading-snug text-[var(--linen-600)]">{copy}</p>
          </li>)}
        </ul>
      </section>

      <section aria-labelledby="feature-events-title">
        <h2 id="feature-events-title" className="font-display text-2xl font-bold tracking-tight sm:text-3xl">For the events you already run</h2>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {EVENTS.map(([title, photo]) => <li key={title} className="min-w-0 overflow-hidden rounded-xl border border-[var(--linen-200)] bg-white">
            <Photo src={photo} alt="" className="aspect-[16/9]" sizes="(min-width:1024px) 25vw, 50vw" />
            <h3 className="p-3 font-display text-sm font-bold sm:p-4 sm:text-base">{title}</h3>
          </li>)}
        </ul>
      </section>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--linen-200)] bg-white p-4 sm:px-6 sm:py-5">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight">See how it fits your team</h2>
          <p className="mt-1.5 text-sm text-[var(--linen-600)]">Walk through quoting, prep, and delivery with the CateringMS team.</p>
        </div>
        <LeadButtons />
      </section>
    </div>
  </MarketingPage>;
}
