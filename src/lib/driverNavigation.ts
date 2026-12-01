/**
 * Shared driver navigation helper.
 *
 * Builds a Google Maps directions URL with origin + destination so the
 * driver lands inside Google Maps with a real route already drawn from
 * the kitchen to the venue. It requires an explicit origin so the phone's
 * current location cannot be substituted silently.
 *
 * Prefer exact coordinates so Google cannot resolve a same-named address
 * in another country. Never rely on device GPS as the route origin.
 * Both points require exact coordinates; address labels are not used to
 * resolve directions because that can select a same-named place elsewhere.
 */

import { formatMapCoordinates } from "@/lib/mapCoordinates";

export interface NavOrigin {
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
}

export interface NavDestination {
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
}

function formatPoint(p: { lat?: number | null; lng?: number | null; address?: string | null }): string | null {
  // Do not send ambiguous address-only directions. Exact pins prevent
  // Google Maps from choosing a same-named place in another country.
  return formatMapCoordinates(p.lat, p.lng);
}

export function buildNavigationUrl(destination: NavDestination, origin?: NavOrigin): string | null {
  const dest = formatPoint(destination);
  const orig = origin ? formatPoint(origin) : null;
  // Omitting origin makes Google Maps silently start from the phone's
  // current location. Require the kitchen/dispatch point instead.
  if (!dest || !orig) return null;
  const params = new URLSearchParams({ api: "1", travelmode: "driving" });
  if (dest) params.set("destination", dest);
  if (orig) params.set("origin", orig);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function openNavigation(destination: NavDestination, origin?: NavOrigin): boolean {
  if (typeof window === "undefined") return false;
  const url = buildNavigationUrl(destination, origin);
  if (!url) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}
