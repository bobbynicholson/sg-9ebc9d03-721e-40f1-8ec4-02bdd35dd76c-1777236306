import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { updateDriverLocation, type ActiveDriverTrip } from "@/services/driver/gpsTracking";
import { TRACKING_GPS_INTERVAL_MS } from "@/lib/trackingSync";

export interface DriverGPSPoint {
  latitude: number;
  longitude: number;
  updatedAt: string;
  heading?: number;
  speed?: number;
}

function driverTripErrorMessage(message?: string | null) {
  const text = String(message || "");
  if (
    /column .* does not exist/i.test(text)
    && /driver_assignment_id|service_sitting_id|assignment_type|gps_trip_duration_minutes|driver_shift_id/.test(text)
  ) {
    return "Driver GPS attribution needs database migration 20261114180000_driver_gps_trip_attribution.sql. Apply the pending Supabase migrations to enable trip tracking.";
  }
  return text || "The active driver timer could not be read.";
}

async function requestWakeLock(): Promise<any | null> {
  try {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return null;
    return await (navigator as any).wakeLock.request("screen");
  } catch {
    return null;
  }
}

/** Share foreground GPS in either field portal; attribute history only to an open trip. */
export function useDriverGPSPing(
  driverId: string | null | undefined,
  intervalMs = TRACKING_GPS_INTERVAL_MS,
) {
  const [activeTrip, setActiveTrip] = useState<ActiveDriverTrip | null>(null);
  const [activeWorkShiftId, setActiveWorkShiftId] = useState<string | null>(null);
  const [isHistoryRecording, setIsHistoryRecording] = useState(false);
  const [isTracking, setIsTracking] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  const [tripError, setTripError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const retryLocation = useCallback(() => setRetry((value) => value + 1), []);
  const [lastPingAt, setLastPingAt] = useState<number | null>(null);
  const [currentLocation, setCurrentLocation] = useState<DriverGPSPoint | null>(null);
  const [wakeLockHeld, setWakeLockHeld] = useState(false);
  const watchIdRef = useRef<number | null>(null);
  const lastWriteRef = useRef(0);
  const wakeLockRef = useRef<any | null>(null);

  // Poll the open shift so starting or stopping the normal driver timer
  // automatically starts or stops the GPS watcher on Android and iOS.
  useEffect(() => {
    if (!driverId) {
      setActiveTrip(null);
      setActiveWorkShiftId(null);
      setCurrentLocation(null);
      return;
    }
    let cancelled = false;
    const loadActiveTrip = async () => {
      const { data, error } = await (supabase as any)
        .from("driver_shifts")
        .select("id, source, order_id, driver_assignment_id, service_sitting_id, assignment_type, actual_start")
        .eq("driver_id", driverId)
        .eq("status", "active")
        .not("actual_start", "is", null)
        .is("actual_end", null)
        .is("deleted_at", null)
        .order("actual_start", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        setTripError(driverTripErrorMessage(error.message));
        setActiveTrip(null);
        setActiveWorkShiftId(null);
        return;
      }
      setTripError(null);
      setActiveWorkShiftId(data?.id || null);
      const nextTrip: ActiveDriverTrip | null = data?.order_id ? {
        shiftId: data.id,
        orderId: data.order_id,
        driverAssignmentId: data.driver_assignment_id || null,
        serviceSittingId: data.service_sitting_id || null,
        assignmentType: data.assignment_type === "collection" ? "collection" : "delivery",
        startedAt: data.actual_start || null,
      } : null;
      setActiveTrip((current) => current?.shiftId === nextTrip?.shiftId
        && current?.orderId === nextTrip?.orderId
        && current?.driverAssignmentId === nextTrip?.driverAssignmentId
        && current?.serviceSittingId === nextTrip?.serviceSittingId
        && current?.assignmentType === nextTrip?.assignmentType
        && current?.startedAt === nextTrip?.startedAt
        ? current
        : nextTrip);
    };
    void loadActiveTrip();
    const pollId = setInterval(() => void loadActiveTrip(), TRACKING_GPS_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(pollId);
    };
  }, [driverId, retry]);

  const tripKey = activeTrip
    ? `${activeTrip.shiftId}:${activeTrip.orderId}:${activeTrip.driverAssignmentId || ""}`
    : "";

  useEffect(() => {
    if (!driverId) {
      setIsTracking(false);
      setIsHistoryRecording(false);
      setCurrentLocation(null);
      setLastError(null);
      setLastPingAt(null);
      setHistoryWarning(null);
      setTripError(null);
      if (wakeLockRef.current) {
        try { wakeLockRef.current.release?.(); } catch { /* best effort */ }
        wakeLockRef.current = null;
        setWakeLockHeld(false);
      }
      return;
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setLastError("Open the portal over HTTPS to share GPS. Mobile browsers block location on an insecure connection.");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLastError("Location is unavailable on this device.");
      return;
    }

    let stopped = false;
    let savePending = false;
    lastWriteRef.current = 0;
    setCurrentLocation(null);
    setIsTracking(false);
    setIsHistoryRecording(false);
    setHistoryWarning(null);
    setLastError(null);
    const trip = activeTrip;
    const acquireWakeLock = async () => {
      if (!activeWorkShiftId) return;
      if (wakeLockRef.current) return;
      const lock = await requestWakeLock();
      if (!lock) return;
      if (stopped) { try { await lock.release?.(); } catch { /* best effort */ } return; }
      wakeLockRef.current = lock;
      setWakeLockHeld(true);
      lock.addEventListener?.("release", () => {
        wakeLockRef.current = null;
        setWakeLockHeld(false);
      });
    };
    void acquireWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === "visible") { lastWriteRef.current = 0; void acquireWakeLock(); refreshPosition(); }
      else { setIsTracking(false); setIsHistoryRecording(false); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const onOffline = () => {
      setIsTracking(false); setIsHistoryRecording(false);
      setLastError("You are offline. GPS cannot reach admin or save driving history. Reconnect and keep this portal open.");
    };
    const onOnline = () => { lastWriteRef.current = 0; refreshPosition(); };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    const onPosition = async (position: GeolocationPosition) => {
        if (stopped || savePending || document.visibilityState !== "visible") return;
        const now = Date.now();
        if (now - lastWriteRef.current < intervalMs) return;
        lastWriteRef.current = now;
        const updatedAt = new Date(now).toISOString();
        const candidate = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          updatedAt,
          heading: position.coords.heading ?? undefined,
          speed: position.coords.speed ?? undefined,
        };
        savePending = true;
        const result = await updateDriverLocation(driverId, {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy ?? undefined,
          heading: position.coords.heading ?? undefined,
          speed: position.coords.speed ?? undefined,
        }, trip || undefined, trip ? { recordHistory: true } : activeWorkShiftId ? { recordHistory: true, workShiftId: activeWorkShiftId } : { recordHistory: false });
        savePending = false;
        if (stopped) return;
        if (!result.success) {
          setCurrentLocation(null);
          setIsTracking(false);
          setIsHistoryRecording(false);
          setLastError(driverTripErrorMessage(result.error || "The GPS trip point could not be saved."));
        }
        else {
          setCurrentLocation({ ...candidate, updatedAt: result.savedAt || updatedAt });
          setIsTracking(true);
          setIsHistoryRecording(result.historySaved === true);
          setLastError(null);
          setHistoryWarning(result.warning || null);
          setLastPingAt(now);
        }
      };
    const onError = (error: GeolocationPositionError) => {
        if (stopped) return;
        setIsTracking(false);
        setIsHistoryRecording(false);
        setLastError(error.code === 1 ? "Location access is blocked. Allow it in your browser's site settings, then select Enable location."
          : error.code === 2 ? "Your device cannot determine its location. Check phone location settings and retry."
          : "GPS timed out. Keep this portal open and select Enable location.");
        if (error.code === 1 && watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
          setIsTracking(false);
        }
      };
    const positionOptions = { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 };
    const refreshPosition = () => {
      if (!stopped && document.visibilityState === "visible") navigator.geolocation.getCurrentPosition(onPosition, onError, positionOptions);
    };
    watchIdRef.current = navigator.geolocation.watchPosition(onPosition, onError, positionOptions);
    refreshPosition();
    // watchPosition may stay quiet while stationary; refresh the timestamp too.
    const positionTimer = setInterval(refreshPosition, intervalMs);

    return () => {
      stopped = true;
      clearInterval(positionTimer);
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (wakeLockRef.current) {
        try { wakeLockRef.current.release?.(); } catch { /* best effort */ }
        wakeLockRef.current = null;
        setWakeLockHeld(false);
      }
      setIsTracking(false);
    };
  }, [activeTrip, activeWorkShiftId, driverId, intervalMs, tripKey, retry]);

  // A previous success must not leave a green badge after the device stops sending.
  useEffect(() => {
    if (!lastPingAt || !isTracking) return;
    const timer = setTimeout(() => {
      setIsTracking(false); setIsHistoryRecording(false);
      setLastError("GPS has not been saved for two minutes. Keep this portal visible and select Retry GPS.");
    }, Math.max(0, 120_000 - (Date.now() - lastPingAt)));
    return () => clearTimeout(timer);
  }, [lastPingAt, isTracking]);

  return { activeTrip, activeWorkShiftId, isHistoryRecording, isTracking, lastError, lastPingAt, wakeLockHeld, currentLocation, historyWarning: tripError || historyWarning, retryLocation };
}
