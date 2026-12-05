export interface GeoPoint {
  lat: number;
  lng: number;
}

export const LIVE_DRIVER_LOCATION_MAX_AGE_MS = 5 * 60 * 1000;
export const MAX_DRIVER_DISTANCE_FROM_OPERATIONS_KM = 500;

export function isValidGeoPoint(lat: unknown, lng: unknown): boolean {
  if (lat == null || lng == null || lat === "" || lng === "") return false;
  const latitude = Number(lat);
  const longitude = Number(lng);
  return Number.isFinite(latitude)
    && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude)
    && longitude >= -180 && longitude <= 180
    && (latitude !== 0 || longitude !== 0);
}

export function isFreshDriverLocation(
  timestamp: unknown,
  now = Date.now(),
  maxAgeMs = LIVE_DRIVER_LOCATION_MAX_AGE_MS,
): boolean {
  if (typeof timestamp !== "string" || !timestamp) return false;
  const updatedAt = Date.parse(timestamp);
  if (!Number.isFinite(updatedAt)) return false;
  const age = now - updatedAt;
  return age >= -60_000 && age <= maxAgeMs;
}

// An operations map can show an old saved fix, explicitly labelled as last known.
// Freshness checks for live status, ETA and arrival still use the five-minute limit.
export function isLastKnownDriverLocation(timestamp: unknown, now = Date.now()): boolean {
  return isFreshDriverLocation(timestamp, now, Infinity);
}

export function newestDriverLocation<T extends { last_updated: string }>(current: T | undefined, incoming: T): T {
  const currentTime = Date.parse(current?.last_updated || "");
  const incomingTime = Date.parse(incoming.last_updated);
  return current && Number.isFinite(currentTime) && (!Number.isFinite(incomingTime) || currentTime > incomingTime)
    ? current : incoming;
}

/** Preserve a newer realtime fix when a request started before it completes. */
export function mergeDriverLocationSnapshot<T extends { id: string; last_updated: string }>(
  previous: T[], snapshot: T[],
): T[] {
  const byId = new Map(previous.map((point) => [point.id, point]));
  // The authoritative snapshot controls membership (deleted/inactive staff disappear).
  return snapshot.map((point) => {
    const current = byId.get(point.id);
    return newestDriverLocation(current, point);
  });
}

function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function isNearOperationalArea(
  point: GeoPoint,
  anchors: GeoPoint[],
  maxDistanceKm = MAX_DRIVER_DISTANCE_FROM_OPERATIONS_KM,
): boolean {
  if (anchors.length === 0) return true;
  return anchors.some((anchor) =>
    isValidGeoPoint(anchor.lat, anchor.lng)
    && distanceKm(point, anchor) <= maxDistanceKm,
  );
}

export function getOperationalAnchors(orders: Array<{
  venue_lat?: unknown;
  venue_lng?: unknown;
  dispatch_origin_lat?: unknown;
  dispatch_origin_lng?: unknown;
}>): GeoPoint[] {
  const points: GeoPoint[] = [];
  for (const order of orders) {
    for (const [lat, lng] of [
      [order.venue_lat, order.venue_lng],
      [order.dispatch_origin_lat, order.dispatch_origin_lng],
    ]) {
      if (isValidGeoPoint(lat, lng)) points.push({ lat: Number(lat), lng: Number(lng) });
    }
  }
  return points;
}
