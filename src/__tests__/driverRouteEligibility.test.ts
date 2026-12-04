const mockTables: Record<string, any[]> = {};
jest.mock("@/services/googleMapsService", () => ({ googleMapsService: {} }));
jest.mock("@/services/notificationService", () => ({ notificationService: {} }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    let rows = [...(mockTables[table] || [])];
    const query: any = {
      select: () => query,
      eq: (key: string, value: any) => { rows = rows.filter((row) => row[key] === value); return query; },
      is: (key: string, value: any) => { rows = rows.filter((row) => (row[key] ?? null) === value); return query; },
      in: (key: string, values: any[]) => { rows = rows.filter((row) => values.includes(row[key])); return query; },
      gte: (key: string, value: string) => { rows = rows.filter((row) => row[key] >= value); return query; },
      lt: (key: string, value: string) => { rows = rows.filter((row) => row[key] < value); return query; },
      lte: (key: string, value: string) => { rows = rows.filter((row) => row[key] <= value); return query; },
      not: (key: string) => { rows = rows.filter((row) => row[key] != null); return query; },
      or: () => query,
      order: (key: string) => { rows.sort((a, b) => String(b[key] || "").localeCompare(String(a[key] || ""))); return query; },
      maybeSingle: () => Promise.resolve({ data: rows[0], error: null }),
      then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
    };
    return query;
  },
} }));

import { routeOptimizationService } from "@/services/routeOptimizationService";

const order = { id: "o", company_id: "company", driver_id: "ronan", event_date: "2026-12-03", event_time: "13:00", client_name: "Evelyn Henney", status: "confirmed", venue_lat: -33.9, venue_lng: 18.4 };
beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date("2026-12-03T08:00:00Z"));
  mockTables.companies = [{ id: "company", timezone: "Africa/Johannesburg" }];
  mockTables.orders = [order];
  mockTables.driver_assignments = [];
  mockTables.driver_locations = [];
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test("does not bring November deliveries into December's route", async () => {
  mockTables.orders = [{ ...order, event_date: "2026-11-28" }];
  expect(await routeOptimizationService.getDriverPendingOrders("ronan", "company")).toEqual([]);
});

test.each(["rejected", "cancelled", "delivered", "completed"])("does not resurrect a %s assignment through orders.driver_id", async (status) => {
  mockTables.driver_assignments = [{ company_id: "company", driver_id: "ronan", order_id: "o", status, assigned_at: "2026-12-01" }];
  expect(await routeOptimizationService.getDriverPendingOrders("ronan", "company")).toEqual([]);
});

test("retains today's active work and legacy assignments", async () => {
  expect(await routeOptimizationService.getDriverPendingOrders("ronan", "company")).toHaveLength(1);
  mockTables.driver_assignments = [{ company_id: "company", driver_id: "ronan", order_id: "o", status: "accepted" }];
  expect(await routeOptimizationService.getDriverPendingOrders("ronan", "company")).toHaveLength(1);
});

test("allows a new assignment after an earlier rejection", async () => {
  mockTables.driver_assignments = [
    { company_id: "company", driver_id: "ronan", order_id: "o", status: "rejected", assigned_at: "2026-12-01" },
    { company_id: "company", driver_id: "ronan", order_id: "o", status: "accepted", assigned_at: "2026-12-02" },
  ];
  expect(await routeOptimizationService.getDriverPendingOrders("ronan", "company")).toHaveLength(1);
});

test("Today does not silently substitute next week's route", async () => {
  jest.spyOn(routeOptimizationService, "getDriverPendingOrders").mockResolvedValue([{ ...order, order_id: "o", event_date: "2026-12-08" }] as any);
  const optimize = jest.spyOn(routeOptimizationService, "optimizeRoute");
  expect(await routeOptimizationService.getDriverOptimizedRoute("ronan", "company")).toBeNull();
  expect(optimize).not.toHaveBeenCalled();
});

