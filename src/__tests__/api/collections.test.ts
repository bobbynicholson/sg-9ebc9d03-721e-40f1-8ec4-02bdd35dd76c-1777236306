/** @jest-environment node */
import handler from "@/pages/api/admin/collections";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { notificationService } from "@/services/notificationService";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/services/notificationService", () => ({ notificationService: { createNotification: jest.fn(), broadcastNotification: jest.fn() } }));
jest.mock("@/services/collectionNotifications", () => ({ notifyCollectionScheduleClient: jest.fn(async () => undefined) }));

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const company = id(1), admin = id(2), driver = id(3), pickup = id(4), order = id(5), replacement = id(6);
const scheduled = "2099-01-02T10:00:00.000Z";
function setup(role: "driver" | "admin", actor: string, body: object) {
  const eq: Array<[string,string,unknown]> = [];
  const insert = jest.fn(async () => ({ error: null }));
  const rows: Record<string, object> = {
    profiles: { company_id: company, role },
    companies: { timezone: "Africa/Johannesburg" },
    driver_assignments: { id: pickup, order_id: order, driver_id: driver, status: "assigned" },
    orders: { id: order, order_number: "ORD-5", event_date: "2099-01-01", event_time: "12:00", status: "completed" },
  };
  const db = {
    from: jest.fn((table: string) => {
      const q: any = { select: () => q, eq: (key: string, val: unknown) => { eq.push([table,key,val]); return q; },
        is: () => q, or: () => q, maybeSingle: async () => ({ data: rows[table], error: null }), insert };
      return q;
    }),
    rpc: jest.fn(async () => ({ data: { orderId: order, orderNumber: "ORD-5", previousDriverId: driver,
      driverId: replacement, scheduledFor: scheduled, timezone: "Africa/Johannesburg" }, error: null })),
  };
  (createPagesServerClient as jest.Mock).mockReturnValue({ auth: { getUser: async () => ({ data: { user: { id: actor } } }) } });
  (getServiceSupabase as jest.Mock).mockReturnValue(db);
  const req: any = { method: "POST", body: { assignmentId: pickup, ...body } };
  const res: any = { setHeader: jest.fn(), status: jest.fn(function (this: any, value: number) { this.code = value; return this; }),
    json: jest.fn(function (this: any, value: unknown) { this.body = value; return this; }) };
  return { req, res, db, insert, eq };
}
beforeEach(() => jest.clearAllMocks());

test("an admin can switch a waiter return to a driver through the order-level operation", async () => {
  const { req, res, db } = setup("admin", admin, { action: "changeOrder", orderId: order,
    returnMethod: "driver", driverId: replacement, scheduledFor: scheduled, reason: "Waiter unavailable" });
  db.rpc.mockResolvedValueOnce({ data: { orderId: order, orderNumber: "ORD-5", previousWaiterId: id(8),
    driverId: replacement, waiterId: null, scheduledFor: scheduled, timezone: "Africa/Johannesburg" }, error: null } as any);
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(db.rpc).toHaveBeenCalledWith("change_order_equipment_return", expect.objectContaining({
    p_order: order, p_method: "driver", p_assignee: replacement, p_reason: "Waiter unavailable",
  }));
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({
    recipient_id: id(8), link: "/team-portal/waiter/dashboard#assigned-equipment-returns",
  }), db);
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({
    recipient_id: replacement, link: expect.stringContaining("/driver/")
  }), db);
});

test("an admin can change an unassigned return to a client return", async () => {
  const { req, res, db } = setup("admin", admin, { action: "changeOrder", orderId: order,
    returnMethod: "client", scheduledFor: scheduled, reason: "Client agreed" });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(db.rpc).toHaveBeenCalledWith("change_order_equipment_return", expect.objectContaining({
    p_order: order, p_method: "client", p_assignee: null,
  }));
});

test("a missing order-level database operation is reported without claiming the change was saved", async () => {
  const { req, res, db } = setup("admin", admin, { action: "changeOrder", orderId: order,
    returnMethod: "client", scheduledFor: scheduled, reason: "Client agreed" });
  db.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  await handler(req, res);
  expect(res.code).toBe(409);
  expect(res.body.error).toMatch(/database update is required/i);
  expect(notificationService.createNotification).not.toHaveBeenCalled();
});

test("a proposed client return is saved as a request without moving the driver trip", async () => {
  const { req, res, db, insert } = setup("driver", driver, { action: "request", scheduledFor: scheduled, returnMethod: "client", reason: "Client offered" });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ suggested_return_method: "client", suggested_waiter_id: null }));
  expect(db.rpc).not.toHaveBeenCalled();
});

