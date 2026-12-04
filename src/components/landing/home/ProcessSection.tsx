import Link from "next/link";
import { FileText, Calendar, ChefHat, Truck, RefreshCw } from "lucide-react";
import { Stagger, StaggerItem } from "@/components/motion/Reveal";
import brand from "../CateringHomeBrand.module.css";
import layout from "./HomeLayout.module.css";
import { SectionHeader } from "./shared";

const WORKFLOW = [
  { icon: FileText, step: "Enquiry & Quote", description: "Capture every lead and build itemised, menu-based quotes in minutes. Send a branded quote your client can accept online." },
  { icon: Calendar, step: "Confirm & Deposit", description: "Clients accept through a secure portal and pay a deposit using your connected payment provider. The booking locks into your calendar automatically." },
  { icon: ChefHat, step: "Plan & Prep", description: "Auto-generate the BEO, kitchen prep lists, shopping lists and allergen sheets - with own stock and hire-in equipment reconciled." },
  { icon: Truck, step: "Deliver & Serve", description: "Drivers get optimised routes and live GPS tracking. Clients watch their order arrive while equipment is checked out and back in." },
  { icon: RefreshCw, step: "Invoice & Rebook", description: "Settle the balance with final guest-count adjustments, then trigger automated thank-yous and rebooking nurture for next season." },
];

const STAGES = [brand.stageKitchen, brand.stageKitchen, brand.stageKitchen, brand.stageRoad, brand.stageClient];

const RING_STAGES = ["Quote and confirm", "Kitchen prep and shopping", "Stock and equipment", "Packing and drivers", "Delivery and service", "Return, invoice and rebook"];
const RING_COLORS = [brand.stageKitchen, brand.stageKitchen, brand.stageRoad, brand.stageRoad, brand.stageClient, brand.stageClient];

export function ProcessSection({ branded = false }: { branded?: boolean } = {}) {
  if (branded) return <section id="process" className={"scroll-mt-24 bg-white " + layout.section}><div className={layout.container}>
    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#226b2e]">Always in the loop</p>
    <h2 className={"mt-3 font-display text-balance " + layout.heading}>One job. Every moving part. One clear plan.</h2>
    <p className="mt-4 max-w-2xl leading-relaxed text-[#5e5850]">Follow the job through every handoff, from the first quote until the last crate is back on the shelf.</p>
    <ol className={"my-7 " + layout.processList}>{RING_STAGES.map((stage, i) => <li key={stage} className={"rounded-lg font-semibold " + layout.processItem + " " + RING_COLORS[i]}><span className="mr-2 text-sm tabular-nums text-[#5e5850]">0{i + 1}</span>{stage}</li>)}</ol>
    <div className="mb-6 grid gap-5 sm:grid-cols-3">{[["Quote in minutes, not days.", "Build an itemised quote your client can review online."], ["Your whole team, in sync.", "Kitchen, drivers, cleaning and shopping work from one plan."], ["Know where everything is.", "Track the order and equipment from kitchen to client and back."]].map(([title, text]) => <div key={title}><h3 className="font-display text-lg font-bold">{title}</h3><p className="mt-2 text-[#5e5850]">{text}</p></div>)}</div>
    <Link href="/features" className="font-semibold text-[#a9410b] underline-offset-4 hover:underline">See all features</Link>
  </div></section>;
  return (
    <section id="process" className="scroll-mt-24 bg-stone-100 py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-4">
        <SectionHeader
          title="From first enquiry to repeat booking"
          copy="Every function follows the same path. CateringMS runs each stage for you, so nothing slips between the quote and the invoice."
        />

        {/* A genuine ordered sequence (the numbers carry the order, which the
            reader needs). Solid ink icons, no gradient chips; the hairline
            top rule ties the five steps into one timeline. */}
        <Stagger className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-5" gap={0.06}>
          {WORKFLOW.map((stage, index) => (
            <StaggerItem key={index}>
              <div className={`flex h-full flex-col border-t-2 pt-5 ${branded ? STAGES[index] : "border-amber-700/70"}`}>
                <div className="mb-4 flex items-baseline justify-between">
                  <span className={`font-display text-2xl font-medium tabular-nums ${branded ? "text-stone-900" : "text-amber-700"}`}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <stage.icon className="h-5 w-5 text-stone-400" strokeWidth={1.75} />
                </div>
                <h3 className="mb-2 text-base font-semibold text-stone-900">{stage.step}</h3>
                <p className="text-sm leading-relaxed text-stone-600">{stage.description}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}
