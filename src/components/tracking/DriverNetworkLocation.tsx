import { TRACKING_REFRESH_INTERVAL_MS } from "@/lib/trackingSync";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { DriverIpEstimate } from "@/lib/driverIpLocation";
import { getTrackingFieldStaff } from "@/services/trackingFieldStaff";
import { isFreshDriverLocation, isValidGeoPoint } from "@/lib/liveDriverLocation";

interface StaffGps { driver_id: string; latitude: number; longitude: number; updated_at: string }

export function useStaffGpsLocations(companyId: string | null | undefined, ids: string[]) {
  const [points, setPoints] = useState<Record<string, StaffGps>>({});
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const idKey = [...ids].sort().join(",");
  useEffect(() => {
    setPoints({}); setError(false); setLoading(true);
    if (!companyId || !idKey) { setLoading(false); return; }
    const staffIds = idKey.split(",");
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase.from("driver_locations").select("driver_id, latitude, longitude, updated_at")
        .eq("company_id", companyId).in("driver_id", staffIds);
      if (cancelled) return;
      setError(!!error);
      setLoading(false);
      if (!error) setPoints(Object.fromEntries((data || []).filter((point) => isValidGeoPoint(point.latitude, point.longitude)).map((point) => [point.driver_id, point])));
    };
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, TRACKING_REFRESH_INTERVAL_MS);
    const channel = supabase.channel(`field-staff-gps:${companyId}:${idKey}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_locations", filter: `company_id=eq.${companyId}` }, (payload: any) => {
        const point = payload.new;
        if (cancelled || point?.company_id !== companyId || !staffIds.includes(point.driver_id) || !isValidGeoPoint(point.latitude, point.longitude)) return;
        setError(false);
        setPoints((previous) => ({ ...previous, [point.driver_id]: point }));
      }).subscribe();
    return () => { cancelled = true; clearInterval(timer); void supabase.removeChannel(channel); };
  }, [companyId, idKey]);
  return { points, error, loading };
}

export function useDriverNetworkLocations(companyId?: string | null, driverId?: string) {
  const [records, setRecords] = useState<DriverIpEstimate[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setRecords([]); setError(null);
    if (!companyId) return;
    let cancelled = false;
    const controller = new AbortController();
    const load = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled || !session) return;
        const response = await fetch(`/api/driver/network-presence${driverId ? `?driver_id=${encodeURIComponent(driverId)}` : ""}`, { headers: { Authorization: `Bearer ${session.access_token}` }, signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        if (!cancelled) { setRecords(result.records || []); setError(null); }
      } catch (cause: any) { if (!cancelled) setError(cause?.message || "Network location unavailable."); }
    };
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => { cancelled = true; controller.abort(); clearInterval(timer); };
  }, [companyId, driverId]);
  return { records, error };
}

export function NetworkLocationText({ record }: { record?: DriverIpEstimate }) {
  if (!record) return <p className="text-sm text-slate-600">IP fallback unavailable. This does not indicate whether the phone's location is switched on.</p>;
  const format = (at: string) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return <div className="text-sm text-slate-700">
    <p className="font-medium">{record.area ? `IP-estimated area: ${record.area}` : "IP-estimated area unavailable"}</p>
    <p className="mt-1 text-xs text-slate-600">{record.estimated_at ? `Area estimated ${format(record.estimated_at)}. ` : ""}Portal last connected {format(record.last_seen_at)}.</p>
    <p className="mt-1 text-xs text-slate-600">Approximate network area; may be far from the driver. Does not confirm movement or arrival.</p>
  </div>;
}

export function DriverNetworkLocationList({ companyId, drivers }: { companyId?: string | null; drivers: { id: string; full_name?: string; location_updated_at?: string | null }[] }) {
  const { records, error } = useDriverNetworkLocations(companyId);
  const [staff, setStaff] = useState<{ id: string; full_name?: string }[]>([]);
  const [staffError, setStaffError] = useState(false);
  useEffect(() => {
    setStaff([]); setStaffError(false);
    if (!companyId) return;
    let cancelled = false;
    void getTrackingFieldStaff(companyId).then((rows) => { if (!cancelled) setStaff(rows); }).catch(() => { if (!cancelled) setStaffError(true); });
    return () => { cancelled = true; };
  }, [companyId]);
  const people = Array.from(new Map([...drivers, ...staff].map((person) => [person.id, person])).values());
  const gps = useStaffGpsLocations(companyId, people.map((person) => person.id));
  return <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4" aria-label="Driver network location fallback">
    <h2 className="font-semibold text-slate-900">Driver and waiter location status</h2>
    <p className="mt-1 text-sm text-slate-600">GPS updates first. Approximate IP area is a fallback when no recent GPS has been received.</p>
    {staffError && <p role="status" className="mt-3 text-sm text-amber-800">Could not load all waiter and driver accounts. Refresh to try again.</p>}
    <ul className="mt-3 divide-y divide-slate-200">{people.map((person) => {
      const point = gps.points[person.id];
      const fresh = !!point && isFreshDriverLocation(point.updated_at);
      return <li key={person.id} className="py-3">
        <h3 className="mb-1 font-medium text-slate-900">{person.full_name || "Staff member"}</h3>
        <p className={`text-sm font-medium ${fresh ? "text-emerald-800" : "text-slate-700"}`}>{gps.loading ? "Loading GPS status…" : fresh ? "GPS recently received" : gps.error ? "Could not load GPS status" : point ? "Last recorded GPS · awaiting a fresh update" : "No GPS position received"}</p>
        {point && <p className="mt-1 text-xs text-slate-600">{point.latitude.toFixed(5)}, {point.longitude.toFixed(5)} · Updated {new Date(point.updated_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
        {!gps.loading && !fresh && <div className="mt-2">{error ? <p className="text-sm text-amber-800">IP fallback: {error}</p> : <NetworkLocationText record={records.find((r) => r.driver_id === person.id)} />}</div>}
      </li>;
    })}</ul>
  </section>;
}
