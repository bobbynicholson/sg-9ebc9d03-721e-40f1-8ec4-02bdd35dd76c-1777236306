import Link from "next/link";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { useTenantHref } from "@/lib/tenantUrl";
import { staffOrderHref } from "@/lib/orderUrls";
import { formatWorkDuration } from "@/lib/workDuration";
import { groupSettlementDays, settlementTimestampDay } from "@/lib/settlementDays";
import { SettlementWorkBreakdown } from "./SettlementWorkBreakdown";
import type { DriverPaySummary, ShiftPayLine } from "@/services/driverPayService";
import { useState } from "react";
import dynamic from "next/dynamic";

const MileageTrailMap = dynamic(() => import("@/components/driver/MileageTrailMap"), { ssr: false });

export function settlementDayLabel(value: string): string {
  return value === "undated" ? "Date not recorded" : new Date(`${value}T12:00:00Z`).toLocaleDateString("en-ZA", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function SettlementDayDetails({ summary, formatMoney, onEditShift, onDeleteShift, onMileageChanged, portalRole = "admin" }: {
  summary: DriverPaySummary;
  formatMoney: (amount: number) => string;
  onEditShift?: (shift: ShiftPayLine) => void;
  onDeleteShift?: (shift: ShiftPayLine) => void;
  onMileageChanged?: () => void;
  portalRole?: "admin" | "driver";
}) {
  const { withSlug } = useTenantHref();
  const timeOptions = summary.timezone ? { timeZone: summary.timezone } : {};
  const validTime = (value?: string | null) => !!value && Number.isFinite(Date.parse(value));
  const clock = (value?: string | null) => validTime(value)
    ? new Date(value!).toLocaleTimeString("en-ZA", { ...timeOptions, hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "Not recorded";
  const date = (value?: string | null) => validTime(value)
    ? new Date(value!).toLocaleDateString("en-ZA", { ...timeOptions, day: "numeric", month: "short", year: "numeric" }) : "Date not recorded";
  const days = groupSettlementDays(summary);
  return <div className="min-w-0 text-slate-700 dark:text-slate-300">
    <SettlementWorkBreakdown summary={summary} />
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Work by day</h3>
      <p className="text-xs text-slate-600 dark:text-slate-400">Open a day to see its clocks and deliveries.</p>
    </div>
    {days.length === 0 ? <p className="py-3 text-sm text-slate-600 dark:text-slate-400">No recorded shifts or deliveries in this period.</p> : <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900">
      {days.map((day, index) => <details key={day.date} open={index === 0 || day.reviews > 0} className="group/day">
        <summary className="flex min-h-16 cursor-pointer list-none flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary [&::-webkit-details-marker]:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open/day:rotate-180 motion-reduce:transition-none dark:text-slate-400" />
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{settlementDayLabel(day.date)}</h4>
              {(day.firstClockIn || day.lastClockOut) && <p className="mt-1 text-xs tabular-nums text-slate-600 dark:text-slate-400">First in {clock(day.firstClockIn)} &middot; Last out {day.lastClockOut && settlementTimestampDay(day.lastClockOut, summary.timezone) !== day.date ? `${date(day.lastClockOut)} ` : ""}{clock(day.lastClockOut)}</p>}
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{day.shifts.length} clock {day.shifts.length === 1 ? "entry" : "entries"} &middot; {day.deliveries.length} {day.deliveries.length === 1 ? "delivery" : "deliveries"}{day.reviews > 0 && <span className="ml-2 font-medium text-amber-800 dark:text-amber-300">{day.reviews} held for review</span>}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 pl-7 text-sm tabular-nums sm:pl-0">
            <span><span className="block text-xs text-slate-500 dark:text-slate-400">Total work</span><strong className="font-semibold text-slate-900 dark:text-slate-100">{formatWorkDuration(day.hours)}</strong></span>
            <span><span className="block text-xs text-slate-500 dark:text-slate-400">Total km</span><strong className="font-semibold text-slate-900 dark:text-slate-100">{day.distanceKm.toFixed(2)} km</strong></span>
            <strong className="self-center font-semibold text-slate-900 dark:text-slate-100">{formatMoney(day.total)}</strong>
          </div>
        </summary>
        <div className="border-t border-slate-100 px-4 pb-4 pt-3 dark:border-slate-800">
          <p className="mb-4 text-xs text-slate-600 dark:text-slate-400">Hourly pay {formatMoney(day.hourlyPay)} + delivery pay {formatMoney(day.deliveryPay)} = {formatMoney(day.total)}. Gaps between shifts are excluded.</p>
          <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section aria-label={`Shifts for ${settlementDayLabel(day.date)}`} className="min-w-0">
              <h5 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Clock in &amp; out</h5>
              {day.shifts.length === 0 ? <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">No clocked shifts for this day.</p> : <ol className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">{day.shifts.map(shift => <li key={shift.shift_id} className="py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{shift.role === "waiter" ? "Waiter" : "Driver"} · {date(shift.actual_start)} · {formatWorkDuration(shift.hours)}</span>
            {shift.role !== "waiter" && <div className="flex items-center gap-1">
              {onEditShift && <button type="button" onClick={() => onEditShift(shift)} aria-label={`Edit driver shift starting ${clock(shift.actual_start)} on ${date(shift.actual_start)}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary dark:hover:bg-slate-800"><Pencil aria-hidden="true" className="h-3.5 w-3.5" />Edit</button>}
              {onDeleteShift && <button type="button" onClick={() => onDeleteShift(shift)} aria-label={`Delete driver shift starting ${clock(shift.actual_start)} on ${date(shift.actual_start)}`} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-slate-400"><Trash2 aria-hidden="true" className="h-4 w-4" /></button>}
            </div>}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-4">
            <div><dt className="text-slate-500 dark:text-slate-400">Clock in</dt><dd className="mt-1 tabular-nums">{clock(shift.actual_start)}</dd></div>
            <div><dt className="text-slate-500 dark:text-slate-400">Clock out</dt><dd className="mt-1 tabular-nums">{clock(shift.actual_end)}{validTime(shift.actual_end) && date(shift.actual_end) !== date(shift.actual_start) && <span className="block">{date(shift.actual_end)}</span>}</dd></div>
            <div><dt className="text-slate-500 dark:text-slate-400">Hourly rate</dt><dd className="mt-1 tabular-nums">{formatMoney(shift.hourly_rate)}/hr{shift.multiplier !== 1 ? ` × ${shift.multiplier}` : ""}</dd></div>
            <div><dt className="text-slate-500 dark:text-slate-400">Shift pay</dt><dd className="mt-1 font-semibold tabular-nums">{formatMoney(shift.pay)}</dd></div>
          </dl>
          {shift.needs_review && <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-300">Held: {shift.review_reason || "Clock record needs review"}</p>}
          {shift.notes && <p className="mt-2 break-words text-xs leading-5 text-slate-600 dark:text-slate-400">{shift.notes}</p>}
          {!!shift.bcea_buckets && shift.bcea_buckets.length > 1 && <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">Day breakdown: {shift.bcea_buckets.map(bucket => `${bucket.date}: ${formatWorkDuration(bucket.hours)}${bucket.overtimeHours ? ` (${formatWorkDuration(bucket.overtimeHours)} overtime)` : ""}`).join("; ")}</p>}
        </li>)}</ol>}
            </section>
            <section aria-label={`Deliveries for ${settlementDayLabel(day.date)}`} className="min-w-0">
              <h5 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Deliveries</h5>
              {day.deliveries.length === 0 ? <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">No delivery pay entries for this day.</p> : <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">{day.deliveries.map(delivery => <li key={delivery.line_id || delivery.order_id} className="py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={withSlug(staffOrderHref(delivery.order_id, portalRole))} className="inline-flex min-h-10 items-center text-sm font-medium text-brand-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">{delivery.order_number || delivery.order_id.slice(0, 8)}{delivery.sitting_sequence ? ` \u00b7 Sitting ${delivery.sitting_sequence}` : ""}</Link>
                  <strong className="text-sm tabular-nums text-slate-900 dark:text-slate-100">{formatMoney(delivery.total)}</strong>
                </div>
                {delivery.event_name && !/^untitled$/i.test(delivery.event_name) && <p className="mt-1 break-words text-sm">{delivery.event_name}</p>}
                <p className="mt-1 tabular-nums text-slate-600 dark:text-slate-400">{validTime(delivery.delivery_completed_at) ? `Delivered ${clock(delivery.delivery_completed_at)}` : "Grouped by event date; completion time not recorded"}</p>
                <p className="mt-2 font-medium tabular-nums">{delivery.distance_km.toFixed(2)} km</p>
                <p className="mt-1 text-slate-600 dark:text-slate-400">{delivery.distance_source === "admin_reviewed" ? "Admin approved mileage" : delivery.distance_source === "gps_actual" ? "GPS actual distance" : delivery.distance_source === "booking_route_split" ? "Allocated route share" : "Saved round-trip estimate"}</p>
                <p className="mt-1 tabular-nums">Distance pay {formatMoney(delivery.distance_pay)} + Callout {formatMoney(delivery.callout_fee)}</p>
                {portalRole === "driver" && <Link href={withSlug(staffOrderHref(delivery.order_id, "driver", { openChat: true }))} className="mt-2 inline-flex min-h-10 items-center font-medium text-brand-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary">Chat about this delivery</Link>}
                {delivery.gps_trip_duration_minutes != null && <p className="mt-1 text-slate-600 dark:text-slate-400">Recorded trip timer: {formatWorkDuration(delivery.gps_trip_duration_minutes / 60)}</p>}
                {delivery.gps_distance_status === "partial" && <p className="mt-1 text-amber-800 dark:text-amber-300">GPS partial: {delivery.gps_distance_km == null ? "no reliable points" : `${delivery.gps_distance_km.toFixed(2)} km captured`}; estimate used.</p>}
                {delivery.gps_distance_review_required && <p className="mt-1 font-medium text-amber-800 dark:text-amber-300">GPS review: {delivery.gps_distance_review_reason || "Route needs checking"}</p>}
                {delivery.route_distance_review_required && <p className="mt-1 font-medium text-amber-800 dark:text-amber-300">{formatMoney(delivery.distance_pay_held || 0)} mileage pay held: {delivery.route_distance_review_reason || "Verify the route before paying"}</p>}
                {onMileageChanged && delivery.assignment_id && (
                  <MileageReviewForm assignmentId={delivery.assignment_id} suggestedKm={delivery.gps_distance_km ?? delivery.distance_km} onSaved={onMileageChanged} />
                )}
              </li>)}</ul>}
            </section>
          </div>
        </div>
      </details>)}
    </div>}
    <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">Shifts are grouped by their clock-in day. Deliveries use their recorded completion day, or their event date when the completion time is missing. Times follow the company timezone.</p>
  </div>;
}

function MileageReviewForm({ assignmentId, suggestedKm, onSaved }: { assignmentId: string; suggestedKm: number; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [km, setKm] = useState(String(suggestedKm));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trail, setTrail] = useState<Array<Array<[number, number]>> | null>(null);
  const [trailError, setTrailError] = useState("");
  const openReview = async () => {
    setOpen(true); setTrailError("");
    try {
      const response = await fetch(`/api/admin/driver-mileage-route?assignmentId=${encodeURIComponent(assignmentId)}`, { credentials: "same-origin" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Trip trail could not be loaded.");
      setTrail(result.segments || []);
    } catch (err) { setTrailError(err instanceof Error ? err.message : "Trip trail could not be loaded."); }
  };
  if (!open) return <button type="button" onClick={() => void openReview()} className="mt-2 inline-flex min-h-10 items-center rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800">Review mileage</button>;
  const save = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/approve-driver-mileage", { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId, approvedKm: Number(km), reason }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Mileage could not be approved.");
      setOpen(false); onSaved();
    } catch (err) { setError(err instanceof Error ? err.message : "Mileage could not be approved."); }
    finally { setBusy(false); }
  };
  return <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
    <p className="font-medium text-slate-900 dark:text-slate-100">Approve payable kilometres</p>
    <p className="text-slate-600 dark:text-slate-300">GPS is evidence; enter the distance to pay and explain any adjustment.</p>
    {trail === null && !trailError && <p className="text-slate-600 dark:text-slate-300">Loading recorded trip…</p>}
    {trail && trail.length > 0 && <MileageTrailMap segments={trail} />}
    {trail && trail.length === 0 && <p className="text-amber-800 dark:text-amber-300">No GPS trail was recorded for this trip. Verify the distance before approving it.</p>}
    {trailError && <p role="alert" className="text-amber-800 dark:text-amber-300">{trailError}</p>}
    <label className="block font-medium">Kilometres<input type="number" min="0" max="10000" step="0.01" value={km} disabled={busy} onChange={event => setKm(event.target.value)} className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" /></label>
    <label className="block font-medium">Reason<textarea value={reason} disabled={busy} maxLength={1000} onChange={event => setReason(event.target.value)} className="mt-1 block min-h-20 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100" placeholder="For example, client redirected the driver to another address" /></label>
    {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void save()} disabled={busy || !km || reason.trim().length < 10} className="min-h-10 rounded-md bg-brand-primary px-3 font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Approve mileage"}</button><button type="button" onClick={() => setOpen(false)} disabled={busy} className="min-h-10 rounded-md border border-slate-300 px-3 font-medium dark:border-slate-600">Cancel</button></div>
  </div>;
}
