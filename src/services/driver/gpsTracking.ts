import { supabase } from "@/integrations/supabase/client";

/**
 * Driver GPS Tracking Module
 * Handles real-time location tracking and updates
 */

export interface GPSLocation {
  latitude: number;
  longitude: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
}

export interface ActiveDriverTrip {
  shiftId: string;
  orderId: string;
  driverAssignmentId: string | null;
  serviceSittingId: string | null;
  assignmentType: "delivery" | "collection";
  startedAt: string | null;
}

/**
 * Submit GPS through an authenticated server endpoint. The server derives
 * company and trip attribution; the browser cannot write for another staff
 * account or select an arbitrary order. Presence never creates paid trip history.
 */
export async function updateDriverLocation(
  driverId: string,
  location: GPSLocation,
  trip?: ActiveDriverTrip | string,
  options?: { recordHistory?: boolean; workShiftId?: string },
): Promise<{ success: boolean; error?: string; savedAt?: string; warning?: string; historySaved?: boolean }> {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !session) return { success: false, error: "Sign in to your own staff account to share GPS location." };
    if (session.user.id !== driverId) return { success: false, error: "Staff preview cannot share this browser's GPS as another person. Location must come from their own signed-in device." };
    const shiftId = typeof trip === "object" ? trip.shiftId : options?.workShiftId || null;
    const recordHistory = options?.recordHistory !== false && !!shiftId;
    const response = await fetch("/api/driver/location", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ driver_id: driverId, location, record_history: recordHistory, trip_shift_id: recordHistory ? shiftId : undefined }),
    });
    const result = await response.json();
    if (!response.ok || result.success !== true) return { success: false, error: result.error || "GPS could not be saved. Please retry." };
    return { success: true, savedAt: result.saved_at, historySaved: result.history_saved === true,
      warning: result.warning || (recordHistory && result.history_saved !== true ? "Your location is shared, but driving history was not saved. Retry GPS." : undefined) };
  } catch {
    return { success: false, error: "GPS could not be saved. Check your connection and retry." };
  }
}

/**
 * Get driver's current location. Reads driver_locations (single-row
 * PK lookup) instead of scanning gps_tracking history.
 */
export async function getDriverLocation(
  driverId: string,
): Promise<{ success: boolean; location?: GPSLocation; error?: string }> {
  try {
    const { data, error } = await (supabase as any)
      .from("driver_locations")
      .select("latitude, longitude, accuracy, heading, speed")
      .eq("driver_id", driverId)
      .maybeSingle();

    if (error) throw error;

    return {
      success: true,
      location: data
        ? {
            latitude: data.latitude,
            longitude: data.longitude,
            accuracy: data.accuracy || undefined,
            heading: data.heading || undefined,
            speed: data.speed || undefined,
          }
        : undefined,
    };
  } catch (error: any) {
    console.error("Error fetching driver location:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Track location history for a driver
 */
export async function getLocationHistory(
  driverId: string,
  startTime?: string,
  endTime?: string
): Promise<{ success: boolean; history?: GPSLocation[]; error?: string }> {
  try {
    let query = supabase
      .from("gps_tracking")
      .select("*")
      .eq("driver_id", driverId)
      .order("timestamp", { ascending: true });

    if (startTime) query = query.gte("timestamp", startTime);
    if (endTime) query = query.lte("timestamp", endTime);

    const { data, error } = await query;

    if (error) throw error;

    return {
      success: true,
      history: data?.map((d) => ({
        latitude: d.latitude,
        longitude: d.longitude,
        accuracy: d.accuracy || undefined,
        heading: d.heading || undefined,
        speed: d.speed || undefined,
      })),
    };
  } catch (error: any) {
    console.error("Error fetching location history:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Calculate ETA to destination
 */
export async function calculateETA(
  driverId: string,
  destinationLat: number,
  destinationLon: number
): Promise<{ success: boolean; eta?: number; distance?: number; error?: string }> {
  try {
    const { location } = await getDriverLocation(driverId);
    if (!location) {
      return { success: false, error: "Driver location not available" };
    }

    const distance = calculateDistance(
      location.latitude,
      location.longitude,
      destinationLat,
      destinationLon
    );

    // Estimate ETA. `location.speed` originates from the W3C
    // Geolocation API (position.coords.speed), which reports METERS PER
    // SECOND - the UI shows it as km/h via *3.6. distance is in km, so
    // convert speed to km/h before dividing, else a driver doing 10 m/s
    // (36 km/h) is treated as 10 km/h and the ETA comes out ~3.6x too
    // long. Fall back to 40 km/h when speed is missing or effectively
    // stationary (< ~1.8 km/h) so a red light doesn't blow up the ETA.
    const speedKmh = location.speed && location.speed > 0.5 ? location.speed * 3.6 : 40;
    const eta = (distance / speedKmh) * 60; // in minutes

    return {
      success: true,
      eta: Math.round(eta),
      distance: Math.round(distance * 100) / 100,
    };
  } catch (error: any) {
    console.error("Error calculating ETA:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Calculate distance between two coordinates (Haversine formula)
 */
function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in km
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function toRadians(degrees: number): number {
  return degrees * (Math.PI / 180);
}
