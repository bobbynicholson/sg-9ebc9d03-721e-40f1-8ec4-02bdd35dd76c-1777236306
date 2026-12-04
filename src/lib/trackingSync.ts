import { getPortalTimeSettings } from "@/lib/portalTime";
import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
export const TRACKING_GPS_INTERVAL_MS = 5000;
export const TRACKING_REFRESH_INTERVAL_MS = 10000;
export const LOCAL_TRACKING_INTERVAL_MS = 1000;
export function formatTrackingTime(at: string | number): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  const settings = getPortalTimeSettings();
  return date.toLocaleTimeString("en-GB", { timeZone: settings.timeZone || DEFAULT_TENANT_TIMEZONE,
    hour12: settings.timeFormat === "12h", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
