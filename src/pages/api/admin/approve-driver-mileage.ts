import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const { assignmentId, approvedKm, reason } = req.body || {};
  if (typeof assignmentId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(assignmentId)
    || typeof approvedKm !== "number" || !Number.isFinite(approvedKm) || approvedKm < 0 || approvedKm > 10000
    || typeof reason !== "string" || reason.trim().length < 10 || reason.length > 1000) {
    return res.status(400).json({ error: "Enter a valid distance and a reason of at least 10 characters." });
  }
  try {
    const ssr = createPagesServerClient({ req, res });
    const { data: { user } } = await ssr.auth.getUser();
    if (!user) return res.status(401).json({ error: "Sign in again." });
    const db = getServiceSupabase();
    const { data: actor } = await db.from("profiles")
      .select("company_id,role,is_active,deleted_at").eq("id", user.id).maybeSingle();
    if (!actor?.company_id || actor.is_active !== true || actor.deleted_at
      || !["owner", "company_admin", "admin"].includes(String(actor.role))) {
      return res.status(403).json({ error: "Only an active company administrator may approve mileage." });
    }
    const { data: assignment, error } = await db.from("driver_assignments")
      .select("id,company_id,driver_id,order_id,base_fee,distance_fee,calculated_distance,gps_distance_km,gps_approved_distance_km,order:orders!driver_assignments_order_id_fkey(event_date)")
      .eq("id", assignmentId).eq("company_id", actor.company_id).maybeSingle();
    if (error) throw error;
    if (!assignment) return res.status(404).json({ error: "Trip not found." });
    const order = Array.isArray(assignment.order) ? assignment.order[0] : assignment.order;
    const eventDate = order?.event_date;
    if (!eventDate) return res.status(409).json({ error: "The trip has no event date. Review its order before approving mileage." });
    const { data: settled, error: payoutError } = await db.from("driver_payouts")
      .select("id").eq("company_id", actor.company_id).eq("driver_id", assignment.driver_id)
      .in("status", ["reviewed", "paid"]).is("deleted_at", null)
      .lte("period_from", eventDate).gte("period_to", eventDate).limit(1);
    if (payoutError) throw payoutError;
    if (settled?.length) return res.status(409).json({ error: "This period has already been reviewed or paid. Reverse that settlement before changing mileage." });
    const oldKm = Number(assignment.calculated_distance || 0);
    const oldFee = Number(assignment.distance_fee || 0);
    let rate = oldKm > 0 ? oldFee / oldKm : Number.NaN;
    if (!Number.isFinite(rate)) {
      const [{ data: driver }, { data: company }] = await Promise.all([
        db.from("profiles").select("distance_rate_per_km").eq("id", assignment.driver_id).maybeSingle(),
        db.from("companies").select("default_distance_rate_per_km").eq("id", actor.company_id).maybeSingle(),
      ]);
      rate = Number(driver?.distance_rate_per_km ?? company?.default_distance_rate_per_km ?? 0);
    }
    const km = Number(approvedKm.toFixed(2));
    const fee = Number((km * rate).toFixed(2));
    const { error: updateError } = await db.from("driver_assignments").update({
      gps_approved_distance_km: km, gps_distance_approved_at: new Date().toISOString(),
      gps_distance_approved_by: user.id, gps_distance_approval_reason: reason.trim(),
      gps_distance_review_required: false, gps_distance_review_reason: null,
      calculated_distance: km, distance_fee: fee,
      total_earnings: Number((fee + Number(assignment.base_fee || 0)).toFixed(2)),
    }).eq("id", assignmentId).eq("company_id", actor.company_id);
    if (updateError) throw updateError;
    await db.from("audit_logs").insert({ company_id: actor.company_id, user_id: user.id,
      action: "driver_mileage_approved", entity_type: "driver_assignment", entity_id: assignmentId,
      details: { previous_km: oldKm, gps_km: assignment.gps_distance_km, approved_km: km, reason: reason.trim() } });
    return res.status(200).json({ ok: true, approvedKm: km });
  } catch (error) {
    console.error("[approve-driver-mileage] failed:", error instanceof Error ? error.message : "unknown error");
    return res.status(500).json({ error: "Mileage approval could not be saved. Please retry." });
  }
}
