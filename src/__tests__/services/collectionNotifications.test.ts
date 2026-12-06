/** @jest-environment node */
import { notifyCollectionScheduleClient, notifyReturnCheckpoint } from "@/services/collectionNotifications";
import { notificationService } from "@/services/notificationService";
import { deliverAutomatedEmail } from "@/lib/email/automatedDelivery";
jest.mock("@/services/notificationService", () => ({ notificationService: {
  createNotification: jest.fn(async () => ({ id: "notification" })),
  broadcastNotification: jest.fn(async () => 1),
} }));
jest.mock("@/lib/email/automatedDelivery", () => ({ deliverAutomatedEmail: jest.fn(async () => ({ success: true })) }));

function fixture(order = {}) {
  const eq = jest.fn();
  const db = { from: jest.fn((table: string) => {
    const q = {
      select: () => q, eq: (field: string, value: string) => { eq(table, field, value); return q; },
      maybeSingle: async () => ({ error: null, data: table === "orders"
        ? { order_number: "ORD-1", client_id: "client", client_email: "someone@example.test", region_id: "cape", venue_name: "City Hall", ...order }
        : table === "clients" ? { user_id: "customer" } : null }),
    };
    return q;
  }) };
  return { db, eq };
}

const companyId = "tenant";
const orderId = "order";
const args = { companyId, orderId, assigneeId: "assignee", actorId: "assignee", at: "2026-12-06T08:00:00Z", timezone: "Africa/Johannesburg", portal: "driver" as const };
beforeEach(() => jest.clearAllMocks());

test.each([["start","collection_en_route"],["arrive","collection_arrived"],["collect","collection_complete"]] as const)(
  "%s notifies the client and dispatch without telling cleaners to start", async (step, type) => {
    const { db, eq } = fixture();
    await expect(notifyReturnCheckpoint(db, { ...args, step })).resolves.toBe(true);
    expect(eq).toHaveBeenCalledWith("orders", "company_id", companyId);
    expect(eq).toHaveBeenCalledWith("clients", "company_id", companyId);
    expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({
      recipient_id: "customer", notification_type: type, related_entity_id: orderId,
    }), db);
    expect(deliverAutomatedEmail).toHaveBeenCalledWith(db, expect.objectContaining({ templateType: type, orderId }));
    expect(notificationService.broadcastNotification).toHaveBeenCalledTimes(1);
    expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ type: type + "_dispatch", regionId: "cape" }), db);
  },
);

test("after the confirmed handover, alert cleaning, kitchen and office, not the client again", async () => {
  const { db } = fixture();
  await expect(notifyReturnCheckpoint(db, { ...args, step: "back_at_base", actorId: "admin" })).resolves.toBe(true);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({
    type: "equipment_returned", companyId, regionId: "cape", managerDispatch: true,
    targetRoles: ["cleaning_manager", "cleaning_staff"], link: "/team-portal/cleaning/dashboard",
  }), db);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "equipment_returned_kitchen" }), db);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ type: "equipment_returned_admin" }), db);
  expect(notificationService.createNotification).toHaveBeenCalledTimes(1);
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({ recipient_id: "assignee", link: expect.stringContaining("section=collections&returnId=order") }), db);
  expect(deliverAutomatedEmail).not.toHaveBeenCalled();
});

test("a confirmed new day goes to the client through its own portal and email", async () => {
  const { db } = fixture();
  await notifyCollectionScheduleClient(db, { companyId, orderId, method: "client", when: "8 Dec 2026, 10:00 (Africa/Johannesburg)" });
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({
    recipient_id: "customer", message: expect.stringContaining("Please bring it back on 8 Dec 2026"),
  }), db);
  expect(deliverAutomatedEmail).toHaveBeenCalledWith(db, expect.objectContaining({ templateType: "collection_schedule_changed" }));
});

test("explicit test orders never email a customer contact", async () => {
  const { db } = fixture({ event_name: "TEST ONLY - Same-day equipment collection" });
  await notifyReturnCheckpoint(db, { ...args, step: "arrive" });
  expect(deliverAutomatedEmail).not.toHaveBeenCalled();
});

test("one failed staff alert is reported without blocking alerts to other roles", async () => {
  const { db } = fixture();
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  (notificationService.broadcastNotification as jest.Mock).mockRejectedValueOnce(new Error("insert failed"));
  try {
    await expect(notifyReturnCheckpoint(db, { ...args, step: "back_at_base" })).resolves.toBe(false);
    expect(notificationService.broadcastNotification).toHaveBeenCalledTimes(3);
  } finally { warn.mockRestore(); }
});
