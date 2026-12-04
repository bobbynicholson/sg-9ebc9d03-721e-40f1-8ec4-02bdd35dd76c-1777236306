import { formatTrackingTime } from "@/lib/trackingSync";
import { driverMapIcon } from "./driverMapIcon";
import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from "react-leaflet";
import L from "leaflet";
import { supabase } from "@/integrations/supabase/client";
import "leaflet/dist/leaflet.css";
import { isCurrentTripLocation } from "@/lib/clientTripLocation";

// Fix Leaflet default marker icon issue
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png",
});

interface ClientTrackingMapProps {
  orderId: string;
  driverLocation?: {
    lat: number;
    lng: number;
    driver_name: string;
    driver_phone?: string;
    last_updated: string;
  };
  // Venue coords can be null when the delivery address was never geocoded.
  // The map still runs in a driver-only mode in that case (see below), so
  // lat/lng are nullable rather than hard-required.
  venueLocation: {
    lat: number | null | undefined;
    lng: number | null | undefined;
    address: string;
  };
  orderStatus: string;
  estimatedArrival?: string;
  onLocationUpdate?: (location: { lat: number; lng: number }) => void;
  // When false, the map stops following the driver entirely: no GPS
  // subscription/polling, no driver pin, and no driver->venue route line
  // (the "distance"). Used once the trip is finished so a delivered +
  // collected order settles to just the venue pin. Defaults to true.
  trackDriver?: boolean;
  trackingDriverId?: string | null;
}

// Shared vehicle pin used across all tracking maps.
const driverIcon = driverMapIcon;

// Custom venue icon (red pin - destination)
const venueIcon = new L.DivIcon({
  html: `<div style="background: #ef4444; border-radius: 50% 50% 50% 0; width: 40px; height: 40px; transform: rotate(-45deg); border: 4px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center;">
    <svg style="transform: rotate(45deg);" width="20" height="20" viewBox="0 0 24 24" fill="white">
      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
    </svg>
  </div>`,
  className: "venue-marker-client",
  iconSize: [40, 50],
  iconAnchor: [20, 50],
});

// Keep BOTH the driver and the destination framed at all times. When only
// the venue is known we centre on it; once the driver pin lands we fit a
// bounding box around the two (with padding) so the customer always sees
// where the driver is AND where it's heading - and it re-fits as the driver
// moves. Replaces the old avg-centre + zoom-guess which often pushed the
// driver off-screen.
function FitBounds({
  driver,
  venue,
}: {
  driver: { lat: number; lng: number } | null;
  venue: { lat: number; lng: number } | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (driver && venue) {
      const bounds = L.latLngBounds([
        [driver.lat, driver.lng],
        [venue.lat, venue.lng],
      ]);
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
    } else if (venue) {
      map.setView([venue.lat, venue.lng], 14);
    } else if (driver) {
      // Driver-only mode (venue not geocoded): keep the driver framed.
      map.setView([driver.lat, driver.lng], 15);
    }
  }, [driver?.lat, driver?.lng, venue?.lat, venue?.lng, map]);
  return null;
}

