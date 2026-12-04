import Link from "next/link";
import layout from "./HomeLayout.module.css";
import { LeadButtons, HOW_TO_PATH } from "../MarketingBrand";
const PAINS = [
  ["Quotes that take days", "Leads go cold while you price up."],
  ["Calls for every update", "Your kitchen, drivers and clients all need to know what changed."],
  ["Teams out of sync", "The kitchen does not always know what the drivers know."],
  ["Equipment that goes missing", "Plates and chafers go out but do not all come back."],
  ["Stock guesswork", "You order extra to be safe and still run short."],
  ["A business that needs you there", "The plan lives in your head and in message threads."],
];
export function HomeProblem() {
  return <section className={"bg-[#f3efe8] " + layout.section}><div className={layout.container + " " + layout.problemGrid}><div>
    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#226b2e]">Sound familiar?</p>
    <h2 className={"font-display text-balance " + layout.heading}>Busy every weekend. Still chasing every detail.</h2><p className="mt-4 font-medium text-[#5e5850]">It does not have to run this way.</p></div>
    <ul className={layout.problemList}>
      {PAINS.map(([title, body]) => <li key={title} className={layout.problemItem}><h3 className="font-display text-lg font-bold">{title}</h3><p className="mt-2 leading-relaxed text-[#5e5850]">{body}</p></li>)}
    </ul>
  </div></section>;
}
export function HomeSetup({ pricingPath = "/pricing" }: { pricingPath?: string } = {}) {
  return <section className={layout.section}><div className={layout.container + " " + layout.setupGrid}>
    <div><p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#226b2e]">Getting started</p>
      <h2 className={"mt-3 font-display text-balance " + layout.heading}>We set it up with you.</h2>
      <p className="mb-6 mt-4 max-w-prose leading-relaxed text-[#5e5850]">We help you add your menus, equipment and team, show staff the tools for their roles, and support you through the first events.</p>
      <LeadButtons /><p className="mt-5 flex flex-wrap gap-5 text-sm font-semibold text-[#a9410b]"><Link href={HOW_TO_PATH}>How-to guides</Link><Link href={pricingPath}>Pricing</Link></p>
    </div>
    <ol className="divide-y divide-[#e6e0d6] rounded-[20px] border border-[#e6e0d6] bg-white px-6">
      {["Start your trial or book a demo", "We set up your workspace together", "Run your first events with our support"].map((step, i) => <li key={step} className="flex items-center gap-4 py-5"><span className="font-display text-xl font-bold text-[#a9410b]">0{i + 1}</span><span className="font-semibold">{step}</span></li>)}
    </ol>
  </div></section>;
}
