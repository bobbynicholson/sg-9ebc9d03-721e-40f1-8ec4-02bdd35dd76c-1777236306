import { clientOrderHref, staffOrderHref } from "@/lib/orderUrls";
import { driverEquipmentReturnHref } from "@/lib/collectionLinks";
import { EQUIPMENT_RETURN_ADMIN_ROLES, EQUIPMENT_RETURN_OPTIONS, type EquipmentReturnMethod } from "@/lib/equipmentReturn";
import { notificationService } from "@/services/notificationService";
import { UserRole } from "@/types/app";

const cleaning = [UserRole.CLEANING_MANAGER, UserRole.CLEANING_STAFF];
const kitchen = [UserRole.KITCHEN_MANAGER, UserRole.KITCHEN_STAFF];
const office = [...EQUIPMENT_RETURN_ADMIN_ROLES, "super_admin"] as UserRole[];

async function delivered(tasks: Promise<unknown>[], orderId: string) {
  const settled = await Promise.allSettled(tasks);
  const failures = settled.filter(result => result.status === "rejected");
  if (failures.length) console.warn("[collectionNotifications] delivery failed", { orderId, failed: failures.length });
  return failures.length === 0;
}

type CollectionOrder = {
  client_id?: string | null;
  client_email?: string | null;
  client_name?: string | null;
  event_name?: string | null;
  region_id?: string | null;
  order_number?: string | null;
  venue_name?: string | null;
  venue_address?: string | null;
};

async function orderContact(db: any, companyId: string, orderId: string): Promise<CollectionOrder | null> {
  const { data, error } = await db.from("orders")
    .select("client_id,client_email,client_name,event_name,region_id,order_number,venue_name,venue_address")
    .eq("company_id", companyId).eq("id", orderId).maybeSingle();
  if (error) throw error;
  return data || null;
}

async function clientNotice(db: any, companyId: string, orderId: string, order: CollectionOrder,
  type: string, title: string, message: string, emailSubject = title) {
  const sendToPortal = async () => {
    if (!order.client_id) return;
    const { data, error } = await db.from("clients").select("user_id,email")
      .eq("company_id", companyId).eq("id", order.client_id).maybeSingle();
    if (error) throw error;
    let uid = data?.user_id;
    if (!uid && data?.email) {
      const { data: profile, error: profileError } = await db.from("profiles").select("id")
        .eq("company_id", companyId).eq("role", "client")
        .eq("email", String(data.email).trim().toLowerCase()).maybeSingle();
      if (profileError) throw profileError;
      uid = profile?.id;
    }
    if (!uid) return;
    await notificationService.createNotification({
      company_id: companyId, user_id: uid, recipient_id: uid, notification_type: type, title, message,
      priority: "normal", link: clientOrderHref(orderId, { inPortal: true }),
      related_entity_type: "order", related_entity_id: orderId,
    }, db);
  };
  const email = async () => {
    // Avoid emailing the venue or a placeholder contact on the explicit test order.
    if (!order.client_email || /^TEST ONLY\b/i.test(order.event_name || "")) return;
    const { deliverAutomatedEmail } = await import("@/lib/email/automatedDelivery");
    const escape = (value: string) => value.replace(/[&<>"']/g, char =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] || char);
    const result = await deliverAutomatedEmail(db, {
      companyId, orderId, to: order.client_email, recipientName: order.client_name,
      templateType: type, triggerEvent: "equipment." + type, triggerRefId: orderId,
      subject: emailSubject, body: "<p>" + escape(message) + "</p>",
    });
    if (!result.success) throw new Error("Collection email could not be delivered.");
  };
  if (!await delivered([sendToPortal(), email()], orderId)) throw new Error("A client update could not be sent.");
}

export async function notifyCollectionScheduleClient(db: any, args: {
  companyId: string; orderId: string; when: string; method?: string | null;
}) {
  const order = await orderContact(db, args.companyId, args.orderId);
  if (!order) throw new Error("Order contact could not be checked.");
  const ref = order.order_number || "your order";
  const place = order.venue_name || order.venue_address;
  const message = args.method === "client"
    ? `The equipment return for ${ref} has changed. Please bring it back on ${args.when} as arranged with our team.`
    : `The equipment pickup for ${ref} has changed to ${args.when}${place ? " at " + place : ""}. Your event time is unchanged.`;
  return clientNotice(db, args.companyId, args.orderId, order, "collection_schedule_changed", "Equipment collection schedule changed", message,
    "Equipment collection schedule changed: " + args.when);
}

export async function notifyLegacyCollectionPlan(db: any, args: {
  companyId: string; orderId: string; method: EquipmentReturnMethod; scheduledFor?: string | null; staffOnly?: boolean;
}) {
  const { companyId, orderId, method } = args;
  const order = await orderContact(db, companyId, orderId);
  if (!order) return false;
  const ref = order.order_number || "the order";
  let timing = "";
  if (args.scheduledFor && Number.isFinite(Date.parse(args.scheduledFor))) {
    const { data, error } = await db.from("companies").select("timezone").eq("id", companyId).maybeSingle();
    if (error) throw error;
    const timezone = data?.timezone || "Africa/Johannesburg";
    timing = " Scheduled for " + new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: timezone })
      .format(new Date(args.scheduledFor)) + " (" + timezone + ").";
  }
  const title = "Equipment collection plan updated";
  const message = `For ${ref}: ${EQUIPMENT_RETURN_OPTIONS[method].client}${timing}`;
  const shared = { companyId, regionId: order.region_id, relatedEntityType: "order", relatedEntityId: orderId, throwOnError: true };
  return delivered([
    notificationService.broadcastNotification({
      ...shared, targetRoles: office, type: "collection_schedule_changed", title, message,
      link: staffOrderHref(orderId, "admin") + "#order-equipment-return",
    }, db),
    notificationService.broadcastNotification({
      ...shared, targetRoles: cleaning, type: "collection_schedule_changed_cleaning", managerDispatch: true, title,
      message: message + " Wait for equipment intake confirmation before starting cleaning.", link: "/team-portal/cleaning/dashboard",
    }, db),
    ...(!args.staffOnly ? [clientNotice(db, companyId, orderId, order, "collection_schedule_changed", title, message,
      title + ": " + (timing.trim() || EQUIPMENT_RETURN_OPTIONS[method].label))] : []),
  ], orderId);
}

