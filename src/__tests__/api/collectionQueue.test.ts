/** @jest-environment node */
import handler from "@/pages/api/admin/collections";
import { createPagesServerClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/service";

jest.mock("@/lib/withApiLogging", () => ({ withApiLogging: (fn: unknown) => fn }));
jest.mock("@/lib/supabase/server", () => ({ createPagesServerClient: jest.fn() }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: jest.fn() }));
jest.mock("@/services/notificationService", () => ({ notificationService: {} }));
const company = "company";
const order = (id: string, extra = {}) => ({ id, company_id: company, status: "completed", event_date: "2020-01-01", equipment_return_method: "driver_same_day", ...extra });
const trip = (order_id: string) => ({ id: `trip-${order_id}`, order_id, company_id: company, assignment_type: "collection", status: "assigned", scheduled_for: "2020-01-01T15:00:00Z" });
const booking = (order_id: string, returned_quantity: number) => ({ id: `equipment-${order_id}`, order_id, company_id: company, quantity: 10, returned_quantity, status: returned_quantity === 10 ? "returned" : "booked" });

function setup(orders: any[], trips: any[], bookings: any[], audits: any[] = []) {
  const rows: Record<string, any[]> = { orders, driver_assignments: trips, equipment_bookings: bookings,
    audit_logs: audits, profiles: [{ id: "admin", company_id: company, role: "admin", full_name: "Admin A" }], companies: [{ id: company, timezone: "Africa/Johannesburg" }], collection_schedule_requests: [] };
  const reads: Array<{ table: string; filters: any[]; start?: number }> = [];
  const db = { from: (table: string) => {
    const filters: any[] = []; let start = 0, end = Infinity;
    const q: any = {};
    const read = () => {
      reads.push({ table, filters: [...filters], start });
      const data = (rows[table] || []).filter(row => filters.every(([op, key, value, extra]) => {
        if (op === "eq") return row[key] === value;
        if (op === "in") return value.includes(row[key]);
        if (op === "is") return (row[key] ?? null) === value;
        if (op === "gte") return row[key] >= value;
        if (op === "lte") return row[key] <= value;
        if (op === "not") return value === "is" ? row[key] != null : !extra.slice(1, -1).split(",").includes(row[key]);
        return true;
      })).slice(start, end + 1);
      return { data, error: null };
    };
    for (const op of ["eq", "in", "is", "gte", "lte", "not"]) q[op] = (...args: any[]) => { filters.push([op, ...args]); return q; };
    q.select = q.or = q.order = () => q;
    q.limit = (count: number) => { end = count - 1; return q; };
    q.range = (from: number, through: number) => { start = from; end = through; return q; };
    q.maybeSingle = async () => ({ ...read(), data: read().data[0] });
    q.then = (resolve: any) => Promise.resolve(read()).then(resolve);
    return q;
  } };
  (createPagesServerClient as jest.Mock).mockReturnValue({ auth: { getUser: async () => ({ data: { user: { id: "admin" } } }) } });
  (getServiceSupabase as jest.Mock).mockReturnValue(db);
  const req: any = { method: "GET", query: { from: "2099-01-01", through: "2099-01-02", allDates: "1", includeReturns: "1" } };
  const res: any = { setHeader: jest.fn(), status: jest.fn(function(this: any, code: number) { this.code = code; return this; }), json: jest.fn(function(this: any, data: any) { this.body = data; return this; }) };
  return { req, res, reads };
}

test("all-dates queue includes old and future orders, including those not yet delivered", async () => {
  const s = setup([order("old"), order("future", { status: "confirmed", event_date: "2100-01-01" }), order("cancelled", { status: "cancelled" }), order("foreign", { company_id: "other" })], [], [booking("old", 0), booking("future", 0)]);
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.deliveries.map((o: any) => o.id)).toEqual(["old", "future"]);
  expect(s.res.body.trips.map((t: any) => t.order.id)).toEqual(["old", "future"]);
});

test("fully returned equipment completes stale pickup rows while outstanding returns remain active on closed orders", async () => {
  const s = setup([order("returned"), order("outstanding")], [trip("returned"), trip("outstanding")], [booking("returned", 10), booking("outstanding", 4)]);
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.trips.find((t: any) => t.order.id === "returned").status).toBe("completed");
  expect(s.res.body.trips.find((t: any) => t.order.id === "outstanding").status).toBe("assigned");
  expect(s.res.body.deliveries.find((o: any) => o.id === "returned").collectionCompleted).toBe(true);
  expect(s.res.body.deliveries.find((o: any) => o.id === "outstanding").collectionCompleted).toBe(false);
});

