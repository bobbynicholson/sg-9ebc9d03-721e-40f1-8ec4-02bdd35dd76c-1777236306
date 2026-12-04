import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface GpsTrailPoint {
  id: string;
  latitude: number;
  longitude: number;
  timestamp: string;
}

const MAX_TRAIL_POINTS = 500;

function asPoint(row: any): GpsTrailPoint | null {
  const latitude = Number(row?.latitude);
  const longitude = Number(row?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  const timestamp = String(row?.timestamp || row?.created_at || "");
  if (!timestamp || Number.isNaN(Date.parse(timestamp))) return null;
  return { id: String(row.id), latitude, longitude, timestamp };
}

function mergePoints(current: GpsTrailPoint[], incoming: GpsTrailPoint[]): GpsTrailPoint[] {
  const byId = new Map<string, GpsTrailPoint>();
  for (const point of [...current, ...incoming]) byId.set(point.id, point);
  return [...byId.values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .slice(-MAX_TRAIL_POINTS);
}

/** Loads and follows the saved GPS breadcrumbs for one selected delivery. */
export function useOrderGpsTrail(
  companyId?: string | null,
  orderId?: string | null,
  driverId?: string | null,
) {
  const [points, setPoints] = useState<GpsTrailPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPoints([]);
    setError(null);
    if (!companyId || !orderId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const loadTrail = async () => {
      let query = (supabase as any)
        .from("gps_tracking")
        .select("id, driver_id, latitude, longitude, timestamp")
        .eq("company_id", companyId)
        .eq("order_id", orderId)
        .order("timestamp", { ascending: false })
        .limit(MAX_TRAIL_POINTS);
      if (driverId) query = query.eq("driver_id", driverId);
      const { data, error: queryError } = await query;
      if (cancelled) return;
      if (queryError) {
        setError(queryError.message || "Could not load this delivery's GPS route.");
        setLoading(false);
        return;
      }
      const loaded = ((data || []) as any[])
        .map(asPoint)
        .filter((point): point is GpsTrailPoint => !!point)
        .reverse();
      setPoints((current) => mergePoints(current, loaded));
      setLoading(false);
    };
    void loadTrail();

    const channel = supabase
      .channel(`order-gps-trail:${companyId}:${orderId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "gps_tracking",
        filter: `company_id=eq.${companyId}`,
      }, (payload: any) => {
        const row = payload?.new;
        if (row?.order_id !== orderId || (driverId && row.driver_id !== driverId)) return;
        const point = asPoint(row);
        if (point) setPoints((current) => mergePoints(current, [point]));
      })
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [companyId, orderId, driverId]);

  return { points, loading, error };
}
