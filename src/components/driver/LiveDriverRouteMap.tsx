import { useDriverNetworkLocations, NetworkLocationText } from "@/components/tracking/DriverNetworkLocation";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getOperationalAnchors, isFreshDriverLocation, isNearOperationalArea, isValidGeoPoint } from "@/lib/liveDriverLocation";
import { useDriverGPSState } from "@/components/driver/DriverPageShell";
import type { OptimizedRoute } from "@/services/routeOptimizationService";
import { TRACKING_REFRESH_INTERVAL_MS } from "@/lib/trackingSync";

const RouteMap = dynamic(
  () => import("@/components/tracking/RouteOptimizationMap"),
  { ssr: false },
);

export function LiveDriverRouteMap({
  route,
  companyId,
  driverId,
  currentOrderId,
}: {
  route: OptimizedRoute;
  companyId: string;
  driverId: string;
  currentOrderId?: string | null;
}) {
  const gps = useDriverGPSState();
  const network = useDriverNetworkLocations(companyId, driverId);
  const [savedLocation, setSavedLocation] = useState<{ latitude: number; longitude: number; updatedAt: string } | null>(null);
  const [locationError, setLocationError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setSavedLocation(null);
    const load = async () => {
      if (!driverId || !companyId) return;
      const { data, error } = await supabase.from("driver_locations")
        .select("latitude, longitude, updated_at").eq("company_id", companyId)
        .eq("driver_id", driverId).maybeSingle();
      if (cancelled) return;
      setLocationError(!!error);
      if (!error && data && isValidGeoPoint(data.latitude, data.longitude)) {
        setSavedLocation((previous) => previous && Date.parse(previous.updatedAt) > Date.parse(data.updated_at) ? previous
          : { latitude: data.latitude, longitude: data.longitude, updatedAt: data.updated_at });
      }
    };
    void load();
    const poll = setInterval(() => void load(), TRACKING_REFRESH_INTERVAL_MS);
    const channel = supabase.channel(`route-driver-position:${companyId}:${driverId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_locations", filter: `company_id=eq.${companyId}` }, (payload: any) => {
        const row = payload.new;
        if (cancelled || row?.driver_id !== driverId || row?.company_id !== companyId || !isValidGeoPoint(row.latitude, row.longitude)) return;
        setLocationError(false);
        setSavedLocation((previous) => previous && Date.parse(previous.updatedAt) > Date.parse(row.updated_at) ? previous
          : { latitude: row.latitude, longitude: row.longitude, updatedAt: row.updated_at });
      }).subscribe();
    return () => { cancelled = true; clearInterval(poll); void supabase.removeChannel(channel); };
  }, [driverId, companyId]);
  const location = gps?.currentLocation && (!savedLocation || Date.parse(gps.currentLocation.updatedAt) >= Date.parse(savedLocation.updatedAt))
    ? gps.currentLocation : savedLocation;
  const gpsFresh = !!(location && isFreshDriverLocation(location.updatedAt));
  const outsideRouteArea = !!(gpsFresh && location && !isNearOperationalArea({ lat: location.latitude, lng: location.longitude }, getOperationalAnchors(route.stops)));
  const routeLocation = gpsFresh ? location : null;
  const live = !!routeLocation;
  const ipEstimate = !gpsFresh ? network.records[0] : undefined;
  const orderId = gps?.activeTrip?.assignmentType === "delivery"
    ? gps.activeTrip.orderId
    : currentOrderId;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pb-3 text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
        {outsideRouteArea && <p role="status" className="mb-2 text-xs text-amber-800">Reported device GPS is outside this route's operating area. Showing the same saved position as admin.</p>}
        <p className="font-medium text-slate-900 dark:text-white">{live ? "Driver location · live" : "No current GPS received"}</p>
        {location && gpsFresh ? <p className="mt-1 tabular-nums">{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} · Updated {new Date(location.updatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{!live ? " · Current position is not confirmed" : ""}</p>
          : <p className="mt-1">{locationError ? "Could not load the latest location." : "The selected day's scheduled stops and recorded journey are shown below. The delivery address does not show where the driver is now."}</p>}
        {location && !gpsFresh && <details className="mt-2 text-xs text-slate-500">
          <summary className="cursor-pointer py-2">Historical GPS position · {new Date(location.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</summary>
          <p>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} · Saved {new Date(location.updatedAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}. This position is not used as the current driver location.</p>
        </details>}
        {!gpsFresh && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">{network.error ? <p className="text-sm text-amber-900">{network.error}</p> : <NetworkLocationText record={ipEstimate} />}</div>}
      </div>
      <div className="min-h-0 flex-1"><RouteMap
      route={route}
      approximateLocation={ipEstimate}
      liveTracking={{
        companyId,
        driverId,
        orderId,
        location: routeLocation,
        tracking: live,
      }}
    /></div>
    </div>
  );
}
