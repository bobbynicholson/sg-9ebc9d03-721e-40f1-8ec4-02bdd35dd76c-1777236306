import Link from "next/link";
import brand from "../CateringHomeBrand.module.css";
import layout from "./HomeLayout.module.css";
import { LeadButtons } from "../MarketingBrand";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/motion/Reveal";
import {
  IMG,
  Photo,
  amberBtn,
  heroOutlineBtn,
} from "./shared";

const ASSURANCES = [
  "No credit card required",
  "Cancel anytime",
  "14-day free trial",
  "Dedicated support included",
];

export function FinalCtaSection({ branded = false }: { branded?: boolean } = {}) {
  if (branded) return <section className={layout.section}><div className={layout.container}><div className="grid overflow-hidden rounded-[24px] bg-[#fff3ea] md:grid-cols-[1.1fr_.9fr]"><div className="self-center p-6 sm:p-10"><h2 className="font-display text-3xl font-bold md:text-4xl">Get every event under control.</h2><p className="mb-6 mt-3 text-[#5e5850]">Start your free trial, or book a live demo and we will show you around.</p><LeadButtons /></div><Photo src={IMG.cta} alt="" className="min-h-44" sizes="(min-width: 768px) 50vw, 100vw" /></div></div></section>;
  return (
    <section className="px-4 pb-20 md:pb-24">
      <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-stone-950 px-6 py-16 text-center shadow-2xl sm:px-12 md:py-20">
        {/* Warm food photo wash behind the banner (decorative, hidden from AT) */}
        <Photo
          src={IMG.cta}
          alt=""
          gradient="from-amber-700 via-stone-900 to-stone-950"
          className="absolute inset-0"
          sizes="100vw"
        />
        <div className="absolute inset-0 bg-stone-950/70" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_0%,rgba(245,158,11,0.28),transparent)]" />

        <div className="relative mx-auto max-w-3xl">
          <h2 className="text-balance font-display text-3xl font-medium tracking-tight text-white sm:text-4xl md:text-5xl">
            Let&apos;s make your next event effortless
          </h2>
          <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-stone-200 sm:text-xl">
            Join catering businesses running
            profitable, scalable operations - without being trapped in the day-to-day.
          </p>

          <div className="mx-auto mt-9 flex max-w-md flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
            <Button
              asChild
              size="lg"
              className={`group w-full px-9 sm:w-auto ${amberBtn} ${branded ? brand.primary : ""}`}
            >
              <Link href={branded ? "/company-signup" : "/contact"}>
                {branded ? "Start free trial" : "Talk to our team"}
                <ArrowRight className="h-5 w-5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className={`px-9 ${heroOutlineBtn}`}
            >
              <Link href={branded ? "/contact#subject" : "/demo"}>{branded ? "Book a live demo" : "Explore the demo"}</Link>
            </Button>
          </div>

          {!branded && <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-stone-300">
            {ASSURANCES.map((item) => (
              <div key={item} className="flex items-center gap-2">
                <Check className="h-4 w-4 flex-shrink-0 text-amber-400" />
                <span>{item}</span>
              </div>
            ))}
          </div>}
        </div>
      </Reveal>
    </section>
  );
}