export function ClientTrackingMap({
  orderId,
  driverLocation,
  venueLocation,
  orderStatus,
  estimatedArrival,
  onLocationUpdate,
  trackDriver = true,
  trackingDriverId,
}: ClientTrackingMapProps) {
  const [candidateLocation, setLiveDriverLocation] = useState(driverLocation);
  const [tripStartedAt, setTripStartedAt] = useState<string | null>(null);
  const [locationOrderId, setLocationOrderId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const liveDriverLocation = trackDriver && locationOrderId === orderId
    && isCurrentTripLocation(candidateLocation, tripStartedAt, now) ? candidateLocation : undefined;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const [mapCenter, setMapCenter] = useState<[number, number]>([0, 0]);
  const [mapZoom, setMapZoom] = useState(13);
  const subscriptionRef = useRef<any>(null);
  const [driverId, setDriverId] = useState<string | null>(null);

  // Keep the latest callback + parent-provided location in refs so the
  // realtime + polling effects below can depend ONLY on stable values
  // ([orderId, driverId, trackDriver]). Without this, the un-memoized
  // onLocationUpdate and the per-poll-new driverLocation object sat in the
  // effect deps, tearing down and re-subscribing the driver_locations
  // realtime channel every ~5s - which defeated the instant path and
  // snapped the pin back to a staler prop (visible flicker).
  const onLocationUpdateRef = useRef(onLocationUpdate);
  const driverLocationRef = useRef(driverLocation);
  useEffect(() => { onLocationUpdateRef.current = onLocationUpdate; }, [onLocationUpdate]);
  useEffect(() => { driverLocationRef.current = driverLocation; }, [driverLocation]);

  // Fetch driver ID for the order. Catering orders may use
  // assigned_driver_id (current dispatch flow) or driver_id (legacy),
  // so we read both and prefer the current column.
  useEffect(() => {
    let cancelled = false;
    setDriverId(null);
    setTripStartedAt(null);
    setLocationOrderId(null);
    setLiveDriverLocation(undefined);
    const fetchDriverId = async () => {
      const { data: order } = await supabase
        .from("orders")
        .select("driver_id, assigned_driver_id, picked_up_at")
        .eq("id", orderId)
        .maybeSingle();
      const resolved = trackingDriverId ||
        (order as any)?.assigned_driver_id || (order as any)?.driver_id || null;
      let startedAt = (order as any)?.picked_up_at || null;
      if (orderStatus === "delivered" && resolved && trackDriver) {
        const { data: shift } = await (supabase as any).from("driver_shifts")
          .select("actual_start").eq("order_id", orderId).eq("driver_id", resolved)
          .eq("status", "active").is("actual_end", null).is("deleted_at", null)
          .order("actual_start", { ascending: false }).limit(1).maybeSingle();
        startedAt = shift?.actual_start || null;
      }
      if (cancelled) return;
      setLocationOrderId(orderId);
      setTripStartedAt(startedAt);
      if (resolved) setDriverId(resolved);
    };
    fetchDriverId();
    return () => { cancelled = true; };
  }, [orderId, orderStatus, trackingDriverId, trackDriver]);

  // Calculate map center to show both driver and destination
  useEffect(() => {
    if (liveDriverLocation && venueLocation.lat && venueLocation.lng) {
      const avgLat = (liveDriverLocation.lat + venueLocation.lat) / 2;
      const avgLng = (liveDriverLocation.lng + venueLocation.lng) / 2;
      setMapCenter([avgLat, avgLng]);
      
      // Calculate distance and adjust zoom
      const distance = calculateDistance(
        liveDriverLocation.lat,
        liveDriverLocation.lng,
        venueLocation.lat,
        venueLocation.lng
      );
      
      // Closer distance = higher zoom
      if (distance < 2) setMapZoom(15);
      else if (distance < 5) setMapZoom(14);
      else if (distance < 10) setMapZoom(13);
      else setMapZoom(12);
    } else if (venueLocation.lat && venueLocation.lng) {
      setMapCenter([venueLocation.lat, venueLocation.lng]);
      setMapZoom(14);
    } else if (liveDriverLocation && Number.isFinite(Number(liveDriverLocation.lat)) && Number.isFinite(Number(liveDriverLocation.lng))) {
      // Driver-only mode: no geocoded venue, but we have a live GPS fix.
      // Follow the driver so the customer still sees the vehicle moving.
      setMapCenter([Number(liveDriverLocation.lat), Number(liveDriverLocation.lng)]);
      setMapZoom(14);
    }
  }, [liveDriverLocation, venueLocation]);

  // Phase 2 #2: subscribe to the right tables. The foreground GPS
  // pinger writes to driver_locations (current state) + gps_tracking
  // (history) - it does NOT touch profiles.current_lat. The previous
  // subscription on profiles UPDATE was a no-op for live tracking;
  // the pin only moved when the legacy column happened to be set.
  //
  // New shape:
  //   - Realtime channel listens on gps_tracking INSERTs filtered to
  //     this driver, so each fresh fix lands as a pin patch.
  //   - 15s polling fallback reads driver_locations (single-row PK
  //     lookup) plus a parallel profiles read for name/phone, which
  //     gps_tracking doesn't carry.
  // Trip finished: drop the driver pin and stop following. Clears the
  // marker + route line so the map shows only the venue once everything's
  // done, and the subscription/polling effects below bail out.
  useEffect(() => {
    if (!trackDriver) setLiveDriverLocation(undefined);
  }, [trackDriver]);

  useEffect(() => {
    if (!driverId || !trackDriver) return;

    // Seed from the parent's location only when it actually has one, so a
    // (re)subscribe never clears a pin the child already resolved.
    if (driverLocationRef.current) setLiveDriverLocation(driverLocationRef.current);

    // Shared patch used by both realtime sources below. Reads name/phone
    // + the callback from refs so this effect stays subscribed across
    // parent re-renders (deps: orderId/driverId/trackDriver only).
    const applyFix = (lat: number, lng: number, ts?: string) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      setLiveDriverLocation((prev) => ({
        lat,
        lng,
        driver_name: prev?.driver_name || driverLocationRef.current?.driver_name || "Your Driver",
        driver_phone: prev?.driver_phone || driverLocationRef.current?.driver_phone,
        last_updated: ts || "",
      }));
      onLocationUpdateRef.current?.({ lat, lng });
    };

    const channel = supabase
      .channel(`client-tracking-${orderId}-${driverId}`)
      // gps_tracking append-only history. Kept for when GPS history is
      // published/repaired; today it does not fire (table not in the
      // realtime publication + a legacy insert trigger rejects rows).
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "gps_tracking",
          filter: `driver_id=eq.${driverId}`,
        },
        (payload: any) => {
          const row = payload?.new;
          if (!row) return;
          applyFix(Number(row.latitude), Number(row.longitude), row.timestamp);
        },
      )
      // driver_locations is the current-state row the pinger UPSERTs on
      // every fix - this is the real instant path. Requires the table to
      // be a member of the supabase_realtime publication (migration
      // 20260705210000). Listens to INSERT (first fix) + UPDATE (each
      // subsequent fix). Poll below still covers backgrounded tabs.
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "driver_locations",
          filter: `driver_id=eq.${driverId}`,
        },
        (payload: any) => {
          const row = payload?.new;
          if (!row) return;
          applyFix(Number(row.latitude), Number(row.longitude), row.updated_at);
        },
      )
      .subscribe();

    subscriptionRef.current = channel;

    return () => {
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
      }
    };
    // Deps are intentionally only the stable identifiers: driverLocation +
    // onLocationUpdate are read through refs so the channel isn't torn down
    // and re-created on every parent render / poll tick.
  }, [orderId, driverId, trackDriver]);

  // Fallback polling. Realtime drops on backgrounded mobile tabs, so
  // we still pull driver_locations every 5s to keep the pin warm.
  useEffect(() => {
    if (!driverId || !trackDriver) return;
    let active = true;

    // Pin + name in parallel; driver_locations.driver_id is the PK
    // so maybeSingle keeps the no-row case quiet.
    const pollOnce = async () => {
      const [{ data: pin }, { data: profile }] = await Promise.all([
        (supabase as any)
          .from("driver_locations")
          .select("latitude, longitude, updated_at")
          .eq("driver_id", driverId)
          .maybeSingle(),
        supabase
          .from("profiles")
          .select("full_name, phone")
          .eq("id", driverId)
          .maybeSingle(),
      ]);
      if (!active) return;
      if (pin && pin.latitude != null && pin.longitude != null) {
        const lat = Number(pin.latitude);
        const lng = Number(pin.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        const newLocation = {
          lat,
          lng,
          driver_name: (profile as any)?.full_name || "Your Driver",
          driver_phone: (profile as any)?.phone,
          last_updated: pin.updated_at || "",
        };
        setLiveDriverLocation(newLocation);
        onLocationUpdateRef.current?.({ lat, lng });
      }
    };

    // Fetch the driver's pin IMMEDIATELY so the dot shows on open instead
    // of staying blank until the first tick, then keep it warm. 5s cadence
    // so the pin feels live even when the realtime publication isn't
    // carrying driver_locations yet (the instant path above); it's a
    // single-row PK read so the extra frequency is cheap.
    void pollOnce();
    const interval = setInterval(pollOnce, 5000);

    return () => { active = false; clearInterval(interval); };
    // onLocationUpdate read via ref so the 5s poll isn't reset every render.
  }, [driverId, trackDriver]);

  // Coord guard. Leaflet's projection blows up on null / undefined / NaN
  // and we've seen orders without a geocoded venue reach this component.
  // The whole page crashes when one bad coord lands, so every Marker /
  // Polyline goes through this check.
  const hasCoords = (lat: any, lng: any): boolean => {
    const a = Number(lat);
    const b = Number(lng);
    return Number.isFinite(a) && Number.isFinite(b) && (a !== 0 || b !== 0);
  };

  const venueOk = hasCoords(venueLocation?.lat, venueLocation?.lng);
  const driverOk = !!liveDriverLocation && hasCoords(liveDriverLocation.lat, liveDriverLocation.lng);

  if (mapCenter[0] === 0 && mapCenter[1] === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-100 rounded-lg">
        <p className="text-slate-600 px-5 text-center">Waiting for driver location.</p>
      </div>
    );
  }

  // Nothing to plot at all - no geocoded venue AND no live driver GPS.
  // Only then show the graceful fallback rather than asking Leaflet to
  // project a null lat/lng (which crashes the page). When the venue is
  // missing but the driver's GPS is live we still render below in
  // driver-only mode so the customer sees the vehicle moving.
  if (!venueOk && !driverOk) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-100 rounded-lg">
        <p className="text-slate-500 text-sm text-center px-4">
          Map unavailable - delivery address hasn't been geocoded yet.
        </p>
      </div>
    );
  }

  // Function DECLARATION (hoisted) on purpose: the map-center useEffect
  // above calls this, but the early `return`s between here and there mean
  // a `const` arrow would still be in its temporal dead zone when that
  // effect fires on the first (loading) render - crashing the whole map
  // with "Cannot access 'calculateDistance' before initialization" the
  // moment an order has BOTH a geocoded venue and a live driver (i.e. a
  // real dispatched delivery). Hoisting removes the TDZ.
  function calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  const getRouteColor = () => {
    switch (orderStatus) {
      case "in_transit": return "#10b981";
      case "preparing": return "#f59e0b";
      case "ready": return "#3b82f6";
      default: return "#6b7280";
    }
  };

  return (
    <div className="relative h-full w-full">
    <MapContainer
      center={mapCenter}
      zoom={mapZoom}
      style={{ height: "100%", width: "100%" }}
      className="rounded-lg"
      zoomControl={true}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitBounds
        driver={driverOk && liveDriverLocation ? { lat: Number(liveDriverLocation.lat), lng: Number(liveDriverLocation.lng) } : null}
        venue={venueOk ? { lat: Number(venueLocation.lat), lng: Number(venueLocation.lng) } : null}
      />
      
      {/* Venue marker (destination) - only when the address is geocoded. */}
      {venueOk && (
        <Marker
          position={[Number(venueLocation.lat), Number(venueLocation.lng)]}
          icon={venueIcon}
        >
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-sm mb-1">📍 Your Delivery Location</h3>
              <p className="text-xs text-slate-600">{venueLocation.address}</p>
              {estimatedArrival && (
                <p className="text-xs text-brand-primary font-medium mt-2">
                  ETA: {new Date(estimatedArrival).toLocaleTimeString()}
                </p>
              )}
            </div>
          </Popup>
        </Marker>
      )}

      {/* Live driver marker - only when we have valid GPS coords. */}
      {driverOk && liveDriverLocation && (
        <Marker
          position={[Number(liveDriverLocation.lat), Number(liveDriverLocation.lng)]}
          icon={driverIcon}
          title="Driver current location"
          alt="Driver car"
        >
          <Popup>
            <div className="p-2">
              <h3 className="font-semibold text-sm mb-1">{liveDriverLocation.driver_name}</h3>
              <p className="text-xs text-brand-primary font-medium mb-1">On the way with your order!</p>
              {liveDriverLocation.driver_phone && (
                <p className="text-xs text-slate-600 mb-1">
                  📞 {liveDriverLocation.driver_phone}
                </p>
              )}
              <p className="text-xs text-slate-400">
                Last updated: {formatTrackingTime(liveDriverLocation.last_updated)}
              </p>
            </div>
          </Popup>
        </Marker>
      )}

      {/* Route line from driver to destination - both ends must have
          valid coords or Leaflet's projection crashes the whole map.
          Skipped in driver-only mode (no geocoded venue). */}
      {driverOk && venueOk && liveDriverLocation && (
        <Polyline
          positions={[
            [Number(liveDriverLocation.lat), Number(liveDriverLocation.lng)],
            [Number(venueLocation.lat), Number(venueLocation.lng)]
          ]}
          color={getRouteColor()}
          weight={4}
          opacity={0.8}
          dashArray="10, 10"
        />
      )}
    </MapContainer>
    <div className="pointer-events-none absolute bottom-7 left-3 right-3 z-[450] sm:left-4 sm:right-auto sm:max-w-sm">
      <div role="status" className="rounded-lg bg-white px-4 py-3 shadow-md dark:bg-slate-900">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          {!trackDriver ? "Delivery location" : driverOk ? `${liveDriverLocation?.driver_name || "Your driver"} is on the way` : "Waiting for driver location"}
        </p>
        <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">
          {!trackDriver ? "Your event venue is marked on the map."
            : driverOk ? "Car: driver location · Red pin: your venue. Dashed line shows direction, not the road route."
            : "Your delivery venue is marked on the map."}
        </p>
      </div>
    </div>
    </div>
  );
}
