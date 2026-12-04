/** @jest-environment node */
import handler from "@/pages/api/driver/local-tracking";
import { readLocalTrackingRows } from "@/server/localTrackingStore";
let mockEnabled = true;
let mockUser: any = { id: "driver" };
let mockProfile: any;
let mockOrders: any[];
let mockOrdersError: any;
const mockRows = [
  { driver_id: "driver", company_id: "tenant", order_id: "own-order" },
  { driver_id: "other", company_id: "tenant", order_id: "someone-elses-order" },
];
jest.mock("@/lib/localTrackingMode", () => ({
  isLocalTrackingMode: () => mockEnabled,
  isLocalTrackingTable: (table: string) => ["driver_locations", "gps_tracking", "driver_network_presence"].includes(table),
}));
jest.mock("@/server/localTrackingStore", () => ({ readLocalTrackingRows: jest.fn(async () => mockRows) }));
jest.mock("@/lib/supabase/service", () => ({ getServiceSupabase: () => ({
  auth: { getUser: async () => ({ data: { user: mockUser } }) },
  from: (table: string) => { const q: any = { select: () => q, eq: () => q,
    maybeSingle: async () => ({ data: mockProfile }), then: (resolve: any) => Promise.resolve({ data: [] }).then(resolve) }; return q; },
}) }));
jest.mock("@supabase/supabase-js", () => ({ createClient: () => ({
  from: () => { const q: any = { select: () => q, eq: () => q, is: () => q,
    then: (resolve: any) => Promise.resolve({ data: mockOrders, error: mockOrdersError }).then(resolve) }; return q; },
}) }));
beforeEach(() => {
  mockEnabled = true; mockUser = { id: "driver" };
  mockProfile = { role: "driver", company_id: "tenant", is_active: true };
  mockOrders = [{ id: "own-order", assigned_driver_id: "driver" }]; mockOrdersError = null;
  jest.clearAllMocks();
});
async function request(table = "driver_locations", auth = true) {
  const res: any = { setHeader: jest.fn(), status: jest.fn(() => res), json: jest.fn(() => res) };
  await handler({ method: "POST", headers: auth ? { authorization: "Bearer token" } : {}, body: { table, company_id: "attacker" } } as any, res);
  return res;
}
test("production has no local GPS read endpoint", async () => {
  mockEnabled = false;
  expect((await request()).status).toHaveBeenCalledWith(404);
  expect(readLocalTrackingRows).not.toHaveBeenCalled();
});
test("requires authentication and active company membership", async () => {
  expect((await request("driver_locations", false)).status).toHaveBeenCalledWith(401);
  mockProfile.is_active = false;
  expect((await request()).status).toHaveBeenCalledWith(403);
  expect(readLocalTrackingRows).not.toHaveBeenCalled();
});
test("admin reads only their own company, ignoring client-selected tenant", async () => {
  mockProfile.role = "company_admin";
  expect((await request()).json).toHaveBeenCalledWith({ data: mockRows, source: "local-test" });
  expect(readLocalTrackingRows).toHaveBeenCalledWith("tenant", "driver_locations");
});
test("staff can read only their own test GPS", async () => {
  expect((await request()).json).toHaveBeenCalledWith({ data: [mockRows[0]], source: "local-test" });
});
test("client sees only drivers and GPS history linked to their RLS-authorized active orders", async () => {
  mockProfile.role = "client";
  expect((await request("gps_tracking")).json).toHaveBeenCalledWith({ data: [mockRows[0]], source: "local-test" });
  mockOrders = [];
  expect((await request()).json).toHaveBeenCalledWith({ data: [], source: "local-test" });
  expect((await request("driver_network_presence")).status).toHaveBeenCalledWith(403);
});
test("an order authorization failure never returns unfiltered GPS", async () => {
  mockProfile.role = "client"; mockOrdersError = new Error("RLS unavailable");
  expect((await request()).status).toHaveBeenCalledWith(503);
});
