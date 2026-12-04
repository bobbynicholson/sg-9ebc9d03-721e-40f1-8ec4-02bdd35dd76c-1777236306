import { render, screen } from "@testing-library/react";
import { DriverDeliveryProgress } from "@/components/tracking/DriverDeliveryProgress";
let mockAssignment: any;
let mockCheckpoints: any[];
let mockGps: any;
jest.mock("@/components/tracking/DriverNetworkLocation", () => ({
  useStaffGpsLocations: () => mockGps,
  useDriverNetworkLocations: () => ({ records: [], error: null }),
  NetworkLocationText: () => <p>IP fallback unavailable.</p>,
}));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const q: any = { select: () => q, eq: () => q, or: () => q, order: () => q, limit: () => q,
      maybeSingle: async () => ({ data: mockAssignment, error: null }),
      then: (resolve: any) => Promise.resolve({ data: table === "driver_confirmations" ? mockCheckpoints : [], error: null }).then(resolve) };
    return q;
  },
  channel: () => { const q: any = { on: () => q, subscribe: () => q }; return q; }, removeChannel: jest.fn(),
} }));
const order = { id: "order", driver_id: "ronan", driver_name: "Ronan", client_name: "Rethika", order_number: "ORD-918985", status: "delivered", venue_address: "Customer address", dispatch_origin_address: "Kitchen" };
beforeEach(() => {
  mockAssignment = { picked_up_at: "2026-12-03T09:35:00Z", delivered_at: "2026-12-03T10:38:00Z", status: "delivered" };
  mockCheckpoints = [{ confirmation_type: "at_venue", confirmed_at: "2026-12-03T10:37:00Z" }];
  mockGps = { points: {}, error: false, loading: false };
});
test("shows delivery evidence even when the driver's GPS is unavailable", async () => {
  render(<DriverDeliveryProgress order={order} companyId="company" />);
  expect(await screen.findByText("Delivery completed")).toBeVisible();
  expect(screen.getByText("Ronan")).toBeVisible();
  expect(screen.getByText(/Delivering to Rethika/)).toBeVisible();
  expect(screen.getByText("63 min")).toBeVisible();
  expect(screen.getByText("Arrived at customer")).toBeVisible();
  expect(screen.getByText("Current driver position unconfirmed")).toBeVisible();
});
test("does not show a drive estimate as travel remaining after delivery", async () => {
  mockGps.points.ronan = { latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() };
  render(<DriverDeliveryProgress order={{ ...order, eta_minutes: 20 }} companyId="company" />);
  expect(await screen.findByText("Delivery completed")).toBeVisible();
  expect(screen.queryByText(/Estimated drive to customer/)).toBeNull();
});
test("unassigned deliveries do not imply a driver is travelling", () => {
  render(<DriverDeliveryProgress order={{ id: "order", client_name: "Customer" }} companyId="company" />);
  expect(screen.getByText("Assign a driver to track this delivery.")).toBeVisible();
});
