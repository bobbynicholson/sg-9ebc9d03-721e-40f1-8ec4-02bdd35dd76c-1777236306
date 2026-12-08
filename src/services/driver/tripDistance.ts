import type { SupabaseClient } from "@supabase/supabase-js";

type GpsPoint = {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  timestamp: string | null;
};

export type DriverTripDistance = {
  distanceKm: number | null;
  status: "complete" | "partial" | "not_available";
  acceptedPoints: number;
};

const MAX_ACCURACY_METERS = 60;
const MAX_GAP_MS = 3 * 60 * 1000;
const MAX_SPEED_KMH = 160;
const MIN_MOVEMENT_KM = 0.008;
const MAX_ROADS_POINT_GAP_KM = 0.3;
const ROADS_CHUNK_SIZE = 100;

function haversineKm(a: GpsPoint, b: GpsPoint): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = Number(a.latitude);
  const lat2 = Number(b.latitude);
  const dLat = radians(lat2 - lat1);
  const dLng = radians(Number(b.longitude) - Number(a.longitude));
  const curve = Math.sin(dLat / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(curve), Math.sqrt(1 - curve));
}

function validTripPoints(rawPoints: GpsPoint[], startedAt: string | null, endedAt: string): GpsPoint[] {
  const startMs = startedAt ? Date.parse(startedAt) : Number.NaN;
  const endMs = Date.parse(endedAt);
  if (!Number.isFinite(endMs)) return [];
  return rawPoints.filter((point) => {
    const lat = Number(point.latitude);
    const lng = Number(point.longitude);
    const at = point.timestamp ? Date.parse(point.timestamp) : Number.NaN;
    const accuracy = Number(point.accuracy);
    return Number.isFinite(lat) && lat >= -90 && lat <= 90
      && Number.isFinite(lng) && lng >= -180 && lng <= 180
      && Number.isFinite(at) && at <= endMs
      && (!Number.isFinite(startMs) || at >= startMs)
      && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= MAX_ACCURACY_METERS;
  }).sort((a, b) => Date.parse(a.timestamp as string) - Date.parse(b.timestamp as string));
}

/**
 * Sum only plausible GPS segments captured during one driver timer. Poor
 * accuracy fixes, stationary noise, long outages, and impossible jumps are
 * excluded so a bad phone fix cannot inflate a driver's paid mileage.
 */
export function calculateDriverTripDistance(
  rawPoints: GpsPoint[],
  startedAt: string | null,
  endedAt: string,
): DriverTripDistance {
  const startMs = startedAt ? new Date(startedAt).getTime() : Number.NaN;
  const endMs = new Date(endedAt).getTime();
  if (!Number.isFinite(endMs)) return { distanceKm: null, status: "not_available", acceptedPoints: 0 };

  const points = validTripPoints(rawPoints, startedAt, endedAt);

  if (points.length < 2) {
    return { distanceKm: null, status: points.length ? "partial" : "not_available", acceptedPoints: points.length };
  }

  let distanceKm = 0;
  let hasGap = false;
  let acceptedSegments = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const previousMs = new Date(previous.timestamp as string).getTime();
    const currentMs = new Date(current.timestamp as string).getTime();
    const gapMs = currentMs - previousMs;
    if (gapMs <= 0) continue;
    if (gapMs > MAX_GAP_MS) {
      hasGap = true;
      continue;
    }
    const segmentKm = haversineKm(previous, current);
    const speedKmh = segmentKm / (gapMs / 3_600_000);
    if (!Number.isFinite(segmentKm) || speedKmh > MAX_SPEED_KMH) continue;
    if (segmentKm >= MIN_MOVEMENT_KM) distanceKm += segmentKm;
    acceptedSegments += 1;
  }

  const firstMs = new Date(points[0].timestamp as string).getTime();
  const lastMs = new Date(points[points.length - 1].timestamp as string).getTime();
  const edgesCovered = Number.isFinite(startMs)
    && firstMs - startMs <= 5 * 60 * 1000
    && endMs - lastMs <= 5 * 60 * 1000;
  const status = acceptedSegments > 0 && !hasGap && edgesCovered ? "complete" : "partial";
  return {
    distanceKm: Number(distanceKm.toFixed(2)),
    status,
    acceptedPoints: points.length,
  };
}

