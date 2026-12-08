import type { DriverPaySummary } from "@/services/driverPayService";
import { formatWorkDuration } from "@/lib/workDuration";

export function SettlementWorkBreakdown({ summary }: { summary: DriverPaySummary }) {
  const shifts = summary.shifts.filter(shift => !shift.needs_review);
  const driverHours = shifts.filter(shift => shift.role !== "waiter").reduce((sum, shift) => sum + shift.hours, 0);
  const waiterHours = shifts.filter(shift => shift.role === "waiter").reduce((sum, shift) => sum + shift.hours, 0);
  const deliveries = summary.deliveries.filter(delivery => !delivery.route_distance_review_required);
  const km = deliveries.reduce((sum, delivery) => sum + delivery.distance_km, 0);
  const hasEstimates = deliveries.some(delivery => delivery.distance_km > 0 && !["gps_actual", "admin_reviewed"].includes(delivery.distance_source || ""));
  return <div className="mb-4 border-b border-slate-200 pb-4 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-300">
    <dl className="flex flex-wrap gap-x-8 gap-y-3 tabular-nums">
      <div><dt>Total worked time</dt><dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{formatWorkDuration(driverHours + waiterHours)}</dd></div>
      <div><dt>Total kilometres</dt><dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{km.toFixed(2)} km</dd><dd className="mt-1 text-xs text-slate-600 dark:text-slate-400">{hasEstimates ? "Includes estimated mileage" : km > 0 ? "GPS actual mileage" : "No payable mileage recorded"}</dd></div>
      <div><dt>Driver</dt><dd className="mt-1">{formatWorkDuration(driverHours)}</dd></div>
      <div><dt>Waiter</dt><dd className="mt-1">{formatWorkDuration(waiterHours)}</dd></div>
      <div><dt>Deliveries</dt><dd className="mt-1">{summary.deliveries.length}</dd></div>
    </dl>
    <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">Driver and waiter work belong to the same person. Both use their saved hourly pay rate. Overlapping or invalid clocks are held for review. Times are rounded to the nearest minute for display; pay uses recorded seconds.</p>
  </div>;
}
