import { getTenantSlugFromPathname } from "@/lib/tenantRoute";

/** Frontend-only palette. Company colours always take precedence per channel. */
export const DEFAULT_PALETTE: Readonly<{ primary: string; secondary: string; accent: string }> = {
  primary: "#c8500f", // Approved ember-600: default primary action.
  secondary: "#4bb102",
  accent: "#fbd301",
};

export const EXISTING_COMPANY_PALETTE = { primary: "#d97706", secondary: "#ea580c", accent: "#f59e0b" } as const;

export const CATERINGMS_EMBER_HOVER = "#a9410b";
export const CATERINGMS_INK = "#01191d";
export const CATERINGMS_LINEN = "#faf8f4";
export const CATERINGMS_ORANGE = "#fd5100";

// Original database-insert defaults, not a branding choice. The Branding UI
// saves all three channels when someone explicitly chooses this same pair.
export const LEGACY_COMPANY_DEFAULT = { primary: "#3b82f6", secondary: "#10b981" } as const;

export type StoredColors = {
  primaryColor?: string | null;
  secondaryColor?: string | null;
  accentColor?: string | null;
};

export function normalizeBrandColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return "#" + hex;
  if (/^[0-9a-f]{3}$/.test(hex)) return "#" + Array.from(hex, c => c + c).join("");
  return null;
}

export function configuredBrandColors(row?: StoredColors | null) {
  const primary = normalizeBrandColor(row?.primaryColor);
  const secondary = normalizeBrandColor(row?.secondaryColor);
  const accent = normalizeBrandColor(row?.accentColor);
  const seeded = primary === LEGACY_COMPANY_DEFAULT.primary
    && secondary === LEGACY_COMPANY_DEFAULT.secondary && !accent;
  return { primary: seeded ? null : primary, secondary: seeded ? null : secondary, accent };
}

export function resolveBrandPalette(row?: StoredColors | null) {
  const { primary, secondary, accent } = configuredBrandColors(row);
  return {
    primary: primary ?? DEFAULT_PALETTE.primary,
    secondary: secondary ?? DEFAULT_PALETTE.secondary,
    accent: accent ?? DEFAULT_PALETTE.accent,
    highlight: primary ?? CATERINGMS_ORANGE,
  };
}

export function resolveExistingCompanyPalette(row?: StoredColors | null) {
  const primary = normalizeBrandColor(row?.primaryColor) ?? EXISTING_COMPANY_PALETTE.primary;
  return { primary, secondary: normalizeBrandColor(row?.secondaryColor) ?? EXISTING_COMPANY_PALETTE.secondary, accent: normalizeBrandColor(row?.accentColor) ?? EXISTING_COMPANY_PALETTE.accent, highlight: primary };
}

export function isCompanyThemeRoute(pathname: string) {
  const path = pathname.split(/[?#]/)[0];
  if (isPlatformThemeRoute(path)) return false;
  if (getTenantSlugFromPathname(path)) return true;
  return /^\/(?:admin|team-portal|client-portal|client|account|subscription|order|c|q|pay)(?:\/|$)/.test(path)
    || /^\/terms\/[^/]+\/?$/.test(path)
    || /^\/(?!auth\/|page\/|api\/)[^/]+\/(?:login(?:\/|$)|client\/login(?:\/|$)|q\/|c\/order\/|pay\/i\/)/.test(path);
}

export function resolveCompanyPalette(company?: { primary_color?: string | null; secondary_color?: string | null; accent_color?: string | null } | null) {
  return resolveBrandPalette({
    primaryColor: company?.primary_color,
    secondaryColor: company?.secondary_color,
    accentColor: company?.accent_color,
  });
}

/** These are global owner routes, not the tenant a platform owner last viewed. */
export function isPlatformThemeRoute(pathname: string) {
  return /^\/(?:admin\/platform|super-admin)(?:[/?#]|$)/.test(pathname);
}

/** Only use company context carried by a local sign-in destination. */
export function tenantSlugFromLoginRedirect(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "";
  const slug = getTenantSlugFromPathname(value);
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(slug) ? slug.toLowerCase() : "";
}
