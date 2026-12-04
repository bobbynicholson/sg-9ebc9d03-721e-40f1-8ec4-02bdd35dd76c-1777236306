import Link from "next/link";
import layout from "./HomeLayout.module.css";
import { Plus } from "lucide-react";
import { Reveal, Stagger, StaggerItem } from "@/components/motion/Reveal";
import { EASE } from "@/components/motion/marketing";

// Exported so the page <Head> builds its FAQPage JSON-LD from the same source
// of truth - the schema and the visible answers can never drift apart.
export const FAQS = [
  { question: "How long does setup take?", answer: "It depends on your menus, equipment and team. We set up the workspace with you and agree on what needs to be ready for your first event." },
  { question: "Is it hard to learn?", answer: "Each team has its own view. We help you get started, and the how-to guides walk through common jobs in order." },
  { question: "What does the free trial include?", answer: "Our team sets up your trial workspace with you. See Pricing for the current terms before you request setup." },
  { question: "Can drivers and kitchen staff use it on phones?", answer: "Yes. Staff can open their assigned portal on a phone to see the information they need for the job." },
  { question: "Which payment and accounting tools does it connect to?", answer: "Options depend on your region and setup. Tell us which tools you use and we will confirm what is available." },
  { question: "Is my data secure?", answer: "People sign in to an assigned workspace and see the tools for their role. See our Privacy Policy for how we handle personal information." },
];

export function FaqSection({ branded = false }: { branded?: boolean } = {}) {
  return (
    <section className={branded ? "bg-white " + layout.section : "mx-auto max-w-4xl px-4 py-20 md:py-28"}>
      <div className={branded ? layout.container + " " + layout.faqGrid : ""}>
      <Reveal className={branded ? "" : "mb-14"}>
        {!branded && <span aria-hidden className="mb-5 block h-1 w-12 rounded-full bg-amber-500" />}
        <h2 className={"text-balance font-display text-stone-900 " + (branded ? layout.heading : "text-3xl font-medium tracking-tight md:text-5xl")}>
          Everything you need to know
        </h2>
        <p className="mt-4 text-base text-stone-600">
          More questions? Explore the{" "}
          <Link href="/features" className="font-medium text-amber-700 underline-offset-2 hover:underline">feature overview</Link>{" "}
          or <Link href="/contact?subject=demo#contact-form" className="font-medium text-amber-700 underline-offset-2 hover:underline">book a live demo</Link>.
        </p>
      </Reveal>

      {/* Native <details> accordion: keyboard-accessible for free, no JS
          state, and the closed-by-default list keeps the page scannable. */}
      <Stagger className={branded ? "divide-y divide-[#e6e0d6] border-y border-[#e6e0d6] " + layout.faqList : "space-y-4"} gap={0.05}>
        {FAQS.map((faq, index) => (
          <StaggerItem key={index}>
            <details
              name="catering-home-faq"
              className={branded ? "group" : `group rounded-2xl border border-stone-200 bg-white transition-[border-color,box-shadow] duration-300 ${EASE} open:border-amber-200 open:shadow-sm hover:border-amber-200`}
            >
              <summary className={"flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 font-semibold text-stone-900 [&::-webkit-details-marker]:hidden " + (branded ? "py-4 text-base" : "p-6 text-lg")}>
                {faq.question}
                <Plus className="h-5 w-5 shrink-0 text-amber-600 transition-transform duration-200 group-open:rotate-45" />
              </summary>
              <p className={"leading-relaxed text-stone-600 " + (branded ? "pb-5 pr-8" : "px-6 pb-6")}>{faq.answer}</p>
            </details>
          </StaggerItem>
        ))}
      </Stagger>
      </div>
    </section>
  );
}
