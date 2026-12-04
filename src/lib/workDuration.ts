import { getPortalTimeSettings, tenantDateTime } from "@/lib/portalTime";

/** Decimal hours are for arithmetic/CSV; people read elapsed hours and minutes. */
export function formatWorkDuration(hours: number): string {
  if (!Number.isFinite(hours)) return "0h 00m";
  if (hours > 0 && hours < 1 / 60) return `${Math.max(1, Math.round(hours * 3600))}s`;
  const minutes = Math.max(0, Math.round((Number(hours) || 0) * 60));
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function workClockInput(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const { timeZone } = getPortalTimeSettings();
  const parts = new Intl.DateTimeFormat("en-CA", {
    ...(timeZone ? { timeZone } : {}), year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23",
  }).formatToParts(date);
  const at = (type: string) => parts.find(p => p.type === type)?.value;
  return `${at("year")}-${at("month")}-${at("day")}T${at("hour")}:${at("minute")}:${at("second")}.${at("fractionalSecond")}`;
}

export function workClockISO(value: string): string {
  const [date, time] = value.split("T");
  const result = tenantDateTime(date, time);
  if (!result || !Number.isFinite(result.getTime())) return "";
  const milliseconds = /\.(\d{1,3})$/.exec(time || "");
  if (milliseconds) result.setUTCMilliseconds(Number(milliseconds[1].padEnd(3, "0")));
  return result.toISOString();
}