/** Match the recorded path, not the planned shortest route. Missing GPS stays missing. */
export async function calculateRoadMatchedTripDistance(
  rawPoints: GpsPoint[], startedAt: string | null, endedAt: string,
  apiKey: string, request: typeof fetch = fetch,
): Promise<DriverTripDistance> {
  const points = validTripPoints(rawPoints, startedAt, endedAt);
  if (points.length < 2) return { distanceKm: null, status: points.length ? "partial" : "not_available", acceptedPoints: points.length };
  const startMs = startedAt ? Date.parse(startedAt) : Number.NaN;
  const endMs = Date.parse(endedAt);
  let distanceKm = 0;
  let matchedSegments = 0;
  let hasGap = points.length !== rawPoints.length;
  let run: GpsPoint[] = [points[0]];
  const matchRun = async () => {
    if (run.length < 2) return;
    for (let start = 0; start < run.length - 1; start += ROADS_CHUNK_SIZE - 1) {
      const chunk = run.slice(start, start + ROADS_CHUNK_SIZE);
      if (chunk.length < 2) break;
      const url = new URL("https://roads.googleapis.com/v1/snapToRoads");
      url.searchParams.set("path", chunk.map((p) => `${p.latitude},${p.longitude}`).join("|"));
      url.searchParams.set("interpolate", "true");
      url.searchParams.set("key", apiKey);
      const response = await request(url.toString(), { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`Road matching failed (${response.status})`);
      const body = await response.json() as { snappedPoints?: Array<{ location?: { latitude?: number; longitude?: number }; originalIndex?: number }> };
      const snapped = body.snappedPoints || [];
      if (snapped.length < 2 || snapped[0].originalIndex !== 0
        || snapped[snapped.length - 1].originalIndex !== chunk.length - 1) {
        throw new Error("Road matching did not cover the complete GPS segment");
      }
      for (let i = 1; i < snapped.length; i += 1) {
        const a = snapped[i - 1].location;
        const b = snapped[i].location;
        if (!a || !b || !Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)
          || !Number.isFinite(b.latitude) || !Number.isFinite(b.longitude)) throw new Error("Invalid road geometry");
        distanceKm += haversineKm(a as GpsPoint, b as GpsPoint);
      }
      matchedSegments += chunk.length - 1;
    }
  };
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const elapsedMs = Date.parse(current.timestamp as string) - Date.parse(previous.timestamp as string);
    const stepKm = haversineKm(previous, current);
    const speedKmh = elapsedMs > 0 ? stepKm / (elapsedMs / 3_600_000) : Infinity;
    if (elapsedMs <= 0 || elapsedMs > MAX_GAP_MS || stepKm > MAX_ROADS_POINT_GAP_KM || speedKmh > MAX_SPEED_KMH) {
      hasGap = true;
      await matchRun();
      run = [current];
    } else {
      run.push(current);
    }
  }
  await matchRun();
  const edgesCovered = Number.isFinite(startMs)
    && Date.parse(points[0].timestamp as string) - startMs <= 5 * 60_000
    && endMs - Date.parse(points[points.length - 1].timestamp as string) <= 5 * 60_000;
  return { distanceKm: matchedSegments ? Number(distanceKm.toFixed(2)) : null,
    status: matchedSegments && !hasGap && edgesCovered ? "complete" : "partial", acceptedPoints: points.length };
}

export async function getDriverTripDistance(
  client: SupabaseClient<any> | any,
  trip: { shiftId: string; driverId: string; orderId?: string | null; startedAt: string | null; endedAt: string },
): Promise<DriverTripDistance> {
  if (typeof window !== "undefined") {
    const { data: { session } } = await (await import("@/integrations/supabase/client")).supabase.auth.getSession();
    if (!session) return { distanceKm: null, status: "not_available", acceptedPoints: 0 };
    const response = await fetch("/api/driver/trip-distance", {
      method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ shiftId: trip.shiftId }),
    });
    if (!response.ok) return { distanceKm: null, status: "not_available", acceptedPoints: 0 };
    return response.json();
  }
  const data: GpsPoint[] = [];
  let truncated = false;
  for (let page = 0; page < 20; page += 1) {
    const { data: batch, error } = await client
      .from("gps_tracking")
      .select("latitude, longitude, accuracy, timestamp")
      .eq("driver_shift_id", trip.shiftId)
      .eq("driver_id", trip.driverId)
      .gte("timestamp", trip.startedAt || trip.endedAt)
      .lte("timestamp", trip.endedAt)
      .order("timestamp", { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (error) {
      console.warn("[tripDistance] GPS samples could not be loaded:", error);
      return { distanceKm: null, status: "not_available", acceptedPoints: 0 };
    }
    data.push(...((batch || []) as GpsPoint[]));
    if (!batch || batch.length < 1000) break;
    if (page === 19) truncated = true;
  }
  // GPS logged before shift attribution was introduced can still be tied to
  // the exact driver, order, and clock window. Never mix in attributed points.
  if (data.length === 0 && trip.orderId && trip.startedAt) {
    for (let page = 0; page < 20; page += 1) {
      const { data: batch, error } = await client.from("gps_tracking")
        .select("latitude, longitude, accuracy, timestamp")
        .eq("order_id", trip.orderId).eq("driver_id", trip.driverId)
        .is("driver_shift_id", null)
        .gte("timestamp", trip.startedAt).lte("timestamp", trip.endedAt)
        .order("timestamp", { ascending: true })
        .range(page * 1000, page * 1000 + 999);
      if (error) break;
      data.push(...((batch || []) as GpsPoint[]));
      if (!batch || batch.length < 1000) break;
      if (page === 19) truncated = true;
    }
  }
  const key = process.env.GOOGLE_ROADS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY;
  if (!key) {
    const raw = calculateDriverTripDistance(data, trip.startedAt, trip.endedAt);
    // A straight line between fixes is evidence of movement, not a measured road route.
    return { ...raw, status: raw.status === "complete" || truncated ? "partial" : raw.status };
  }
  try {
    const matched = await calculateRoadMatchedTripDistance(data, trip.startedAt, trip.endedAt, key);
    return truncated ? { ...matched, status: "partial" } : matched;
  } catch (error) {
    console.warn("[tripDistance] Road matching unavailable:", error instanceof Error ? error.message : "unknown error");
    const raw = calculateDriverTripDistance(data, trip.startedAt, trip.endedAt);
    return { ...raw, status: raw.status === "complete" ? "partial" : raw.status };
  }
}
