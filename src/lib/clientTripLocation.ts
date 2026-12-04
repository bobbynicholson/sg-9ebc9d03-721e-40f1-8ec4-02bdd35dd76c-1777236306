import { isFreshDriverLocation, isValidGeoPoint } from "./liveDriverLocation";

export function isCurrentTripLocation(
  point: { lat: unknown; lng: unknown; last_updated: unknown } | null | undefined,
  tripStartedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  const start = Date.parse(tripStartedAt || "");
  return !!point && Number.isFinite(start)
    && isValidGeoPoint(point.lat, point.lng)
    && isFreshDriverLocation(point.last_updated, now)
    && Date.parse(String(point.last_updated)) >= start;
}
