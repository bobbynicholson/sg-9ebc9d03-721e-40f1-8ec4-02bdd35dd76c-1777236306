import { driverMapIcon } from "./driverMapIcon";
import type { DriverIpEstimate } from "@/lib/driverIpLocation";
import { getOperationalAnchors, isNearOperationalArea } from "@/lib/liveDriverLocation";
import { splitDriverMapTrail } from "@/lib/driverMapTrail";
import { formatClock } from "@/lib/portalTime";
import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, Tooltip, CircleMarker, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Badge } from "@/components/ui/badge";
import { MapPin, Clock } from "lucide-react";
import { useOrderGpsTrail } from "@/hooks/useOrderGpsTrail";
import { useDriverGpsTrail } from "@/hooks/useDriverGpsTrail";

// Fix for default marker icons
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

// Custom numbered markers for route sequence
const createNumberedIcon = (number: number, color: string) => {
  return L.divIcon({
    html: `
      <div style="
        background-color: ${color};
        width: 36px;
        height: 36px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 3px solid white;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        font-weight: bold;
        font-size: 14px;
        color: white;
      ">
        ${number}
      </div>
    `,
    className: "numbered-marker",
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
};

// Coord guard. Leaflet's projection blows up on null / undefined / NaN.
// Stops without geocoded venues reach this component, so every Marker
// and Polyline goes through this filter.
const hasCoords = (lat: any, lng: any): boolean => {
  if (lat == null || lng == null || lat === "" || lng === "") return false;
  const a = Number(lat);
  const b = Number(lng);
  return Number.isFinite(a) && a >= -90 && a <= 90
    && Number.isFinite(b) && b >= -180 && b <= 180
    && (a !== 0 || b !== 0);
};

function MapUpdater({ points, focusKey }: { points: Array<[number, number]>; focusKey: string }) {
  const map = useMap();
  const didInitialFit = useRef(false);
  const lastFocusKey = useRef("");

  useEffect(() => {
    const valid = points.filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));
    if (valid.length === 0) return;
    if (didInitialFit.current && lastFocusKey.current === focusKey) return;
    if (valid.length === 1) map.setView(valid[0], 14);
    else map.fitBounds(L.latLngBounds(valid), { padding: [44, 44], maxZoom: 14 });
    didInitialFit.current = true;
    lastFocusKey.current = focusKey;
  }, [points, focusKey, map]);

  return null;
}

