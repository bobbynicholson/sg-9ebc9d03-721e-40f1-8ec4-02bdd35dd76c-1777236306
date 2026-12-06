import { orderCanReceiveReturnReminder, shouldRemindCollection } from "@/lib/collectionReminder";

const order = { status: "delivered", equipment_return_method: "driver_same_day" };
const trip = { status: "assigned", completed_at: null };
const out = [{ quantity: 10, returned_quantity: 0, status: "booked" }];

test("keeps reminders for genuinely outstanding equipment on an open order", () => {
  expect(shouldRemindCollection(order, trip, out)).toBe(true);
  expect(shouldRemindCollection(order, trip, [{ ...out[0], returned_quantity: 5 }])).toBe(true);
});

test("keeps legacy same-day driver collections without requiring a separate return-day choice", () => {
  expect(shouldRemindCollection({ status: "delivered", requires_waiter: true }, trip, out)).toBe(true);
  expect(shouldRemindCollection({ ...order, collection_next_day: false }, trip, out)).toBe(true);
});

test.each(["completed", "closed", "cancelled", "canceled", "archived", "rejected", "refunded"])("does not chase a stale trip after order %s", (status) => {
  expect(shouldRemindCollection({ ...order, status }, trip, out)).toBe(false);
});

test("stops when equipment is returned, including quantity-based returns", () => {
  expect(shouldRemindCollection(order, trip, [{ ...out[0], status: "returned" }])).toBe(false);
  expect(shouldRemindCollection(order, trip, [{ ...out[0], returned_quantity: 10 }])).toBe(false);
});

test("ignores completed trips and orders without equipment to collect", () => {
  expect(shouldRemindCollection(order, { ...trip, status: "completed" }, out)).toBe(false);
  expect(shouldRemindCollection(order, { ...trip, completed_at: "2026-10-31T16:00:00Z" }, out)).toBe(false);
  expect(shouldRemindCollection(order, trip, [])).toBe(false);
  expect(shouldRemindCollection(order, trip, [{ ...out[0], status: "cancelled" }])).toBe(false);
  expect(shouldRemindCollection({ ...order, deleted_at: "2026-12-01" }, trip, out)).toBe(false);
});

test.each(["waiter", "none"])("does not send driver reminders when return method is %s", (method) => {
  expect(shouldRemindCollection({ ...order, equipment_return_method: method }, trip, out)).toBe(false);
});

test("cleaning and driver reminders share closed and deleted order rules", () => {
  expect(orderCanReceiveReturnReminder({ status: " Completed " })).toBe(false);
  expect(orderCanReceiveReturnReminder({ status: "delivered", deleted_at: "2026-12-04T08:00:00Z" })).toBe(false);
  expect(orderCanReceiveReturnReminder({ status: "delivered" })).toBe(true);
});
