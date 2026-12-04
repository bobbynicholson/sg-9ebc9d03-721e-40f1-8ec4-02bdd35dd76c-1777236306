import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import { getPortalTimeSettings } from "@/lib/portalTime";
import { MapPin, CircleCheck, Clock } from "lucide-react";

export interface TodayDelivery {
  id: string;
  order_number: string;
  client_name: string;
  venue_address: string;
  status: string;
  delivered_at?: string | null;
  picked_up_at?: string | null;
  pickup_address?: string | null;
  region_id?: string | null;
  dispatch_origin_address?: string | null;
  dispatch_origin_lat?: number | null;
  dispatch_origin_lng?: number | null;
}

function recordedTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not recorded";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: getPortalTimeSettings().timeZone || DEFAULT_TENANT_TIMEZONE,
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(value));
}

function deliveryDuration(start?: string | null, end?: string | null) {
  if (!start || !end) return null;
  const duration = Date.parse(end) - Date.parse(start);
  if (!Number.isFinite(duration) || duration < 0) return null;
  const minutes = Math.floor(duration / 60000);
  if (minutes === 0) return "Less than 1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function TodayDeliveries({ jobs, loading, driverName, orderHref, statusLabel }: {
  jobs: TodayDelivery[];
  loading: boolean;
  driverName?: string | null;
  orderHref: (id: string) => string;
  statusLabel: (status: string) => string;
}) {
  const unique = [...new Map(jobs.map((job) => [job.id, job])).values()];
  const finished = unique.filter((job) => ["delivered", "completed"].includes(job.status)).length;
  return (
    <section aria-labelledby="today-deliveries-heading" className="mb-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:mb-6">
      <h2 id="today-deliveries-heading" className="text-lg font-semibold text-slate-950 dark:text-white">Today’s deliveries</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {driverName ? `${driverName} · ` : ""}{loading ? "Loading deliveries…" : `${unique.length} today · ${finished} delivered · ${unique.length - finished} left to do`}
      </p>
      {loading ? <p role="status" className="mt-4 text-sm text-slate-500">Checking today’s work…</p>
        : !unique.length ? <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">No deliveries scheduled for today.</p>
        : <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
          {unique.map((job) => {
            const done = ["delivered", "completed"].includes(job.status);
            const at = recordedTime(job.delivered_at);
            const duration = deliveryDuration(job.picked_up_at, job.delivered_at);
            return <li key={job.id} className="py-5 first:pt-0 last:pb-0">
              <div className="flex flex-col items-start justify-between gap-2 sm:flex-row">
                <a href={orderHref(job.id)} className="break-words font-semibold text-brand-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">{job.order_number} · {job.client_name}</a>
              <span className={`shrink-0 self-start rounded-full px-2.5 py-1 text-xs font-medium ${done ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}>
                {statusLabel(job.status)}{done && at !== "Not recorded" ? ` at ${at}` : ""}
              </span>
              </div>
              <dl className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"><MapPin className="h-4 w-4" aria-hidden="true" />Pickup point</dt>
                  <dd className="mt-1 break-words text-sm text-slate-900 dark:text-slate-100">{job.pickup_address || "Pickup location not recorded"}</dd>
                  <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">Started <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">{recordedTime(job.picked_up_at)}</span></dd>
                </div>
                <div className="min-w-0">
                  <dt className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400"><CircleCheck className="h-4 w-4" aria-hidden="true" />Delivery point</dt>
                  <dd className="mt-1 break-words text-sm text-slate-900 dark:text-slate-100">{job.venue_address || "Delivery location not recorded"}</dd>
                  <dd className="mt-1 text-sm text-slate-600 dark:text-slate-400">Delivered <span className="font-medium tabular-nums text-slate-900 dark:text-slate-100">{at}</span></dd>
                </div>
              </dl>
              <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
                <Clock className="h-4 w-4" aria-hidden="true" />Pickup to delivery
                <span className="font-semibold tabular-nums text-slate-950 dark:text-white">{duration || (done ? "Time not recorded" : job.picked_up_at ? "In progress" : "Not started")}</span>
              </p>
            </li>;
          })}
        </ul>}
    </section>
  );
}