function AnimatedRouteLine({ points, routeKey }: { points: Array<[number, number]>; routeKey: string }) {
  const map = useMap();
  const pointsKey = points.map(([lat, lng]) => `${lat},${lng}`).join(";");

  useEffect(() => {
    if (points.length < 2) return;
    const line = L.polyline(points, { color: "#2563eb", weight: 3, opacity: 0.75, dashArray: "6 8" }).addTo(map);
    return () => { line.remove(); };
  // `pointsKey` captures the route geometry without restarting on a new array identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, pointsKey, routeKey]);

  return null;
}

interface RouteOptimizationMapProps {
  approximateLocation?: DriverIpEstimate;
  equipmentPickup?: boolean;
  companyId?: string | null;
  route: {
    stops: any[];
    total_distance: number;
    total_duration: number;
    driver_id?: string;
    route_date?: string;
    saved_route_id?: string;
    route_status?: string | null;
    route_source?: "saved" | "assigned" | "preview";
    driver_name?: string;
  };
  liveTracking?: {
    companyId: string;
    driverId: string;
    orderId?: string | null;
    location?: { latitude: number; longitude: number; updatedAt?: string | null } | null;
    tracking?: boolean;
  };
}

const liveDriverIcon = driverMapIcon;

const pickupIcon = L.divIcon({
  html: `<div style="width:30px;height:30px;border:3px solid white;border-radius:50%;background:#b45309;box-shadow:0 2px 7px rgba(0,0,0,.28);display:grid;place-items:center"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M6 7v13h12V7M9 7V4h6v3M9 11v5M15 11v5"/></svg></div>`,
  className: "pickup-marker",
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

export default function RouteOptimizationMap({ route, liveTracking, companyId, approximateLocation, equipmentPickup = false }: RouteOptimizationMapProps) {
  const [showMapDetails, setShowMapDetails] = useState(false);
  const [showAllStops, setShowAllStops] = useState(false);
  const activeOrderId = liveTracking?.orderId || null;
  const orderGpsTrail = useOrderGpsTrail(liveTracking?.companyId, activeOrderId, liveTracking?.driverId);
  const driverGpsTrail = useDriverGpsTrail(
    liveTracking?.companyId || companyId,
    route?.driver_id,
    route?.route_date,
    !!route?.route_date,
  );
  const gpsTrail = route?.route_date ? driverGpsTrail : orderGpsTrail;
  const operationalAnchors = getOperationalAnchors(route?.stops || []);
  const routeGpsPoints = gpsTrail.points.filter((point) => isNearOperationalArea({ lat: point.latitude, lng: point.longitude }, operationalAnchors));
  if (!route || !route.stops || route.stops.length === 0) {
    return null;
  }

  // Filter to stops that have valid coords. Anything else is excluded
  // from the polyline + markers + bounds calc so a single ungeocoded
  // stop can't crash the whole map.
  const mappableStops = route.stops.filter((s) => hasCoords(s.venue_lat, s.venue_lng));

  if (mappableStops.length === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-100 rounded-lg">
        <p className="text-slate-500 text-sm text-center px-4">
          Route map unavailable - none of the stops have been geocoded yet.
        </p>
      </div>
    );
  }

  const activeStop = activeOrderId
    ? route.stops.find((stop) => stop.order_id === activeOrderId)
    : route.stops.find((stop) => !["completed", "delivered"].includes(String(stop.status).toLowerCase()));
  const pickupStop = activeStop || route.stops[0];
  const visibleStops = !showAllStops && liveTracking && activeStop
    ? mappableStops.filter((stop) => stop.id === activeStop.id) : mappableStops;
  const pickupPoint = hasCoords(pickupStop?.dispatch_origin_lat, pickupStop?.dispatch_origin_lng)
    ? [Number(pickupStop.dispatch_origin_lat), Number(pickupStop.dispatch_origin_lng)] as [number, number]
    : null;
  // The planned sequence includes the exact pickup pin when available.
  const stopCoordinates = visibleStops.map((stop) => [
    Number(stop.venue_lat),
    Number(stop.venue_lng),
  ]) as [number, number][];
  const routeCoordinates = pickupPoint
    && (pickupPoint[0] !== stopCoordinates[0]?.[0] || pickupPoint[1] !== stopCoordinates[0]?.[1])
    ? [pickupPoint, ...stopCoordinates]
    : stopCoordinates;
  const gpsCoordinates = routeGpsPoints.map((point) => [point.latitude, point.longitude] as [number, number]);
  const livePoint = liveTracking?.location && hasCoords(liveTracking.location.latitude, liveTracking.location.longitude)
    ? [liveTracking.location.latitude, liveTracking.location.longitude] as [number, number]
    : gpsCoordinates[gpsCoordinates.length - 1] || null;
  const trailSegments = splitDriverMapTrail(routeGpsPoints);
  const displayedTrail = gpsCoordinates.slice();
  if (livePoint && liveTracking?.tracking && (!displayedTrail.length
    || displayedTrail[displayedTrail.length - 1][0] !== livePoint[0]
    || displayedTrail[displayedTrail.length - 1][1] !== livePoint[1])) {
    displayedTrail.push(livePoint);
  }
  const mapFitPoints = [
    ...(showMapDetails ? routeCoordinates : stopCoordinates),
    ...(showMapDetails ? displayedTrail : []),
    ...(livePoint ? [livePoint] : []),
    ...(approximateLocation?.latitude != null && approximateLocation?.longitude != null && isNearOperationalArea({ lat: approximateLocation.latitude, lng: approximateLocation.longitude }, operationalAnchors) ? [[approximateLocation.latitude, approximateLocation.longitude] as [number, number]] : []),
  ].filter(([lat, lng]) => hasCoords(lat, lng));
  const lastPointTime = liveTracking?.location?.updatedAt
    || routeGpsPoints[routeGpsPoints.length - 1]?.timestamp
    || null;

  // Calculate color based on priority
  const getMarkerColor = (priority: number) => {
    if (priority === 1) return "#ef4444"; // High priority - red
    if (priority === 3) return "#64748b"; // Low priority - gray
    return "#3b82f6"; // Normal priority - blue
  };
  const routeFocusKey = [
    route.saved_route_id || route.driver_id || "preview",
    route.route_date || "undated",
    ...routeCoordinates.map(([lat, lng]) => `${lat},${lng}`),
  ].join(":");

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {!equipmentPickup && <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{activeStop?.client_name ? `Destination: ${activeStop.client_name}` : "Delivery stops"}</p>
          <p className="text-xs text-slate-600">{livePoint && liveTracking?.tracking ? "Vehicle: current GPS" : "Waiting for current GPS"} · Numbered pins: destinations</p>
        </div>
        <div className="flex gap-1">
          <button type="button" aria-pressed={showAllStops} onClick={() => setShowAllStops((value) => !value)} className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2">{showAllStops ? "Current stop" : "All stops"}</button>
          <button type="button" aria-expanded={showMapDetails} onClick={() => setShowMapDetails((value) => !value)} className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2">Map details</button>
        </div>
      </div>}
      <div className="min-h-0 flex-1">
    <MapContainer
      center={mapFitPoints[0] || [Number(mappableStops[0].venue_lat), Number(mappableStops[0].venue_lng)]}
      zoom={13}
      style={{ height: "100%", width: "100%", borderRadius: "8px" }}
    >
      <MapUpdater points={mapFitPoints} focusKey={`${routeFocusKey}:${activeOrderId || "all-stops"}:${livePoint ? "live" : "planned"}`} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {approximateLocation?.latitude != null && approximateLocation?.longitude != null && <CircleMarker center={[approximateLocation.latitude, approximateLocation.longitude]} radius={18} pathOptions={{ color: "#b45309", fillColor: "#f59e0b", fillOpacity: 0.15, dashArray: "4 4" }}>
        <Tooltip>IP-estimated area: {approximateLocation.area}. Approximate; not a driver GPS position.</Tooltip>
        <Popup><strong>Approximate IP area</strong><p>{approximateLocation.area}</p><p>Not a confirmed driver position. No route or arrival is inferred from this estimate.</p></Popup>
      </CircleMarker>}
      {/* Planned path draws from the pickup through every stop on selection. */}
      {showMapDetails && <AnimatedRouteLine points={routeCoordinates} routeKey={routeFocusKey} />}

      {/* Solid breadcrumb line follows the driver's saved GPS points. */}
      {showMapDetails && trailSegments.filter((segment) => segment.length > 1).map((segment, index) => (
        <Polyline key={`recorded:${index}`} positions={segment} color="#0f766e" weight={5} opacity={0.9} />
      ))}
      {showMapDetails && routeGpsPoints[0] && <CircleMarker center={[routeGpsPoints[0].latitude, routeGpsPoints[0].longitude]} radius={6} pathOptions={{ color: "#0f766e", fillColor: "#ffffff", fillOpacity: 1 }}>
        <Popup><strong>First recorded GPS point</strong><p>{new Date(routeGpsPoints[0].timestamp).toLocaleString()}</p><p>This is where GPS recording began, not necessarily where the journey started.</p></Popup>
      </CircleMarker>}

      {/* Stop markers */}
      {visibleStops.map((stop) => (
        <Marker
          key={stop.id}
          position={[Number(stop.venue_lat), Number(stop.venue_lng)]}
          icon={equipmentPickup ? pickupIcon : createNumberedIcon(mappableStops.indexOf(stop) + 1, getMarkerColor(["completed", "delivered"].includes(String(stop.status)) ? 3 : stop.priority))}
        >
          <Tooltip direction="top">{mappableStops.indexOf(stop) + 1}. {stop.client_name} · {String(stop.status || "scheduled").replace(/_/g, " ")}</Tooltip>
          <Popup>
            <div className="p-2 min-w-[200px]">
              <div className="mb-2">
                <Badge className={
                  stop.priority === 1 ? "bg-rose-100 text-rose-800" :
                  stop.priority === 3 ? "bg-gray-100 text-gray-800" :
                  "bg-blue-100 text-blue-800"
                }>
                  Stop #{mappableStops.indexOf(stop) + 1}
                </Badge>
              </div>
              <h3 className="font-semibold mb-2">{stop.client_name}</h3>
              <p className="mb-2 font-medium capitalize">{String(stop.status || "scheduled").replace(/_/g, " ")}</p>
              <div className="space-y-1 text-sm text-slate-600">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{stop.venue_address}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 flex-shrink-0" />
                  <span>{equipmentPickup ? "Pickup scheduled" : "Delivery due"}: {new Date(stop.delivery_time).toLocaleString()}</span>
                </div>
                {stop.pickup_time && <p>Pickup scheduled: {formatClock(stop.pickup_time)}</p>}
                {stop.picked_up_at && <p>Picked up: {new Date(stop.picked_up_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>}
                {stop.delivered_at && <p>Delivered: {new Date(stop.delivered_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>}
                {!equipmentPickup && <div className="mt-2 pt-2 border-t">
                  <p className="text-xs text-slate-500">
                    Priority: {stop.priority === 1 ? "High" : stop.priority === 3 ? "Low" : "Normal"}
                  </p>
                </div>}
              </div>
            </div>
          </Popup>
        </Marker>
      ))}

      {showMapDetails && pickupPoint && (
        <Marker position={pickupPoint} icon={pickupIcon}>
          <Tooltip direction="top">Pickup / base</Tooltip>
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-amber-800 mb-1">Pickup location</h3>
              <p className="text-sm text-slate-600">{pickupStop?.dispatch_origin_address || "Saved driver pickup pin"}</p>
            </div>
          </Popup>
        </Marker>
      )}

      {livePoint && (
        <Marker position={livePoint} icon={liveDriverIcon}>
          <Tooltip direction="bottom">{liveTracking?.tracking ? "Live driver" : "Last recorded position"}</Tooltip>
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-teal-800 mb-1">
                {liveTracking?.tracking ? "Your live location" : "Last known location"}
              </h3>
              <p className="text-sm text-slate-600">{lastPointTime ? `Updated ${new Date(lastPointTime).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "GPS location received"}</p>
            </div>
          </Popup>
        </Marker>
      )}

    </MapContainer>
      </div>
      {showMapDetails && <div className="shrink-0 text-xs text-slate-600">
        <p>{route.stops.filter((stop) => ["completed", "delivered"].includes(String(stop.status))).length}/{route.stops.length} delivered · {routeGpsPoints.length} recorded GPS points</p>
        <p>Dashed blue: planned stop sequence, not road directions. Solid teal: recorded journey.</p>
        {lastPointTime && <p>GPS updated {new Date(lastPointTime).toLocaleTimeString()}</p>}
        {gpsTrail.error && <p className="text-amber-800">{gpsTrail.error}</p>}
      </div>}
    </div>
  );
}
