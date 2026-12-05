import { act, render, screen, waitFor, within } from "@testing-library/react";
import { AdminTrackingMap } from "@/components/tracking/AdminTrackingMap";
import { ClientTrackingMap } from "@/components/tracking/ClientTrackingMap";
import { LiveDriverRouteMap } from "@/components/driver/LiveDriverRouteMap";

const mockStart = new Date(Date.now() - 60_000).toISOString();
let mockListeners: { filter: string; callback: (payload: unknown) => void }[] = [];
let mockPin = { driver_id: "driver", company_id: "tenant", latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() };
let mockDeferClientRead = false;
let mockReleaseClientRead: ((value: unknown) => void) | undefined;
const mockMap = { setView: jest.fn(), fitBounds: jest.fn(), invalidateSize: jest.fn() };
jest.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TileLayer: () => null, Polyline: () => null, Tooltip: () => null,
  Marker: ({ children, position, title }: { children: React.ReactNode; position: number[]; title?: string }) => <div data-testid={title || "pin"} data-position={JSON.stringify(position)}>{children}</div>,
  Popup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>, useMap: () => mockMap,
}));
jest.mock("next/dynamic", () => () => function DriverMap({ liveTracking }: { liveTracking: { location?: { latitude: number; longitude: number } } }) {
  return <div data-testid="driver-position" data-position={liveTracking.location ? JSON.stringify([liveTracking.location.latitude, liveTracking.location.longitude]) : ""} />;
});
jest.mock("@/hooks/useOrderGpsTrail", () => ({ useOrderGpsTrail: () => ({ points: [], error: null }) }));
jest.mock("@/components/driver/DriverPageShell", () => ({ useDriverGPSState: () => null }));
jest.mock("@/services/trackingFieldStaff", () => ({ getTrackingFieldStaff: async () => [{ id: "driver", full_name: "Same Driver", is_active: true }] }));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: null } }) },
  from: (table: string) => {
    let requestedDriver = "driver";
    let companyScoped = false;
    const query = {
      select: () => query, eq: (field: string, value: string) => { if (field === "driver_id") requestedDriver = value; if (field === "company_id") companyScoped = true; return query; }, is: () => query, order: () => query, limit: () => query,
      maybeSingle: async () => {
        if (table === "driver_locations" && !companyScoped && mockDeferClientRead) {
          mockDeferClientRead = false;
          return new Promise((resolve) => { mockReleaseClientRead = resolve; });
        }
        return { data: table === "orders" ? { assigned_driver_id: "driver", picked_up_at: mockStart }
        : table === "profiles" ? { full_name: "Same Driver" }
        : requestedDriver === "replacement" ? { ...mockPin, driver_id: "replacement", latitude: -33.8, longitude: 18.5, updated_at: new Date(Date.parse(mockPin.updated_at) - 15_000).toISOString() } : mockPin, error: null };
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [mockPin], error: null }).then(resolve),
    }; return query;
  },
  channel: () => {
    const channel = {
      on: (_event: string, filter: { table: string; filter: string }, callback: (payload: unknown) => void) => {
        if (filter.table === "driver_locations") mockListeners.push({ filter: filter.filter, callback });
        return channel;
      }, subscribe: () => channel,
    }; return channel;
  }, removeChannel: jest.fn(),
} }));

function Portals({ trackDriver = true, onClientUpdate }: { trackDriver?: boolean; onClientUpdate?: (location: unknown) => void }) {
  return <>
    <div data-testid="admin"><AdminTrackingMap companyId="tenant" orders={[]} driverLocations={[]} /></div>
    <div data-testid="client"><ClientTrackingMap orderId="order" orderStatus={trackDriver ? "in_transit" : "delivered"} trackDriver={trackDriver} trackingDriverId="driver" onLocationUpdate={onClientUpdate} venueLocation={{ lat: -33.95, lng: 18.45, address: "Venue" }} /></div>
    <LiveDriverRouteMap companyId="tenant" driverId="driver" route={{ driver_id: "driver", stops: [], total_distance: 0, total_duration: 0 } as never} />
  </>;
}

