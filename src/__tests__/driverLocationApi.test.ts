/** @jest-environment node */
import handler from "@/pages/api/driver/location";
import { readLocalTrackingRows, saveLocalTrackingRow } from "@/server/localTrackingStore";
let mockLocalMode = false;
jest.mock("@/lib/localTrackingMode", () => ({ isLocalTrackingMode: () => mockLocalMode }));
jest.mock("@/server/localTrackingStore", () => ({ saveLocalTrackingRow: jest.fn(), readLocalTrackingRows: jest.fn(async () => []) }));
let mockUser: any;
let mockProfile: any;
let mockDepartments: any[];
let mockShift: any;
let mockHistoryError: any;
let mockCurrentError: any;
let mockWrites: any[];
let mockFilters: any[];
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: () => ({
  auth: { getUser: async () => ({ data: { user: mockUser }, error: null }) },
  from: (table: string) => {
    const q: any = {
      select: () => q,
      not: (key: string, op: string, value: unknown) => { mockFilters.push([table, key, op, value]); return q; },
      eq: (key: string, value: unknown) => { mockFilters.push([table, key, value]); return q; },
      is: (key: string, value: unknown) => { mockFilters.push([table, key, value]); return q; },
      maybeSingle: async () => ({ data: table === "profiles" ? mockProfile : mockShift, error: null }),
      then: (resolve: any) => Promise.resolve({ data: mockDepartments, error: null }).then(resolve),
      upsert: async (row: any) => { mockWrites.push([table, row]); return { error: mockCurrentError }; },
      insert: async (row: any) => { mockWrites.push([table, row]); return { error: mockHistoryError }; },
    };
    return q;
  },
}) }));
beforeEach(() => {
  mockLocalMode = false;
  jest.mocked(saveLocalTrackingRow).mockReset();
  jest.mocked(readLocalTrackingRows).mockResolvedValue([]);
  mockUser = { id: "ronan" }; mockProfile = { company_id: "tenant", role: "driver", is_active: true };
  mockDepartments = []; mockShift = null; mockHistoryError = null; mockCurrentError = null; mockWrites = []; mockFilters = [];
});

test("development GPS and trip history never write to live tables", async () => {
  mockLocalMode = true;
  mockShift = { id: "shift", order_id: "order", driver_assignment_id: "assignment" };
  const res = await request({ record_history: true, trip_shift_id: "shift" });
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, source: "local-test", history_saved: true }));
  expect(mockWrites).toEqual([]);
  expect(saveLocalTrackingRow).toHaveBeenCalledWith("driver_locations", expect.objectContaining({ driver_id: "ronan", company_id: "tenant" }));
  expect(saveLocalTrackingRow).toHaveBeenCalledWith("gps_tracking", expect.objectContaining({ driver_shift_id: "shift", order_id: "order" }));
});

test("local storage failure never falls through to live GPS", async () => {
  mockLocalMode = true;
  jest.mocked(saveLocalTrackingRow).mockRejectedValueOnce(new Error("disk unavailable"));
  expect((await request()).status).toHaveBeenCalledWith(503);
  expect(mockWrites).toEqual([]);
});

test("device GPS cannot overwrite an active local simulation", async () => {
  mockLocalMode = true;
  jest.mocked(readLocalTrackingRows).mockResolvedValue([{ driver_id: "ronan", company_id: "tenant", simulation_until: new Date(Date.now() + 60000).toISOString() }]);
  expect((await request()).status).toHaveBeenCalledWith(409);
  expect(saveLocalTrackingRow).not.toHaveBeenCalled();
  expect(mockWrites).toEqual([]);
});
async function request(body: any = {}, authenticated = true) {
  const res: any = { setHeader: jest.fn(), status: jest.fn(() => res), json: jest.fn(() => res) };
  await handler({ method: "POST", headers: authenticated ? { authorization: "Bearer token" } : {}, body: { driver_id: "ronan", location: { latitude: -33.9, longitude: 18.4 }, ...body } } as any, res);
  return res;
}

