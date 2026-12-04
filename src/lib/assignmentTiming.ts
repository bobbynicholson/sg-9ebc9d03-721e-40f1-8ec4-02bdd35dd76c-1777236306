import { DEFAULT_TENANT_TIMEZONE, toZonedISO } from "@/lib/localDate";
import { formatClock, tenantDateTime } from "@/lib/portalTime";

export function assignmentEventTiming(eventDate: string, eventTime: string | null, timezone: string | null, now = Date.now()) {
  const calendar = new Date(`${eventDate}T00:00:00Z`);
  const validDate = Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0, 10) === eventDate;
  const dateLabel = validDate ? new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(calendar) : "Date not set";
  const validTime = eventTime && /^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(eventTime);
  const instant = validTime && validDate ? tenantDateTime(eventDate, eventTime, "00:00", timezone || DEFAULT_TENANT_TIMEZONE) : null;
  const minutesUntil = instant && Number.isFinite(instant.getTime()) ? (instant.getTime() - now) / 60000 : null;
  if (minutesUntil == null) return { dateLabel, clockLabel: "Time not set", relativeLabel: "Set event time", minutesUntil: null };
  const today = toZonedISO(new Date(now), timezone || DEFAULT_TENANT_TIMEZONE);
  const days = Math.round((calendar.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const relativeLabel = minutesUntil < 0 ? "Event time passed" : minutesUntil < 1 ? "Starting now"
    : days === 0 ? minutesUntil < 60 ? `In ${Math.ceil(minutesUntil)} min` : "Today"
    : days === 1 ? "Tomorrow" : `In ${days} days`;
  return { dateLabel, clockLabel: formatClock(eventTime, "Time not set"), relativeLabel, minutesUntil };
}

export function assignmentDelayLabel(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "No data yet";
  const total = Math.max(0, Math.floor(minutes));
  const days = Math.floor(total / 1440), hours = Math.floor(total % 1440 / 60), mins = total % 60;
  return days ? `${days} ${days === 1 ? "day" : "days"}${hours ? ` ${hours} hr` : ""}`
    : hours ? `${hours} hr${mins ? ` ${mins} min` : ""}` : `${mins} min`;
}
