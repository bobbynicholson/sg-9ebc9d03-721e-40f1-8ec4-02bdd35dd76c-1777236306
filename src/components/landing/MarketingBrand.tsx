import type { ReactNode } from "react";
import Link from "next/link";
import style from "./CateringHomeBrand.module.css";
export const TRIAL_PATH = "/company-signup";
export const DEMO_REQUEST_PATH = "/contact?subject=demo#contact-form";
export const HOW_TO_PATH = "/page/how-to";
export function MarketingBrand({ children }: { children: ReactNode }) {
  return <div className={"font-body min-h-screen " + style.root}>{children}</div>;
}
export function LeadButtons({ dark = false }: { dark?: boolean }) {
  return <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
    <Link href={TRIAL_PATH} className={style.primary + " inline-flex min-h-12 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold sm:w-auto"}>Start free trial</Link>
    <Link href={DEMO_REQUEST_PATH} className={"inline-flex min-h-12 w-full items-center justify-center rounded-xl border px-5 text-sm font-semibold sm:w-auto " + (dark ? "border-white/40 text-white hover:bg-white/10" : "border-stone-300 bg-white text-stone-900 hover:bg-stone-100")}>Book a live demo</Link>
  </div>;
}
