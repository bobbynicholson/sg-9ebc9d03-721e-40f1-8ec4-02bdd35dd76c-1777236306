import { TRACKING_REFRESH_INTERVAL_MS } from "@/lib/trackingSync";
import { useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deliveryTrackingProgress } from "@/lib/deliveryTrackingProgress";
import { isFreshDriverLocation } from "@/lib/liveDriverLocation";
import { NetworkLocationText, useDriverNetworkLocations, useStaffGpsLocations } from "./DriverNetworkLocation";
import { Button } from "@/components/ui/button";

export function DriverDeliveryProgress({ order, companyId }: { order: any; companyId: string }) {
  const driverId = order.assigned_driver_id || order.driver_id;
  const gps = useStaffGpsLocations(companyId, driverId ? [driverId] : []);
  const network = useDriverNetworkLocations(driverId ? companyId : null, driverId || undefined);
  const [assignment, setAssignment] = useState<any>(null);
  const [confirmations, setConfirmations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    setAssignment(null); setConfirmations([]); setLoading(true); setError(false);
    if (!driverId || !companyId) { setLoading(false); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const [trip, checkpoints] = await Promise.all([
          supabase.from("driver_assignments").select("id, status, assigned_at, accepted_at, en_route_at, picked_up_at, arrived_at_venue_at, delivered_at")
            .eq("company_id", companyId).eq("driver_id", driverId).eq("order_id", order.id)
            .or("assignment_type.eq.delivery,assignment_type.is.null").order("assigned_at", { ascending: false }).limit(1).maybeSingle(),
          supabase.from("driver_confirmations").select("confirmation_type, confirmed_at, orders!inner(company_id)")
            .eq("driver_id", driverId).eq("order_id", order.id).eq("orders.company_id", companyId).order("confirmed_at", { ascending: true }),
        ]);
        if (cancelled) return;
        if (trip.error || checkpoints.error) throw trip.error || checkpoints.error;
        setAssignment(trip.data); setConfirmations(checkpoints.data || []); setError(false);
      } catch { if (!cancelled) setError(true); }
      finally { if (!cancelled) setLoading(false); }
    };
    void load();
    const channel = supabase.channel(`delivery-progress:${companyId}:${order.id}:${driverId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_assignments", filter: `company_id=eq.${companyId}` }, (payload: any) => { if (payload.new?.order_id === order.id && payload.new?.driver_id === driverId) void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_confirmations", filter: `driver_id=eq.${driverId}` }, (payload: any) => { if (payload.new?.order_id === order.id) void load(); }).subscribe();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, TRACKING_REFRESH_INTERVAL_MS);
    return () => { cancelled = true; clearInterval(timer); void supabase.removeChannel(channel); };
  }, [order.id, driverId, companyId, refresh]);
  const progress = deliveryTrackingProgress(order, assignment, confirmations);
  const point = gps.points[driverId];
  const fresh = !!point && isFreshDriverLocation(point.updated_at);
  const time = (at: string) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return <section aria-label="Driver delivery progress" className="space-y-5">
    <div className="flex items-start justify-between gap-3">
      <div><p className="flex items-center gap-2 text-lg font-semibold text-slate-950"><Truck className="h-5 w-5 text-slate-500" />{order.driver_name || order.assigned_driver?.full_name || (driverId ? "Assigned driver" : "No driver assigned")}</p>
        <p className="mt-1 text-sm text-slate-600">Delivering to {order.client_name || "customer"} · {order.order_number}</p>
      </div>
      <Button type="button" variant="outline" size="icon" className="min-h-11 min-w-11" aria-label="Refresh delivery progress" onClick={() => setRefresh((value) => value + 1)}><RefreshCw className="h-4 w-4" /></Button>
    </div>
    {!driverId ? <p className="text-sm text-amber-800">Assign a driver to track this delivery.</p> : <>
      <div className="rounded-lg bg-slate-50 p-3"><p className="font-semibold text-slate-900">{loading ? "Loading delivery progress…" : error ? "Delivery progress unavailable" : progress.label}</p>
        <p className="mt-1 text-xs text-slate-600">Recorded delivery activity is separate from the driver's current GPS position.</p>
        {error && <p className="mt-2 text-sm text-amber-800">Could not load the recorded updates. Refresh to retry.</p>}
      </div>
      <div className="space-y-1 text-sm"><p><span className="font-medium text-slate-900">Pickup:</span> {order.dispatch_origin_address || "Pickup address not recorded"}</p><p><span className="font-medium text-slate-900">Customer:</span> {order.venue_address || "Delivery address not recorded"}</p></div>
      {progress.pickupToDeliveryMinutes != null && <p className="text-sm text-slate-800">Pickup to delivery: <strong className="tabular-nums">{progress.pickupToDeliveryMinutes} min</strong></p>}
      <div className="border-y border-slate-200 py-3"><p className={`text-sm font-semibold ${fresh ? "text-emerald-800" : "text-slate-800"}`}>{gps.loading ? "Loading driver position…" : fresh ? "Recent driver GPS received" : gps.error ? "Could not load driver GPS" : "Current driver position unconfirmed"}</p>
        {fresh && point ? <p className="mt-1 text-xs text-slate-600">{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)} · Updated {time(point.updated_at)}</p> : <>
          {point && <p className="mt-1 text-xs text-slate-500">Last GPS received {time(point.updated_at)}. This is historical.</p>}
          {!gps.loading && <div className="mt-2">{network.error ? <p className="text-xs text-amber-800">IP fallback unavailable.</p> : <NetworkLocationText record={network.records[0]} />}</div>}
        </>}
        {!progress.done && fresh && order.eta_minutes != null && <p className="mt-2 text-sm text-slate-700">Estimated drive to customer: ~{order.eta_minutes} min</p>}
      </div>
      {!loading && !error && <div><h3 className="text-sm font-semibold text-slate-900">Recorded delivery timeline</h3>{!progress.steps.length ? <p className="mt-2 text-sm text-slate-600">No pickup or delivery milestones have been recorded yet.</p> : <ol className="mt-3 space-y-3">{progress.steps.map((step) => <li key={`${step.label}:${step.at}`} className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /><div><p className="font-medium text-slate-800">{step.label}</p><time dateTime={step.at} className="text-xs tabular-nums text-slate-500">{time(step.at)}</time></div></li>)}</ol>}</div>}
    </>}
  </section>;
}
