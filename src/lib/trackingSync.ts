import { getPortalTimeSettings } from "@/lib/portalTime";
import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
export const TRACKING_GPS_INTERVAL_MS = 5000;
export const TRACKING_REFRESH_INTERVAL_MS = 10000;
export const LOCAL_TRACKING_INTERVAL_MS = 1000;
/** Dispatch's current assignment takes precedence over the legacy driver field. */
export function resolveTrackingDriverId(order: { assigned_driver_id?: string | null; driver_id?: string | null }): string | null {
  return order.assigned_driver_id || order.driver_id || null;
}
/** An unfinished delivery stays operational after its event date has passed. */
export function isOrderInTrackingScope(order: { status?: string | null; event_date?: string | null }, today: string, scope: "today" | "all" = "today"): boolean {
  if (order.status === "in_transit") return true;
  const date = String(order.event_date || "").slice(0, 10);
  return scope === "today" ? date === today : date >= today;
}
export function formatTrackingTime(at: string | number): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  const settings = getPortalTimeSettings();
  return date.toLocaleTimeString("en-GB", { timeZone: settings.timeZone || DEFAULT_TENANT_TIMEZONE,
    hour12: settings.timeFormat === "12h", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