export async function notifyReturnCheckpoint(db: any, args: {
  companyId: string; orderId: string; actorId: string; assigneeId: string; portal: "driver" | "waiter";
  step: "start" | "arrive" | "collect" | "back_at_base"; at: string; timezone: string;
}): Promise<boolean> {
  const { companyId, orderId, step } = args;
  const order = await orderContact(db, companyId, orderId).catch(() => null);
  if (!order) return false;
  const when = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: args.timezone }).format(new Date(args.at));
  const ref = order.order_number || "the order";
  const venue = order.venue_name || order.venue_address || "the pickup venue";
  const stages = {
    start: { type: "collection_en_route", title: "Equipment collection on the way", message: `Our collection team is on the way to ${venue} for ${ref}.` },
    arrive: { type: "collection_arrived", title: "Equipment collection has arrived", message: `Our collection team has arrived at ${venue} for ${ref}.` },
    collect: { type: "collection_complete", title: "Equipment collected", message: `The equipment for ${ref} has been collected from ${venue}. No further action is needed at the venue.` },
    back_at_base: { type: "equipment_returned", title: "Equipment back at base", message: `Equipment for ${ref} was confirmed back at base at ${when}. Cleaning can begin intake.` },
  };
  const stage = stages[step];
  const shared = { companyId, regionId: order.region_id, relatedEntityType: "order", relatedEntityId: orderId, throwOnError: true };
  const tasks: Promise<unknown>[] = [notificationService.broadcastNotification({
    ...shared, targetRoles: office, type: step === "back_at_base" ? "equipment_returned_admin" : stage.type + "_dispatch",
    title: stage.title, message: stage.message, link: staffOrderHref(orderId, "admin") + "#order-equipment-return",
  }, db)];
  if (step === "back_at_base") {
    tasks.push(notificationService.broadcastNotification({
      ...shared, type: "equipment_returned", targetRoles: cleaning, managerDispatch: true,
      title: "Equipment ready for cleaning", message: stage.message, link: "/team-portal/cleaning/dashboard",
    }, db));
    tasks.push(notificationService.broadcastNotification({
      ...shared, type: "equipment_returned_kitchen", targetRoles: kitchen, managerDispatch: true, excludeActiveRoles: ["waiter", "driver"],
      title: stage.title, message: stage.message, link: "/team-portal/kitchen/today",
    }, db));
  } else {
    tasks.push(clientNotice(db, companyId, orderId, order, stage.type, stage.title, stage.message));
  }
  if (args.actorId !== args.assigneeId) {
    tasks.push(notificationService.createNotification({
      company_id: companyId, user_id: args.assigneeId, recipient_id: args.assigneeId,
      notification_type: stage.type + "_assignee", title: stage.title, message: stage.message,
      link: args.portal === "driver" ? driverEquipmentReturnHref(orderId) : "/team-portal/waiter/dashboard#assigned-equipment-returns",
      priority: "normal", related_entity_type: "order", related_entity_id: orderId,
    }, db));
  }
  return delivered(tasks, orderId);
}
