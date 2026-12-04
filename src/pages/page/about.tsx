import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { visitorCard, visitorContainer, visitorLink, visitorSection, VisitorSectionHeading } from "@/components/landing/VisitorGuide";

const storySource = "https://spitbraaidelivery.co.za/about-us/";

export default function AboutPage() {
  return (
    <MarketingPage
      title="Built from the work of catering"
      eyebrow="About"
      description="CateringMS grew out of Spit Braai Delivery in Cape Town. It started with a practical problem: keeping everyone on the same plan as an event moves from quote to kitchen to client."
    >
      <section aria-labelledby="founder-story" className={visitorSection + " grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:gap-14"}>
        <div>
          <VisitorSectionHeading
            id="founder-story"
            eyebrow="Our story"
            title="It started with a spit braai."
            description="In 2013, Bobby Nicholson was emceeing a Cape Town event when an idea stuck: why not make it easy to order a spit braai that arrived ready to serve? He teamed up with a chef, and Spit Braai Delivery began."
          />
          <div className="max-w-xl space-y-4 leading-relaxed text-[var(--linen-600)]">
            <p>Once the bookings came in, the work behind each event became just as important as the food. A guest count changes. The kitchen needs to know what to prep. The delivery team needs the latest address and timing. The client needs an answer without waiting for someone to chase it down.</p>
            <p>That is the problem CateringMS was built to solve: give the people quoting, prepping, packing, delivering and closing out an event one place to see the current plan and what comes next.</p>
          </div>
          <a href={storySource} className={visitorLink + " mt-4"}><span className="underline">Read the original Spit Braai Delivery story</span><ArrowRight size={16} className="shrink-0" aria-hidden="true" /></a>
        </div>
        <figure className="overflow-hidden rounded-2xl border border-[var(--linen-200)] bg-white">
          <Image src="/marketing/spit-braai-bobby-nicholson.jpg" alt="Bobby Nicholson in the photo published with the original Spit Braai Delivery story" width={300} height={201} unoptimized className="h-auto w-full" />
          <figcaption className="px-5 py-4 text-sm leading-relaxed text-[var(--linen-600)]">
            <span className="block font-bold text-[var(--ink-950)]">Bobby Nicholson</span>
            Co-founder of Spit Braai Delivery. Photo from the original company story.
          </figcaption>
        </figure>
      </section>
      <div className="border-y border-[var(--linen-200)] bg-[var(--linen-100)]">
        <section aria-labelledby="about-team" className={visitorSection}>
          <VisitorSectionHeading id="about-team" eyebrow="The people behind it" title="Catering experience meets software." description="The product story starts with the people doing the work and the handoffs they had to get right." />
          <div className="grid gap-4 sm:grid-cols-2">
            <article className={visitorCard}>
              <h3 className="font-display text-xl font-bold">The catering team</h3>
              <p className="mt-3 leading-relaxed text-[var(--linen-600)]">Callum Rogers joined Spit Braai Delivery in 2014 to work with customers. Alongside the chefs and delivery crews, that side of the business shows why a good client experience depends on everyone having the latest event details.</p>
              <Link href="/#product-tour" className={visitorLink + " mt-3"}>Watch the team walkthrough<ArrowRight size={16} className="shrink-0" aria-hidden="true" /></Link>
            </article>
            <article className={visitorCard}>
              <h3 className="font-display text-xl font-bold">Skylight Digital</h3>
              <p className="mt-3 leading-relaxed text-[var(--linen-600)]">CateringMS is a product of Skylight Digital. It brings quoting, kitchen prep and stock, delivery, and client updates into a shared workflow designed for catering businesses.</p>
              <Link href="/features" className={visitorLink + " mt-3"}>Explore the workflow<ArrowRight size={16} aria-hidden="true" /></Link>
            </article>
          </div>
        </section>
      </div>
      <div className={visitorContainer + " py-8 sm:py-12"}>
        <div className="flex flex-col items-center rounded-2xl border border-[var(--linen-200)] bg-white px-4 py-6 text-center">
          <div className="relative aspect-[3.65/1] w-full max-w-sm overflow-hidden">
            <Image src="/cateringms-full-logo.png" alt="CateringMS. Always in the loop." width={1672} height={941} unoptimized className="absolute left-0 top-1/2 h-auto w-full -translate-y-1/2" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[var(--linen-600)]">A product of Skylight Digital</p>
        </div>
      </div>
    </MarketingPage>
  );
}
