import { useRef, useState } from "react";
import Link from "next/link";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { TutorialLibrary } from "@/components/landing/howTo/TutorialLibrary";
import { ChevronDown, Search } from "lucide-react";
import { VisitorSectionHeading, visitorSection } from "@/components/landing/VisitorGuide";
import { TUTORIAL_ROLES } from "@/components/landing/howTo/tutorialCatalog";

const GUIDES = [
  ["Admin","Set up your company workspace","Confirm your business details with the setup team.","Review your workspace settings.","Check which user will manage the company workspace."],
  ["Admin","Add your team and assign roles","List who needs access to each role.","Invite each person with the appropriate role.","Ask them to confirm that their assigned portal opens."],
  ["Admin","Load your menu and pricing","Gather the current menus and prices.","Add the items your team quotes most often.","Review a sample quote before sending anything to a client."],
  ["Shopping","Load your stock and equipment","List your stock and equipment.","Record starting counts and identify hire-in items.","Check what is available for an upcoming booking."],
  ["Admin","Create and send a quote","Open the enquiry and confirm the date, venue and headcount.","Add items and review the quote preview.","Send it to the correct contact."],
  ["Admin","Confirm a booking and take a deposit","Review the accepted quote and event details.","Confirm the booking and deposit terms.","Track the deposit in the order record."],
  ["Kitchen","Read kitchen prep and shopping lists","Open the assigned booking.","Check quantities, dietary notes and timing.","Flag changes before prep starts."],
  ["Driver","Check the route, load and handoff","Open the assigned delivery.","Check the loading list and venue details.","Follow the event instructions and record the handoff."],
  ["Cleaning","Check equipment back in","Compare what returned with the dispatch list.","Record missing or damaged items.","Confirm what is ready for the next event."],
  ["Manager","Review the day’s workload","Open the daily overview.","Review the jobs and tasks due next.","Check priorities with the people assigned to the jobs."],
  ["Dispatch","Assign the driver for a delivery","Open the dispatch view and find the booking.","Check the venue, delivery time and load.","Assign the driver and confirm they can see the job."],
  ["Service","Record event service and handover","Open the event and check its instructions.","Record the service milestone.","Add a note for the next team if needed."],
  ["Client","See what your client sees","Open the client view for a sample booking.","Review the quote, payment information and updates.","Check that what the client sees matches the event plan."]
] as const;
const GUIDE_SECTIONS = [
  { id: "start", title: "Workspace setup", description: "Get the basics in place before your first event.", entries: [0, 1, 2, 3] },
  { id: "bookings", title: "Quotes and bookings", description: "Move from a first conversation to a confirmed event.", entries: [4, 5] },
  { id: "operations", title: "Event operations", description: "Coordinate what happens before, during, and after the event.", entries: [9, 6, 10, 7, 11, 8] },
  { id: "client", title: "Client experience", description: "Check how your booking looks from the client’s side.", entries: [12] },
] as const;

export default function HowToPage() {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const sections = GUIDE_SECTIONS.map(section => ({
    ...section,
    entries: section.entries.map(index => GUIDES[index]).filter(guide =>
      (role === "all" || guide[0] === role) &&
      terms.every(term => guide.join(" ").toLowerCase().includes(term))),
  })).filter(section => section.entries.length);
  const count = sections.reduce((sum, section) => sum + section.entries.length, 0);

  return <MarketingPage title="How to use CateringMS" eyebrow="How-to" description="Watch short tutorials or follow written steps for your first catering job, from workspace setup to event handover and billing." showActions={false}>
    <TutorialLibrary />
    <section id="written-guides" aria-labelledby="written-guides-title" className="scroll-mt-24 border-t border-[var(--linen-200)] bg-[var(--linen-100)]">
      <div className={visitorSection}>
        <VisitorSectionHeading id="written-guides-title" eyebrow="Read and follow" title="Written guides" description="Find a task by role or keyword, then open its step-by-step checklist." action={{ href: "#video-library", label: "Back to video library" }} />
        <div role="search" aria-label="Written guides" className="rounded-2xl border border-[var(--linen-200)] bg-white p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <label className="text-sm font-semibold">Search guides
              <span className="relative mt-2 block">
                <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--linen-600)]" />
                <input ref={searchRef} className="min-h-12 w-full rounded-xl border border-[var(--linen-200)] bg-[var(--linen-50)] py-2 pl-10 pr-3 text-base font-normal" type="search" placeholder="Try quote, stock or delivery" value={query} onChange={event => setQuery(event.target.value)} />
              </span>
            </label>
            <label className="text-sm font-semibold">Guide role
              <select className="mt-2 block min-h-12 w-full rounded-xl border border-[var(--linen-200)] bg-[var(--linen-50)] px-3 py-2 text-base font-normal" value={role} onChange={event => setRole(event.target.value)}>
                <option value="all">All roles</option>
                {TUTORIAL_ROLES.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-3 flex min-h-11 items-center justify-between gap-3">
            <p role="status" className="text-sm font-medium text-[var(--linen-600)]">{count} of {GUIDES.length} guides</p>
            {(query || role !== "all") && <button type="button" className="min-h-11 rounded px-2 text-sm font-semibold text-[var(--brand-link)] hover:underline" onClick={() => { setQuery(""); setRole("all"); searchRef.current?.focus(); }}>Clear guide filters</button>}
          </div>
        </div>
        {!count && <p className="mt-5 rounded-2xl border border-[var(--linen-200)] bg-white p-5">No guides match. Try another keyword or clear the role filter.</p>}
        {sections.map(section => <section key={section.id} aria-labelledby={`written-topic-${section.id}`} className="mt-9 border-t border-[var(--linen-200)] pt-6">
          <h3 id={`written-topic-${section.id}`} className="font-display text-2xl font-bold tracking-tight">{section.title}</h3>
          <p className="mt-1 text-sm text-[var(--linen-600)]">{section.description}</p>
          <div className="mt-4 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
            {section.entries.map(([group, title, ...steps]) => <details key={title} className="group min-w-0 overflow-hidden rounded-2xl border border-[var(--linen-200)] bg-white hover:border-[var(--brand-link)]">
              <summary className="flex min-h-24 cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 sm:p-5 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0"><span className="block text-xs font-bold uppercase tracking-wide text-[var(--brand-link)]">{group}</span><span className="mt-1 block font-display font-bold leading-snug">{title}</span></span>
                <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-[var(--brand-link)] transition-transform group-open:rotate-180" />
              </summary>
              <ol className="ml-9 mr-4 space-y-2 border-t border-[var(--linen-200)] py-4 text-sm leading-relaxed text-[var(--linen-600)]">{steps.map(step => <li className="list-decimal" key={step}>{step}</li>)}</ol>
            </details>)}
          </div>
        </section>)}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--linen-200)] bg-white p-4 sm:px-6">
          <p className="text-sm text-[var(--linen-600)]">Want to see how the roles work together?</p>
          <Link href="/#product-tour" className="rounded py-2 font-semibold text-[var(--brand-link)] underline underline-offset-4">Watch the team walkthrough</Link>
        </div>
      </div>
    </section>
  </MarketingPage>;
}
