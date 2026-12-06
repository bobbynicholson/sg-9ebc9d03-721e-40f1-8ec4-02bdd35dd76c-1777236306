import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { withApiLogging } from "@/lib/withApiLogging";
import { DEFAULT_TENANT_TIMEZONE, isValidTimezone } from "@/lib/localDate";
import { deriveUserRoles, equipmentReturnPortal } from "@/lib/roleDerivation";
import { isUuid } from "@/lib/embedFormApi";
import { pickupDateForSuggestion } from "@/lib/collectionSuggestions";
import { notifyReturnCheckpoint } from "@/services/collectionNotifications";

const returnStatuses = ["confirmed", "preparing", "ready", "in_transit", "delivered", "completed"];
const fields = "id,order_number,event_name,venue_name,venue_address,venue_lat,venue_lng,equipment_return_scheduled_for";
const journeyColumns = ",equipment_return_arrived_at,equipment_return_collected_at,equipment_return_back_at";
const missingColumn = (error: { code?: string } | null) => !!error && ["42703", "PGRST204"].includes(error.code || "");
const previewAdminRoles = new Set(["super_admin", "owner", "company_admin", "admin"]);

type ReturnRow = { id: string; order_number: string | null; event_name: string | null;
  venue_name: string | null; venue_address: string | null; equipment_return_scheduled_for: string; equipment_return_started_at?: string | null; equipment_return_back_at?: string | null };
type Booking = { order_id: string; quantity: number | null; returned_quantity: number | null; status: string | null };

