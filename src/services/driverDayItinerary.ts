import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_TENANT_TIMEZONE } from "@/lib/localDate";
import { tenantDateTime } from "@/lib/portalTime";

export interface DriverItineraryStep {
  id: string;
  at: string;
  label: string;
  place: string;
  orderNumber?: string | null;
}

const CHECKPOINTS: Record<string, [string, "pickup" | "venue" | "travel"]> = {
  en_route_to_kitchen: ["On the way to pickup", "travel"],
  at_kitchen: ["Arrived at pickup point", "pickup"],
  departed_kitchen: ["Departed with delivery", "pickup"],
  at_venue: ["Arrived at delivery point", "venue"],
  setup_started: ["Started setup", "venue"],
  service_started: ["Started service", "venue"],
  departed_venue: ["Left delivery point", "venue"],
  returned_to_base: ["Returned to base", "pickup"],
  collection_at_venue: ["Arrived to collect equipment", "venue"],
  completed: ["Delivery work completed", "venue"],
};

/** Checkpoints and shift clocks are evidence; a destination is not a live position. */
export function buildDriverDayItinerary(shifts: any[], checkpoints: any[], trips: any[], from: string, to: string): DriverItineraryStep[] {
  const steps: DriverItineraryStep[] = [];
  const add = (step: DriverItineraryStep) => {
    const time = Date.parse(step.at);
    if (Number.isFinite(time) && time >= Date.parse(from) && time < Date.parse(to)) steps.push(step);
  };
  for (const shift of shifts) {
    if (shift.actual_start) add({ id: `${shift.id}:start`, at: shift.actual_start, label: shift.source === "auto" ? "Trip timer started" : "Clocked in", place: "Location not recorded" });
    if (shift.actual_end) add({ id: `${shift.id}:end`, at: shift.actual_end, label: shift.source === "auto" ? "Trip timer ended" : "Clocked out", place: "Location not recorded" });
  }
  for (const checkpoint of checkpoints) {
    const kind = CHECKPOINTS[checkpoint.confirmation_type];
    if (!kind) continue;
    const order = checkpoint.orders || {};
    const place = kind[1] === "pickup" ? order.dispatch_origin_address || "Base / pickup address not recorded"
      : kind[1] === "venue" ? order.venue_address || "Delivery address not recorded" : "Travelling to pickup point";
    add({ id: checkpoint.id, at: checkpoint.confirmed_at, label: kind[0], place, orderNumber: order.order_number });
  }
  for (const trip of trips) {
    if (["cancelled", "rejected"].includes(trip.status)) continue;
    const order = trip.orders || {};
    const collection = trip.assignment_type === "collection";
    if (trip.picked_up_at) add({ id: `${trip.id}:pickup`, at: trip.picked_up_at,
      label: collection ? "Collected equipment" : "Picked up delivery",
      place: collection ? order.venue_address || "Venue address not recorded" : order.dispatch_origin_address || "Pickup address not recorded", orderNumber: order.order_number });
    if (trip.delivered_at) add({ id: `${trip.id}:delivered`, at: trip.delivered_at, label: "Delivery confirmed",
      place: order.venue_address || "Delivery address not recorded", orderNumber: order.order_number });
    if (collection && trip.completed_at) add({ id: `${trip.id}:returned`, at: trip.completed_at, label: "Equipment return completed",
      place: order.dispatch_origin_address || "Base address not recorded", orderNumber: order.order_number });
  }
  return steps.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export async function loadDriverDayItinerary(driverId: string, companyId: string, date: string) {
  const client: any = supabase;
  const company = await client.from("companies").select("timezone").eq("id", companyId).maybeSingle();
  if (company.error) throw company.error;
  const timezone = company.data?.timezone || DEFAULT_TENANT_TIMEZONE;
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const from = tenantDateTime(date, "00:00", "00:00", timezone)?.toISOString();
  const to = tenantDateTime(next.toISOString().slice(0, 10), "00:00", "00:00", timezone)?.toISOString();
  if (!from || !to) throw new Error("Could not resolve the itinerary date.");
  const orderFields = "orders!inner(order_number,venue_address,dispatch_origin_address,company_id)";
  const results = await Promise.all([
    client.from("driver_shifts").select("id,actual_start,actual_end,source").eq("company_id", companyId)
      .eq("driver_id", driverId).eq("shift_date", date).is("deleted_at", null),
    client.from("driver_confirmations").select(`id,confirmation_type,confirmed_at,${orderFields}`)
      .eq("driver_id", driverId).eq("orders.company_id", companyId).gte("confirmed_at", from).lt("confirmed_at", to),
    client.from("driver_assignments").select(`id,status,assignment_type,picked_up_at,delivered_at,completed_at,${orderFields}`)
      .eq("company_id", companyId).eq("driver_id", driverId).eq("orders.company_id", companyId)
      .or(`picked_up_at.gte.${from},delivered_at.gte.${from},completed_at.gte.${from}`),
  ]);
  for (const result of results) if (result.error) throw result.error;
  return { timezone, steps: buildDriverDayItinerary(results[0].data || [], results[1].data || [], results[2].data || [], from, to) };
}
