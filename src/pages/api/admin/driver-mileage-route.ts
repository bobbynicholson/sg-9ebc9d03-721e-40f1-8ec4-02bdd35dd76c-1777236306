import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const assignmentId = req.query.assignmentId;
  if (typeof assignmentId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(assignmentId)) {
    return res.status(400).json({ error: "Invalid trip" });
  }
  try {
    const ssr = createPagesServerClient({ req, res });
    const { data: { user } } = await ssr.auth.getUser();
    if (!user) return res.status(401).json({ error: "Sign in again." });
    const db = getServiceSupabase();
    const { data: actor } = await db.from("profiles")
      .select("company_id,role,is_active,deleted_at").eq("id", user.id).maybeSingle();
    if (!actor?.company_id || actor.is_active !== true || actor.deleted_at
      || !["owner", "company_admin", "admin"].includes(String(actor.role))) return res.status(403).json({ error: "Access denied" });
    const { data: assignment, error: assignmentError } = await db.from("driver_assignments")
      .select("id,company_id,driver_id,order_id").eq("id", assignmentId).eq("company_id", actor.company_id).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment) return res.status(404).json({ error: "Trip not found" });
    const { data: linkedShifts, error: shiftsError } = await db.from("driver_shifts")
      .select("id,actual_start,actual_end").eq("company_id", actor.company_id)
      .eq("driver_id", assignment.driver_id).eq("driver_assignment_id", assignment.id)
      .not("actual_start", "is", null).not("actual_end", "is", null)
      .is("deleted_at", null).order("actual_start", { ascending: true });
    if (shiftsError) throw shiftsError;
    let shifts = linkedShifts || [];
    if (!shifts.length) {
      const { count: assignmentCount } = await db.from("driver_assignments")
        .select("id", { count: "exact", head: true })
        .eq("company_id", actor.company_id).eq("driver_id", assignment.driver_id).eq("order_id", assignment.order_id);
      if (assignmentCount === 1) {
        const { data: legacyShifts } = await db.from("driver_shifts")
          .select("id,actual_start,actual_end").eq("company_id", actor.company_id)
          .eq("driver_id", assignment.driver_id).eq("order_id", assignment.order_id)
          .not("actual_start", "is", null).not("actual_end", "is", null)
          .is("deleted_at", null).order("actual_start", { ascending: true });
        shifts = legacyShifts || [];
      }
    }
    const segments: Array<Array<[number, number]>> = [];
    let totalPoints = 0;
    let truncated = false;
    for (const shift of shifts || []) {
      let current: Array<[number, number]> = [];
      let lastAt = 0;
      let lastPosition: [number, number] | null = null;
      const append = (point: { latitude: number | null; longitude: number | null; accuracy: number | null; timestamp: string | null }) => {
        const lat = Number(point.latitude), lng = Number(point.longitude), accuracy = Number(point.accuracy);
        const at = Date.parse(point.timestamp || "");
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(at)
          || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 60) return;
        const stepKm = lastPosition
          ? Math.hypot((lat - lastPosition[0]) * 111, (lng - lastPosition[1]) * 111 * Math.cos(lat * Math.PI / 180))
          : 0;
        if (current.length && ((lastAt && at - lastAt > 3 * 60_000) || stepKm > 0.3)) {
          segments.push(current); current = [];
        }
        current.push([lat, lng]); lastAt = at; lastPosition = [lat, lng]; totalPoints += 1;
      };
      let foundAttributed = false;
      for (let page = 0; page < 10; page += 1) {
        const { data: points, error } = await db.from("gps_tracking")
          .select("latitude,longitude,accuracy,timestamp")
          .eq("driver_id", assignment.driver_id).eq("driver_shift_id", shift.id)
          .gte("timestamp", shift.actual_start!).lte("timestamp", shift.actual_end!)
          .order("timestamp", { ascending: true }).range(page * 1000, page * 1000 + 999);
        if (error) throw error;
        if (points?.length) foundAttributed = true;
        for (const point of points || []) append(point);
        if (!points || points.length < 1000) break;
        if (page === 9) truncated = true;
      }
      if (!foundAttributed) {
        const { data: legacyPoints, error: legacyError } = await db.from("gps_tracking")
          .select("latitude,longitude,accuracy,timestamp")
          .eq("driver_id", assignment.driver_id).eq("order_id", assignment.order_id)
          .is("driver_shift_id", null)
          .gte("timestamp", shift.actual_start!).lte("timestamp", shift.actual_end!)
          .order("timestamp", { ascending: true }).limit(1000);
        if (legacyError) throw legacyError;
        for (const point of legacyPoints || []) append(point);
        if (legacyPoints?.length === 1000) truncated = true;
      }
      if (current.length) segments.push(current);
    }
    return res.status(200).json({ segments, totalPoints, truncated });
  } catch (error) {
    console.error("[driver-mileage-route] failed:", error instanceof Error ? error.message : "unknown error");
    return res.status(500).json({ error: "Trip trail could not be loaded" });
  }
}
