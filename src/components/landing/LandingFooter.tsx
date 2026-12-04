import { useContext } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUp, ChefHat, MapPin, Phone } from "lucide-react";
import { AuthContext } from "@/contexts/authContextCore";
import { useBrandingRow } from "@/lib/branding/useBranding";
import { CateringMark } from "@/components/CateringMark";
import { visitorContainer } from "./VisitorGuide";
import brand from "./CateringHomeBrand.module.css";

const PHONE_DISPLAY = "+27 83 652 5755";
const PHONE_TEL = "+27836525755";
const focus = "rounded-sm outline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--footer-focus,var(--brand-accent))]";
const footerLink = focus + " inline-flex min-h-11 items-center leading-snug text-[color:var(--footer-reading-text,var(--ink-200))] underline-offset-4 hover:text-[color:var(--footer-link-hover,white)] hover:underline";

export function LandingFooter({
  branded = false,
  className = "",
  displayName: nameOverride,
  logoUrl: logoOverride,
  isWhiteLabeled: whiteLabelOverride,
  regionPrefix = "",
}: {
  branded?: boolean;
  className?: string;
  displayName?: string;
  logoUrl?: string | null;
  isWhiteLabeled?: boolean;
  regionPrefix?: "" | "us" | "uk" | "eu";
}) {
  const auth = useContext(AuthContext);
  const row = useBrandingRow();
  const tenant = auth?.user?.company_id && row?.id === auth.user.company_id ? row : null;
  const displayName = nameOverride ?? tenant?.companyName ?? "CateringMS";
  const logoUrl = logoOverride !== undefined ? logoOverride : tenant?.logoUrl;
  const isWhiteLabeled = whiteLabelOverride ?? Boolean(tenant && (displayName !== "CateringMS" || logoUrl));
  const signedFooter = branded && !isWhiteLabeled;
  const year = new Date().getFullYear();
  const homeHref = regionPrefix ? `/${regionPrefix}` : "/";
  const pricingHref = regionPrefix ? `/${regionPrefix}/pricing` : "/pricing";
  const columns = [
    { title: "Product", links: [
      ["Features", "/features"],
      ["Pricing", pricingHref],
      [branded ? "Book a live demo" : "Book a demo", "/demo"],
      ["Security", "/security"],
    ] },
    ...(branded ? [{ title: "How-to", links: [
      ["Video library", "/page/how-to#video-library"],
      ["Written guides", "/page/how-to#written-guides"],
      ["Support", "/support"],
    ] }] : []),
    { title: "Company", links: [
      ...(branded ? [["About", "/page/about"], ["Regions", "/page/regions"]] : [["Support", "/support"]]),
      ["Blog", "/blog"],
      ["Contact", "/contact"],
      ["Talk to sales", branded ? "/contact?subject=sales#contact-form" : "/contact"],
    ] },
    { title: "Legal", links: [
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ...(branded ? [["Cookies", "/page/cookies"]] : []),
    ] },
  ];

  return (
    <footer id="site-footer" className={"scroll-mt-24 border-t " + (signedFooter ? brand.footerSignature + " " : "border-[var(--ink-800)] bg-[var(--brand-ink,#01191D)] text-[var(--ink-200)] ") + className}>
      <div className={visitorContainer + (signedFooter ? " py-6 sm:py-10 lg:py-11" : " py-8 sm:py-10 lg:py-11")}>
        {signedFooter && (
          <div className={brand.footerSpotlight + " hidden sm:flex mb-6 flex-wrap items-center justify-between gap-x-8 gap-y-3 rounded-2xl border px-4 py-4 sm:mb-10 sm:gap-y-4 sm:px-7 sm:py-6"}>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <div className={brand.footerStageLine} aria-hidden="true"><span /><span /><span /></div>
                <p className="text-xs font-bold uppercase tracking-widest text-[var(--brand-accent)]">Learn CateringMS</p>
              </div>
              <p className="mt-2 max-w-xl font-display text-2xl font-bold leading-tight tracking-tight text-white max-sm:text-xl sm:text-3xl">Get your whole team up to speed.</p>
              <p className="mt-1.5 hidden text-sm leading-relaxed text-[var(--ink-200)] sm:block">Watch a quick demo or follow a step-by-step guide.</p>
            </div>
            <Link href="/page/how-to#video-library" className={focus + " group inline-flex min-h-11 min-w-0 max-w-full items-center gap-2.5 rounded-lg border border-white/50 bg-white px-4 py-2 text-sm font-bold text-[var(--ink-950)] hover:bg-[var(--green-50)] focus-visible:outline-white max-sm:w-full max-sm:justify-between"}><span>Explore how-to guides</span><ArrowRight size={17} aria-hidden="true" className="shrink-0 text-[var(--green-700)]" /></Link>
          </div>
        )}
        {signedFooter && <Link href="/page/how-to#video-library" className={focus + " mb-5 flex min-h-12 min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--ink-800)] bg-[var(--ink-900)] px-3.5 py-3 text-sm font-bold text-white sm:hidden"}>
          <span>Explore how-to guides</span><ArrowRight size={18} aria-hidden="true" className="shrink-0 text-[var(--brand-accent)]" />
        </Link>}
        <div className={"grid lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2.6fr)] lg:items-start lg:gap-10 xl:gap-16 " + (signedFooter ? "gap-5 sm:gap-7" : "gap-7")}>
          <div className="min-w-0">
            {signedFooter ? (
              <div>
                <Link href={homeHref} aria-label="CateringMS home" className={focus + " inline-flex min-h-11 items-center gap-2"}>
                  <span className={brand.ringMark} aria-hidden="true" /><span className={brand.publicHeaderWordmark} aria-hidden="true" />
                </Link>
                <p className="mt-0.5 text-sm font-semibold text-[var(--linen-600)]">Always in the loop.</p>
              </div>
            ) : (
              <Link href={homeHref} className={focus + " inline-flex max-w-full items-center gap-2"}>
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="" className="h-9 max-w-[7rem] shrink-0 object-contain" />
                ) : isWhiteLabeled ? (
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary">
                    <ChefHat aria-hidden="true" className="size-5 text-primary-foreground" />
                  </span>
                ) : (
                  <CateringMark className="size-9 shrink-0" />
                )}
                <span className="min-w-0 break-words font-display text-xl font-bold leading-tight text-white">{displayName}</span>
              </Link>
            )}
            {!signedFooter && <p className="mt-3 max-w-sm text-sm leading-relaxed text-[var(--ink-200)]">
              {isWhiteLabeled ? "Catering management for quotes, kitchen prep, delivery and payments." : branded ? "From kitchen to client and back." : "Quote, plan, deliver and get paid from one platform."}
            </p>}
            {!isWhiteLabeled && (
              <address className={signedFooter ? "mt-2 text-sm not-italic sm:mt-3" : "mt-3 text-sm not-italic"}>
                <a href={`tel:${PHONE_TEL}`} className={footerLink + " gap-2.5"}>
                  <Phone aria-hidden="true" className={"size-4 shrink-0 " + (signedFooter ? "text-[var(--brand-link)]" : "text-[var(--brand-accent)]")} />
                  {PHONE_DISPLAY}
                </a>
                <p className={"flex items-start gap-2.5 leading-relaxed " + (signedFooter ? "" : "mt-1")}>
                  <MapPin aria-hidden="true" className={"mt-0.5 size-4 shrink-0 " + (signedFooter ? "text-[var(--brand-link)]" : "text-[var(--brand-accent)]")} />
                  <span>17 Swalle Street, Golden Acre, South Africa</span>
                </p>
              </address>
            )}
          </div>

          <nav aria-label="Footer navigation" className={"min-w-0 grid-cols-2 " + (signedFooter ? "grid gap-x-4 gap-y-4 sm:grid-cols-4 sm:gap-x-6 sm:gap-y-3 lg:gap-x-8" :  "grid gap-x-5 gap-y-5 border-t border-white/15 pt-5 sm:gap-x-7 lg:border-0 lg:pt-1 " + (branded ? "sm:grid-cols-4" : "sm:grid-cols-3"))}>
            {columns.map(({ title, links }) => (
              <div key={title} className="min-w-0">
                <h2 className={"mb-1 font-display text-base font-bold tracking-tight " + (signedFooter ? "border-b border-[var(--footer-divider)] pb-2 text-[var(--ink-950)] max-sm:text-sm sm:pb-3" : "text-white")}>{title}</h2>
                <ul className="text-sm">
                  {links.map(([label, href]) => (
                    <li key={label}>
                      <Link href={href} className={signedFooter ? footerLink + " w-full py-2 hover:underline" : footerLink + " lg:min-h-9"}>{label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {!isWhiteLabeled && !branded && (
          <div className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/15 bg-white/[0.04] p-4 sm:px-6">
            <div>
              <p className="font-display text-lg font-bold text-white">Ready to win your next booking?</p>
              <p className="mt-1 text-sm">Talk with our team about workspace setup and trial options.</p>
            </div>
            <Link href="/contact" className={focus + " inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-[var(--brand-primary-hover)]"}>
              Talk to our team <ArrowRight aria-hidden="true" size={16} />
            </Link>
          </div>
        )}

        <div className={"flex flex-wrap items-center justify-between gap-x-6 text-sm sm:mt-8 " + (signedFooter ? "mt-4 gap-y-1 border-t border-[var(--footer-divider)] pt-3 text-[var(--linen-600)] sm:gap-y-2 sm:pt-5" : "mt-6 gap-y-2 border-t border-white/15 pt-5 text-[var(--ink-300)]")}>
          <p>&copy; {year} {displayName}{!isWhiteLabeled && <><span aria-hidden="true"> &middot; </span><span>A product of Skylight Digital</span></>}</p>
          {isWhiteLabeled ? (
            <a href="https://cateringms.com" target="_blank" rel="noopener noreferrer" className={footerLink + " gap-1.5"}>
              <CateringMark className="size-4 shrink-0" />
              Powered by CateringMS
            </a>
          ) : (
            signedFooter ? (
              <a href="#" className={footerLink + " gap-2"}><ArrowUp aria-hidden="true" size={16} /> Back to top</a>
            ) : <p>Made for catering teams</p>
          )}
        </div>
      </div>
    </footer>
  );
}
