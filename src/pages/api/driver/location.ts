import type { NextApiRequest, NextApiResponse } from "next";
import { getServiceSupabase } from "@/lib/supabase/service";
import { fieldStaffRoles } from "@/lib/fieldStaffRoles";
import { isValidGeoPoint } from "@/lib/liveDriverLocation";
import { isLocalTrackingMode } from "@/lib/localTrackingMode";
import { readLocalTrackingRows, saveLocalTrackingRow } from "@/server/localTrackingStore";

/** The server authorizes an own-account write; no client-selected tenant or trip attribution. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body;
  const location = body?.location;
  if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number"
    || !isValidGeoPoint(location.latitude, location.longitude)) return res.status(400).json({ error: "A valid device GPS position is required." });
  const token = String(req.headers.authorization || "").match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: "Sign in to share your GPS location." });
  try {
    const db = getServiceSupabase();
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return res.status(401).json({ error: "Your session has expired. Sign in again to share GPS." });
    if (body.driver_id !== user.id) return res.status(403).json({ error: "This device can only share GPS for its own signed-in staff account." });
    const [{ data: profile, error: profileError }, { data: departments, error: departmentError }] = await Promise.all([
      db.from("profiles").select("company_id, role, active_role, is_active").eq("id", user.id).maybeSingle(),
      db.from("user_departments").select("department, is_primary").eq("user_id", user.id),
    ]);
    if (profileError || departmentError) throw profileError || departmentError;
    if (!profile?.company_id || profile.is_active === false) return res.status(403).json({ error: "An active staff company account is required." });
    const roles = fieldStaffRoles(profile, departments || []);
    if (!roles.driver && !roles.waiter) return res.status(403).json({ error: "Driving or waiter duties must be assigned to your account." });
    let trip: any = null;
    if (body.record_history === true) {
      if (typeof body.trip_shift_id !== "string" || !body.trip_shift_id) return res.status(400).json({ error: "Clock in before recording driving history." });
      const { data, error } = await db.from("driver_shifts")
        .select("id, order_id, driver_assignment_id, service_sitting_id, assignment_type")
        .eq("id", body.trip_shift_id).eq("driver_id", user.id).eq("company_id", profile.company_id)
        .eq("status", "active").not("actual_start", "is", null).is("actual_end", null).is("deleted_at", null).maybeSingle();
      if (error) throw error;
      if (!data) return res.status(409).json({ error: "Your driving clock has changed. Refresh the portal and retry GPS." });
      trip = data;
    }
    const now = new Date().toISOString();
    const numeric = (value: unknown, min: number, max = Infinity) => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
    const point = {
      driver_id: user.id, company_id: profile.company_id,
      latitude: location.latitude, longitude: location.longitude,
      accuracy: numeric(location.accuracy, 0), heading: numeric(location.heading, 0, 360), speed: numeric(location.speed, 0),
    };
    if (isLocalTrackingMode()) {
      if (body.simulation !== true) {
        const current = (await readLocalTrackingRows(profile.company_id, "driver_locations")).find((row) => row.driver_id === user.id);
        if (current?.simulation_until && Date.parse(current.simulation_until) > Date.now()) {
          return res.status(409).json({ error: "A local test journey is running for this driver. Device GPS will resume when the simulation expires.", source: "local-test" });
        }
      }
      await saveLocalTrackingRow("driver_locations", { ...point, updated_at: now,
        ...(body.simulation === true ? { simulated: true, simulation_until: new Date(Date.now() + 180000).toISOString() } : {}),
      });
      if (trip) await saveLocalTrackingRow("gps_tracking", {
        ...point, timestamp: now, order_id: trip.order_id || null, driver_shift_id: trip.id,
        driver_assignment_id: trip.driver_assignment_id || null, service_sitting_id: trip.service_sitting_id || null,
      });
      return res.status(200).json({ success: true, saved_at: now, history_saved: !!trip, source: "local-test", warning: null });
    }
    const { error: currentError } = await db.from("driver_locations").upsert({ ...point, updated_at: now }, { onConflict: "driver_id" });
    if (currentError) throw currentError;
    let warning: string | null = null;
    if (trip) {
      const { error } = await db.from("gps_tracking").insert({
        ...point, timestamp: now, order_id: trip.order_id || null, driver_shift_id: trip.id,
        driver_assignment_id: trip.driver_assignment_id || null, service_sitting_id: trip.service_sitting_id || null,
      });
      if (error) warning = "Current GPS is saved, but this trip's GPS history could not be recorded. Contact your administrator.";
    }
    return res.status(200).json({ success: true, saved_at: now, history_saved: !!trip && !warning, warning });
  } catch {
    return res.status(503).json({ error: "GPS could not be saved. Check your connection and retry." });
  }
}
