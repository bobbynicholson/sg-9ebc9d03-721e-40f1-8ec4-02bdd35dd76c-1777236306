/** @jest-environment node */
import handler from "@/pages/api/staff/equipment-returns";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { notifyReturnCheckpoint } from "@/services/collectionNotifications";
jest.mock("@/services/collectionNotifications", () => ({ notifyReturnCheckpoint: jest.fn(async () => true) }));
jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));

beforeEach(() => jest.clearAllMocks());
const previewStaff = "00000000-0000-4000-8000-000000000042";
function fixture(role = "waiter", tenant = "spit-braai-delivery", signedIn = true, departments: string[] = []) {
  (createPagesServerClient as jest.Mock).mockReturnValue({ auth: { getUser: async () => ({ data: { user: signedIn ? { id: "staff" } : null } }) } });
  const done = { id: "done", order_number: "ORD-DONE" };
  const remaining = { id: "return", order_number: "ORD-918993", equipment_return_scheduled_for: "2026-12-07T19:09:00Z" };
  const chain: Record<string, any> = {
    profiles: { data: { company_id: "company", role, active_role: role, is_active: true } },
    user_departments: { data: departments.map(department => ({ department })) },
    companies: { data: { slug: "spit-braai-delivery", timezone: "Africa/Johannesburg" } },
    orders: { data: [done, remaining] },
    audit_logs: { error: null },
    equipment_bookings: { data: [
      { order_id: "done", status: "returned", quantity: 2, returned_quantity: 2 },
      { order_id: "return", status: "booked", quantity: 2, returned_quantity: 0 },
    ] },
  };
  const calls: Array<[string,string,unknown]> = [];
  const inserts: Array<[string, unknown]> = [];
  const from = jest.fn((table: string) => {
    let id: unknown;
    let writeBody: Record<string, string> | undefined;
    const q: any = {
      insert: (payload: unknown) => { inserts.push([table, payload]); return q; },
      select: () => q, update: (payload: Record<string, string>) => { writeBody = payload; return q; }, eq: (key: string, value: unknown) => { calls.push([table,key,value]); if (key === "id") id = value; return q; },
      is: () => q, not: () => q, in: () => q, order: () => q, limit: () => q, maybeSingle: () => q,
      then: (resolve: (x: unknown) => unknown) => Promise.resolve(writeBody ? { data: writeBody } : table === "profiles" && id !== "staff"
        ? { data: id === previewStaff ? { role: "driver", is_active: true } : null } : chain[table]).then(resolve),
    };
    return q;
  });
  const rpc = jest.fn(async () => ({ data: { startedAt: "2000-01-01T18:00:00Z", backAt: "2000-01-01T20:00:00Z", changed: true }, error: null }));
  (getServiceSupabase as jest.Mock).mockReturnValue({ from, rpc });
  const req: any = { method: "GET", query: { tenant, waiterId: "another-staff" } };
  const res: any = { setHeader: jest.fn(), status: jest.fn(function (this: any, value: number) { this.code = value; return this; }),
    json: jest.fn(function (this: any, body: unknown) { this.body = body; return this; }) };
  return { req, res, calls, from, remaining, inserts, rpc };
}
test.each(["waiter","driver"])("shows only the authenticated assignee's outstanding returns in the %s role", async role => {
  const { req, res, calls } = fixture(role);
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(res.body.returns).toEqual([expect.objectContaining({ id: "return", order_number: "ORD-918993" })]);
  expect(calls).toEqual(expect.arrayContaining([
    ["orders", "equipment_return_waiter_id", "staff"], ["orders", "company_id", "company"],
    ["orders", "equipment_return_method", "waiter"], ["equipment_bookings", "company_id", "company"],
  ]));
  expect(calls).not.toContainEqual(["orders", "equipment_return_waiter_id", "another-staff"]);
});

test("gives a dual-role worker one return queue in Driver even when their active role is Waiter", async () => {
  const { req, res, from } = fixture("waiter", "spit-braai-delivery", true, ["driver"]);
  req.query.portal = "waiter";
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(res.body).toMatchObject({ portal: "driver", returns: [], canStart: false });
  expect(from).not.toHaveBeenCalledWith("orders");
  req.query.portal = "driver";
  await handler(req, res);
  expect(res.body.returns).toEqual([expect.objectContaining({ id: "return" })]);
});

test("a waiter-only worker receives their own returns in Waiter, not Driver", async () => {
  const { req, res, from } = fixture("waiter");
  req.query.portal = "driver";
  await handler(req, res);
  expect(res.body).toMatchObject({ portal: "waiter", returns: [] });
  expect(from).not.toHaveBeenCalledWith("orders");
  req.query.portal = "waiter";
  await handler(req, res);
  expect(res.body.returns).toHaveLength(1);
});

