import { isDriverCollection, resolveEquipmentReturn, type EquipmentReturnSource } from "@/lib/equipmentReturn";

export function orderCanReceiveReturnReminder(order: { status?: string | null; deleted_at?: string | null }): boolean {
  return !order.deleted_at && !["completed", "closed", "cancelled", "canceled", "archived", "rejected", "refunded"].includes(String(order.status || "").trim().toLowerCase());
}

export function shouldRemindCollection(
  order: EquipmentReturnSource & { status?: string | null; deleted_at?: string | null },
  assignment: { status?: string | null; completed_at?: string | null; deleted_at?: string | null },
  bookings: Array<{ quantity: number | null; returned_quantity: number | null; status: string | null }>,
): boolean {
  if (!orderCanReceiveReturnReminder(order) || assignment.deleted_at || assignment.completed_at) return false;
  if (["completed", "picked_up", "cancelled", "canceled", "rejected"].includes(String(assignment.status || "").trim().toLowerCase())) return false;
  // An existing driver trip is authoritative for legacy orders with no
  // explicit return choice. Having a waiter does not cancel that trip.
  if (order.equipment_return_method && !isDriverCollection(resolveEquipmentReturn(order))) return false;
  const outstanding = bookings.filter((booking) => booking.status !== "cancelled" && Number(booking.quantity) > 0);
  return outstanding.some((booking) => booking.status !== "returned" &&
    Number(booking.returned_quantity || 0) < Number(booking.quantity));
}