test("an explicitly selected upcoming day is isolated and dated correctly", async () => {
  const future = { ...order, order_id: "future", event_date: "2026-12-08" };
  jest.spyOn(routeOptimizationService, "getDriverPendingOrders").mockResolvedValue([{ ...order, order_id: "today" }, future] as any);
  const optimize = jest.spyOn(routeOptimizationService, "optimizeRoute").mockResolvedValue({ driver_id: "ronan", stops: [future], total_distance: 1, total_duration: 5, estimated_completion: "2026-12-08T12:00:00Z" } as any);
  const result = await routeOptimizationService.getDriverOptimizedRoute("ronan", "company", "2026-12-08");
  expect(optimize.mock.calls[0][1]).toEqual([future]);
  expect(result?.route_date).toBe("2026-12-08");
});

test("Today retains a delivered stop after the pending route becomes empty", async () => {
  jest.spyOn(routeOptimizationService, "getDriverPendingOrders").mockResolvedValue([]);
  mockTables.orders = [{ ...order, status: "delivered" }, { ...order, id: "future", status: "delivered", event_date: "2026-12-08" }];
  const optimize = jest.spyOn(routeOptimizationService, "optimizeRoute").mockImplementation(async (driver, stops) => ({ driver_id: driver, stops, total_distance: 0, total_duration: 0, estimated_completion: "2026-12-03T13:00:00Z" }));
  const result = await routeOptimizationService.getDriverOptimizedRoute("ronan", "company");
  expect(result?.route_date).toBe("2026-12-03");
  expect(optimize.mock.calls[0][1]).toHaveLength(1);
  expect(result?.stops[0].status).toBe("delivered");
});


test("admin saved routes show recorded delivery progress instead of stale planned status", async () => {
  mockTables.companies = [{ id: "company", timezone: "Africa/Johannesburg" }];
  mockTables.orders = [{ ...order, status: "delivered" }];
  mockTables.delivery_routes = [{ id: "route", company_id: "company", driver_id: "ronan", route_date: "2026-12-03", stops: [{ id: "stop", order_id: "o", status: "pending", sequence_number: 1 }] }];
  mockTables.driver_assignments = [{ company_id: "company", driver_id: "ronan", order_id: "o", assignment_type: "delivery", status: "delivered", scheduled_for: "2026-12-03T11:00:00.000Z", picked_up_at: "2026-12-03T09:35:00Z", delivered_at: "2026-12-03T10:38:00Z" }];
  const routes = await routeOptimizationService.getRoutesForDate("company", "2026-12-03");
  expect(routes[0].stops[0]).toMatchObject({ status: "delivered", picked_up_at: "2026-12-03T09:35:00Z", delivered_at: "2026-12-03T10:38:00Z" });
});

test.each([
  ["stale November GPS", "2026-11-14T10:00:00Z", -33.9, 18.4, false],
  ["fresh GPS near today's route", "2026-12-03T08:00:00Z", -33.9, 18.4, true],
  ["fresh GPS outside the route area", "2026-12-03T08:00:00Z", 28.6, 77.2, false],
])("route origin handles %s correctly", async (_name, updated_at, latitude, longitude, accepted) => {
  jest.spyOn(routeOptimizationService, "getDriverPendingOrders").mockResolvedValue([{ ...order, order_id: "o" }] as any);
  mockTables.driver_locations = [{ company_id: "company", driver_id: "ronan", latitude, longitude, updated_at }];
  const optimize = jest.spyOn(routeOptimizationService, "optimizeRoute").mockResolvedValue({ driver_id: "ronan", stops: [], total_distance: 0, total_duration: 0, estimated_completion: "" });
  await routeOptimizationService.getDriverOptimizedRoute("ronan", "company", "2026-12-03");
  expect(optimize.mock.calls[0].slice(2)).toEqual(accepted ? [latitude, longitude] : [undefined, undefined]);
});
