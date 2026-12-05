import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminTrackingMap } from "@/components/tracking/AdminTrackingMap";

let mockFix: any;
let mockRows: any[];
let mockReadError: any;
const mockMap = { setView: jest.fn(), fitBounds: jest.fn(), invalidateSize: jest.fn() };
jest.mock("react-leaflet", () => ({
  MapContainer: ({ children }: any) => <div>{children}</div>,
  TileLayer: () => null, Polyline: () => null,
  Marker: ({ children, position, opacity }: any) => <div data-testid="pin" data-position={JSON.stringify(position)} data-opacity={opacity}>{children}</div>,
  Popup: ({ children }: any) => <div>{children}</div>,
  Tooltip: () => null, useMap: () => mockMap,
}));
jest.mock("@/hooks/useOrderGpsTrail", () => ({ useOrderGpsTrail: () => ({ points: [], error: null }) }));
jest.mock("@/services/trackingFieldStaff", () => ({ getTrackingFieldStaff: jest.fn(async () => [
  { id: "fresh", full_name: "Fresh driver", is_active: true },
  { id: "old", full_name: "Last known driver", is_active: true },
  { id: "inactive", full_name: "Inactive driver", is_active: false },
]) }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: jest.fn(() => { const q: any = { select: () => q, eq: async () => ({ data: mockRows, error: mockReadError }) }; return q; }),
  channel: () => { const c: any = { on: (_: any, _filter: any, callback: any) => { mockFix = callback; return c; }, subscribe: () => c }; return c; },
  removeChannel: jest.fn(),
} }));

beforeEach(() => {
  mockReadError = null;
  mockRows = [
    { driver_id: "fresh", latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() },
    { driver_id: "old", latitude: -33.8, longitude: 18.5, updated_at: new Date(Date.now() - 2 * 86400_000).toISOString() },
    { driver_id: "inactive", latitude: -33.7, longitude: 18.6, updated_at: new Date().toISOString() },
  ];
});

test("all active staff with saved GPS appear, with old fixes explicitly marked", async () => {
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" />);
  await screen.findByText("Fresh driver");
  expect(screen.getByText("Last known driver")).toBeInTheDocument();
  expect(screen.queryByText("Inactive driver")).not.toBeInTheDocument();
  expect(screen.getAllByTestId("pin")).toHaveLength(2);
  expect(screen.getByText(/Last known GPS -/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Drivers/ }));
  fireEvent.click(screen.getByRole("button", { name: "Locate Last known driver" }));
  expect(mockMap.setView).toHaveBeenLastCalledWith([-33.8, 18.5], 13);
});

test("an order's driver filter has a visible action to reveal everyone", async () => {
  render(<AdminTrackingMap orders={[{ id: "order", client_name: "Client", venue_address: "", venue_lat: -33.95, venue_lng: 18.42, status: "in_transit", assigned_driver_id: "fresh" }]} selectedOrderId="order" driverLocations={[]} companyId="tenant" />);
  await screen.findByText("Fresh driver");
  expect(screen.queryByText("Last known driver")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show all staff locations" }));
  expect(screen.getByText("Last known driver")).toBeInTheDocument();
});

test("realtime updates the pin and a transient failed poll preserves it", async () => {
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" />);
  await screen.findByText("Fresh driver");
  await act(async () => mockFix({ new: { company_id: "tenant", driver_id: "fresh", latitude: -33.91, longitude: 18.41, updated_at: new Date(Date.now() + 1000).toISOString() } }));
  expect(screen.getAllByTestId("pin").find(pin => pin.dataset.position === "[-33.91,18.41]")).toBeDefined();
  mockReadError = { message: "offline" };
  await act(async () => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Location updates interrupted"));
  expect(screen.getByText("Fresh driver")).toBeInTheDocument();
});
