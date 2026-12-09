import { isPlatformThemeRoute, resolveBrandPalette } from "@/lib/branding/themePalette";
import { useEffect, useLayoutEffect, useState } from "react";
import { PlatformLogo } from "@/components/landing/PlatformLogo";
import { Building2, LoaderCircle } from "lucide-react";
import { useAuth } from "@/contexts/authContextCore";
import { useBrandingRow } from "@/lib/branding/useBranding";
import { readBrandingCache, readBrandingCacheForSlug } from "@/lib/branding/store";
import type { InitialBranding } from "@/lib/branding/serverBrandingForSlug";
import { useRouter } from "next/router";
import { getTenantSlugFromPathname } from "@/lib/tenantRoute";

// Keep server output deterministic, but resolve local branding before the
// browser paints the first loading frame.
const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function readStartupBranding(slug: string, isPlatformRoute: boolean) {
  if (typeof window === "undefined" || isPlatformRoute) return null;
  if (slug) {
    const bySlug = readBrandingCacheForSlug(slug);
    if (bySlug) return bySlug;
  }

  try {
    const snapshot = JSON.parse(window.localStorage.getItem("cms-auth-snapshot-v1") || "null") as {
      savedAt?: number;
      company?: Record<string, string | null | undefined> | null;
      user?: { company_slug?: string | null } | null;
    } | null;
    if (!snapshot?.company || !snapshot.savedAt || Date.now() - snapshot.savedAt > 24 * 60 * 60 * 1000) return null;

    const company = snapshot.company;
    const companySlug = company.slug || snapshot.user?.company_slug || null;
    if (slug && companySlug !== slug) return null;

    const cached = company.id ? readBrandingCache(company.id) : null;
    if (cached && (!slug || cached.slug === slug)) return cached;

    if (!company.id) return null;
    return {
      id: company.id,
      slug: companySlug,
      companyName: company.company_name || null,
      logoUrl: company.logo_url || null,
      primaryColor: company.primary_color || null,
      secondaryColor: company.secondary_color || null,
      accentColor: company.accent_color || null,
      fontBody: null,
      fontDisplay: null,
    };
  } catch {
    return null;
  }
}

function initials(value: string): string {
  return value.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "C";
}

/** One lightweight, tenant-aware launch screen for auth checks and app navigation. */
export function PwaLoadingScreen({
  initialBranding,
  message = "Getting your workspace ready",
  variant = "screen",
}: {
  initialBranding?: InitialBranding | null;
  message?: string;
  variant?: "screen" | "inline";
}) {
  const router = useRouter();
  const { company } = useAuth();
  const liveBrand = useBrandingRow();
  const path = router.asPath || router.pathname || "";
  const slug = getTenantSlugFromPathname(path);
  const platform = isPlatformThemeRoute(path);
  const publicEntry = path.startsWith("/auth/") || path.startsWith("/company-signup") || /\/login(?:[?#]|$)/.test(path);
  const [cachedBrand, setCachedBrand] = useState<ReturnType<typeof readBrandingCacheForSlug>>(null);
  const [logoLoaded, setLogoLoaded] = useState(false);

  useClientLayoutEffect(() => {
    setCachedBrand(readStartupBranding(slug, platform));
  }, [slug, platform]);

  const matchesSlug = (candidate?: { slug?: string | null } | null) =>
    Boolean(!platform && candidate && (!slug || candidate.slug === slug));
  const live = matchesSlug(liveBrand) ? liveBrand : null;
  const cached = matchesSlug(cachedBrand) ? cachedBrand : null;
  const companyMatches = !platform && (!slug || company?.slug === slug);
  const hasLiveBrand = Boolean(live);
  const name = (hasLiveBrand ? live?.companyName : null) ||
    (matchesSlug(initialBranding) ? initialBranding?.companyName : null) ||
    cached?.companyName || (companyMatches ? company?.company_name : null) || "CateringMS";
  const logo = hasLiveBrand
    ? live?.logoUrl || null
    : (matchesSlug(initialBranding) ? initialBranding?.logoUrl : null) || cached?.logoUrl ||
      (companyMatches ? company?.logo_url : null) || null;
  const themeRow = live ?? (matchesSlug(initialBranding) ? initialBranding : null) ?? cached ??
    (companyMatches && company ? { primaryColor: company.primary_color, secondaryColor: company.secondary_color, accentColor: company.accent_color } : null);
  const accent = resolveBrandPalette(publicEntry ? undefined : themeRow).primary;
  const isInline = variant === "inline";
  const platformIdentity = !logo && name === "CateringMS";
  const showPlatformLogo = platformIdentity || publicEntry;

  useEffect(() => setLogoLoaded(false), [logo]);

  return (
    <main
      role="status"
      aria-live="polite"
      aria-label={`${message} for ${name}`}
      className={isInline
        ? "relative isolate flex min-h-[17rem] w-full items-center justify-center overflow-hidden rounded-xl bg-slate-50 px-6 py-10 text-slate-950"
        : "fixed inset-0 z-[120] flex min-h-[100svh] items-center justify-center overflow-hidden bg-slate-50 px-6 text-slate-950"}
      style={isInline ? undefined : {
        paddingTop: "max(1.5rem, env(safe-area-inset-top))",
        paddingRight: "max(1.5rem, env(safe-area-inset-right))",
        paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
        paddingLeft: "max(1.5rem, env(safe-area-inset-left))",
      }}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1" style={{ backgroundColor: accent }} />
      <div className="relative flex w-full max-w-xs flex-col items-center text-center">
        {showPlatformLogo ? (
          <PlatformLogo large />
        ) : <div className="relative flex h-[4.75rem] w-[4.75rem] items-center justify-center overflow-hidden rounded-[1.4rem] border border-slate-200 bg-white shadow-sm">
          <span
            aria-hidden="true"
            className={`absolute inset-0 flex items-center justify-center text-lg font-semibold transition-opacity ${logoLoaded ? "opacity-0" : "opacity-100"}`}
            style={{ color: accent }}
          >
            {logo ? initials(name) : <Building2 className="h-7 w-7" strokeWidth={1.8} />}
          </span>
          {logo && (
            // Company logos may be stored on customer-owned HTTPS hosts; bypass Next image optimization here.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logo}
              alt=""
              width={76}
              height={76}
              loading="eager"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-contain p-2"
              onLoad={() => setLogoLoaded(true)}
              onError={() => setLogoLoaded(false)}
            />
          )}
        </div>}
        {!platformIdentity && <h1 className="mt-5 max-w-full truncate text-xl font-semibold tracking-tight text-slate-900">{name}</h1>}
        <p className={(platformIdentity ? "mt-4" : "mt-1") + " text-sm text-slate-600"}>{message}</p>
        <LoaderCircle className="mt-6 h-5 w-5 animate-spin motion-reduce:animate-none" style={{ color: accent }} aria-hidden="true" />
      </div>
    </main>
  );
}