test("a dual-role worker cannot start a return through the Waiter queue", async () => {
  const { req, res, from } = fixture("waiter", "spit-braai-delivery", true, ["driver"]);
  req.method = "POST";
  req.body = { orderId: previewStaff };
  req.query.portal = "waiter";
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(from).not.toHaveBeenCalledWith("orders");
});

test("cannot fetch another company's return queue", async () => {
  const { req, res, from } = fixture("driver","wrong-tenant");
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(from).not.toHaveBeenCalledWith("orders");
});
test("a same-company admin can preview the selected driver's return", async () => {
  const { req, res, calls } = fixture("company_admin");
  req.query.preview_staff_id = previewStaff;
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(calls).toContainEqual(["profiles", "company_id", "company"]);
  expect(calls).toContainEqual(["orders", "equipment_return_waiter_id", previewStaff]);
});
test("staff cannot preview another person by changing the request", async () => {
  const { req, res, from } = fixture("driver");
  req.query.preview_staff_id = previewStaff;
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(from).not.toHaveBeenCalledWith("orders");
});
test("an admin cannot preview a staff ID outside their company", async () => {
  const { req, res, from } = fixture("company_admin");
  req.query.preview_staff_id = "00000000-0000-4000-8000-000000000099";
  await handler(req, res);
  expect(res.code).toBe(404);
  expect(from).not.toHaveBeenCalledWith("orders");
});
test("a preview request cannot implicitly start a return", async () => {
  const { req, res, from } = fixture("company_admin");
  req.method = "POST";
  req.query.preview_staff_id = previewStaff;
  req.body = { orderId: previewStaff };
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(from).not.toHaveBeenCalled();
});
test("same-company admin starts an assigned return with their own audit identity", async () => {
  const { req, res, calls, remaining, inserts } = fixture("company_admin");
  req.method = "POST";
  req.query.preview_staff_id = previewStaff;
  req.query.portal = "driver";
  req.body = { action: "start_as_admin", orderId: previewStaff, actorId: previewStaff };
  remaining.equipment_return_scheduled_for = "2000-01-01T19:09:00Z";
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(calls).toContainEqual(["orders", "company_id", "company"]);
  expect(calls).toContainEqual(["orders", "equipment_return_waiter_id", previewStaff]);
  expect(inserts).toEqual([["audit_logs", {
    company_id: "company", user_id: "staff", action: "equipment_return_started", entity_type: "order",
    entity_id: "return", details: { started_at: res.body.startedAt, assignee_id: previewStaff, started_as: "admin" },
  }]]);
});
test.each([["driver", previewStaff, 403], ["company_admin", "00000000-0000-4000-8000-000000000099", 404]])(
  "rejects unauthorized admin start (%s)", async (role, target, code) => {
    const { req, res, from } = fixture(role);
    req.method = "POST";
    req.query.preview_staff_id = target;
    req.body = { action: "start_as_admin", orderId: previewStaff };
    await handler(req, res);
    expect(res.code).toBe(code);
    expect(from).not.toHaveBeenCalledWith("orders");
  },
);
test("the assigned staff member can start an outstanding return on or after its day", async () => {
  const { req, res, calls, remaining } = fixture("driver");
  req.method = "POST";
  req.body = { orderId: previewStaff };
  remaining.equipment_return_scheduled_for = "2000-01-01T19:09:00Z";
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(res.body.startedAt).toMatch(/T/);
  expect(calls).toContainEqual(["orders", "equipment_return_waiter_id", "staff"]);
  expect(calls).toContainEqual(["orders", "equipment_return_scheduled_for", remaining.equipment_return_scheduled_for]);
});
test("an upcoming return cannot be started early", async () => {
  const { req, res, remaining } = fixture("driver");
  req.method = "POST";
  req.body = { orderId: previewStaff };
  remaining.equipment_return_scheduled_for = "2099-01-01T19:09:00Z";
  await handler(req, res);
  expect(res.code).toBe(409);
  expect(res.body.error).toMatch(/scheduled day/);
});
test("confirmed back-at-base sends one notification event and a replay sends none", async () => {
  const { req, res, rpc } = fixture("driver");
  req.method = "POST";
  req.body = { orderId: previewStaff, step: "back_at_base", allAccountedFor: true };
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(notifyReturnCheckpoint).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ step: "back_at_base", assigneeId: "staff" }));
  rpc.mockResolvedValueOnce({ data: { startedAt: "2000-01-01T18:00:00Z", backAt: "2000-01-01T20:00:00Z", changed: false }, error: null });
  await handler(req, res);
  expect(notifyReturnCheckpoint).toHaveBeenCalledTimes(1);
});
test("anonymous requests cannot fetch any data", async () => {
  const { req, res, from } = fixture("waiter", "spit-braai-delivery", false);
  await handler(req, res);
  expect(res.code).toBe(401);
  expect(from).not.toHaveBeenCalled();
});
