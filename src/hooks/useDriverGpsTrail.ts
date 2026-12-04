import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { tenantDateTime } from "@/lib/portalTime";
import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import type { GpsTrailPoint } from "@/hooks/useOrderGpsTrail";

const MAX_DRIVER_TRAIL_POINTS = 500;

function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function toPoint(row: any): GpsTrailPoint | null {
  const latitude = Number(row?.latitude);
  const longitude = Number(row?.longitude);
  const timestamp = String(row?.timestamp || row?.created_at || "");
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || !timestamp || Number.isNaN(Date.parse(timestamp))) return null;
  return { id: String(row.id), latitude, longitude, timestamp };
}

function mergePoints(current: GpsTrailPoint[], incoming: GpsTrailPoint[]): GpsTrailPoint[] {
  const unique = new Map<string, GpsTrailPoint>();
  for (const point of [...current, ...incoming]) unique.set(point.id, point);
  return [...unique.values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .slice(-MAX_DRIVER_TRAIL_POINTS);
}

/** Loads and follows one driver's recorded GPS path for one service day. */
export function useDriverGpsTrail(
  companyId?: string | null,
  driverId?: string | null,
  routeDate?: string | null,
  enabled = true,
) {
  const [points, setPoints] = useState<GpsTrailPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPoints([]);
    setError(null);
    if (!enabled || !companyId || !driverId || !routeDate) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    setLoading(true);

    const load = async () => {
      try {
        const { data: company } = await supabase
          .from("companies")
          .select("timezone")
          .eq("id", companyId)
          .maybeSingle();
        if (cancelled) return;
        const timezone = company?.timezone || DEFAULT_TENANT_TIMEZONE;
        const start = tenantDateTime(routeDate, "00:00", "00:00", timezone);
        const end = tenantDateTime(nextDate(routeDate), "00:00", "00:00", timezone);
        if (!start || !end) throw new Error("Could not resolve the route day in the company timezone.");
        const startIso = start.toISOString();
        const endIso = end.toISOString();

        const { data, error: queryError } = await (supabase as any)
          .from("gps_tracking")
          .select("id, driver_id, latitude, longitude, timestamp")
          .eq("company_id", companyId)
          .eq("driver_id", driverId)
          .gte("timestamp", startIso)
          .lt("timestamp", endIso)
          .order("timestamp", { ascending: false })
          .limit(MAX_DRIVER_TRAIL_POINTS);
        if (queryError) throw queryError;
        if (cancelled) return;
        const loaded = ((data || []) as any[])
          .map(toPoint)
          .filter((point): point is GpsTrailPoint => !!point)
          .reverse();
        setPoints((current) => mergePoints(current, loaded));
        setLoading(false);

        channel = supabase
          .channel(`driver-gps-route:${companyId}:${driverId}:${routeDate}`)
          .on("postgres_changes", {
            event: "INSERT",
            schema: "public",
            table: "gps_tracking",
            filter: `company_id=eq.${companyId}`,
          }, (payload: any) => {
            const row = payload?.new;
            if (row?.driver_id !== driverId) return;
            const point = toPoint(row);
            const pointTime = point ? Date.parse(point.timestamp) : NaN;
            if (point && pointTime >= start.getTime() && pointTime < end.getTime()) {
              setPoints((current) => mergePoints(current, [point]));
            }
          })
          .subscribe();
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Could not load this driver's GPS route.");
        setLoading(false);
      }
    };
    void load();

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [companyId, driverId, routeDate, enabled]);

  return { points, loading, error };
}
