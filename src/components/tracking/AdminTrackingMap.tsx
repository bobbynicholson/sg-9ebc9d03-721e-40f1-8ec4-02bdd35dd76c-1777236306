import { TRACKING_REFRESH_INTERVAL_MS, formatTrackingTime } from "@/lib/trackingSync";
import { driverMapIcon } from "./driverMapIcon";
import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { getAllFieldStaff } from "@/services/driverService";
import { splitDriverMapTrail } from "@/lib/driverMapTrail";
import { supabase } from "@/integrations/supabase/client";
import { useOrderGpsTrail } from "@/hooks/useOrderGpsTrail";
import { getOperationalAnchors, isFreshDriverLocation, isNearOperationalArea, isValidGeoPoint, type GeoPoint } from "@/lib/liveDriverLocation";
import "leaflet/dist/leaflet.css";

// Fix Leaflet default marker icon issue
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

interface DriverLocation {
  id: string;
  driver_name: string;
  current_lat: number;
  current_lng: number;
  last_updated: string;
  status: string;
  available: boolean;
  is_active?: boolean;
}

interface Order {
  id: string;
  order_number?: string;
  client_name: string;
  venue_address: string;
  venue_lat: number;
  venue_lng: number;
  status: string;
  driver_id?: string;
  assigned_driver_id?: string | null;
  driver_name?: string;
  driver_lat?: number | null;
  driver_lng?: number | null;
  dispatch_origin_address?: string | null;
  dispatch_origin_lat?: number | null;
  dispatch_origin_lng?: number | null;
}

interface AdminTrackingMapProps {
  orders: Order[];
  driverLocations: DriverLocation[];
  onDriverLocationUpdate?: (locations: DriverLocation[]) => void;
  companyId?: string;
  operationalAnchors?: GeoPoint[];
  selectedOrderId?: string | null;
  onOrderSelect?: (orderId: string) => void;
}

function hasCoords(lat: unknown, lng: unknown): boolean {
  if (lat == null || lng == null || lat === "" || lng === "") return false;
  const latitude = Number(lat);
  const longitude = Number(lng);
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
    && (latitude !== 0 || longitude !== 0);
}

// Shared vehicle pin used across all tracking maps.
const driverIcon = driverMapIcon;

// Custom venue icon (blue pin)
const venueIcon = new L.DivIcon({
  html: `<div style="background: #3b82f6; border-radius: 50% 50% 50% 0; width: 30px; height: 30px; transform: rotate(-45deg); border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center;">
    <svg style="transform: rotate(45deg);" width="16" height="16" viewBox="0 0 24 24" fill="white">
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
    </svg>
  </div>`,
  className: "venue-marker",
  iconSize: [30, 40],
  iconAnchor: [15, 40],
});

