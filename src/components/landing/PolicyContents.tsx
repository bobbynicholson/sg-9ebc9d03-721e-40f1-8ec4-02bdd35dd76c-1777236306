import Link from "next/link";
import type { ReactNode } from "react";
import { visitorSection } from "./VisitorGuide";

type PolicyNavigation = { sections: readonly { id: string; label: string }[]; related: { href: string; label: string } };

function PolicyLinks({ sections, related }: PolicyNavigation) {
  return <>
    <ol className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-1">
      {sections.map(({ id, label }) => <li key={id}><a href={"#" + id} className="block rounded-md px-2 py-2 text-sm font-semibold leading-snug text-[var(--brand-link)] underline-offset-4 hover:bg-[var(--linen-100)] hover:underline focus-visible:outline focus-visible:outline-2">{label}</a></li>)}
    </ol>
    <Link href={related.href} className="mt-2 block border-t border-[var(--linen-200)] px-2 pt-3 text-sm font-semibold text-[var(--brand-link)] underline underline-offset-4">{related.label}</Link>
  </>;
}

export function PolicyLayout({ sections, related, children }: PolicyNavigation & { children: ReactNode }) {
  const frame = "rounded-2xl border border-[var(--linen-200)] bg-white p-3 sm:p-4";
  return <div className={visitorSection + " grid items-start gap-5 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,3fr)] lg:gap-8"}>
    <nav aria-label="Policy navigation" className={frame + " lg:hidden"}>
      <details>
        <summary className="cursor-pointer rounded-md p-2 font-display font-bold text-[var(--ink-950)]">On this page <span className="ml-1 text-sm font-normal text-[var(--linen-600)]">({sections.length} sections)</span></summary>
        <PolicyLinks sections={sections} related={related} />
      </details>
    </nav>
    <nav aria-label="Policy navigation" className={frame + " sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto lg:block"}>
      <p className="mb-2 px-2 font-display font-bold text-[var(--ink-950)]">On this page</p>
      <PolicyLinks sections={sections} related={related} />
    </nav>
    <div className="min-w-0">{children}</div>
  </div>;
}
