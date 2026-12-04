import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminTrackingMap } from "@/components/tracking/AdminTrackingMap";

let mockSubscription: any;
let mockFilter: any;
let mockPolylines: any[] = [];
let mockLocations: any[] = [];
const mockMap = { setView: jest.fn(), fitBounds: jest.fn(), invalidateSize: jest.fn() };
jest.mock("react-leaflet", () => ({
  MapContainer: ({ children }: any) => <div>{children}</div>,
  TileLayer: () => null, Polyline: (props: any) => { mockPolylines.push(props); return null; },
  Marker: ({ children, position, eventHandlers, title }: any) => <div title={title} data-testid={title ? "order-marker" : "gps-marker"} data-position={JSON.stringify(position)} onClick={eventHandlers?.click}>{children}</div>,
  Popup: ({ children }: any) => <div>{children}</div>,
  Tooltip: ({ children }: any) => <span>{children}</span>,
  useMap: () => mockMap,
}));
jest.mock("@/hooks/useOrderGpsTrail", () => ({ useOrderGpsTrail: () => ({ points: [], loading: false, error: null }) }));
jest.mock("@/services/driverService", () => ({ getAllFieldStaff: async () => [{ id: "ronan", full_name: "Ronan", is_active: true }] }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => { const q: any = { select: () => q, eq: () => q, then: (resolve: any) => Promise.resolve({ data: mockLocations, error: null }).then(resolve) }; return q; },
  channel: () => { const channel: any = { on: (_event: any, filter: any, callback: any) => { mockFilter = filter; mockSubscription = callback; return channel; }, subscribe: () => channel }; return channel; },
  removeChannel: jest.fn(),
} }));
beforeEach(() => { mockLocations = []; mockPolylines = []; mockFilter = undefined; mockSubscription = undefined; });

test("initial load shows actual GPS outside the delivery country and follows later movement", async () => {
  mockLocations = [{ driver_id: "ronan", latitude: 21.1463, longitude: 72.772, updated_at: new Date().toISOString() }];
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" operationalAnchors={[{ lat: -33.9, lng: 18.4 }]} />);
  await waitFor(() => expect(screen.getByTestId("gps-marker")).toHaveAttribute("data-position", "[21.1463,72.772]"));
  expect(screen.getByText(/Outside the delivery area/)).toBeVisible();
  await act(async () => { mockSubscription({ new: { driver_id: "ronan", company_id: "tenant", latitude: 51.5, longitude: -0.12, updated_at: new Date().toISOString() } }); });
  expect(screen.getByTestId("gps-marker")).toHaveAttribute("data-position", "[51.5,-0.12]");
});

test("remote GPS still requires a fresh fix from an active tenant driver", async () => {
  mockLocations = [{ driver_id: "ronan", latitude: 21.1463, longitude: 72.772, updated_at: new Date(Date.now() - 6 * 60_000).toISOString() }];
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" operationalAnchors={[{ lat: -33.9, lng: 18.4 }]} />);
  await waitFor(() => expect(screen.getByText(/1 saved driver position/)).toBeVisible());
  await act(async () => { mockSubscription({ new: { driver_id: "unknown", company_id: "tenant", latitude: 21.1463, longitude: 72.772, updated_at: new Date().toISOString() } }); });
  expect(screen.queryByTestId("gps-marker")).toBeNull();
});

test("admin map uses current GPS updates without needing trip-history inserts", async () => {
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" operationalAnchors={[{ lat: -33.9, lng: 18.4 }]} />);
  await waitFor(() => expect(mockFilter).toMatchObject({ table: "driver_locations", event: "*", filter: "company_id=eq.tenant" }));
  await act(async () => { mockSubscription({ new: { driver_id: "ronan", company_id: "tenant", latitude: -33.91, longitude: 18.41, updated_at: new Date().toISOString() } }); });
  expect(screen.getByTestId("gps-marker")).toHaveAttribute("data-position", "[-33.91,18.41]");
  expect(screen.getAllByText(/Ronan/).length).toBeGreaterThan(0);
});

