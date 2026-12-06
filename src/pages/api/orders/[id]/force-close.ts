/**
 * POST /api/orders/[id]/force-close - Wave 70.21
 *
 * Admin / owner one-click "this is done" override for orders
 * the team didn't tick through in real time. Common scenarios:
 *   - Late paperwork: event happened, nobody marked prep or ready
 *   - Seed data / imported historicals that need closing out
 *   - Recovery from a workflow snag (chef forgot to tap ready,
 *     driver delivered without confirming)
 *
 * One call cascades through every dependent step so the order
 * lands cleanly in a terminal state:
 *
 *   1. Mark every kitchen_prep_task that's still pending / in
 *      progress as 'done'. Preserves rows (no soft-delete) so
 *      the timeline + reporting keep the audit trail.
 *   2. Walk the missing status transitions via the canonical
 *      updateOrderStatus path - that fires order_status_history,
 *      status notifications, delivery cascades, and completion hooks.
 *   3. Audit-log a force_close action so the trail records WHO
 *      forced + WHEN + WHY.
 *
 * Body:
 *   {
 *     reason?: string,   // free-text "why we're force-closing"
 *     target_status?: "delivered" | "completed"  // default 'completed'
 *                       // (the codebase's terminal closed state)
 *   }
 *
 * Auth: owner / company_admin / admin / super_admin in the same
 * company as the order. Refuses on already-terminal orders (no-op).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { updateOrderStatus } from "@/services/order/orderWorkflow";
import { withApiLogging } from "@/lib/withApiLogging";
import { dbErrorMessage } from "@/lib/errors/dbErrorMessage";
import { buildCloseoutReport, needsCloseoutFollowUp, type CloseoutReport } from "@/lib/orderCloseoutReport";


const ADMIN_ROLES = new Set(["super_admin", "company_admin", "admin", "owner"]);
const TERMINAL_STATUSES = new Set(["completed", "cancelled", "refunded"]);

function forceClosePath(currentStatus: string, targetStatus: "delivered" | "completed"): string[] {
  const normalized = currentStatus || "pending";
  const toDelivered: Record<string, string[]> = {
    draft: ["confirmed", "preparing", "ready", "in_transit", "delivered"],
    pending: ["confirmed", "preparing", "ready", "in_transit", "delivered"],
    confirmed: ["preparing", "ready", "in_transit", "delivered"],
    preparing: ["ready", "in_transit", "delivered"],
    ready: ["in_transit", "delivered"],
    in_transit: ["delivered"],
    delivered: [],
  };
  const path = [...(toDelivered[normalized] || [targetStatus])];
  if (targetStatus === "completed" && normalized !== "completed") {
    path.push("completed");
  }
  return path.filter((status, index, arr) => status !== normalized && arr.indexOf(status) === index);
}

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST" && req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  try {
    const orderId = String(req.query.id || "");
    if (!orderId) return res.status(400).json({ error: "Order id is required" });

    const ssr = createPagesServerClient({ req, res });
    const { data: { user } } = await ssr.auth.getUser();
    if (!user) return res.status(401).json({ error: "Not signed in" });

    const { data: profile } = await ssr
      .from("profiles")
      .select("role, active_role, company_id")
      .eq("id", user.id)
      .maybeSingle();
    const role = ((profile as any)?.active_role || (profile as any)?.role || "").toString().toLowerCase();
    if (!ADMIN_ROLES.has(role)) {
      return res.status(403).json({ error: "Owner or admin only" });
    }
    const callerCompanyId = (profile as any)?.company_id as string | undefined;

    const body = (req.body || {}) as { reason?: string; target_status?: string };
    const reason = (body.reason || "").trim().slice(0, 500) || null;
    const targetStatus: "delivered" | "completed" = body.target_status === "delivered" ? "delivered" : "completed";

    // Wave 70.46 - the lookup now uses the SSR client (the
    // authenticated user's session) rather than the service-role
    // client. RLS lets an admin/owner see their own company's orders,
    // so this is the right tool for the job. Why we changed:
    //
    //   Previously: service-role lookup. If the deployed env had a
    //   misconfigured key (e.g. anon JWT pasted into
    //   SUPABASE_SERVICE_ROLE_KEY - which has happened) the service
    //   client would silently behave like an anon client, RLS would
    //   deny every SELECT, and the endpoint returned 404 "Order not
    //   found" for orders that clearly existed. Operators chased
    //   ghosts; the audit log showed nothing because the misconfig
    //   was upstream of any business logic.
    //
    //   Now: the SSR client carries the user's session. RLS allows
    //   the read. If the read FAILS, the failure mode is
    //   diagnostically honest: either auth missing (handled above),
    //   wrong company (clear "Wrong company" 403), or genuinely not
    //   in the database. The same validated service client is passed
    //   through prep-task updates, order stamps, status transitions
    //   and audit logs where bypassing RLS is intended.
    //   getServiceSupabase() also validates the role claim on first call so
    //   an anon-key misconfig fails loudly.
    //
    // Wave 70.33 - accept either a UUID `id` or an order_number
    // ("ORD-003829"). OrderReadinessChip passes UUID; defensive
    // fallback catches callers that pass the wrong field.
    // Wave 70.48c - dropped phantom `actual_delivery_time` column.
    // It does not exist on `orders` (the real columns are delivered_at +
    // completed_at). Every prior force-close attempt was silently
    // PGRST204-erroring on the SELECT, which is why this endpoint had
    // been quietly broken alongside the other bugs the smoke surfaced.
    const lookupSelect = "id, order_number, company_id, status, event_date, event_time, prep_started_at, ready_at, picked_up_at, delivered_at, completed_at, equipment_return_method";
    const { data: byId, error: byIdErr } = await ssr
      .from("orders")
      .select(lookupSelect)
      .eq("id", orderId)
      .is("deleted_at", null)
      .maybeSingle();
    if (byIdErr) {
      console.warn("[orders/force-close] id lookup error:", byIdErr, "orderId=", orderId);
    }
    let order: any = byId;
    if (!order && callerCompanyId) {
      const { data: byNumber, error: byNumberErr } = await ssr
        .from("orders")
        .select(lookupSelect)
        .eq("order_number", orderId)
        .eq("company_id", callerCompanyId)
        .is("deleted_at", null)
        .maybeSingle();
      if (byNumberErr) {
        console.warn("[orders/force-close] order_number fallback error:", byNumberErr, "orderId=", orderId);
      }
      if (byNumber) {
        console.warn(`[orders/force-close] resolved orderId='${orderId}' via order_number fallback -> ${(byNumber as any).id}. Caller passed the wrong field.`);
        order = byNumber;
      }
    }
    if (!order) {
      // Wave 70.46 - before declaring 404, sanity-check via the
      // service-role client whether the row exists at all. If it
      // DOES exist but the SSR client couldn't see it, that's a
      // tenant-scope problem (wrong company), not a missing-row
      // problem. The two are wildly different to operate, so we
      // give a wildly different error message.
      try {
        const admin: any = getServiceSupabase();
        const { data: shadow } = await admin
          .from("orders")
          .select("id, company_id, deleted_at")
          .eq("id", orderId)
          .maybeSingle();
        if (shadow) {
          if ((shadow as any).deleted_at) {
            console.warn(`[orders/force-close] order '${orderId}' is soft-deleted (deleted_at=${(shadow as any).deleted_at})`);
            return res.status(410).json({
              error: `Order '${orderId}' was deleted. Restore it before force-closing.`,
              orderId,
            });
          }
          console.warn(`[orders/force-close] order '${orderId}' exists (company=${(shadow as any).company_id}) but caller (company=${callerCompanyId}) can't see it via RLS. Cross-tenant request.`);
          return res.status(403).json({
            error: `Order belongs to a different company. You can only close orders from your own company.`,
            orderId,
          });
        }
      } catch (shadowErr) {
        // Shadow check is diagnostic-only; never let it crash the
        // request. The original 404 path still fires below if shadow
        // also returned empty (= genuinely no such row).
        console.warn("[orders/force-close] shadow lookup failed (non-fatal):", shadowErr);
      }
      console.warn(`[orders/force-close] no order matched orderId='${orderId}' for company='${callerCompanyId}'`);
      return res.status(404).json({
        error: `Order not found: '${orderId}'. Try refreshing the page - if it persists, the order may have been deleted.`,
        orderId,
      });
    }
    // Service client for the privileged writes downstream (prep tasks
    // bulk update, audit log insert). Pull it AFTER the lookup so any
    // env misconfig is now caught by the hardened helper rather than
    // silently producing empty SELECTs.
    const admin: any = getServiceSupabase();
    // From this point on, prefer the resolved row's real UUID so
    // every downstream write (prep tasks, stamps, status flip, audit
    // log) is keyed by the canonical id even if the caller passed
    // an order_number.
    const resolvedOrderId = (order as any).id as string;
    if (role !== "super_admin" && (!callerCompanyId || callerCompanyId !== order.company_id)) {
      return res.status(403).json({ error: "Wrong company" });
    }
    const currentStatus = (order.status || "").toLowerCase();
    const read = (table: string, fields: string, activeOnly = false) => Promise.resolve().then(() => {
      const q = admin.from(table).select(fields).eq("order_id", resolvedOrderId).eq("company_id", order.company_id);
      return activeOnly ? q.is("deleted_at", null) : q;
    }).catch((error) => ({ error }));
    const collectReport = async (source: "snapshot" | "reconstructed") => {
      const [trips, equipment, prep, cleaning] = await Promise.all([
        read("driver_assignments", "assignment_type,status,delivered_at,completed_at"),
        read("equipment_bookings", "quantity,returned_quantity,status"),
        read("kitchen_prep_tasks", "status,completed_at", true),
        read("cleaning_event_handovers", "status,completed_at", true),
      ]);
      return buildCloseoutReport({ recordedAt: new Date().toISOString(), order, trips, equipment, prep, cleaning, source });
    };

    if (req.method === "GET") {
      res.setHeader("Cache-Control", "private, no-store");
      if (currentStatus !== "completed") return res.status(200).json({ report: null });
      const { data, error } = await admin.from("audit_logs").select("details")
        .eq("company_id", order.company_id).eq("entity_type", "order").eq("entity_id", resolvedOrderId)
        .eq("action", "order_force_closed").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      // A saved at-close snapshot is authoritative. For old or auto-closed orders,
      // reconstruct on read only; never replay closeout or write an audit entry.
      const snapshot: CloseoutReport | undefined = data?.details?.closeout_report;
      const report = snapshot ?? { ...await collectReport("reconstructed"), closedAt: order.completed_at ?? null };
      const needs = (label: string) => report.checks.some(check => check.label === label && needsCloseoutFollowUp(check));
      // Resolve live action destinations separately so a historical snapshot stays unchanged.
      // Ambiguous, missing or unreadable matches fall back to the order's own section.
      const uniqueTarget = async (table: string, refine: (query: any) => any) => {
        try {
          const { data: rows, error: targetError } = await refine(
            admin.from(table).select("id").eq("order_id", resolvedOrderId).eq("company_id", order.company_id),
          ).limit(2);
          return !targetError && rows?.length === 1 ? rows[0].id as string : undefined;
        } catch { return undefined; }
      };
      const [collectionTripId, cleaningHandoverId] = await Promise.all([
        needs("Driver collection") ? uniqueTarget("driver_assignments", q => q.eq("assignment_type", "collection")
          .in("status", ["assigned", "accepted"]).is("completed_at", null)) : undefined,
        needs("Cleaning handover") ? uniqueTarget("cleaning_event_handovers", q => q
          .in("status", ["expected", "in_progress"]).is("deleted_at", null)) : undefined,
      ]);
      const followUp = { ...(collectionTripId ? { collectionTripId } : {}), ...(cleaningHandoverId ? { cleaningHandoverId } : {}) };
      return res.status(200).json({ report: Object.keys(followUp).length ? { ...report, followUp } : report });
    }
    if (TERMINAL_STATUSES.has(currentStatus)) {
      return res.status(409).json({
        error: `Order is already in terminal state '${currentStatus}'. Nothing to force-close.`,
        currentStatus,
      });
    }

    // Take the snapshot before the existing administrative override changes the evidence.
    let closeoutReport: CloseoutReport | null = null;
    if (targetStatus === "completed") {
      try {
        closeoutReport = await collectReport("snapshot");
      } catch (error) {
        console.warn("[orders/force-close] could not collect closeout evidence:", error);
      }
    }

    // 1. Mark any pending / in-progress prep tasks as done. Preserves
    //    rows for the audit trail; the chef sees them flip on the
    //    production page.
    const { count: tasksFlipped, error: taskUpdateError } = await admin
      .from("kitchen_prep_tasks")
      .update({ status: "done", completed_at: new Date().toISOString() }, { count: "exact" })
      .eq("order_id", resolvedOrderId)
      .in("status", ["pending", "in_progress"]);
    if (taskUpdateError) throw taskUpdateError;

    // 2. Walk the canonical state machine instead of jumping directly.
    //    A force-close is an admin decision that the order can be closed;
    //    it is not evidence for when prep, pickup, delivery, or departure
    //    actually happened. Keep missing operational timestamps blank.
    //    updateOrderStatus rejects confirmed -> completed by design, so
    //    recovery closeout must pass through the missing lifecycle states.
    const transitions = forceClosePath(currentStatus, targetStatus);
    const transitionResults: Array<{ to: string; ok: boolean; error?: string }> = [];
    for (const nextStatus of transitions) {
      const statusResult = await updateOrderStatus(
        resolvedOrderId,
        nextStatus as any,
        user.id,
        admin,
      );
      const ok = !!((statusResult as any)?.success || (statusResult as any)?.ok);
      transitionResults.push({ to: nextStatus, ok, error: (statusResult as any)?.error });
      if (!ok) {
        console.warn("[orders/force-close] updateOrderStatus failed:", statusResult);
        return res.status(409).json({
          error: (statusResult as any)?.error || `Could not move order to ${nextStatus}.`,
          currentStatus,
          targetStatus,
          transitions: transitionResults,
        });
      }
    }

    // 3. Standalone audit log entry so a SAR / compliance review can
    //    grep for force_close events specifically.
    let reportSaved = false;
    try {
      const { error: auditError } = await admin.from("audit_logs").insert({
        company_id: (order as any).company_id,
        user_id: user.id,
        action: "order_force_closed",
        entity_type: "order",
        entity_id: resolvedOrderId,
        details: {
          from_status: currentStatus,
          to_status: targetStatus,
          transitions: transitionResults,
          tasks_flipped: tasksFlipped || 0,
          stamps_added: {},
          operational_times_fabricated: false,
          closeout_report: closeoutReport,
          reason,
        },
      });
      if (auditError) throw auditError;
      reportSaved = closeoutReport !== null;
    } catch (auditErr) {
      console.warn("[orders/force-close] audit insert failed:", auditErr);
    }

    return res.status(200).json({
      ok: true,
      from: currentStatus,
      to: targetStatus,
      tasks_flipped: tasksFlipped || 0,
      stamps_added: [],
      report_saved: reportSaved,
      message: `Order closed. Status flipped ${currentStatus} -> ${targetStatus}. ${tasksFlipped || 0} prep task${(tasksFlipped || 0) === 1 ? "" : "s"} marked done.`,
    });
  } catch (err: any) {
    console.error("[orders/force-close] crashed:", err);
    return res.status(500).json({ error: dbErrorMessage(err) || "Force close crashed" });
  }
}

export default withApiLogging(handler);
