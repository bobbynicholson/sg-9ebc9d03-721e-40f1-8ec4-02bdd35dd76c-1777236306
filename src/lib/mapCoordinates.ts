/** Format a validated latitude/longitude pair for Google Maps APIs. */
export function formatMapCoordinates(lat: unknown, lng: unknown): string | null {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return `${latitude},${longitude}`;
}