test("approval of a waiter request uses the saved proposal rather than a driver move", async () => {
  const requestId = id(9);
  const { req, res, db } = setup("admin", admin, { action: "move", requestId, reason: "Approved" });
  const getRegular = db.from.getMockImplementation()!;
  db.from.mockImplementation((table: string) => {
    const q = getRegular(table);
    if (table === "collection_schedule_requests") q.maybeSingle = async () => ({ data: { suggested_return_method: "waiter" }, error: null });
    return q;
  });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(db.rpc).toHaveBeenCalledWith("schedule_catering_equipment_return", expect.objectContaining({ p_request: requestId, p_when: null, p_method: null }));
});

test("the assigned driver can request a move but does not update the trip", async () => {
  const { req, res, db, insert, eq } = setup("driver", driver, { action: "request", scheduledFor: scheduled, reason: "  Combine stops  " });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(eq).toContainEqual(["driver_assignments", "company_id", company]);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ assignment_id: pickup, requested_by: driver, company_id: company, reason: "Combine stops" }));
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({
    type: "collection_schedule_requested", link: expect.stringContaining("tripId=" + pickup + "&collectionAction=review"),
  }), db);
  expect(db.rpc).not.toHaveBeenCalled();
});
test("a replacement suggestion is stored but does not apply before approval", async () => {
  const { req, res, db, insert, eq } = setup("driver", driver, { action: "request", scheduledFor: scheduled, reason: "Unavailable", driverId: replacement });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(eq).toContainEqual(["profiles", "company_id", company]);
  expect(eq).toContainEqual(["profiles", "id", replacement]);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ suggested_driver_id: replacement }));
  expect(db.rpc).not.toHaveBeenCalled();
});

test("a different driver cannot change the pickup", async () => {
  const { req, res, db, insert } = setup("driver", id(7), { action: "request", scheduledFor: scheduled });
  await handler(req, res);
  expect(res.code).toBe(404);
  expect(insert).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
});
test("reschedule calls the atomic operation and informs admins, cleaning and both drivers", async () => {
  const { req, res, db } = setup("admin", admin, { action: "move", driverId: replacement, scheduledFor: scheduled, reason: "Venue access changed" });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(db.rpc).toHaveBeenCalledWith("move_catering_collection", expect.objectContaining({ p_company: company, p_assignment: pickup, p_actor: admin, p_driver: replacement, p_reason: "Venue access changed" }));
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({ recipient_id: driver }), db);
  expect(notificationService.createNotification).toHaveBeenCalledWith(expect.objectContaining({ recipient_id: replacement }), db);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(expect.objectContaining({ targetRoles: expect.arrayContaining(["cleaning_staff"]), link: "/team-portal/cleaning/dashboard" }), db);
});

test("a request claiming another company cannot reach the reschedule operation", async () => {
  const { req, res, db } = setup("admin", admin, { action: "move", scheduledFor: scheduled, tenant: "another-company" });
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(db.rpc).not.toHaveBeenCalled();
});

test.each([
  ["driver", "request", undefined, "   "],
  ["admin", "move", undefined, ""],
  ["admin", "move", id(8), "   "],
  ["admin", "move", undefined, "z".repeat(501)],
] as const)("%s cannot save %s without a valid reason", async (role, action, requestId, reason) => {
  const { req, res, db, insert } = setup(role, role === "driver" ? driver : admin, { action, scheduledFor: scheduled, requestId, reason });
  await handler(req, res);
  expect(res.code).toBe(400);
  expect(res.body.error).toMatch(/reason/i);
  expect(insert).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
});

test("admin approval uses the saved request time and notifies the driver and cleaning", async () => {
  const requestId = id(8);
  const { req, res, db } = setup("admin", admin, { action: "move", requestId, reason: "Approved venue access" });
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(res.body.scheduledFor).toBe(scheduled);
  expect(db.rpc).toHaveBeenCalledWith("move_catering_collection", expect.objectContaining({
    p_assignment: pickup, p_actor: admin, p_request: requestId, p_when: null, p_reason: "Approved venue access",
  }));
  expect(notificationService.createNotification).toHaveBeenCalledWith(
    expect.objectContaining({ recipient_id: replacement, notification_type: "collection_schedule_changed" }), db);
  expect(notificationService.broadcastNotification).toHaveBeenCalledWith(
    expect.objectContaining({ type: "collection_schedule_changed_cleaning" }), db);
});
