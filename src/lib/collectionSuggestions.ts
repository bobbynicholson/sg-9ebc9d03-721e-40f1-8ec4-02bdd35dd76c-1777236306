type CollectionVenue = { venue_address?: string | null; venue_lat?: number | null; venue_lng?: number | null };
type Stop = { key: string; at: string; text: string; venue: CollectionVenue; driverId?: string | null };
export type CollectionSuggestion = {
  key: string; at: string; text: string;
  kind: "route" | "nearby" | "other";
  detail?: string;
  nextStopAt?: string;
  driverId?: string;
};

const nearKm = 5;
const rad = (value: number) => value * Math.PI / 180;
function point(venue: CollectionVenue) {
  const { venue_lat: lat, venue_lng: lng } = venue;
  return typeof lat === "number" && typeof lng === "number"
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
}
function distance(a: NonNullable<ReturnType<typeof point>>, b: NonNullable<ReturnType<typeof point>>) {
  const h = Math.sin(rad(a.lat - b.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(a.lng - b.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function distanceBetweenVenues(a: CollectionVenue, b: CollectionVenue): number | undefined {
  const normalize = (value?: string | null) => value?.trim().toLowerCase().replace(/\s+/g, " ");
  const exact = normalize(a.venue_address);
  if (exact && exact === normalize(b.venue_address)) return 0;
  const first = point(a), second = point(b);
  return first && second ? distance(first, second) : undefined;
}
export function nearbyCollectionVenue(a: CollectionVenue, b: CollectionVenue) {
  const km = distanceBetweenVenues(a, b);
  return km !== undefined && km <= nearKm;
}

export function pickupDateForSuggestion(at: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(at));
  const get = (key: string) => parts.find(p => p.type === key)?.value;
  return [get("year"), get("month"), get("day")].join("-");
}

/** Compare consecutive known stops for the same driver on the same local day.
 *  Extra distance is straight-line geometry, not driving distance or availability.
 */
export function buildCollectionSuggestions(target: CollectionVenue, candidates: Stop[], timeZone: string, now = Date.now()): CollectionSuggestion[] {
  const upcoming = candidates.filter(stop => Date.parse(stop.at) > now)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.key.localeCompare(b.key));
  const routes: Array<{ result: CollectionSuggestion; extra: number; bufferMinutes: number }> = [];
  const used = new Set<string>();
  const targetPoint = point(target);
  const previous = new Map<string, Stop>();
  if (targetPoint) for (const stop of upcoming) {
    if (!stop.driverId) continue;
    const group = stop.driverId + ":" + pickupDateForSuggestion(stop.at, timeZone);
    const first = previous.get(group);
    previous.set(group, stop);
    if (!first) continue;
    const gapMinutes = (Date.parse(stop.at) - Date.parse(first.at)) / 60_000;
    if (gapMinutes < 20) continue;
    const a = point(first.venue), b = point(stop.venue);
    if (!a || !b) continue;
    const leg = distance(a, b), toPickup = distance(a, targetPoint), onward = distance(targetPoint, b);
    const extra = Math.max(0, toPickup + onward - leg);
    if (leg < 1 || toPickup > leg || onward > leg || extra > Math.min(8, leg / 4)) continue;
    // Drop obviously tight legs, without claiming availability. Treat straight-
    // line kilometres as a rough minute estimate (60 km/h), plus pickup time.
    // The real road, access and service times still need confirmation.
    const bufferMinutes = gapMinutes - (toPickup + onward) - 15;
    if (bufferMinutes < 0) continue;
    routes.push({
      extra, bufferMinutes,
      result: {
        key: "route:" + first.key + ":" + stop.key, at: first.at, nextStopAt: stop.at,
        text: first.text + " → " + stop.text, driverId: stop.driverId, kind: "route",
        detail: extra < 1 ? "Under 1 km extra, straight-line estimate" : "About " + Math.round(extra) + " km extra, straight-line estimate",
      },
    });
    used.add(first.key);
    used.add(stop.key);
  }
  const bestRoutes = routes.sort((a, b) =>
    // Sub-kilometre differences are not meaningful for an estimate.
    Math.round(a.extra) - Math.round(b.extra) ||
    b.bufferMinutes - a.bufferMinutes ||
    Date.parse(a.result.at) - Date.parse(b.result.at)
  ).map(route => route.result);
  const singles = upcoming.filter(stop => !used.has(stop.key)).map(stop => ({
    stop, km: distanceBetweenVenues(target, stop.venue),
  })).sort((a, b) =>
    (a.km ?? Infinity) - (b.km ?? Infinity) || Date.parse(a.stop.at) - Date.parse(b.stop.at)
  ).map<CollectionSuggestion>(({ stop, km }) => ({
    key: stop.key, at: stop.at, text: stop.text,
    kind: km !== undefined && km <= nearKm ? "nearby" : "other",
    detail: km === undefined ? undefined : km < 0.1 ? "Same location" :
      (km < 1 ? "Under 1" : "About " + Math.round(km)) + " km away, straight-line estimate",
  }));
  return [...bestRoutes, ...singles];
}

export function collectionSuggestionLabel(kind: CollectionSuggestion["kind"]) {
  return kind === "route" ? "Possible route fit" : kind === "nearby" ? "Nearby stop" : "Other scheduled stop";
}
