import type { NextApiRequest, NextApiResponse } from "next";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { isUuid } from "@/lib/embedFormApi";
import { tenantDateTime } from "@/lib/portalTime";
import { EQUIPMENT_RETURN_ADMIN_ROLES, isDriverCollection, resolveEquipmentReturn } from "@/lib/equipmentReturn";
import { staffOrderHref } from "@/lib/orderUrls";
import { adminCollectionHref, driverCollectionHref, driverEquipmentReturnHref } from "@/lib/collectionLinks";
import { withApiLogging } from "@/lib/withApiLogging";
import { deriveUserRoles, equipmentReturnPortal } from "@/lib/roleDerivation";
import { notificationService } from "@/services/notificationService";
import { notifyCollectionScheduleClient } from "@/services/collectionNotifications";

const admins = new Set(["owner", "admin", "company_admin", "super_admin"]);
const ready = ["assigned", "accepted"];
const excluded = ["cancelled", "canceled", "archived", "refunded", "rejected"];
const timeIso = (v: unknown) => typeof v === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
const range = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v ? v : null;

async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const client = createPagesServerClient({ req, res });
    const { data: { user } } = await client.auth.getUser();
    if (!user) return res.status(401).json({ error: "Please sign in." });
    const db = getServiceSupabase() as any;
    const result = await db.from("profiles").select("company_id,role,active_role").eq("id", user.id).maybeSingle();
    const profile = result.data;
    if (result.error || !profile?.company_id) return res.status(403).json({ error: "Company access required." });
    const company = profile.company_id as string;
    const role = String(profile.active_role || profile.role);
    const admin = admins.has(role);
    if (!admin && role !== "driver") return res.status(403).json({ error: "Collections access required." });
    const { data: companyData, error: tzError } = await db.from("companies").select("timezone,slug").eq("id", company).maybeSingle();
    if (tzError) throw tzError;
    const requestedTenant = req.method === "GET" ? req.query.tenant : req.body?.tenant;
    if (requestedTenant != null && requestedTenant !== companyData?.slug) {
      return res.status(403).json({ error: "Sign in to the company you are viewing to see its collections." });
    }
    const timezone = companyData?.timezone || "Africa/Johannesburg";

    const eligibleDrivers = () => db.from("profiles").select("id,full_name").eq("company_id", company)
      .or("role.eq.driver,active_role.eq.driver").or("is_active.is.null,is_active.eq.true").is("deleted_at", null);

    const eligibleWaiters = async (orderId: string) => {
      const attendance = await db.from("event_attendance").select("waiter_id").eq("order_id", orderId);
      if (attendance.error) throw attendance.error;
      const assigned = new Set<string>((attendance.data || []).map((row: { waiter_id: string | null }) => row.waiter_id).filter(Boolean));
      const profiles = await db.from("profiles").select("id,full_name,role,active_role").eq("company_id", company)
        .or("is_active.is.null,is_active.eq.true").is("deleted_at", null).order("full_name");
      if (profiles.error) throw profiles.error;
      const people = (profiles.data || []) as { id: string; full_name: string | null; role: string; active_role: string }[];
      const ids = people.filter(p => !assigned.has(p.id) && p.role !== "waiter" && p.active_role !== "waiter" && p.role !== "client").map(p => p.id);
      const departmentWaiters = new Set<string>();
      for (let start = 0; start < ids.length; start += 80) {
        const departments = await db.from("user_departments").select("user_id").in("user_id", ids.slice(start, start + 80))
          .in("department", ["waiter", "waitering", "server"]);
        if (departments.error) throw departments.error;
        for (const row of departments.data || []) departmentWaiters.add(row.user_id);
      }
      return people.filter(p => assigned.has(p.id) || p.role === "waiter" || p.active_role === "waiter" || departmentWaiters.has(p.id))
        .map(p => ({ id: p.id, full_name: p.full_name, assigned: assigned.has(p.id) }));
    };

    if (req.method === "GET") {
      if (req.query.action === "returnOptions") {
        const id = req.query.assignmentId;
        if (!isUuid(id)) return res.status(400).json({ error: "Invalid collection." });
        let lookup = db.from("driver_assignments").select("id,order_id,status")
          .eq("id", id).eq("company_id", company).eq("assignment_type", "collection");
        if (!admin) lookup = lookup.eq("driver_id", user.id);
        const pickup = await lookup.maybeSingle();
        if (pickup.error) throw pickup.error;
        if (!pickup.data || !ready.includes(pickup.data.status)) return res.status(404).json({ error: "Collection not found." });
        // The existing waiter roster is independent of the new save schema.
        const [waiters, order, schema] = await Promise.all([
          eligibleWaiters(pickup.data.order_id),
          admin ? db.from("orders").select("client_name").eq("id", pickup.data.order_id).eq("company_id", company).maybeSingle() : null,
          db.from("collection_schedule_requests").select("suggested_return_method").limit(0),
        ]);
        if (order?.error) throw order.error;
        if (schema.error && !["42703", "PGRST204", "42P01", "PGRST205"].includes(schema.error.code)) throw schema.error;
        return res.status(200).json({ alternateReturnsAvailable: !schema.error, waiters, clientName: order?.data?.client_name });
      }
      if (req.query.action === "eligibleDrivers") {
        const id = req.query.assignmentId;
        if (!isUuid(id)) return res.status(400).json({ error: "Invalid collection." });
        if (role !== "driver") return res.status(403).json({ error: "Only the assigned driver can view replacements here." });
        const { data: pickup, error } = await db.from("driver_assignments").select("id,status")
          .eq("id", id).eq("company_id", company).eq("assignment_type", "collection").eq("driver_id", user.id).maybeSingle();
        if (error) throw error;
        if (!pickup || !ready.includes(pickup.status)) return res.status(404).json({ error: "Collection not found." });
        const schema = await db.from("collection_schedule_requests").select("suggested_driver_id").limit(0);
        if (["42703", "PGRST204"].includes(schema.error?.code)) return res.status(200).json({ drivers: [] });
        if (schema.error) throw schema.error;
        const pool = await eligibleDrivers().neq("id", user.id).order("full_name").limit(500);
        if (pool.error) throw pool.error;
        return res.status(200).json({ drivers: pool.data || [] });
      }
      if (!admin) return res.status(403).json({ error: "Company admin access required." });
      const from = range(req.query.from), through = range(req.query.through);
      if (!from || !through || from > through || Date.parse(through) - Date.parse(from) > 90 * 86400000)
        return res.status(400).json({ error: "Choose a valid date range of up to 91 days." });
      const startsAt = tenantDateTime(from, "00:00", "00:00", timezone);
      const endsAt = tenantDateTime(through, "23:59:59", "00:00", timezone);
      if (!startsAt || !endsAt) return res.status(400).json({ error: "Could not interpret that date range." });
      const [tripResult, eventResult, driverResult] = await Promise.all([
        db.from("driver_assignments").select("id,order_id,driver_id,scheduled_for,status").eq("company_id", company)
          .eq("assignment_type", "collection").not("status", "in", "(cancelled,rejected)")
          .or("scheduled_for.is.null,and(scheduled_for.gte." + startsAt.toISOString() + ",scheduled_for.lte." + endsAt.toISOString() + ")")
          .order("scheduled_for").limit(501),
        db.from("orders").select("id,order_number,event_name,event_date,event_time,delivery_time,delivered_at,venue_address,venue_name,venue_lat,venue_lng,status,equipment_return_method,collection_next_day,requires_waiter,waiter_service_required")
          .eq("company_id", company).is("deleted_at", null).gte("event_date", from).lte("event_date", through)
          .in("status", ["confirmed","preparing","ready","in_transit","delivered","completed"]).limit(501),
        eligibleDrivers().order("full_name").limit(501),
      ]);
      for (const response of [tripResult, eventResult, driverResult]) if (response.error) throw response.error;
      const rawTrips = (tripResult.data || []).slice(0, 500);
      const focusId = req.query.tripId;
      if (focusId && isUuid(focusId) && !rawTrips.some((t: any) => t.id === focusId)) {
        const focus = await db.from("driver_assignments").select("id,order_id,driver_id,scheduled_for,status")
          .eq("company_id", company).eq("assignment_type", "collection").eq("id", focusId)
          .not("status", "in", "(cancelled,rejected)").maybeSingle();
        if (focus.error) throw focus.error;
        if (focus.data) rawTrips.unshift(focus.data);
      }
      const events = (eventResult.data || []).slice(0, 500);
      const eventIds = new Set(events.map((o: any) => o.id));
      const linkedIds = [...new Set(rawTrips.map((t: any) => t.order_id))].filter(id => !eventIds.has(id));
      const pendingOrders = events.filter((o: any) =>
        (o.delivered_at || ["delivered","completed"].includes(o.status)) && isDriverCollection(resolveEquipmentReturn(o)));
      const byId: Record<string, any> = Object.fromEntries(events.map((o: any) => [o.id, o]));
      const hasAnyTrip = new Set<string>();
      const hasUnreturned = new Set<string>();
      for (let at = 0; at < linkedIds.length; at += 80) {
        const { data, error } = await db.from("orders")
          .select("id,order_number,event_name,event_date,event_time,venue_address,venue_name,venue_lat,venue_lng,status")
          .eq("company_id", company).is("deleted_at", null).in("id", linkedIds.slice(at, at + 80));
        if (error) throw error;
        for (const row of data || []) byId[row.id] = row;
      }
      for (let at = 0; at < pendingOrders.length; at += 80) {
        const keys = pendingOrders.slice(at, at + 80).map((o: any) => o.id);
        const [a, b] = await Promise.all([
          db.from("driver_assignments").select("order_id").eq("company_id", company).eq("assignment_type", "collection").not("status", "in", "(cancelled,rejected)").in("order_id", keys),
          db.from("equipment_bookings").select("order_id,quantity,returned_quantity,status").eq("company_id", company).in("order_id", keys),
        ]);
        if (a.error || b.error) throw a.error || b.error;
        for (const row of a.data || []) hasAnyTrip.add(row.order_id);
        for (const row of b.data || []) if (!["returned","cancelled","canceled"].includes(row.status) && Number(row.quantity) > Number(row.returned_quantity || 0)) hasUnreturned.add(row.order_id);
      }
      const trips = rawTrips.filter((t: any) => byId[t.order_id] && !excluded.includes(byId[t.order_id].status)).map((t: any) => ({ ...t, order: byId[t.order_id] }));
      for (const o of pendingOrders) {
        if (!hasAnyTrip.has(o.id) && hasUnreturned.has(o.id)) trips.push({ id: null, order_id: o.id, driver_id: null, scheduled_for: null, status: "needs_booking", order: o });
      }
      const requests: any[] = [];
      let migrationRequired = false;
      const tripIds = rawTrips.map((t: any) => t.id);
      for (let at = 0; at < tripIds.length; at += 80) {
        const getRequests = (fields: string) => db.from("collection_schedule_requests").select(fields)
          .eq("company_id", company).eq("status", "pending").in("assignment_id", tripIds.slice(at, at + 80));
        const fields = "id,assignment_id,scheduled_for,reason,requested_by";
        let { data, error } = await getRequests(fields + ",suggested_driver_id,suggested_return_method,suggested_waiter_id");
        if (["42703", "PGRST204"].includes(error?.code)) ({ data, error } = await getRequests(fields + ",suggested_driver_id"));
        if (["42703", "PGRST204"].includes(error?.code)) ({ data, error } = await getRequests(fields));
        if (error?.code === "42P01" || error?.code === "PGRST205") { migrationRequired = true; break; }
        if (error) throw error;
        requests.push(...(data || []));
      }
      if (req.query.includeReturns === "1") {
        const returns = await db.from("orders").select("id,order_number,event_name,event_date,event_time,venue_address,venue_name,venue_lat,venue_lng,status,client_name,equipment_return_method,equipment_return_scheduled_for,equipment_return_waiter_id")
          .eq("company_id", company).is("deleted_at", null).in("equipment_return_method", ["waiter", "none"])
          .gte("equipment_return_scheduled_for", startsAt.toISOString()).lte("equipment_return_scheduled_for", endsAt.toISOString())
          .order("equipment_return_scheduled_for").limit(500);
        if (returns.error && !["42703", "PGRST204"].includes(returns.error.code)) throw returns.error;
        const rows = (returns.data || []).filter((order: any) => !excluded.includes(order.status));
        const ids = [...new Set([...rows.map((o: any) => o.equipment_return_waiter_id), ...requests.map(r => r.suggested_waiter_id)].filter(Boolean))];
        const people: Record<string, string> = {};
        for (let at=0; at<ids.length; at+=80) {
          const lookup = await db.from("profiles").select("id,full_name").eq("company_id", company).in("id", ids.slice(at, at+80));
          if (lookup.error) throw lookup.error;
          for (const row of lookup.data || []) people[row.id] = row.full_name;
        }
        for (const request of requests) request.suggested_waiter_name = people[request.suggested_waiter_id] || null;
        for (const order of rows) {
          const { client_name, equipment_return_scheduled_for, equipment_return_waiter_id, ...summary } = order;
          const waiter = order.equipment_return_method === "waiter";
          trips.push({ id: null, driver_id: null, order: summary, status: "scheduled_return", scheduled_for: equipment_return_scheduled_for,
            returnMethod: waiter ? "waiter" : "client", returnName: waiter ? people[equipment_return_waiter_id] : client_name });
        }
      }
      return res.status(200).json({ timezone, trips, requests, migrationRequired, deliveries: events, drivers: (driverResult.data || []).slice(0, 500),
        truncated: [tripResult, eventResult, driverResult].some(x => (x.data || []).length > 500) });
    }

    const { assignmentId, driverId, requestId, action, scheduledFor, reason, returnMethod, waiterId } = req.body || {};
    if ((returnMethod != null && !["driver", "waiter", "client"].includes(returnMethod)) ||
      (waiterId != null && (!isUuid(waiterId) || returnMethod !== "waiter")) ||
      (driverId && (returnMethod === "waiter" || returnMethod === "client"))) {
      return res.status(400).json({ error: "Choose a valid return method and assignee." });
    }
    let alternate = returnMethod === "waiter" || returnMethod === "client";
    if (!isUuid(assignmentId) || (driverId && !isUuid(driverId)) || (requestId && !isUuid(requestId)))
      return res.status(400).json({ error: "Invalid collection, driver or request." });
    const when = timeIso(scheduledFor);
    const note = typeof reason === "string" ? reason.trim() : "";
    const t = await db.from("driver_assignments").select("id,order_id,driver_id,status,scheduled_for,en_route_at,picked_up_at,completed_at,service_sitting_id")
      .eq("company_id", company).eq("id", assignmentId).eq("assignment_type", "collection").maybeSingle();
    if (t.error) throw t.error;
    const trip = t.data;
    if (!trip || (!admin && trip.driver_id !== user.id)) return res.status(404).json({ error: "Collection not found." });
    if (!ready.includes(trip.status) || trip.en_route_at || trip.picked_up_at || trip.completed_at)
      return res.status(409).json({ error: "A collection that already started cannot be rescheduled." });
    if (action === "request") {
      if (role !== "driver" || trip.driver_id !== user.id) return res.status(403).json({ error: "Only the assigned driver may send a request." });
      if (!note || note.length > 500) return res.status(400).json({ error: "Enter a reason for the pickup change (1 to 500 characters)." });
      const o = await db.from("orders").select("id,order_number,event_date,event_time,region_id,status").eq("id", trip.order_id).eq("company_id", company).is("deleted_at", null).maybeSingle();
      if (o.error) throw o.error;
      if (!o.data || excluded.includes(o.data.status)) return res.status(409).json({ error: "This order can no longer be rescheduled." });
      const start = tenantDateTime(o.data.event_date, o.data.event_time || "00:00", "00:00", timezone);
      if (!when || Date.parse(when) <= Date.now() || (start && Date.parse(when) < start.getTime()))
        return res.status(400).json({ error: "Choose a future pickup time no earlier than the event." });
      if (driverId && driverId !== trip.driver_id) {
        const candidate = await eligibleDrivers().eq("id", driverId).maybeSingle();
        if (candidate.error) throw candidate.error;
        if (!candidate.data) return res.status(400).json({ error: "Choose an active driver from your company." });
      }
      if (returnMethod === "waiter" && !(await eligibleWaiters(trip.order_id)).some((p: { id: string }) => p.id === waiterId)) {
        return res.status(400).json({ error: "Choose an active waiter from your company." });
      }
      const created = await db.from("collection_schedule_requests").insert({
        company_id: company, assignment_id: assignmentId, requested_by: user.id, scheduled_for: when, reason: note,
        ...(driverId && driverId !== trip.driver_id ? { suggested_driver_id: driverId } : {}),
        ...(alternate ? { suggested_return_method: returnMethod, suggested_waiter_id: waiterId || null } : {}),
      });
      if (created.error?.code === "23505") return res.status(409).json({ error: "A request is already waiting for dispatch review." });
      if (alternate && ["42703", "PGRST204"].includes(created.error?.code)) {
        return res.status(409).json({ error: "Waiter and client returns require the database update." });
      }
      if (created.error) throw created.error;
      try {
        await notificationService.broadcastNotification({ companyId: company, regionId: o.data.region_id,
          targetRoles: [...EQUIPMENT_RETURN_ADMIN_ROLES] as any, throwOnError: true, type: "collection_schedule_requested",
          title: "Driver requested a new collection time", message: (o.data.order_number || "A collection") + " is waiting for approval.",
          link: adminCollectionHref(trip.id, "review"), relatedEntityType: "order", relatedEntityId: o.data.id }, db);
      } catch (error) { console.warn("[collections] request notification failed", error); return res.status(200).json({ ok: true, notificationWarning: true }); }
      return res.status(200).json({ ok: true });
    }
    if (action !== "move" || !admin) return res.status(403).json({ error: "Company admin access required." });
    if (!note || note.length > 500) return res.status(400).json({ error: "Enter a reason to save or approve the pickup change (1 to 500 characters)." });
    if (!when && !requestId) return res.status(400).json({ error: "Choose a valid date and time." });
    if (driverId && driverId !== trip.driver_id) {
      const candidate = await eligibleDrivers().eq("id", driverId).maybeSingle();
      if (candidate.error) throw candidate.error;
      if (!candidate.data) return res.status(400).json({ error: "Choose an active driver from your company." });
    }
    if (requestId) {
      const request = await db.from("collection_schedule_requests").select("suggested_return_method")
        .eq("id", requestId).eq("assignment_id", assignmentId).eq("company_id", company).eq("status", "pending").maybeSingle();
      if (request.error && !["42703", "PGRST204"].includes(request.error.code)) throw request.error;
      alternate = ["waiter", "client"].includes(request.data?.suggested_return_method);
    }
    const args = { p_company: company, p_actor: user.id, p_assignment: assignmentId,
      p_when: when, p_reason: note, p_request: requestId || null };
    const moved = alternate
      ? await db.rpc("schedule_catering_equipment_return", { ...args, p_method: returnMethod || null, p_waiter: waiterId || null })
      : await db.rpc("move_catering_collection", { ...args, p_driver: driverId || null });
    if (alternate && ["42883", "PGRST202"].includes(moved.error?.code)) {
      return res.status(409).json({ error: "Waiter and client returns require the database update." });
    }
    if (moved.error?.code === "22023") return res.status(409).json({ error: moved.error.message });
    if (moved.error?.code === "42501") return res.status(403).json({ error: "Company admin access required." });
    if (moved.error) throw moved.error;
    const m = moved.data;
    const noticeZone = m.timezone || timezone;
    const whenText = new Date(m.scheduledFor).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: noticeZone }) + " (" + noticeZone + ")";
    const message = m.returnMethod
      ? (m.orderNumber || "Equipment") + " will be returned by the " + m.returnMethod + " on " + whenText + "."
      : (m.orderNumber || "Equipment collection") + " moved to " + whenText + ".";
    const notice = (id: string, text: string, destination?: string) => notificationService.createNotification({
      company_id: company, user_id: id, recipient_id: id, notification_type: "collection_schedule_changed",
      title: "Collection schedule changed", message: text, priority: "normal", link: destination || (id === m.driverId
        ? driverCollectionHref(trip.id, m.orderId, Boolean(trip.service_sitting_id))
        : "/team-portal/driver/deliveries"),
      related_entity_type: "order", related_entity_id: m.orderId,
    } as any, db);
    const notifyReturnWaiter = async (id: string) => {
      const [person, departments] = await Promise.all([
        db.from("profiles").select("role,active_role").eq("company_id", company).eq("id", id).maybeSingle(),
        db.from("user_departments").select("department,is_primary").eq("user_id", id),
      ]);
      if (person.error || departments.error) throw person.error || departments.error;
      if (!person.data) return;
      const portal = equipmentReturnPortal(deriveUserRoles({
        profileRole: person.data.role, activeRole: person.data.active_role, departments: departments.data || [],
      }).roles);
      if (!portal) return;
      const destination = portal === "driver"
        ? driverEquipmentReturnHref(m.orderId)
        : "/team-portal/waiter/dashboard#assigned-equipment-returns";
      return notice(id, message, destination);
    };
    const warnings = await Promise.allSettled([
      notifyCollectionScheduleClient(db, { companyId: company, orderId: m.orderId, when: whenText, method: m.returnMethod }),
      notificationService.broadcastNotification({ companyId: company, regionId: m.regionId, targetRoles: [...EQUIPMENT_RETURN_ADMIN_ROLES] as any, throwOnError: true,
        type: "collection_schedule_changed", title: "Collection rescheduled", message, link: m.returnMethod ? staffOrderHref(m.orderId, "admin") + "#order-equipment-return" : adminCollectionHref(trip.id),
        relatedEntityType: "order", relatedEntityId: m.orderId }, db),
      notificationService.broadcastNotification({ companyId: company, regionId: m.regionId, targetRoles: ["cleaning_staff", "cleaning_manager"] as any, managerDispatch: true, throwOnError: true,
        type: "collection_schedule_changed_cleaning", title: "Equipment handover time changed", message: message + " Plan cleaning after the equipment arrives.",
        link: "/team-portal/cleaning/dashboard", relatedEntityType: "order", relatedEntityId: m.orderId }, db),
      ...(m.driverId ? [notice(m.driverId, message)] : []),
      ...(m.waiterId ? [notifyReturnWaiter(m.waiterId)] : []),
      ...(m.previousDriverId && m.previousDriverId !== m.driverId && m.previousDriverId !== m.waiterId ? [notice(m.previousDriverId, "You no longer need to collect equipment for " + (m.orderNumber || "this order") + ". " + message)] : []),
    ]);
    if (warnings.some(x => x.status === "rejected")) console.warn("[collections] some schedule notifications failed", m.orderId);
    return res.status(200).json({ ok: true, scheduledFor: m.scheduledFor, ...(m.returnMethod ? { returnMethod: m.returnMethod } : {}), notificationWarning: warnings.some(x => x.status === "rejected") });
  } catch (error) {
    console.error("[collections] operation failed", error);
    return res.status(500).json({ error: "Could not complete that collection action. Please try again." });
  }
}

export default withApiLogging(handler);
