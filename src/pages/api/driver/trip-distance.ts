import type { NextApiRequest, NextApiResponse } from "next";
import { getServiceSupabase } from "@/lib/supabase/service";
import { getDriverTripDistance } from "@/services/driver/tripDistance";

/** Calculate mileage on the server so the Roads key never reaches the driver browser. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const shiftId = req.body?.shiftId;
  if (typeof shiftId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(shiftId)) {
    return res.status(400).json({ error: "Invalid trip" });
  }
  const token = String(req.headers.authorization || "").match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ error: "Sign in to view your trip" });
  try {
    const db = getServiceSupabase();
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return res.status(401).json({ error: "Session expired" });
    const { data: shift, error } = await db.from("driver_shifts")
      .select("id,driver_id,order_id,actual_start,actual_end,company_id,deleted_at")
      .eq("id", shiftId).eq("driver_id", user.id).is("deleted_at", null).maybeSingle();
    if (error) throw error;
    if (!shift) return res.status(404).json({ error: "Trip not found" });
    const { data: profile } = await db.from("profiles")
      .select("company_id,is_active,deleted_at").eq("id", user.id).maybeSingle();
    if (!profile || profile.company_id !== shift.company_id || profile.is_active !== true || profile.deleted_at) {
      return res.status(403).json({ error: "Trip access denied" });
    }
    const result = await getDriverTripDistance(db, {
      shiftId, driverId: user.id, orderId: shift.order_id, startedAt: shift.actual_start,
      endedAt: shift.actual_end || new Date().toISOString(),
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error("[trip-distance] failed:", error instanceof Error ? error.message : "unknown error");
    return res.status(503).json({ error: "Trip mileage could not be calculated" });
  }
}
