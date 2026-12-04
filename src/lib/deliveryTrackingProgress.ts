export interface DeliveryProgressStep { label: string; at: string }

export function deliveryTrackingProgress(order: any, assignment: any, confirmations: any[]) {
  const checkpoint = (kind: string) => confirmations.filter((row) => row.confirmation_type === kind && Number.isFinite(Date.parse(row.confirmed_at)))
    .sort((a, b) => Date.parse(a.confirmed_at) - Date.parse(b.confirmed_at))[0]?.confirmed_at;
  const steps: DeliveryProgressStep[] = [];
  const add = (label: string, at: string | null | undefined) => { if (at && Number.isFinite(Date.parse(at))) steps.push({ label, at }); };
  add("Driver assigned", assignment?.assigned_at);
  add("Driver accepted", assignment?.accepted_at);
  add("Trip started", assignment?.en_route_at);
  add("On the way to pickup", checkpoint("en_route_to_kitchen"));
  add("Arrived at pickup", checkpoint("at_kitchen"));
  add("Picked up", assignment?.picked_up_at);
  add("Departed pickup", checkpoint("departed_kitchen"));
  add("Arrived at customer", assignment?.arrived_at_venue_at || checkpoint("at_venue"));
  add("Delivered", assignment?.delivered_at || order.delivered_at);
  add("Left customer", checkpoint("departed_venue"));
  add("Returned to base", checkpoint("returned_to_base"));
  steps.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const done = ["delivered", "completed"].includes(order.status) || ["delivered", "completed"].includes(assignment?.status) || !!assignment?.delivered_at;
  const review = ["rejected", "cancelled"].includes(assignment?.status);
  const label = review ? "Assignment requires review" : done ? "Delivery completed"
    : assignment?.arrived_at_venue_at || checkpoint("at_venue") || assignment?.status === "at_venue" ? "At customer"
    : checkpoint("departed_kitchen") ? "Delivering to customer"
    : assignment?.picked_up_at || assignment?.status === "picked_up" ? "Picked up"
    : checkpoint("at_kitchen") ? "At pickup point"
    : assignment?.en_route_at || checkpoint("en_route_to_kitchen") || assignment?.status === "en_route" ? "Travelling to pickup"
    : assignment?.accepted_at || assignment?.status === "accepted" ? "Driver accepted" : "Driver assigned";
  const pickup = Date.parse(assignment?.picked_up_at || "");
  const delivered = Date.parse(assignment?.delivered_at || order.delivered_at || "");
  return { label, done, steps, pickupToDeliveryMinutes: Number.isFinite(pickup) && Number.isFinite(delivered) && delivered >= pickup ? Math.floor((delivered - pickup) / 60000) : null };
}
