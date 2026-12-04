import type { DeliveryPayLine, DriverPaySummary, ShiftPayLine } from "@/services/driverPayService";
import { toZonedISO } from "@/lib/localDate";

export interface SettlementDay {
  date: string;
  shifts: ShiftPayLine[];
  deliveries: DeliveryPayLine[];
  hours: number;
  hourlyPay: number;
  distanceKm: number;
  deliveryPay: number;
  total: number;
  reviews: number;
  firstClockIn: string | null;
  lastClockOut: string | null;
}

export function settlementTimestampDay(value?: string | null, timezone?: string | null): string | null {
  return value && Number.isFinite(Date.parse(value)) ? toZonedISO(new Date(value), timezone) : null;
}

/** Group existing payable lines; elapsed gaps and held records never add to worked totals. */
export function groupSettlementDays(summary: DriverPaySummary): SettlementDay[] {
  const days = new Map<string, SettlementDay>();
  const get = (date?: string | null) => {
    const key = date || "undated";
    let day = days.get(key);
    if (!day) {
      day = { date: key, shifts: [], deliveries: [], hours: 0, hourlyPay: 0, distanceKm: 0, deliveryPay: 0, total: 0, reviews: 0, firstClockIn: null, lastClockOut: null };
      days.set(key, day);
    }
    return day;
  };
  for (const shift of summary.shifts) {
    const day = get(shift.shift_date || settlementTimestampDay(shift.actual_start, summary.timezone));
    day.shifts.push(shift);
    if (shift.needs_review) { day.reviews++; continue; }
    day.hours += shift.hours;
    day.hourlyPay += shift.pay;
    if (settlementTimestampDay(shift.actual_start, summary.timezone) && (!day.firstClockIn || Date.parse(shift.actual_start!) < Date.parse(day.firstClockIn))) day.firstClockIn = shift.actual_start!;
    if (settlementTimestampDay(shift.actual_end, summary.timezone) && (!day.lastClockOut || Date.parse(shift.actual_end!) > Date.parse(day.lastClockOut))) day.lastClockOut = shift.actual_end!;
  }
  for (const delivery of summary.deliveries) {
    const day = get(settlementTimestampDay(delivery.delivery_completed_at, summary.timezone) || delivery.event_date);
    day.deliveries.push(delivery);
    day.deliveryPay += delivery.total;
    if (delivery.route_distance_review_required) day.reviews++;
    else day.distanceKm += delivery.distance_km;
  }
  for (const day of days.values()) {
    day.shifts.sort((a, b) => (a.actual_start || "").localeCompare(b.actual_start || "") || a.shift_id.localeCompare(b.shift_id));
    day.deliveries.sort((a, b) => (a.delivery_completed_at || "").localeCompare(b.delivery_completed_at || "") || a.order_id.localeCompare(b.order_id));
    day.hourlyPay = Math.round(day.hourlyPay * 100) / 100;
    day.deliveryPay = Math.round(day.deliveryPay * 100) / 100;
    day.total = Math.round((day.hourlyPay + day.deliveryPay) * 100) / 100;
  }
  return [...days.values()].sort((a, b) => a.date === "undated" ? 1 : b.date === "undated" ? -1 : b.date.localeCompare(a.date));
}