test("requires a verified session", async () => {
  expect((await request({}, false)).status).toHaveBeenCalledWith(401);
  mockUser = null;
  expect((await request()).status).toHaveBeenCalledWith(401);
  expect(mockWrites).toEqual([]);
});
test("an admin cannot submit GPS for a previewed driver", async () => {
  mockUser = { id: "admin" };
  expect((await request()).status).toHaveBeenCalledWith(403);
  expect(mockWrites).toEqual([]);
});
test.each(["driver", "waiter"])("accepts own-account GPS for an active %s", async (role) => {
  mockProfile.role = role;
  expect((await request({ company_id: "attacker", order_id: "fake-order" })).status).toHaveBeenCalledWith(200);
  expect(mockWrites).toHaveLength(1);
  expect(mockWrites[0]).toEqual(["driver_locations", expect.objectContaining({ driver_id: "ronan", company_id: "tenant", latitude: -33.9, updated_at: expect.any(String) })]);
});
test("includes a manager with assigned field duties", async () => {
  mockProfile.role = "kitchen_manager"; mockDepartments = [{ department: "waiter" }];
  expect((await request()).status).toHaveBeenCalledWith(200);
});
test.each(["client", "company_admin"])("a %s without field duties cannot manufacture GPS records", async (role) => {
  mockProfile.role = role;
  expect((await request()).status).toHaveBeenCalledWith(403);
  expect(mockWrites).toEqual([]);
});
test("disabled staff accounts cannot send positions", async () => {
  mockProfile.is_active = false;
  expect((await request()).status).toHaveBeenCalledWith(403);
});
test("validates GPS coordinates", async () => {
  expect((await request({ location: { latitude: 1234, longitude: 0 } })).status).toHaveBeenCalledWith(400);
  expect(mockWrites).toEqual([]);
});
test("rejects history for an absent, ended, or foreign trip", async () => {
  expect((await request({ record_history: true, trip_shift_id: "foreign-shift" })).status).toHaveBeenCalledWith(409);
  expect(mockFilters).toContainEqual(["driver_shifts", "company_id", "tenant"]);
  expect(mockFilters).toContainEqual(["driver_shifts", "driver_id", "ronan"]);
  expect(mockFilters).toContainEqual(["driver_shifts", "status", "active"]);
  expect(mockWrites).toEqual([]);
});
test("trip history uses the server-verified assignment instead of client fields", async () => {
  mockShift = { id: "shift", order_id: "real-order", driver_assignment_id: "assignment", service_sitting_id: "sitting" };
  expect((await request({ record_history: true, trip_shift_id: "shift", order_id: "fake", company_id: "fake" })).status).toHaveBeenCalledWith(200);
  expect(mockWrites[1]).toEqual(["gps_tracking", expect.objectContaining({ driver_id: "ronan", company_id: "tenant", order_id: "real-order", driver_shift_id: "shift", driver_assignment_id: "assignment", service_sitting_id: "sitting" })]);
});
test("current GPS remains successful while a trip-history error is explicitly reported", async () => {
  mockShift = { id: "shift", order_id: "order" }; mockHistoryError = { message: "trigger rejected history" };
  const res = await request({ record_history: true, trip_shift_id: "shift" });
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, history_saved: false, warning: expect.stringMatching(/history could not be recorded/) }));
});
test("a rejected current-position save is not reported as successful", async () => {
  mockCurrentError = { message: "write failed" };
  expect((await request()).status).toHaveBeenCalledWith(503);
});


test("manual driving shifts save history without pretending it belongs to an order", async () => {
  mockShift = { id: "manual", order_id: null, driver_assignment_id: null };
  const res = await request({ record_history: true, trip_shift_id: "manual", order_id: "invented" });
  expect(res.status).toHaveBeenCalledWith(200);
  expect(mockWrites[1]).toEqual(["gps_tracking", expect.objectContaining({ driver_shift_id: "manual", order_id: null, driver_assignment_id: null })]);
  expect(mockFilters).toContainEqual(["driver_shifts", "actual_start", "is", null]);
  expect(mockFilters).toContainEqual(["driver_shifts", "actual_end", null]);
});
