/** Shared sign-in and onboarding shell for platform and white-label tenants. */
import Link from "next/link";
import Head from "next/head";
import { ChefHat, CheckCircle2 } from "lucide-react";

import type { CSSProperties } from "react";
import { foregroundForHex, hexToRgbTriplet } from "@/lib/branding/applyBranding";
import { configuredBrandColors, DEFAULT_PALETTE, resolveBrandPalette } from "@/lib/branding/themePalette";
import { useBrandingRow } from "@/lib/branding/useBranding";
import brand from "@/components/landing/CateringHomeBrand.module.css";
import { PlatformLogo } from "@/components/landing/PlatformLogo";
const DEFAULT_PILLS = ["Quotes & invoices", "Live delivery tracking", "Online payments"];

function PlatformLockup() {
  return (
    <span className="portal-auth-platform-lockup inline-flex items-center gap-2.5 rounded-lg bg-white px-3 py-2">
      <PlatformLogo />
    </span>
  );
}

interface AuthShellProps {
  children: React.ReactNode;
  headline?: string;
  subcopy?: string;
  brandName?: string;
  brandLogoUrl?: string | null;
  accent?: string;
  /** Kept for existing tenant configuration compatibility. */
  accentTo?: string;
  pills?: string[];
  footerNote?: React.ReactNode;
  /** Use the public CateringMS palette on a company entry page. */
  platformPalette?: boolean;
  /** The form supplies the page heading; the brand panel is supporting copy. */
  formHasTitle?: boolean;
}

export function AuthShell({
  children,
  headline = "Run your whole catering business in one place.",
  subcopy = "From first enquiry to final plate, keep quotes, kitchen work, delivery and payments connected.",
  brandName: nameOverride,
  brandLogoUrl: logoOverride,
  accent: primaryOverride,
  accentTo: secondaryOverride,
  pills = DEFAULT_PILLS,
  footerNote,
  formHasTitle = false,
  platformPalette = false,
}: AuthShellProps) {
  const row = useBrandingRow();
  const brandName = nameOverride ?? row?.companyName ?? "CateringMS";
  const brandLogoUrl = logoOverride === undefined ? row?.logoUrl : logoOverride;
  const palette = platformPalette
    ? resolveBrandPalette()
    : resolveBrandPalette({ primaryColor: primaryOverride ?? row?.primaryColor, secondaryColor: secondaryOverride ?? row?.secondaryColor, accentColor: row?.accentColor });
  const accent = palette.primary;
  const custom = platformPalette ? { primary: null, secondary: null, accent: null } : configuredBrandColors(row);
  const hasCustomPrimary = palette.primary !== DEFAULT_PALETTE.primary;
  const isCustom = palette.primary !== DEFAULT_PALETTE.primary || palette.secondary !== DEFAULT_PALETTE.secondary || Boolean(custom.primary || custom.secondary || custom.accent);
  const themeStyle = {
    "--brand-primary": palette.primary, "--brand-secondary": palette.secondary, "--brand-accent": palette.accent,
    "--brand-highlight": palette.highlight, "--brand-primary-rgb": hexToRgbTriplet(palette.primary),
    "--brand-secondary-rgb": hexToRgbTriplet(palette.secondary), "--brand-accent-rgb": hexToRgbTriplet(palette.accent),
    "--primary-foreground": foregroundForHex(palette.primary),
    "--brand-primary-hover": hasCustomPrimary ? palette.primary : "var(--ember-700)",
    "--brand-link": hasCustomPrimary ? "color-mix(in srgb, var(--brand-primary) 40%, var(--ink-950))" : "var(--ember-700)",
    ...(platformPalette ? { "--brand-font-display": "var(--font-body)", "--brand-font-body": "var(--font-body)" } : {}),
  } as CSSProperties;
  const BrandHeadline = formHasTitle ? "p" : "h1";
  const platformIdentity = !brandLogoUrl && brandName === "CateringMS";
  const LogoChip = ({ size }: { size: "lg" | "sm" }) => {
    const box = size === "lg" ? "h-11 w-11 rounded-2xl" : "h-10 w-10 rounded-xl portal-brand-mobile-logo";
    const img = size === "lg" ? "h-9 w-9" : "h-8 w-8";
    const icon = size === "lg" ? "h-6 w-6" : "h-5 w-5";
    return (
      <div className={`flex shrink-0 items-center justify-center ${box}`} style={{ backgroundColor: accent }}>
        {brandLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brandLogoUrl} alt={brandName} className={`${img} rounded-lg object-contain`} />
        ) : (
          <ChefHat className={`${icon} text-white`} aria-hidden="true" />
        )}
      </div>
    );
  };

  return (
    <>
    <Head>
      <title>{`${brandName} | Workspace access`}</title>
    </Head>
    <div className={brand.root + " portal-auth-intro min-h-screen lg:grid lg:grid-cols-2" + (platformPalette ? " portal-auth-platform-palette" : "")} style={themeStyle} data-auth-custom={isCustom ? "" : undefined}>
      <section className="portal-brand-band relative hidden min-h-screen flex-col justify-between p-10 text-white lg:flex xl:p-14">
        <span aria-hidden="true" className="portal-brand-rule absolute inset-x-0 top-0 h-[3px]" />
        <div className="flex items-center gap-3">
          {platformIdentity ? <PlatformLockup /> : <><LogoChip size="lg" /><span className="truncate font-display text-2xl font-semibold tracking-tight">{brandName}</span></>}
        </div>

        <div className="my-12 max-w-xl">
          <p className="mb-5 text-sm font-semibold uppercase tracking-[0.16em]" style={{ color: "color-mix(in srgb, var(--brand-accent) 65%, white)" }}>
            Workspace access
          </p>
          <BrandHeadline className="text-balance font-display text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">
            {headline}
          </BrandHeadline>
          <p className="mt-5 max-w-lg text-pretty text-lg leading-relaxed text-[var(--ink-200)]">{subcopy}</p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {pills.map((pill) => (
              <li key={pill} className="flex items-center gap-2.5 text-sm text-stone-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "color-mix(in srgb, var(--brand-accent) 65%, white)" }} aria-hidden="true" />
                {pill}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-sm text-[var(--ink-300)]">
          {footerNote ?? `© ${new Date().getFullYear()} ${brandName}`}
        </p>
      </section>

      <main
        className="portal-brand-canvas flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6 lg:px-10"
        style={{
          paddingTop: "max(2.5rem, env(safe-area-inset-top, 2.5rem))",
          paddingBottom: "max(2.5rem, env(safe-area-inset-bottom, 2.5rem))",
        }}
      >
        <div className="portal-brand-mobile mb-6 flex w-full max-w-md items-center gap-2.5 lg:hidden">
          {platformIdentity ? <PlatformLockup /> : <><LogoChip size="sm" /><span className="max-w-[60vw] truncate font-display text-xl font-semibold tracking-tight text-stone-900">{brandName}</span></>}
        </div>

        {children}

        <footer className="mt-7 flex w-full max-w-md flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-[var(--linen-200)] pt-3 text-xs text-[var(--linen-600)]">
          <span>© {new Date().getFullYear()} {brandName}</span>
          <Link href="/privacy" className="inline-flex min-h-11 items-center rounded font-semibold text-[var(--brand-link)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Privacy Policy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center rounded font-semibold text-[var(--brand-link)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Terms &amp; Conditions</Link>
        </footer>
      </main>
    </div>
    </>
  );
}