function expectSamePosition(latitude: number, longitude: number) {
  const expected = JSON.stringify([latitude, longitude]);
  expect(within(screen.getByTestId("admin")).getByText("Same Driver").closest("[data-position]")).toHaveAttribute("data-position", expected);
  expect(screen.getByTestId("Driver current location")).toHaveAttribute("data-position", expected);
  expect(screen.getByTestId("driver-position")).toHaveAttribute("data-position", expected);
}

beforeEach(() => {
  mockListeners = [];
  mockDeferClientRead = false;
  mockReleaseClientRead = undefined;
  mockPin = { driver_id: "driver", company_id: "tenant", latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() };
});

test("one driver's moving GPS appears at identical coordinates in all three portals", async () => {
  render(<Portals />);
  await waitFor(() => expectSamePosition(mockPin.latitude, mockPin.longitude));
  for (const [latitude, longitude] of [[-33.91, 18.41], [-33.92, 18.42], [-33.93, 18.43]]) {
    mockPin = { ...mockPin, latitude, longitude, updated_at: new Date(Date.parse(mockPin.updated_at) + 1000).toISOString() };
    await act(async () => mockListeners.forEach(({ callback }) => callback({ new: mockPin })));
    expectSamePosition(latitude, longitude);
  }
});

test("a delayed older GPS message must not rewind any portal", async () => {
  const clientUpdate = jest.fn();
  render(<Portals onClientUpdate={clientUpdate} />);
  await waitFor(() => expectSamePosition(mockPin.latitude, mockPin.longitude));
  const older = mockPin;
  mockPin = { ...mockPin, latitude: -33.92, longitude: 18.42, updated_at: new Date(Date.parse(mockPin.updated_at) + 1000).toISOString() };
  await act(async () => mockListeners.forEach(({ callback }) => callback({ new: mockPin })));
  expectSamePosition(-33.92, 18.42);
  await act(async () => mockListeners.forEach(({ callback }) => callback({ new: older })));
  expectSamePosition(-33.92, 18.42);
  expect(clientUpdate).toHaveBeenLastCalledWith({ driver_id: "driver", lat: -33.92, lng: 18.42, last_updated: mockPin.updated_at });
});

test("reassigning the order never seeds the previous driver's newer GPS as the replacement", async () => {
  const props = { orderId: "order", orderStatus: "in_transit", venueLocation: { lat: -33.95, lng: 18.45, address: "Venue" }, driverLocation: { lat: mockPin.latitude, lng: mockPin.longitude, last_updated: mockPin.updated_at, driver_name: "Previous driver" } };
  const { rerender } = render(<ClientTrackingMap {...props} trackingDriverId="driver" />);
  await waitFor(() => expect(screen.getByTestId("Driver current location")).toHaveAttribute("data-position", "[-33.9,18.4]"));
  rerender(<ClientTrackingMap {...props} trackingDriverId="replacement" />);
  await waitFor(() => expect(screen.getByTestId("Driver current location")).toHaveAttribute("data-position", "[-33.8,18.5]"));
  await act(async () => mockListeners.filter((entry) => entry.filter === "driver_id=eq.driver").forEach(({ callback }) => callback({ new: mockPin })));
  expect(screen.getByTestId("Driver current location")).toHaveAttribute("data-position", "[-33.8,18.5]");
});

test("a slow client polling response cannot overwrite GPS already received in realtime", async () => {
  mockDeferClientRead = true;
  const older = mockPin;
  render(<Portals />);
  await waitFor(() => expect(mockReleaseClientRead).toBeDefined());
  mockPin = { ...mockPin, latitude: -33.94, longitude: 18.44, updated_at: new Date(Date.parse(mockPin.updated_at) + 1000).toISOString() };
  await act(async () => mockListeners.forEach(({ callback }) => callback({ new: mockPin })));
  expectSamePosition(-33.94, 18.44);
  await act(async () => mockReleaseClientRead?.({ data: older, error: null }));
  expectSamePosition(-33.94, 18.44);
});

test("client tracking stops when the order trip finishes while staff presence remains", async () => {
  const { rerender } = render(<Portals />);
  await waitFor(() => expectSamePosition(mockPin.latitude, mockPin.longitude));
  rerender(<Portals trackDriver={false} />);
  expect(screen.queryByTestId("Driver current location")).not.toBeInTheDocument();
  expect(screen.getByTestId("driver-position")).toHaveAttribute("data-position", JSON.stringify([mockPin.latitude, mockPin.longitude]));
});
