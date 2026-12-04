import { useEffect, useState } from "react";
import { CheckCircle, RefreshCw } from "lucide-react";
import { loadDriverDayItinerary, type DriverItineraryStep } from "@/services/driverDayItinerary";
import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import { routeDayLabel } from "./RouteDayPicker";

export function DriverDayItinerary({ driverId, companyId, date, driverName }: {
  driverId: string; companyId: string; date: string; driverName?: string | null;
}) {
  const [steps, setSteps] = useState<DriverItineraryStep[]>([]);
  const [timezone, setTimezone] = useState(DEFAULT_TENANT_TIMEZONE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const load = () => loadDriverDayItinerary(driverId, companyId, date).then((result) => {
      if (!cancelled) { setSteps(result.steps); setTimezone(result.timezone); }
    }).catch(() => { if (!cancelled) setError("Could not load the recorded journey. Please refresh."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    void load();
    const poll = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30000);
    return () => { cancelled = true; window.clearInterval(poll); };
  }, [driverId, companyId, date, refresh]);
  const formatTime = (at: string) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(at));
  const latest = steps[steps.length - 1];
  return <section aria-labelledby="driver-itinerary-title" className="mb-6 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 id="driver-itinerary-title" className="text-lg font-semibold text-slate-950 dark:text-white">Full day itinerary</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{driverName ? `${driverName} · ` : ""}{routeDayLabel(date)} · Recorded times</p>
      </div>
      <button type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading} aria-label="Refresh itinerary" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"><RefreshCw className="h-4 w-4" /></button>
    </div>
    {loading ? <p role="status" className="mt-4 text-sm text-slate-500">Loading the recorded journey…</p>
      : error ? <p role="alert" className="mt-4 text-sm text-rose-700 dark:text-rose-300">{error}</p>
      : !steps.length ? <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">No journey activity recorded for this day. Scheduled stops are shown separately below.</p>
      : <>
        <p className="mt-4 text-sm text-slate-700 dark:text-slate-300">Latest recorded: <strong>{latest.label} at {formatTime(latest.at)}</strong>. This is a recorded checkpoint; current GPS is shown separately on the map.</p>
        <ol className="mt-5">
          {steps.map((step, index) => {
            const previous = steps[index - 1];
            const gap = previous ? Math.floor((Date.parse(step.at) - Date.parse(previous.at)) / 60000) : 0;
            return <li key={step.id} className="grid grid-cols-[3.5rem_1.25rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[4rem_1.25rem_minmax(0,1fr)]">
              <time dateTime={step.at} className="pt-0.5 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">{formatTime(step.at)}</time>
              <div className="flex flex-col items-center"><CheckCircle className="h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />{index < steps.length - 1 && <span className="my-1 w-px flex-1 bg-slate-200 dark:bg-slate-700" />}</div>
              <div className="min-w-0 pb-6">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{step.label}{index === steps.length - 1 && <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">Latest record</span>}</p>
                <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-400">{step.place}</p>
                {(step.orderNumber || gap > 0) && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{step.orderNumber}{step.orderNumber && gap > 0 ? " · " : ""}{gap > 0 ? `${gap} min after previous step` : ""}</p>}
              </div>
            </li>;
          })}
        </ol>
      </>}
  </section>;
}
