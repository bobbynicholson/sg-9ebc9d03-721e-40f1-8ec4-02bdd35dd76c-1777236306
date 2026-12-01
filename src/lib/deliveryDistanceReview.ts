/** A road route can be longer than a straight line, but a many-times
 *  detour is suspicious enough to hold the mileage for review. Very long
 *  routes without both pins also need manual verification. */
export function needsDeliveryDistanceReview(roundTripKm: number, straightLineOneWayKm: number | null | undefined): boolean {
  const route = Number(roundTripKm);
  if (!Number.isFinite(route) || route <= 0) return false;
  const direct = Number(straightLineOneWayKm);
  // Missing pins cannot validate an extreme saved mileage. Hold very long
  // routes for a human check instead of silently paying an unverified trip.
  if (!Number.isFinite(direct) || direct <= 0) return route > 1000;
  const directRoundTrip = direct * 2;
  return route > Math.max(directRoundTrip * 4, directRoundTrip + 100)
    && route - directRoundTrip >= 100;
}