const pickupIcon = new L.DivIcon({
  html: `<div style="width:28px;height:28px;border:3px solid white;border-radius:50%;background:#b45309;box-shadow:0 2px 7px rgba(0,0,0,.28);display:grid;place-items:center"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M6 7v13h12V7M9 7V4h6v3M9 11v5M15 11v5"/></svg></div>`,
  className: "pickup-marker",
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

// Wave 70.63: MapUpdater now fits to bounds ONCE on mount instead
// of re-panning + re-zooming on every center change. Pre-fix every
// driver ping triggered setMapCenter via the average-of-points
// effect below, which triggered MapUpdater's setView, which yanked
// the user's map back to a recomputed centre mid-pan. With dozens
// of pins ticking the page felt unusable.
//
// New behaviour:
//   - Fit to the bounding box of all venue + driver points on the
//     first paint that has at least one valid coord.
//   - On subsequent renders, leave the user's map alone - they can
//     pan / zoom freely and the pins move under them.
//   - A "Recentre" button in the toolbar (rendered by the parent)
//     can call back into this via the `recentreSignal` prop to
//     manually re-fit. Not added yet; signal hook exposed for later.
function MapUpdater({
  points,
  focusPoints,
  selectedOrderId,
  recentreSignal,
  fallbackPoint,
  scopeKey,
}: {
  points: Array<{ lat: number; lng: number }>;
  focusPoints: Array<{ lat: number; lng: number }>;
  selectedOrderId?: string | null;
  recentreSignal: number;
  fallbackPoint?: GeoPoint | null;
  scopeKey: string;
}) {
  const map = useMap();
  const didInitialFitRef = useRef(false);
  const didFallbackFitRef = useRef(false);
  const lastSignalRef = useRef(0);
  const lastSelectedOrderRef = useRef<string | null | undefined>(undefined);
  const lastScopeRef = useRef<string | null>(null);
  useEffect(() => {
    const selectionChanged = lastSelectedOrderRef.current !== selectedOrderId;
    const wantsFit = !didInitialFitRef.current || recentreSignal !== lastSignalRef.current || selectionChanged || lastScopeRef.current !== scopeKey;
    if (!wantsFit) return;
    const candidates = selectedOrderId && focusPoints.length > 0 ? focusPoints : points;
    const valid = candidates.filter((p) => hasCoords(p.lat, p.lng));
    if (valid.length === 0) {
      if (!didInitialFitRef.current && !didFallbackFitRef.current && fallbackPoint && hasCoords(fallbackPoint.lat, fallbackPoint.lng)) {
        map.setView([fallbackPoint.lat, fallbackPoint.lng], 12);
        didFallbackFitRef.current = true;
      }
      return;
    }
    if (valid.length === 1) {
      map.setView([valid[0].lat, valid[0].lng], 13);
    } else {
      const bounds = L.latLngBounds(valid.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }
    didInitialFitRef.current = true;
    didFallbackFitRef.current = false;
    lastSignalRef.current = recentreSignal;
    lastSelectedOrderRef.current = selectedOrderId;
    lastScopeRef.current = scopeKey;
  }, [points, focusPoints, selectedOrderId, recentreSignal, fallbackPoint, scopeKey, map]);
  return null;
}

// Leaflet measures its container size once on init. When the map
// mounts inside a tab / card that lays out a tick later (or was
// briefly hidden), that first measurement is wrong and the tiles
// render grey / half-drawn until something forces a recompute. Call
// invalidateSize after mount (and on window resize) so the map always
// fills its 600px slot cleanly.
function InvalidateSizeFix() {
  const map = useMap();
  useEffect(() => {
    const fix = () => map.invalidateSize();
    const t1 = setTimeout(fix, 150);
    const t2 = setTimeout(fix, 600);
    window.addEventListener("resize", fix);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", fix);
    };
  }, [map]);
  return null;
}

export function AdminTrackingMap({ orders, driverLocations, onDriverLocationUpdate, companyId, operationalAnchors, selectedOrderId, onOrderSelect }: AdminTrackingMapProps) {
  const [liveDriverLocations, setLiveDriverLocations] = useState<DriverLocation[]>(driverLocations);
  const [suppressedLocationCount, setSuppressedLocationCount] = useState(0);
  const [driverPickerOpen, setDriverPickerOpen] = useState(false);
  const [driverVisibilityOverride, setDriverVisibilityOverride] = useState<{
    scope: string;
    visibleIds: Set<string>;
  } | null>(null);
  // Wave 70.63: initial map center retained for the MapContainer
  // mount (Leaflet needs an initial value), but the actual bounds
  // fit is driven by MapUpdater consuming points + recentreSignal.
  // setMapCenter no longer fires on every driver ping - the
  // average-of-points effect was driving the auto-pan jank.
  const [mapCenter] = useState<[number, number]>([-29.8587, 31.0218]); // ZA-ish fallback
  const subscriptionRef = useRef<any>(null);
  // Bumped by the Recentre button to re-fit the map to all points.
  const [recentreSignal, setRecentreSignal] = useState(0);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) || null;
  const selectedDriverId = selectedOrder?.assigned_driver_id || selectedOrder?.driver_id || null;
  const gpsTrail = useOrderGpsTrail(companyId, selectedOrder?.id, selectedDriverId);
  const activeDriverIdsRef = useRef<Set<string>>(new Set());
  const activeDriverNamesRef = useRef<Map<string, string>>(new Map());
  const operationalAnchorsRef = useRef<GeoPoint[]>([]);
  operationalAnchorsRef.current = operationalAnchors?.length
    ? operationalAnchors
    : getOperationalAnchors(orders);
  const fallbackPoint = operationalAnchorsRef.current[0] || null;
  const driverVisibilityScope = selectedOrder?.id || "__all__";
  const currentMappableDrivers = liveDriverLocations.filter((driver) =>
    driver.is_active !== false
    && hasCoords(driver.current_lat, driver.current_lng)
    && isFreshDriverLocation(driver.last_updated),
  );
  const defaultVisibleDriverIds = selectedOrder
    ? new Set(selectedDriverId ? [selectedDriverId] : [])
    : new Set(currentMappableDrivers.map((driver) => driver.id));
  const visibleDriverIds = driverVisibilityOverride?.scope === driverVisibilityScope
    ? driverVisibilityOverride.visibleIds
    : defaultVisibleDriverIds;
  useEffect(() => {
    setDriverVisibilityOverride(null);
    setDriverPickerOpen(false);
  }, [selectedOrderId]);
  const toggleDriverVisibility = (driverId: string) => {
    setDriverVisibilityOverride((current) => {
      const base = current?.scope === driverVisibilityScope
        ? current.visibleIds
        : defaultVisibleDriverIds;
      const next = new Set(base);
      if (next.has(driverId)) next.delete(driverId);
      else next.add(driverId);
      return { scope: driverVisibilityScope, visibleIds: next };
    });
  };
  // Build the points the fit-to-bounds effect needs. Cheap recompute
  // because the parent re-renders on every realtime patch anyway.
  const mapPoints = [
    ...currentMappableDrivers.filter((driver) => visibleDriverIds.has(driver.id)).map((d) => ({ lat: d.current_lat, lng: d.current_lng })),
    ...orders.map((order) => ({ lat: order.venue_lat, lng: order.venue_lng })),
  ]
    .filter((point) => hasCoords(point.lat, point.lng))
    .map((point) => ({ lat: Number(point.lat), lng: Number(point.lng) }));
  const selectedDriverLocation = selectedDriverId
    ? currentMappableDrivers.find((driver) => driver.id === selectedDriverId) || null
    : null;
  const selectedTrailPoints = gpsTrail.points.map((point) => ({ lat: point.latitude, lng: point.longitude }));
  const focusedMapPoints = selectedOrder ? [
    ...(hasCoords(selectedOrder.dispatch_origin_lat, selectedOrder.dispatch_origin_lng)
      ? [{ lat: Number(selectedOrder.dispatch_origin_lat), lng: Number(selectedOrder.dispatch_origin_lng) }]
      : []),
    ...(hasCoords(selectedDriverLocation?.current_lat ?? selectedOrder.driver_lat, selectedDriverLocation?.current_lng ?? selectedOrder.driver_lng)
      ? [{ lat: Number(selectedDriverLocation?.current_lat ?? selectedOrder.driver_lat), lng: Number(selectedDriverLocation?.current_lng ?? selectedOrder.driver_lng) }]
      : []),
    ...selectedTrailPoints,
    ...(hasCoords(selectedOrder.venue_lat, selectedOrder.venue_lng)
      ? [{ lat: Number(selectedOrder.venue_lat), lng: Number(selectedOrder.venue_lng) }]
      : []),
  ] : [];
  // Current positions are independent of trip history. Subscribe to the
  // same driver_locations rows written by either staff portal.
  useEffect(() => {
    setLiveDriverLocations([]);

    let cancelled = false;

    async function pullInitial() {
      if (!companyId) return;
      // Step A: current state from driver_locations, scoped to tenant.
      // RLS already gates the read so company_id filter is belt-and-
      // braces against any future relax.
      const { data: locations } = await (supabase as any)
        .from("driver_locations")
        .select("driver_id, latitude, longitude, updated_at")
        .eq("company_id", companyId);
      if (cancelled || !locations) return;

      // Step B: hydrate names. Single IN-query is cheaper than N
      // round-trips and the driver list is small.
      const profiles = await getAllFieldStaff(companyId);
      const activeProfiles = (profiles || []).filter((profile: any) => profile.is_active !== false);
      const activeDriverIds = new Set<string>(activeProfiles.map((profile: any) => profile.id));
      activeDriverIdsRef.current = activeDriverIds;
      activeDriverNamesRef.current = new Map(
        activeProfiles.map((profile: any) => [profile.id, profile.full_name || "Driver"]),
      );

      const eligibleLocations = locations.filter((l: any) => {
        const point = { lat: Number(l.latitude), lng: Number(l.longitude) };
        return activeDriverIds.has(l.driver_id)
          && isValidGeoPoint(point.lat, point.lng)
          && isFreshDriverLocation(l.updated_at);
      });
      setSuppressedLocationCount(locations.length - eligibleLocations.length);
      const hydrated: DriverLocation[] = eligibleLocations.map((l: any) => ({
          id: l.driver_id,
          driver_name: activeDriverNamesRef.current.get(l.driver_id) || "Driver",
          current_lat: Number(l.latitude),
          current_lng: Number(l.longitude),
          last_updated: l.updated_at,
          status: "active",
          available: true,
          is_active: true,
        }));
      if (cancelled) return;
      setLiveDriverLocations(hydrated);

    }

    pullInitial();

    // Realtime: each driver_locations INSERT/UPDATE is a fresh fix for some
    // driver. Patch (or insert) the matching row in liveDriverLocations
    // so the pin moves without re-running pullInitial.
    const channel = supabase
      .channel(`driver-locations-${companyId || "global"}`)
      .on(
        "postgres_changes",
        // Scope the feed to the tenant; validate identity and freshness below.
        companyId
          ? { event: "*", schema: "public", table: "driver_locations", filter: `company_id=eq.${companyId}` }
          : { event: "*", schema: "public", table: "driver_locations" },
        (payload: any) => {
          const row = payload?.new;
          if (!row?.driver_id || row.company_id !== companyId) return;
          const lat = Number(row.latitude);
          const lng = Number(row.longitude);
          const timestamp = row.updated_at;
          if (
            !activeDriverIdsRef.current.has(row.driver_id)
            || !isValidGeoPoint(lat, lng)
            || !isFreshDriverLocation(timestamp)
          ) return;

          setLiveDriverLocations((prev) => {
            // Belt-and-braces: only accept a driver profile that was
            // confirmed active for this tenant, including a driver who
            // has just started sending their first location row.
            const existing = prev.findIndex((d) => d.id === row.driver_id);
            if (!activeDriverIdsRef.current.has(row.driver_id)) return prev;

            const patched: DriverLocation = {
              id: row.driver_id,
              driver_name:
                existing !== -1 ? prev[existing].driver_name : activeDriverNamesRef.current.get(row.driver_id) || "Driver",
              current_lat: lat,
              current_lng: lng,
              last_updated: row.updated_at,
              status: existing !== -1 ? prev[existing].status : "active",
              available: existing !== -1 ? prev[existing].available : true,
              is_active: true,
            };
            const next =
              existing !== -1
                ? prev.map((d, i) => (i === existing ? patched : d))
                : [...prev, patched];

            return next;
          });
        },
      )
      .subscribe();

    subscriptionRef.current = channel;

    return () => {
      cancelled = true;
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDriverLocationUpdate, companyId]);

  useEffect(() => {
    onDriverLocationUpdate?.(liveDriverLocations);
  }, [liveDriverLocations, onDriverLocationUpdate]);

  // Fallback polling. The realtime subscription drops on long-running
  // tabs (browser throttling, network blips) and the operator should
  // still see fresh pins. Polls driver_locations every 30s.
  useEffect(() => {
    if (!companyId) return;
    const interval = setInterval(async () => {
      const { data: locations } = await (supabase as any)
        .from("driver_locations")
        .select("driver_id, latitude, longitude, updated_at")
        .eq("company_id", companyId);
      if (!locations) return;
      const profiles = await getAllFieldStaff(companyId);
      const activeProfiles = (profiles || []).filter((profile: any) => profile.is_active !== false);
      const activeDriverIds = new Set<string>(activeProfiles.map((profile: any) => profile.id));
      activeDriverIdsRef.current = activeDriverIds;
      activeDriverNamesRef.current = new Map(
        activeProfiles.map((profile: any) => [profile.id, profile.full_name || "Driver"]),
      );
      const eligibleLocations = locations.filter((l: any) => {
        const point = { lat: Number(l.latitude), lng: Number(l.longitude) };
        return activeDriverIds.has(l.driver_id)
          && isValidGeoPoint(point.lat, point.lng)
          && isFreshDriverLocation(l.updated_at);
      });
      setSuppressedLocationCount(locations.length - eligibleLocations.length);
      const hydrated: DriverLocation[] = eligibleLocations.map((l: any) => ({
          id: l.driver_id,
          driver_name: activeDriverNamesRef.current.get(l.driver_id) || "Driver",
          current_lat: Number(l.latitude),
          current_lng: Number(l.longitude),
          last_updated: l.updated_at,
          status: "active",
          available: true,
          is_active: true,
        }));
      setLiveDriverLocations(hydrated);

    }, TRACKING_REFRESH_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [onDriverLocationUpdate, companyId]);

  // Wave 70.63: empty-state gate now checks the actual points list
  // rather than the (0,0) sentinel. (0,0) used to be both "no data"
  // and "geocoded to Gulf of Guinea" - conflated until now.
  const hasMappable =
    currentMappableDrivers.length > 0
    || orders.some((order) => hasCoords(order.venue_lat, order.venue_lng))
    || Boolean(selectedOrder && (
      hasCoords(selectedOrder.dispatch_origin_lat, selectedOrder.dispatch_origin_lng)
      || hasCoords(selectedOrder.venue_lat, selectedOrder.venue_lng)
      || gpsTrail.points.length > 0
    ));
  // Empty state (2026-06-13): previously this replaced the whole map
  // with a grey box, so the operator never saw that the map itself
  // works - it just looked broken. Now render the base map regardless
  // (centred on the ZA fallback) with a small overlay note, so the
  // map is always visible and only the PINS are missing when there's
  // no geocoded venue / live driver yet.

  const getStatusColor = (status: string) => {
    switch (status) {
      case "confirmed": return "#3b82f6";
      case "preparing": return "#f59e0b";
      case "ready": return "#10b981";
      case "in_transit": return "#8b5cf6";
      case "delivered": return "#6b7280";
      default: return "#3b82f6";
    }
  };

  // Keep un-geocoded and partially geocoded rows out of Leaflet.
  const mappableOrders = orders.filter((order) => hasCoords(order.venue_lat, order.venue_lng));
  const mappableDrivers = currentMappableDrivers.filter((driver) => visibleDriverIds.has(driver.id));

  return (
    <div className="relative flex h-full w-full min-h-0 flex-col">
      {/* Recentre button — fits map back to all drivers + venues */}
      {hasMappable && (
        <button
          type="button"
          onClick={() => setRecentreSignal((n) => n + 1)}
          title={selectedOrder ? "Center the selected delivery route" : "Center orders and driver positions"}
          style={{ zIndex: 1000 }}
          className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 transition-colors"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>
          {selectedOrder ? "Center route" : "Center map"}
        </button>
      )}

      {selectedOrder && (
        <div className="min-h-16 shrink-0 pb-2 pr-28 text-xs text-slate-700" aria-live="polite">
          <p className="text-sm font-semibold text-slate-900">{selectedOrder.client_name || "Selected order"}</p>
          <p className="mt-1">{selectedOrder.driver_name || selectedDriverLocation?.driver_name || "No driver assigned"} ? {selectedDriverLocation ? "Current GPS received" : "Waiting for driver GPS"}</p>
          {gpsTrail.error && <p className="mt-1 text-amber-800">{gpsTrail.error}</p>}
        </div>
      )}

      {!selectedOrder && <div className="min-h-14 shrink-0 pb-2 pr-28 text-sm font-medium text-slate-700">{mappableOrders.length} order destinations · {mappableDrivers.length} staff locations</div>}
      <div className="absolute right-0 top-0 z-[1000]">
        <button
          type="button"
          aria-expanded={driverPickerOpen}
          aria-controls="tracking-driver-visibility"
          onClick={() => setDriverPickerOpen((open) => !open)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 6h11v11H3zM14 10h4l3 3v4h-7z" />
            <path d="M6.5 17a1.5 1.5 0 1 0 3 0M16.5 17a1.5 1.5 0 1 0 3 0" />
          </svg>
          Drivers
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 tabular-nums text-slate-600">
            {mappableDrivers.length}/{currentMappableDrivers.length}
          </span>
        </button>
        {driverPickerOpen && (
          <div
            id="tracking-driver-visibility"
            role="group"
            aria-label="Choose which drivers appear on the map"
            className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
          >
            <div className="border-b border-slate-100 px-3 py-2">
              <p className="text-xs font-semibold text-slate-900">
                {selectedOrder ? "Drivers for this delivery" : "Current drivers"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {selectedOrder ? "The assigned driver is selected by default." : "Choose which live driver pins to show."}
              </p>
            </div>
            {currentMappableDrivers.length > 0 ? (
              <div className="max-h-64 overflow-y-auto p-1.5">
                {currentMappableDrivers.map((driver) => {
                  const isAssigned = selectedOrder && driver.id === selectedDriverId;
                  return (
                    <label key={driver.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-xs hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={visibleDriverIds.has(driver.id)}
                        onChange={() => toggleDriverVisibility(driver.id)}
                        className="h-4 w-4 shrink-0 accent-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{driver.driver_name || "Driver"}</span>
                      {isAssigned && <span className="shrink-0 text-[10px] font-medium text-teal-800">Assigned</span>}
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="px-3 py-3 text-xs leading-5 text-slate-600">No current driver GPS is available. Driver pins appear when an active driver sends a fresh location.</p>
            )}
            {selectedOrder && (
              <button
                type="button"
                onClick={() => setDriverVisibilityOverride(null)}
                className="w-full border-t border-slate-100 px-3 py-2 text-left text-xs font-medium text-teal-800 hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-700"
              >
                Reset to assigned driver
              </button>
            )}
          </div>
        )}
      </div>

      {!hasMappable && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[1000] pointer-events-none">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-md border border-slate-200">
            No order coordinates or current driver GPS. Select an order to view its recorded progress.
          </span>
        </div>
      )}
      {currentMappableDrivers.length === 0 && suppressedLocationCount > 0 && (
        <div className="absolute bottom-4 left-3 z-[1000] max-w-[min(78%,26rem)] rounded-lg border border-amber-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm" role="status">
          <p className="font-semibold text-slate-900">No current driver GPS</p>
          <p className="mt-0.5 text-slate-600">
            {suppressedLocationCount} saved driver position{suppressedLocationCount === 1 ? " is" : "s are"} inactive, invalid, or older than 5 minutes.
          </p>
        </div>
      )}
    <div className="min-h-0 flex-1">
    <MapContainer
      center={fallbackPoint ? [fallbackPoint.lat, fallbackPoint.lng] : mapCenter}
      zoom={12}
      style={{ height: "100%", width: "100%" }}
      className="rounded-lg"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <InvalidateSizeFix />
      <MapUpdater
        points={mapPoints}
        focusPoints={focusedMapPoints}
        selectedOrderId={selectedOrderId}
        recentreSignal={recentreSignal}
        fallbackPoint={fallbackPoint}
        scopeKey={[...mappableOrders.map((order) => `order:${order.id}`), ...mappableDrivers.map((driver) => `driver:${driver.id}`)].sort().join(",")}
      />

      {/* Venue markers (orders) - only ones with valid coords. Orders
          without a geocoded venue will appear in the side list but not
          on the map. */}
      {mappableOrders.map((order) => (
        <Marker
          key={order.id}
          position={[Number(order.venue_lat), Number(order.venue_lng)]}
          icon={venueIcon}
          title={`Order ${order.order_number || order.client_name}`}
          zIndexOffset={selectedOrderId === order.id ? 500 : 0}
          eventHandlers={{ click: () => onOrderSelect?.(order.id) }}
        >
          <Tooltip direction="top">Order {order.order_number || order.client_name}</Tooltip>
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-sm mb-1">{order.order_number || "Order destination"} · {order.client_name}</h3>
              <p className="text-xs text-slate-600 mb-1">{order.venue_address}</p>
              <div className="flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded text-xs font-medium text-white"
                  style={{ backgroundColor: getStatusColor(order.status) }}
                >
                  {order.status}
                </span>
                {order.driver_name && (
                  <span className="text-xs text-slate-500">
                    Driver: {order.driver_name}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="mt-2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                onClick={() => onOrderSelect?.(order.id)}
              >
                View driver delivery progress
              </button>
            </div>
          </Popup>
        </Marker>
      ))}

      {selectedOrder && hasCoords(selectedOrder.dispatch_origin_lat, selectedOrder.dispatch_origin_lng) && (
        <Marker
          position={[Number(selectedOrder.dispatch_origin_lat), Number(selectedOrder.dispatch_origin_lng)]}
          icon={pickupIcon}
        >
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-amber-800 text-sm mb-1">Driver pickup</h3>
              <p className="text-xs text-slate-600">{selectedOrder.dispatch_origin_address || "Saved pickup pin"}</p>
            </div>
          </Popup>
        </Marker>
      )}

      {/* Live driver markers - only ones with valid GPS coords. */}
      {mappableDrivers.map((driver) => (
        <Marker
          key={driver.id}
          position={[Number(driver.current_lat), Number(driver.current_lng)]}
          icon={driverIcon}
          eventHandlers={{ click: () => {
            const deliveries = orders.filter((order) => (order.assigned_driver_id || order.driver_id) === driver.id);
            const delivery = deliveries.find((order) => order.status === "in_transit") || deliveries.find((order) => order.status !== "delivered" && order.status !== "completed") || deliveries[0];
            if (delivery) onOrderSelect?.(delivery.id);
          } }}
        >
          <Tooltip direction="bottom">{driver.driver_name}</Tooltip>
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-sm mb-1">{driver.driver_name}</h3>
              <p className="text-xs mb-1">Recent GPS position</p>
              {!isNearOperationalArea({ lat: Number(driver.current_lat), lng: Number(driver.current_lng) }, operationalAnchorsRef.current) && (
                <p className="text-xs text-amber-800 mb-1">Outside the delivery area. Showing reported GPS location.</p>
              )}
              <p className="text-xs text-slate-500">
                Last updated: {formatTrackingTime(driver.last_updated)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                📍 {Number(driver.current_lat).toFixed(4)}, {Number(driver.current_lng).toFixed(4)}
              </p>
            </div>
          </Popup>
        </Marker>
      ))}

      {selectedOrder && splitDriverMapTrail(gpsTrail.points).filter((segment) => segment.length > 1).map((segment, index) => (
        <Polyline
          key={`gps-trail-${selectedOrder.id}:${index}`}
          positions={segment}
          color="#0f766e"
          weight={6}
          opacity={0.92}
        />
      ))}
    </MapContainer>
    </div>
    </div>
  );
}