async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET" && req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Method not allowed." }); }
  const step = req.body?.step ?? "start";
  if (req.method === "POST" && !["start", "arrive", "collect", "back_at_base"].includes(step)) {
    return res.status(400).json({ error: "Choose a valid return step." });
  }
  const adminStart = req.method === "POST" && req.body?.action === "start_as_admin";
  if (req.method === "POST" && (req.query.preview_staff_id != null) !== adminStart) {
    return res.status(403).json({ error: "Open the selected return and use Start return." });
  }
  if (req.method === "POST" && !isUuid(req.body?.orderId)) return res.status(400).json({ error: "Choose a valid equipment return." });
  const requestedPortal = req.query.portal;
  if (requestedPortal != null && requestedPortal !== "driver" && requestedPortal !== "waiter") {
    return res.status(400).json({ error: "Choose a valid field portal." });
  }
  try {
    const client = createPagesServerClient({ req, res });
    let { data: { user } } = await client.auth.getUser();
    const db = getServiceSupabase() as any;
    if (!user) {
      const token = req.headers?.authorization?.match(/^Bearer (.+)$/i)?.[1];
      if (token) user = (await db.auth.getUser(token)).data.user;
    }
    if (!user) return res.status(401).json({ error: "Please sign in." });
    const profile = await db.from("profiles").select("company_id,role,active_role,is_active,deleted_at").eq("id", user.id).maybeSingle();
    if (profile.error) throw profile.error;
    const companyId = profile.data?.company_id;
    if (!companyId || profile.data.deleted_at || profile.data.is_active === false)
      return res.status(403).json({ error: "Staff access required." });
    const company = await db.from("companies").select("slug,timezone").eq("id", companyId).maybeSingle();
    if (company.error) throw company.error;
    if (!company.data || (req.query.tenant != null && req.query.tenant !== company.data.slug))
      return res.status(403).json({ error: "Sign in to the company you are viewing." });
    const timezone = company.data.timezone && isValidTimezone(company.data.timezone) ? company.data.timezone : DEFAULT_TENANT_TIMEZONE;
    let assignee = user.id;
    const rolesFor = async (id: string, row: { role: string; active_role: string | null }) => {
      const groups = await db.from("user_departments").select("department,is_primary").eq("user_id", id);
      if (groups.error) throw groups.error;
      return deriveUserRoles({ profileRole: row.role, activeRole: row.active_role, departments: groups.data || [] }).roles;
    };
    let roles = await rolesFor(user.id, profile.data);
    const previewId = req.query.preview_staff_id;
    if (previewId != null) {
      if (!isUuid(previewId)) return res.status(400).json({ error: "Choose a valid staff account." });
      if (!roles.some(role => previewAdminRoles.has(role))) {
        return res.status(403).json({ error: "Company administrator access is required for this staff member’s return." });
      }
      const target = await db.from("profiles").select("role,active_role,is_active,deleted_at")
        .eq("id", previewId).eq("company_id", companyId).maybeSingle();
      if (target.error) throw target.error;
      if (!target.data || target.data.is_active === false || target.data.deleted_at) {
        return res.status(404).json({ error: "No active Driver or Waiter account was found in this company." });
      }
      roles = await rolesFor(previewId, target.data);
      assignee = previewId;
    }
    const portal = equipmentReturnPortal(roles);
    if (!portal) return res.status(previewId ? 404 : 403).json({ error: "Driver or Waiter access required." });
    if (requestedPortal != null && requestedPortal !== portal) {
      return req.method === "GET"
        ? res.status(200).json({ timezone, available: true, canStart: false, portal, returns: [] })
        : res.status(403).json({ error: "Open your assigned field portal to start this return." });
    }
    const scope = (query: any) => query.eq("company_id", companyId).eq("equipment_return_waiter_id", assignee)
      .eq("equipment_return_method", "waiter").is("deleted_at", null).not("equipment_return_scheduled_for", "is", null)
      .in("status", returnStatuses);
    const listing = (columns: string) => {
      const query = scope(db.from("orders").select(columns));
      return req.method === "POST" ? query.eq("id", req.body.orderId).limit(1) : query.order("equipment_return_scheduled_for").limit(100);
    };
    const startColumns = fields + ",equipment_return_started_at";
    let { data, error } = await listing(startColumns + journeyColumns);
    const journeyAvailable = !error;
    if (missingColumn(error)) ({ data, error } = await listing(startColumns));
    const canStart = !missingColumn(error);
    if (!canStart) {
      if (req.method === "POST") return res.status(409).json({ error: "Starting returns requires the database update." });
      ({ data, error } = await listing(fields));
    }
    if (error) {
      if (["42703", "PGRST204"].includes(error.code)) return res.status(200).json({ returns: [], timezone, available: false });
      throw error;
    }
    const returns: ReturnRow[] = data || [];
    const bookingsByOrder = new Map<string, Booking[]>();
    const ids = returns.map(row => row.id);
    for (let at = 0; at < ids.length; at += 40) {
      const { data: bookings, error: bookingError } = await db.from("equipment_bookings")
        .select("order_id,quantity,returned_quantity,status").eq("company_id", companyId).in("order_id", ids.slice(at, at + 40));
      if (bookingError) throw bookingError;
      for (const booking of (bookings || []) as Booking[]) {
        const rows = bookingsByOrder.get(booking.order_id) || [];
        rows.push(booking);
        bookingsByOrder.set(booking.order_id, rows);
      }
    }
    const outstanding = returns.filter(row => {
      const bookings = bookingsByOrder.get(row.id);
      return row.equipment_return_back_at || (journeyAvailable && row.equipment_return_started_at) || !bookings?.length || bookings.some(b => !["returned", "cancelled", "canceled"].includes(b.status || "")
        && Number(b.quantity || 0) > Number(b.returned_quantity || 0));
    });
    if (req.method === "GET") return res.status(200).json({ timezone, available: true, canStart, canStartAsAdmin: canStart && previewId != null, journeyAvailable, returns: outstanding });
    const row = outstanding[0];
    if (!row) return res.status(404).json({ error: "No outstanding return matches this order and assignee." });
    const announce = async (checkpoint: "start" | "arrive" | "collect" | "back_at_base", at: string) => {
      const notified = await notifyReturnCheckpoint(db, {
        companyId, orderId: row.id, actorId: user.id, assigneeId: assignee, portal, step: checkpoint, at, timezone,
      }).catch(() => false);
      return notified ? {} : { warning: "The return step was saved, but some notifications could not be sent. Please let dispatch know." };
    };
    if (step !== "start") {
      if (!journeyAvailable) return res.status(409).json({ error: "The return journey requires the database update." });
      const progress = await db.rpc("advance_equipment_return_journey", {
        p_company: companyId, p_actor: user.id, p_assignee: assignee, p_order: row.id,
        p_scheduled_for: row.equipment_return_scheduled_for, p_step: step, p_all_accounted_for: req.body?.allAccountedFor === true,
      });
      if (progress.error?.code === "23514") return res.status(409).json({ error: progress.error.message });
      if (progress.error?.code === "42501") return res.status(403).json({ error: "You cannot update that return." });
      if (progress.error) throw progress.error;
      const checkpointAt = step === "arrive" ? progress.data.arrivedAt : step === "collect" ? progress.data.collectedAt : progress.data.backAt;
      const warning = progress.data.changed ? await announce(step, checkpointAt) : {};
      return res.status(200).json({ ...progress.data, ...warning });
    }
    if (row.equipment_return_started_at) return res.status(200).json({ startedAt: row.equipment_return_started_at });
    const at = new Date().toISOString();
    if (pickupDateForSuggestion(row.equipment_return_scheduled_for, timezone) > pickupDateForSuggestion(at, timezone)) {
      return res.status(409).json({ error: "You can start this return on its scheduled day." });
    }
    const update = await scope(db.from("orders").update({ equipment_return_started_at: at }))
      .eq("id", row.id).eq("equipment_return_scheduled_for", row.equipment_return_scheduled_for)
      .is("equipment_return_started_at", null).select("equipment_return_started_at").maybeSingle();
    if (update.error) throw update.error;
    if (!update.data) return res.status(409).json({ error: "The assignment changed. Refresh returns and check the new details." });
    let auditFailed = false;
    if (adminStart) {
      const { error: auditError } = await db.from("audit_logs").insert({
        company_id: companyId, user_id: user.id, action: "equipment_return_started",
        entity_type: "order", entity_id: row.id,
        details: { started_at: update.data.equipment_return_started_at, assignee_id: assignee, started_as: "admin" },
      });
      if (auditError) {
        console.error("[staff/equipment-returns] admin start audit failed", auditError);
        auditFailed = true;
      }
    }
    const startedAt = update.data.equipment_return_started_at;
    const warning = await announce("start", startedAt);
    return res.status(200).json({ startedAt, ...warning, ...(auditFailed ? {
      warning: warning.warning || "The return started, but the admin action could not be saved to order history.",
    } : {}) });
  } catch (error) {
    console.error("[staff/equipment-returns] lookup failed", error);
    return res.status(500).json({ error: req.method === "POST" ? "Could not update this equipment return." : "Could not load your equipment returns." });
  }
}
export default withApiLogging(handler);