test("waiter and client returns also leave the active queue once equipment is returned", async () => {
  const s = setup([order("waiter", { equipment_return_method: "waiter", equipment_return_scheduled_for: "2020-01-01T15:00:00Z" })], [], [booking("waiter", 10)]);
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.trips[0]).toMatchObject({ returnMethod: "waiter", status: "completed" });
});

test("a completed client return appears in history even without an equipment booking row", async () => {
  const s = setup([order("client", { equipment_return_method: "none", equipment_return_scheduled_for: "2020-01-01T15:00:00Z",
    equipment_return_back_at: "2020-01-01T18:00:00Z" })], [], []);
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.deliveries[0].collectionCompleted).toBe(true);
  expect(s.res.body.trips[0]).toMatchObject({ returnMethod: "client", status: "completed" });
});

test("history resolves order and actor names for recorded assignment changes", async () => {
  const s = setup([order("o1", { order_number: "ORD-1" })], [], [], [{ id: "a1", company_id: company,
    user_id: "admin", entity_id: "o1", entity_type: "order", action: "collection_assignment_changed",
    details: { reason: "Driver unavailable" }, created_at: "2026-12-08T10:00:00Z" }]);
  s.req.query = { action: "history" };
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.entries[0]).toMatchObject({ orderNumber: "ORD-1", actorName: "Admin A",
    details: { reason: "Driver unavailable" } });
});

test("all orders are paged past the old 500-record cutoff", async () => {
  const s = setup(Array.from({ length: 501 }, (_, i) => order(`order-${i}`, { equipment_return_method: "none" })), [], []);
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.deliveries).toHaveLength(501);
  expect(s.res.body.truncated).toBe(false);
  expect(s.reads.some(read => read.table === "orders" && read.start === 500)).toBe(true);
});

test("an event-date view includes orders without equipment or trips and next-day pickups", async () => {
  const s = setup([order("unassigned", { event_date: "2099-01-01", status: "confirmed" }),
    order("next-day", { event_date: "2099-01-01" }), order("waiter", { event_date: "2099-01-01", equipment_return_method: "waiter" }),
    order("other-day", { event_date: "2099-01-03" })],
    [{ ...trip("next-day"), scheduled_for: "2099-01-02T15:00:00Z" }], []);
  s.req.query = { from: "2099-01-01", through: "2099-01-01", dateBasis: "event", includeReturns: "1" };
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.trips.map((t: any) => t.order.id).sort()).toEqual(["next-day", "unassigned", "waiter"]);
  expect(s.res.body.trips.find((t: any) => t.order.id === "next-day").scheduled_for).toBe("2099-01-02T15:00:00Z");
  expect(s.res.body.trips.find((t: any) => t.order.id === "unassigned").status).toBe("needs_booking");
});

test("pickup-date suggestions include rescheduled driver, waiter and client returns after the event date", async () => {
  const scheduled = "2099-01-02T10:00:00Z";
  const s = setup([
    order("driver", { event_date: "2099-01-01" }),
    order("waiter", { event_date: "2099-01-01", equipment_return_method: "waiter", equipment_return_scheduled_for: scheduled }),
    order("client", { event_date: "2099-01-01", equipment_return_method: "none", equipment_return_scheduled_for: scheduled }),
  ], [{ ...trip("driver"), scheduled_for: scheduled }], [booking("driver", 0), booking("waiter", 0), booking("client", 0)]);
  s.req.query = { from: "2099-01-02", through: "2099-01-02", dateBasis: "pickup", includeReturns: "1" };
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.trips.map((t: any) => [t.order.id, t.returnMethod || "driver", t.scheduled_for]).sort())
    .toEqual([["client", "client", scheduled], ["driver", "driver", scheduled], ["waiter", "waiter", scheduled]]);
});

test("pickup-date suggestions page through more than 500 scheduled client returns", async () => {
  const scheduled = "2099-01-02T10:00:00Z";
  const orders = Array.from({ length: 501 }, (_, i) => order(`client-${i}`, {
    event_date: "2099-01-01", equipment_return_method: "none", equipment_return_scheduled_for: scheduled,
  }));
  const s = setup(orders, [], orders.map(o => booking(o.id, 0)));
  s.req.query = { from: "2099-01-02", through: "2099-01-02", dateBasis: "pickup", includeReturns: "1" };
  await handler(s.req, s.res);
  expect(s.res.code).toBe(200);
  expect(s.res.body.trips).toHaveLength(501);
  expect(s.reads.some(read => read.table === "orders" && read.start === 500)).toBe(true);
});
