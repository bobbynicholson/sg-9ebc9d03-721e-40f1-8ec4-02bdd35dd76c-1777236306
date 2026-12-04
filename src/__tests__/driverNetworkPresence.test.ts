/** @jest-environment node */
import handler, { publicRequestIp } from "@/pages/api/driver/network-presence";
import { parseIpEstimate } from "@/lib/driverIpLocation";
import { saveLocalTrackingRow, readLocalTrackingRows } from "@/server/localTrackingStore";
let mockLocalMode = false;
jest.mock("@/lib/localTrackingMode", () => ({ isLocalTrackingMode: () => mockLocalMode }));
jest.mock("@/server/localTrackingStore", () => ({ saveLocalTrackingRow: jest.fn(), readLocalTrackingRows: jest.fn(async () => []) }));

let mockUser: any;
let mockProfile: any;
let mockRows: any[];
let mockFilters: any[];
let mockWrite: any;
let mockPrevious: any;
let mockDepartments: any[];
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: () => ({
  auth: { getUser: async () => ({ data: { user: mockUser } }) },
  from: (table: string) => {
    const q: any = {
      select: () => q, eq: (key: string, value: string) => { mockFilters.push([table, key, value]); return q; },
      maybeSingle: async () => ({ data: table === "profiles" ? mockProfile : mockPrevious, error: null }),
      upsert: async (row: any) => { mockWrite = row; return { error: null }; },
      then: (resolve: any) => Promise.resolve({ data: table === "user_departments" ? mockDepartments : mockRows, error: null }).then(resolve),
    }; return q;
  },
}) }));
beforeEach(() => {
  mockLocalMode = false;
  jest.clearAllMocks();
  mockUser = { id: "driver" }; mockProfile = { company_id: "tenant", role: "driver" }; mockRows = []; mockFilters = []; mockWrite = null; mockPrevious = null; mockDepartments = [];
});
const response = () => { const res: any = { setHeader: jest.fn(), status: jest.fn(() => res), json: jest.fn(() => res), end: jest.fn() }; return res; };

test("local presence never overwrites live network estimates", async () => {
  mockLocalMode = true;
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body: { gps_available: true } } as any, res);
  expect(mockWrite).toBeNull();
  expect(saveLocalTrackingRow).toHaveBeenCalledWith("driver_network_presence", expect.objectContaining({ driver_id: "driver", company_id: "tenant", gps_status: "available", area: null }));
  mockProfile.role = "company_admin";
  await handler({ method: "GET", headers: { authorization: "Bearer token" }, query: {} } as any, response());
  expect(readLocalTrackingRows).toHaveBeenCalledWith("tenant", "driver_network_presence");
});
test("requires authentication before reading network location", async () => {
  const res = response(); await handler({ method: "GET", headers: {}, query: {} } as any, res);
  expect(res.status).toHaveBeenCalledWith(401);
});
test("drivers cannot inspect another driver's network area", async () => {
  const res = response(); await handler({ method: "GET", headers: { authorization: "Bearer token" }, query: { driver_id: "someone-else" } } as any, res);
  expect(res.status).toHaveBeenCalledWith(403);
});
test("admin reads are always restricted to their company", async () => {
  mockProfile.role = "company_admin";
  const res = response(); await handler({ method: "GET", headers: { authorization: "Bearer token" }, query: { company_id: "other-tenant" } } as any, res);
  expect(mockFilters).toContainEqual(["driver_network_presence", "company_id", "tenant"]);
  expect(res.status).toHaveBeenCalledWith(200);
});
test("private connections never become an IP area estimate", () => {
  expect(publicRequestIp({ headers: {}, socket: { remoteAddress: "::ffff:192.168.1.8" } } as any)).toBeNull();
  expect(publicRequestIp({ headers: {}, socket: { remoteAddress: "::1" } } as any)).toBeNull();
});
test("rejects failed and invalid provider data", () => {
  expect(parseIpEstimate({ success: false, latitude: 0, longitude: 0, city: "test" })).toBeNull();
  expect(parseIpEstimate({ success: true, latitude: 999, longitude: 0, city: "test" })).toBeNull();
  expect(parseIpEstimate({ success: true, latitude: -33.9, longitude: 18.4, city: "Cape Town", region: "Western Cape", country: "South Africa" })).toMatchObject({ area: "Cape Town, Western Cape, South Africa" });
});

test("check-ins cannot write another driver or company or client-supplied coordinates", async () => {
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, socket: { remoteAddress: "127.0.0.1" }, body: { driver_id: "victim", company_id: "other", latitude: 23, longitude: 45, gps_available: false } } as any, res);
  expect(mockWrite).toMatchObject({ driver_id: "driver", company_id: "tenant", gps_status: "unavailable" });
  expect(mockWrite.latitude).toBeUndefined();
  expect(res.status).toHaveBeenCalledWith(200);
});

test("throttles repeated check-ins without changing the saved estimate", async () => {
  mockPrevious = { last_seen_at: new Date().toISOString() };
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, body: {} } as any, res);
  expect(mockWrite).toBeNull();
  expect(res.status).toHaveBeenCalledWith(200);
});

test.each(["waiter", "driver"])("allows network check-ins from the %s portal", async (role) => {
  mockProfile.role = role;
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, socket: { remoteAddress: "127.0.0.1" }, body: {} } as any, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(mockWrite.driver_id).toBe("driver");
});

test("accepts a manager with an assigned waiter role", async () => {
  mockProfile.role = "kitchen_manager";
  mockDepartments = [{ department: "waiter" }];
  const res = response();
  await handler({ method: "POST", headers: { authorization: "Bearer token" }, socket: { remoteAddress: "127.0.0.1" }, body: {} } as any, res);
  expect(res.status).toHaveBeenCalledWith(200);
});
