export interface DriverIpEstimate {
  driver_id: string;
  area: string | null;
  latitude: number | null;
  longitude: number | null;
  estimated_at: string | null;
  last_seen_at: string;
  gps_status: string;
}

export function parseIpEstimate(data: any) {
  if (data?.success !== true || !Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)
    || Math.abs(data.latitude) > 90 || Math.abs(data.longitude) > 180) return null;
  const area = [...new Set([data.city, data.region, data.country].filter((v) => typeof v === "string" && v.trim()))].join(", ");
  return area ? { area: area.slice(0, 240), latitude: data.latitude, longitude: data.longitude } : null;
}