test("admin map refuses another company's location payload", async () => {
  render(<AdminTrackingMap orders={[]} driverLocations={[]} companyId="tenant" operationalAnchors={[{ lat: -33.9, lng: 18.4 }]} />);
  await waitFor(() => expect(mockSubscription).toBeDefined());
  await act(async () => { mockSubscription({ new: { driver_id: "ronan", company_id: "other", latitude: -33.91, longitude: 18.41, updated_at: new Date().toISOString() } }); });
  expect(screen.queryByTestId("gps-marker")).toBeNull();
});

test("overview shows saved order destinations separately from driver GPS", async () => {
  render(<AdminTrackingMap orders={[{ id: "order", client_name: "Customer", venue_address: "Customer address", status: "ready", venue_lat: -33.9, venue_lng: 18.4 }]} driverLocations={[]} companyId="tenant" />);
  await waitFor(() => expect(mockFilter).toBeDefined());
  expect(screen.queryByTestId("gps-marker")).toBeNull();
  expect(screen.getByTestId("order-marker")).toHaveAttribute("data-position", "[-33.9,18.4]");
  expect(screen.queryByText(/No order coordinates/)).toBeNull();
});

test("order pins remain available when another order is selected and selecting one recentres the map", async () => {
  const select = jest.fn();
  const orders = [
    { id: "one", order_number: "ORD-1", client_name: "First", venue_address: "First venue", status: "ready", venue_lat: -33.9, venue_lng: 18.4 },
    { id: "two", order_number: "ORD-2", client_name: "Second", venue_address: "Second venue", status: "in_transit", venue_lat: -34, venue_lng: 18.5 },
  ];
  const props = { orders, driverLocations: [], companyId: "tenant", onOrderSelect: select };
  const { rerender } = render(<AdminTrackingMap {...props} selectedOrderId="one" />);
  await waitFor(() => expect(mockFilter).toBeDefined());
  expect(screen.getAllByTestId("order-marker")).toHaveLength(2);
  fireEvent.click(screen.getByTitle("Order ORD-2"));
  expect(select).toHaveBeenCalledWith("two");
  rerender(<AdminTrackingMap {...props} selectedOrderId="two" />);
  expect(mockMap.setView).toHaveBeenLastCalledWith([-34, 18.5], 13);
});

test("orders without coordinates never create invented destination pins", async () => {
  render(<AdminTrackingMap orders={[{ id: "missing", client_name: "Customer", venue_address: "Address only", status: "ready", venue_lat: null as any, venue_lng: null as any }]} driverLocations={[]} companyId="tenant" />);
  await waitFor(() => expect(mockFilter).toBeDefined());
  expect(screen.queryByTestId("order-marker")).toBeNull();
  expect(screen.getByText(/No order coordinates/)).toBeVisible();
});

test("a selected delivery does not invent a straight-line journey between its addresses", async () => {
  render(<AdminTrackingMap orders={[{ id: "order", client_name: "Customer", venue_address: "Customer address", status: "ready", venue_lat: -33.9, venue_lng: 18.4, dispatch_origin_lat: -33.8, dispatch_origin_lng: 18.3 }]} driverLocations={[]} companyId="tenant" selectedOrderId="order" />);
  await waitFor(() => expect(mockFilter).toBeDefined());
  expect(mockPolylines).toHaveLength(0);
});

test("clicking a driver selects the delivery they are carrying", async () => {
  const select = jest.fn();
  const common = { driver_id: "ronan", client_name: "Customer", venue_address: "Customer address", venue_lat: -33.9, venue_lng: 18.4 };
  render(<AdminTrackingMap orders={[{ ...common, id: "finished", status: "delivered" }, { ...common, id: "carrying", status: "in_transit" }]} driverLocations={[]} companyId="tenant" onOrderSelect={select} />);
  await waitFor(() => expect(mockFilter).toBeDefined());
  await act(async () => { mockSubscription({ new: { driver_id: "ronan", company_id: "tenant", latitude: -33.91, longitude: 18.41, updated_at: new Date().toISOString() } }); });
  fireEvent.click(screen.getByTestId("gps-marker"));
  expect(select).toHaveBeenCalledWith("carrying");
});
