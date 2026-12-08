import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { getDriverTripDistance } from "@/services/driver/tripDistance";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 5;

/** Recheck prior unpaid trips in small batches; never rewrite a reviewed or paid settlement. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const from = req.body?.from;
  const to = req.body?.to;
  const page = req.body?.page;
  if (typeof from !== "string" || typeof to !== "string" || !DATE.test(from) || !DATE.test(to)
    || from > to || !Number.isInteger(page) || page < 0 || page > 10000) {
    return res.status(400).json({ error: "Choose a valid date range and page." });
  }
  if (!process.env.GOOGLE_ROADS_API_KEY && !process.env.GOOGLE_MAPS_API_KEY && !process.env.GOOGLE_PLACES_API_KEY) {
    return res.status(503).json({ error: "Configure a server-side Google Maps key with Roads API access before recalculating mileage." });
  }
  try {
    const ssr = createPagesServerClient({ req, res });
    const { data: { user } } = await ssr.auth.getUser();
    if (!user) return res.status(401).json({ error: "Sign in again." });
    const db = getServiceSupabase();
    const { data: actor } = await db.from("profiles")
      .select("company_id,role,active_role,is_active,deleted_at").eq("id", user.id).maybeSingle();
    if (!actor?.company_id || actor.is_active !== true || actor.deleted_at
      || !["owner", "company_admin", "admin"].includes(String(actor.role))) {
      return res.status(403).json({ error: "Only an active company administrator may recalculate mileage." });
    }
    const { data: shifts, error: shiftError } = await db.from("driver_shifts")
      .select("id,company_id,driver_id,order_id,driver_assignment_id,service_sitting_id,assignment_type,shift_date,actual_start,actual_end")
      .eq("company_id", actor.company_id).eq("status", "completed")
      .gte("shift_date", from).lte("shift_date", to)
      .not("order_id", "is", null).not("actual_start", "is", null).not("actual_end", "is", null)
      .is("deleted_at", null).order("id", { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (shiftError) throw shiftError;
    const results: Array<{ shiftId: string; status: string; km?: number }> = [];
    for (const shift of shifts || []) {
      let assignmentQuery = db.from("driver_assignments")
        .select("id,company_id,driver_id,order_id,calculated_distance,distance_fee,base_fee,gps_expected_distance_km,gps_approved_distance_km")
        .eq("company_id", actor.company_id).eq("driver_id", shift.driver_id).eq("order_id", shift.order_id!);
      if (shift.driver_assignment_id) assignmentQuery = assignmentQuery.eq("id", shift.driver_assignment_id);
      else {
        assignmentQuery = assignmentQuery.eq("assignment_type", shift.assignment_type || "delivery");
        assignmentQuery = shift.service_sitting_id
          ? assignmentQuery.eq("service_sitting_id", shift.service_sitting_id)
          : assignmentQuery.is("service_sitting_id", null);
      }
      const { data: assignment, error: assignmentError } = await assignmentQuery.limit(2);
      if (assignmentError || assignment?.length !== 1) {
        results.push({ shiftId: shift.id, status: "assignment_ambiguous" }); continue;
      }
      if (assignment[0].gps_approved_distance_km != null) {
        results.push({ shiftId: shift.id, status: "already_approved" }); continue;
      }
      const { data: settled, error: payoutError } = await db.from("driver_payouts")
        .select("id").eq("company_id", actor.company_id).eq("driver_id", shift.driver_id)
        .in("status", ["reviewed", "paid"]).is("deleted_at", null)
        .lte("period_from", shift.shift_date).gte("period_to", shift.shift_date).limit(1);
      if (payoutError) throw payoutError;
      if (settled?.length) { results.push({ shiftId: shift.id, status: "settlement_locked" }); continue; }
      const row = assignment[0];
      if (shift.driver_assignment_id) {
        const { count, error: countError } = await db.from("driver_shifts")
          .select("id", { count: "exact", head: true })
          .eq("company_id", actor.company_id).eq("driver_assignment_id", row.id)
          .eq("status", "completed").is("deleted_at", null);
        if (countError) throw countError;
        if ((count || 0) > 1) { results.push({ shiftId: shift.id, status: "multiple_trip_clocks" }); continue; }
      }
      const measured = await getDriverTripDistance(db, {
        shiftId: shift.id, driverId: shift.driver_id, orderId: shift.order_id,
        startedAt: shift.actual_start, endedAt: shift.actual_end!,
      });
      if (measured.status !== "complete" || measured.distanceKm == null) {
        results.push({ shiftId: shift.id, status: measured.status, km: measured.distanceKm ?? undefined }); continue;
      }
      const expectedKm = Number(row.gps_expected_distance_km || row.calculated_distance || 0);
      const previousKm = Number(row.calculated_distance || 0);
      const previousPay = Number(row.distance_fee || 0);
      const rate = previousKm > 0 ? previousPay / previousKm : Number.NaN;
      const overage = expectedKm > 0 && measured.distanceKm > expectedKm * 1.5
        && measured.distanceKm - expectedKm >= 5;
      const needsReview = overage || !Number.isFinite(rate) || expectedKm <= 0;
      if (req.body?.apply === true) {
        const patch: Record<string, unknown> = {
          gps_distance_km: measured.distanceKm, gps_distance_status: "complete",
          gps_expected_distance_km: expectedKm > 0 ? expectedKm : null,
          gps_distance_review_required: needsReview,
          gps_distance_review_reason: needsReview
            ? `Road-matched GPS: ${measured.distanceKm.toFixed(2)} km; previous payable distance: ${previousKm.toFixed(2)} km. Administrator review required.`
            : null,
          gps_distance_checked_at: new Date().toISOString(),
        };
        if (!needsReview) {
          const distanceFee = Number((measured.distanceKm * rate).toFixed(2));
          patch.calculated_distance = measured.distanceKm;
          patch.distance_fee = distanceFee;
          patch.total_earnings = Number((distanceFee + Number(row.base_fee || 0)).toFixed(2));
        }
        const { error: updateError } = await db.from("driver_assignments").update(patch).eq("id", row.id);
        if (updateError) throw updateError;
        await db.from("audit_logs").insert({ company_id: actor.company_id, user_id: user.id,
          action: "driver_mileage_road_matched", entity_type: "driver_assignment", entity_id: row.id,
          details: { prior_km: previousKm, gps_km: measured.distanceKm, review_required: needsReview } });
      }
      results.push({ shiftId: shift.id, status: needsReview ? "needs_review" : req.body?.apply === true ? "updated" : "ready", km: measured.distanceKm });
    }
    return res.status(200).json({ results, nextPage: shifts?.length === PAGE_SIZE ? page + 1 : null });
  } catch (error) {
    console.error("[recalculate-driver-mileage] failed:", error instanceof Error ? error.message : "unknown error");
    return res.status(500).json({ error: "Mileage recalculation stopped. Retry this page; reviewed and paid settlements were unchanged." });
  }
}
