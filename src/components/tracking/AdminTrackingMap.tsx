import { TRACKING_GPS_INTERVAL_MS, formatTrackingTime, resolveTrackingDriverId } from "@/lib/trackingSync";
import { driverMapIcon } from "./driverMapIcon";
import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import { getTrackingFieldStaff } from "@/services/trackingFieldStaff";
import { splitDriverMapTrail } from "@/lib/driverMapTrail";
import { supabase } from "@/integrations/supabase/client";
import { useOrderGpsTrail } from "@/hooks/useOrderGpsTrail";
import { isLastKnownDriverLocation, mergeDriverLocationSnapshot, getOperationalAnchors, isFreshDriverLocation, isNearOperationalArea, isValidGeoPoint, type GeoPoint } from "@/lib/liveDriverLocation";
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
  const [resizeTick, setResizeTick] = useState(0);
  const lastResizeRef = useRef(0);
  useEffect(() => {
    const resized = () => setResizeTick((value) => value + 1);
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  useEffect(() => {
    const selectionChanged = lastSelectedOrderRef.current !== selectedOrderId;
    const wantsFit = !didInitialFitRef.current || recentreSignal !== lastSignalRef.current || selectionChanged || lastScopeRef.current !== scopeKey || resizeTick !== lastResizeRef.current;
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
    lastResizeRef.current = resizeTick;
  }, [points, focusPoints, selectedOrderId, recentreSignal, fallbackPoint, scopeKey, resizeTick, map]);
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
  const [showAllDrivers, setShowAllDrivers] = useState(false);
  const [focusedDriverId, setFocusedDriverId] = useState<string | null>(null);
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
  const [locationError, setLocationError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  // Bumped by the Recentre button to re-fit the map to all points.
  const [recentreSignal, setRecentreSignal] = useState(0);
  const selectedOrder = orders.find((order) => order.id === selectedOrderId) || null;
  const selectedDriverId = selectedOrder ? resolveTrackingDriverId(selectedOrder) : null;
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
    && isLastKnownDriverLocation(driver.last_updated, now),
  );
  const defaultVisibleDriverIds = selectedOrder
    && !showAllDrivers ? new Set(selectedDriverId ? [selectedDriverId] : [])
    : new Set(currentMappableDrivers.map((driver) => driver.id));
  const visibleDriverIds = driverVisibilityOverride?.scope === driverVisibilityScope
    ? driverVisibilityOverride.visibleIds
    : defaultVisibleDriverIds;
  useEffect(() => {
    setDriverVisibilityOverride(null);
    setDriverPickerOpen(false);
    setShowAllDrivers(false);
    setFocusedDriverId(null);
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
  const focusedDriver = currentMappableDrivers.find((driver) => driver.id === focusedDriverId);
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
  // One reader with realtime and a lightweight polling fallback.
  useEffect(() => {
    setLiveDriverLocations([]);
    setLocationError(null);
    activeDriverIdsRef.current = new Set();
    activeDriverNamesRef.current = new Map();
    if (!companyId) return;
    let cancelled = false;
    let pending = false;
    const pull = async () => {
      if (cancelled || pending || document.hidden) return;
      pending = true;
      try {
        const [result, profiles] = await Promise.all([
          supabase.from("driver_locations").select("driver_id, latitude, longitude, updated_at").eq("company_id", companyId),
          getTrackingFieldStaff(companyId),
        ]);
        if (cancelled) return;
        if (result.error) throw result.error;
        const activeProfiles = profiles.filter((profile) => profile.is_active !== false);
        activeDriverIdsRef.current = new Set(activeProfiles.map((profile) => profile.id));
        activeDriverNamesRef.current = new Map(activeProfiles.map((profile) => [profile.id, profile.full_name || "Driver"]));
        const locations = result.data || [];
        const eligible = locations.filter((point) => activeDriverIdsRef.current.has(point.driver_id)
          && isValidGeoPoint(point.latitude, point.longitude)
          && isLastKnownDriverLocation(point.updated_at));
        const hydrated: DriverLocation[] = eligible.map((point) => ({
          id: point.driver_id, driver_name: activeDriverNamesRef.current.get(point.driver_id) || "Driver",
          current_lat: Number(point.latitude), current_lng: Number(point.longitude),
          last_updated: point.updated_at, status: "active", available: true, is_active: true,
        }));
        setSuppressedLocationCount(locations.length - eligible.length);
        setLiveDriverLocations((previous) => mergeDriverLocationSnapshot(previous, hydrated));
        setLocationError(null);
        setNow(Date.now());
      } catch {
        if (!cancelled) setLocationError("Location updates interrupted. Showing saved positions; retrying automatically.");
      } finally { pending = false; }
    };
    void pull();
    const channel = supabase.channel(`driver-locations-${companyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "driver_locations", filter: `company_id=eq.${companyId}` }, (payload: any) => {
        if (cancelled) return;
        if (payload.eventType === "DELETE") { void pull(); return; }
        const row = payload.new;
        if (row?.company_id !== companyId || !row.driver_id) return;
        if (!activeDriverIdsRef.current.has(row.driver_id)) { void pull(); return; }
        if (!isValidGeoPoint(row.latitude, row.longitude) || !isFreshDriverLocation(row.updated_at)) return;
        const point: DriverLocation = {
          id: row.driver_id, driver_name: activeDriverNamesRef.current.get(row.driver_id) || "Driver",
          current_lat: Number(row.latitude), current_lng: Number(row.longitude), last_updated: row.updated_at,
          status: "active", available: true, is_active: true,
        };
        setLiveDriverLocations((previous) => mergeDriverLocationSnapshot(previous, [
          ...previous.filter((item) => item.id !== point.id), point,
        ]));
        setNow(Date.now());
        setLocationError(null);
      }).subscribe();
    const refresh = () => { if (!document.hidden) { setNow(Date.now()); void pull(); } };
    const timer = setInterval(refresh, TRACKING_GPS_INTERVAL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      void supabase.removeChannel(channel);
    };
  }, [companyId]);

  useEffect(() => {
    onDriverLocationUpdate?.(liveDriverLocations);
  }, [liveDriverLocations, onDriverLocationUpdate]);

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
          onClick={() => { setFocusedDriverId(null); setRecentreSignal((n) => n + 1); }}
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
          <p className="mt-1">{selectedOrder.driver_name || selectedDriverLocation?.driver_name || "No driver assigned"} ? {selectedDriverLocation ? (isFreshDriverLocation(selectedDriverLocation.last_updated, now) ? "Current GPS received" : "Last known GPS; waiting for update") : "Waiting for driver GPS"}</p>
          {gpsTrail.error && <p className="mt-1 text-amber-800">{gpsTrail.error}</p>}
          <button type="button" className="mt-2 rounded border border-slate-300 px-2 py-1 font-medium text-slate-800 hover:bg-slate-50" onClick={() => {
            setShowAllDrivers(true);
            setFocusedDriverId(null);
            setDriverVisibilityOverride(null);
            setRecentreSignal((value) => value + 1);
          }}>Show all staff locations</button>
        </div>
      )}

      {locationError && <p role="status" className="pb-2 text-xs text-amber-800">{locationError}</p>}
      {!selectedOrder && <div className="min-h-14 shrink-0 pb-2 pr-28 text-sm font-medium text-slate-700">
        {mappableOrders.length} order destinations · {mappableDrivers.length} staff locations
        {mappableDrivers.some((driver) => !isFreshDriverLocation(driver.last_updated, now)) && (
          <p className="mt-1 text-xs font-normal text-slate-600">Faded pins show last-known GPS. Open a pin to see when it was saved.</p>
        )}
      </div>}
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
                    <div key={driver.id} className="flex items-center gap-2 rounded-md px-2 py-2 text-xs hover:bg-slate-50">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={visibleDriverIds.has(driver.id)}
                        onChange={() => toggleDriverVisibility(driver.id)}
                        className="h-4 w-4 shrink-0 accent-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{driver.driver_name || "Driver"}</span>
                      {isAssigned && <span className="shrink-0 text-[10px] font-medium text-teal-800">Assigned</span>}
                    </label>
                      <button
                        type="button"
                        aria-label={`Locate ${driver.driver_name || "driver"}`}
                        className="shrink-0 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setDriverVisibilityOverride({ scope: driverVisibilityScope, visibleIds: new Set([...visibleDriverIds, driver.id]) });
                          setFocusedDriverId(driver.id);
                          setRecentreSignal((value) => value + 1);
                          setDriverPickerOpen(false);
                        }}
                      >Locate</button>
                    </div>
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
            {suppressedLocationCount} saved driver position{suppressedLocationCount === 1 ? " is" : "s are"} inactive, invalid, or missing a valid update time.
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
        focusPoints={focusedDriver ? [{ lat: focusedDriver.current_lat, lng: focusedDriver.current_lng }] : showAllDrivers ? [] : focusedMapPoints}
        selectedOrderId={focusedDriver ? `driver:${focusedDriver.id}` : selectedOrderId}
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
          opacity={isFreshDriverLocation(driver.last_updated, now) ? 1 : 0.5}
          eventHandlers={{ click: () => {
            const deliveries = orders.filter((order) => (order.assigned_driver_id || order.driver_id) === driver.id);
            const delivery = deliveries.find((order) => order.status === "in_transit") || deliveries.find((order) => order.status !== "delivered" && order.status !== "completed") || deliveries[0];
            if (delivery) onOrderSelect?.(delivery.id);
          } }}
        >
          <Tooltip direction="bottom">{driver.driver_name}{!isFreshDriverLocation(driver.last_updated, now) && " - Last known location"}</Tooltip>
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-sm mb-1">{driver.driver_name}</h3>
              <p className="text-xs mb-1">{isFreshDriverLocation(driver.last_updated, now) ? "Recent GPS position" : "Last known GPS - driver is not sending fresh updates"}</p>
              {!isNearOperationalArea({ lat: Number(driver.current_lat), lng: Number(driver.current_lng) }, operationalAnchorsRef.current) && (
                <p className="text-xs text-amber-800 mb-1">Outside the delivery area. Showing reported GPS location.</p>
              )}
              <p className="text-xs text-slate-500">
                Last updated: {new Date(driver.last_updated).toLocaleDateString("en-GB")} {formatTrackingTime(driver.last_updated)}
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
