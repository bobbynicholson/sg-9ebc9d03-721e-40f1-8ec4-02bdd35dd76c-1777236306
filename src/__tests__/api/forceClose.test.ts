/** @jest-environment node */
import handler from "@/pages/api/orders/[id]/force-close";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";
import { updateOrderStatus } from "@/services/order/orderWorkflow";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/services/order/orderWorkflow", () => ({ updateOrderStatus: jest.fn() }));

const orderId = "00000000-0000-0000-0000-000000000001";
const companyId = "00000000-0000-0000-0000-000000000002";
const userId = "00000000-0000-0000-0000-000000000003";

function setup() {
  const order = {
    id: orderId,
    order_number: "ORD-918945",
    company_id: companyId,
    status: "delivered",
    event_date: "2026-10-30",
    event_time: "17:30:00",
    prep_started_at: "2026-10-30T16:00:00.000Z",
    ready_at: "2026-10-30T17:00:00.000Z",
    picked_up_at: "2026-10-30T17:15:00.000Z",
    delivered_at: "2026-10-30T17:30:00.000Z",
  };
  const profile = { role: "company_admin", active_role: null, company_id: companyId };
  const sessionClient = {
    auth: { getUser: jest.fn(async () => ({ data: { user: { id: userId } } })) },
    from: jest.fn((table: string) => {
      const query: any = {
        select: jest.fn(() => query),
        eq: jest.fn(() => query),
        is: jest.fn(() => query),
        maybeSingle: jest.fn(async () => ({ data: table === "profiles" ? profile : order, error: null })),
      };
      return query;
    }),
  };
  const adminClient = {
    from: jest.fn((table: string) => {
      if (table === "kitchen_prep_tasks") {
        return {
          update: jest.fn(() => ({
            eq: jest.fn(() => ({ in: jest.fn(async () => ({ count: 0, error: null })) })),
          })),
        };
      }
      if (table === "audit_logs") return { insert: jest.fn(async () => ({ error: null })) };
      throw new Error(`Unexpected service-client table: ${table}`);
    }),
  };

  (createPagesServerClient as jest.Mock).mockReturnValue(sessionClient);
  (getServiceSupabase as jest.Mock).mockReturnValue(adminClient);
  (updateOrderStatus as jest.Mock).mockResolvedValue({ success: true, data: order });

  const req: any = { method: "POST", query: { id: orderId }, body: {} };
  const res: any = {
    status: jest.fn(function (this: any, code: number) { this.code = code; return this; }),
    json: jest.fn(function (this: any, body: unknown) { this.body = body; return this; }),
  };
  return { req, res, adminClient };
}

beforeEach(() => jest.clearAllMocks());

test("force-close passes its authorized service client into every order status transition", async () => {
  const { req, res, adminClient } = setup();

  await handler(req, res);

  expect(updateOrderStatus).toHaveBeenCalledWith(orderId, "completed", userId, adminClient);
  expect(res.code).toBe(200);
  expect(res.body.ok).toBe(true);
});

function setupReport({ status = "completed", snapshot = null as any, role = "company_admin", otherCompany = false } = {}) {
  const { req, res, adminClient } = setup();
  req.method = "GET";
  res.setHeader = jest.fn();
  const sessionClient = (createPagesServerClient as jest.Mock)();
  const order = {
    id: orderId, company_id: companyId, status, completed_at: "2026-10-31T10:00:00Z",
    delivered_at: "2026-10-30T17:30:00Z", equipment_return_method: "driver_same_day",
  };
  sessionClient.from.mockImplementation((table: string) => {
    const query: any = {
      select: jest.fn(() => query), eq: jest.fn(() => query), is: jest.fn(() => query),
      maybeSingle: jest.fn(async () => ({ data: table === "profiles"
        ? { role, company_id: otherCompany ? "another-company" : companyId } : order, error: null })),
    };
    return query;
  });
  const records: Record<string, { data?: unknown[]; error?: Error }> = {
    driver_assignments: { data: [{ assignment_type: "collection", status: "assigned" }] },
    equipment_bookings: { data: [{ quantity: 5, returned_quantity: 2, status: "booked" }] },
    kitchen_prep_tasks: { data: [{ status: "pending" }] },
    cleaning_event_handovers: { error: new Error("records unavailable") },
  };
  const where = jest.fn();
  adminClient.from.mockImplementation((table: string) => {
    let fields = "";
    const query: any = {
      select: (value: string) => { fields = value; return query; },
      order: jest.fn(() => query), limit: jest.fn(() => query), is: jest.fn(() => query),
      in: (column: string, value: string[]) => { where(table, column, value); return query; },
      eq: (column: string, value: string) => { where(table, column, value); return query; },
      maybeSingle: jest.fn(async () => ({ data: snapshot ? { details: { closeout_report: snapshot } } : null, error: null })),
      then: (resolve: (value: unknown) => void) => Promise.resolve(fields === "id" ? {
        data: table === "driver_assignments" ? [{ id: "pickup-1" }] : [{ id: "handover-1" }, { id: "handover-2" }],
      } : records[table]).then(resolve),
    };
    return query;
  });
  return { req, res, adminClient, where };
}

test("reconstructs a previously closed order from company-scoped records without replaying closeout", async () => {
  const { req, res, where } = setupReport();
  await handler(req, res);
  expect(res.code).toBe(200);
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  expect(res.body.report).toMatchObject({ source: "reconstructed", closedAt: "2026-10-31T10:00:00Z" });
  const checks = Object.fromEntries(res.body.report.checks.map((check: any) => [check.label, check]));
  expect(checks.Delivery.state).toBe("complete");
  expect(checks["Driver collection"].state).toBe("open");
  expect(checks["Equipment return"].detail).toContain("3 units");
  expect(checks["Kitchen prep"].detail).toContain("available records");
  expect(checks["Cleaning handover"].state).toBe("unverified");
  expect(res.body.report.followUp).toEqual({ collectionTripId: "pickup-1" });
  expect(where).toHaveBeenCalledWith("driver_assignments", "status", ["assigned", "accepted"]);
  expect(where).toHaveBeenCalledWith("audit_logs", "entity_id", orderId);
  for (const table of ["driver_assignments", "equipment_bookings", "kitchen_prep_tasks", "cleaning_event_handovers"]) {
    expect(where).toHaveBeenCalledWith(table, "order_id", orderId);
    expect(where).toHaveBeenCalledWith(table, "company_id", companyId);
  }
  expect(updateOrderStatus).not.toHaveBeenCalled();
});

test("keeps the saved snapshot instead of reading today's evidence", async () => {
  const snapshot = { recordedAt: "2026-10-31T10:00:00Z", checks: [] };
  const { req, res, adminClient } = setupReport({ snapshot });
  await handler(req, res);
  expect(res.body).toEqual({ report: snapshot });
  expect(adminClient.from.mock.calls).toEqual([["audit_logs"]]);
});

test("does not reconstruct a report for an order that is still open", async () => {
  const { req, res, adminClient } = setupReport({ status: "delivered" });
  await handler(req, res);
  expect(res.body).toEqual({ report: null });
  expect(adminClient.from).not.toHaveBeenCalled();
});

test.each([{ role: "driver" }, { otherCompany: true }])("keeps historical reports restricted to authorized admins (%j)", async (options) => {
  const { req, res, adminClient } = setupReport(options);
  await handler(req, res);
  expect(res.code).toBe(403);
  expect(adminClient.from).not.toHaveBeenCalled();
});
