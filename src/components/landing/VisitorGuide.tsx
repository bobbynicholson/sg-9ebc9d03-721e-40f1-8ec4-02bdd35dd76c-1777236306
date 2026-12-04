import Link from "next/link";
import { ArrowRight } from "lucide-react";

export const visitorContainer = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";
export const visitorSection = visitorContainer + " py-10 sm:py-12 lg:py-16";
export const visitorCard = "min-w-0 rounded-2xl border border-[var(--linen-200)] bg-white p-5 sm:p-7";
export const visitorLink = "inline-flex min-h-11 items-center gap-2 rounded-md px-1 text-sm font-bold text-[var(--brand-link)] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

type Action = { label: string; href: string };
type Guide = { title: string; copy: string; action?: Action };

export function VisitorSectionHeading({ id, eyebrow, title, description, action }: {
  id: string; eyebrow: string; title: string; description: string; action?: Action;
}) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p className="text-xs font-bold uppercase tracking-widest text-[var(--brand-link)]">{eyebrow}</p>
      <h2 id={id} className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[var(--ink-950)] sm:text-4xl">{title}</h2>
      <p className="mt-2 max-w-xl leading-relaxed text-[var(--linen-600)]">{description}</p>
    </div>
    {action && <Link href={action.href} className={visitorLink}><span className="underline">{action.label}</span><ArrowRight size={16} aria-hidden="true" /></Link>}
  </div>;
}

export function VisitorActions({ actions, label = "On this page" }: { actions: readonly Action[]; label?: string }) {
  return <nav aria-label={label} className="my-4 flex flex-wrap items-center gap-2 text-left">
    <span className="basis-full text-xs font-bold uppercase tracking-widest text-[#52615d] sm:mr-2 sm:basis-auto">{label}</span>
    {actions.map(action => <Link key={action.href} href={action.href} className="inline-flex min-h-11 items-center rounded-full border border-[#dcd4c7] bg-white px-4 text-sm font-semibold text-[#173832] underline-offset-4 hover:border-[#55786a] hover:underline focus-visible:outline focus-visible:outline-2">{action.label}</Link>)}
  </nav>;
}

export function VisitorCards({ items, label }: { items: readonly Guide[]; label: string }) {
  return <section aria-label={label} className={"grid gap-4 sm:grid-cols-2 " + (items.length === 4 ? "xl:grid-cols-4" : items.length === 3 ? "lg:grid-cols-3" : "")}>
    {items.map(({ title, copy, action }, i) => <article key={title} className={visitorCard + " flex h-full flex-col"}>
      <span aria-hidden="true" className="mb-4 block h-1 w-10 rounded-full" style={{ backgroundColor: ["var(--brand-secondary)", "var(--brand-accent)", "var(--brand-highlight)"][i % 3] }} />
      <h2 className="font-display text-xl font-bold leading-tight">{title}</h2>
      <p className="mt-3 leading-relaxed text-[var(--linen-600)]">{copy}</p>
      {action && <Link href={action.href} className={visitorLink + " mt-auto pt-3"}>{action.label}<ArrowRight aria-hidden="true" size={16} /></Link>}
    </article>)}
  </section>;
}
