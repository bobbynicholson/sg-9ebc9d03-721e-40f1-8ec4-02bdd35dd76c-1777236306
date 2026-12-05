import { act, render, screen, waitFor } from "@testing-library/react";
import { LiveDriverRouteMap } from "@/components/driver/LiveDriverRouteMap";
import { DriverNetworkLocationList } from "@/components/tracking/DriverNetworkLocation";

let mockGps: any = null;
let mockSaved: any = null;
let mockNetwork: any[] = [];
let mockFieldStaff: any[] = [];
let mockPositionEvent: any;
let mockGpsRows: any[] = [];
let mockMapProps: any;
jest.mock("@/components/driver/DriverPageShell", () => ({ useDriverGPSState: () => mockGps }));
jest.mock("@/services/driverService", () => ({ getAllFieldStaff: async () => mockFieldStaff }));
jest.mock("@/services/trackingFieldStaff", () => ({ getTrackingFieldStaff: async () => mockFieldStaff }));
jest.mock("next/dynamic", () => () => function MockRouteMap(props: any) { mockMapProps = props; return <div data-testid="route-map" />; });
jest.mock("@/integrations/supabase/client", () => ({ supabase: { channel: () => { const channel: any = { on: (_event: any, _filter: any, callback: any) => { mockPositionEvent = callback; return channel; }, subscribe: () => channel }; return channel; }, removeChannel: jest.fn(), auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) }, from: () => {
  const q: any = { select: () => q, eq: () => q, in: () => q, then: (resolve: any) => Promise.resolve({ data: mockGpsRows, error: null }).then(resolve), maybeSingle: async () => ({ data: mockSaved, error: null }) };
  return q;
} } }));
const route: any = { driver_id: "driver", stops: [] };
beforeEach(() => { mockGps = null; mockSaved = null; mockNetwork = []; mockFieldStaff = []; mockGpsRows = []; global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ records: mockNetwork }) })) as any; });

test("shows no current location claim when no GPS is recorded", async () => {
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  expect(await screen.findByText("No current GPS received")).toBeVisible();
  expect(screen.getByText(/The delivery address does not show where the driver is now/)).toBeVisible();
});

test("keeps 14 November GPS in historical details and off today's live map", async () => {
  mockSaved = { latitude: -33.9, longitude: 18.4, updated_at: "2026-11-14T10:00:00Z" };
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  expect(await screen.findByText(/Historical GPS position · 14 Nov 2026/)).toBeVisible();
  expect(screen.getByText("No current GPS received")).toBeVisible();
  expect(mockMapProps.liveTracking.location).toBeNull();
  expect(mockMapProps.liveTracking.tracking).toBe(false);
});

test("labels a fresh GPS position as live during tracking", async () => {
  mockGps = { currentLocation: { latitude: -33.9, longitude: 18.4, updatedAt: new Date().toISOString() }, isTracking: true };
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  await waitFor(() => expect(screen.getByText("Driver location · live")).toBeVisible());
});

test("shows approximate IP area alongside the retained last GPS position", async () => {
  mockSaved = { latitude: -33.9, longitude: 18.4, updated_at: "2020-12-03T10:00:00Z" };
  mockNetwork = [{ driver_id: "driver", area: "Cape Town, Western Cape", latitude: -33.9, longitude: 18.4, estimated_at: "2026-12-03T10:00:00Z", last_seen_at: "2026-12-03T10:01:00Z" }];
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  expect(await screen.findByText("IP-estimated area: Cape Town, Western Cape")).toBeVisible();
  expect(screen.getByText(/Historical GPS position/)).toBeVisible();
  expect(screen.getByText(/Does not confirm movement or arrival/)).toBeVisible();
});

test("does not show an IP fallback over a fresh GPS position", async () => {
  mockGps = { currentLocation: { latitude: -33.9, longitude: 18.4, updatedAt: new Date().toISOString() }, isTracking: true };
  mockNetwork = [{ driver_id: "driver", area: "Cape Town", estimated_at: new Date().toISOString(), last_seen_at: new Date().toISOString() }];
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  await waitFor(() => expect(screen.getByText("Driver location · live")).toBeVisible());
  expect(screen.queryByText(/IP-estimated area:/)).toBeNull();
});

test("admin check-ins include waiters and show shared accounts only once", async () => {
  mockFieldStaff = [{ id: "both", full_name: "Shared driver and waiter" }, { id: "waiter", full_name: "Waiter only" }];
  render(<DriverNetworkLocationList companyId="company" drivers={[{ id: "both", full_name: "Shared driver and waiter" }]} />);
  expect(await screen.findByText("Waiter only")).toBeVisible();
  expect(screen.getAllByText("Shared driver and waiter")).toHaveLength(1);
});

test("admin map receives saved GPS changes immediately and rejects other tenants", async () => {
  render(<LiveDriverRouteMap route={route} companyId="company" driverId="driver" />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  act(() => mockPositionEvent({ new: { driver_id: "driver", company_id: "other", latitude: 10, longitude: 20, updated_at: new Date().toISOString() } }));
  expect(screen.queryByText(/10.00000, 20.00000/)).toBeNull();
  act(() => mockPositionEvent({ new: { driver_id: "driver", company_id: "company", latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() } }));
  expect(screen.getByText("Driver location · live")).toBeVisible();
  expect(screen.getByText(/-33.90000, 18.40000/)).toBeVisible();
});

test("shows the same current GPS as admin even outside the destination country", async () => {
  mockGps = { currentLocation: { latitude: 28.6, longitude: 77.2, updatedAt: new Date().toISOString() }, isTracking: true };
  render(<LiveDriverRouteMap route={{ ...route, stops: [{ venue_lat: -33.9, venue_lng: 18.4 }] }} companyId="company" driverId="driver" />);
  expect(await screen.findByText(/Reported device GPS is outside this route/)).toBeVisible();
  expect(screen.getByText("Driver location · live")).toBeVisible();
  expect(mockMapProps.liveTracking.location).toMatchObject({ latitude: 28.6, longitude: 77.2 });
});

test("admin shows fresh GPS without implying a missing IP check-in is a GPS failure", async () => {
  mockGpsRows = [{ driver_id: "driver", latitude: -33.9, longitude: 18.4, updated_at: new Date().toISOString() }];
  render(<DriverNetworkLocationList companyId="company" drivers={[{ id: "driver", full_name: "Ronan" }]} />);
  expect(await screen.findByText("GPS recently received")).toBeVisible();
  expect(screen.queryByText(/IP fallback unavailable/)).toBeNull();
  expect(screen.queryByText(/No network check-in yet/)).toBeNull();
});

test("admin keeps the old GPS timestamp and separately labels a missing IP estimate", async () => {
  mockGpsRows = [{ driver_id: "driver", latitude: -33.9, longitude: 18.4, updated_at: "2026-11-14T15:48:11Z" }];
  render(<DriverNetworkLocationList companyId="company" drivers={[{ id: "driver", full_name: "Ronan" }]} />);
  expect(await screen.findByText("Last recorded GPS · awaiting a fresh update")).toBeVisible();
  expect(screen.getByText(/Updated 14 Nov/)).toBeVisible();
  expect(screen.getByText(/IP fallback unavailable/)).toBeVisible();
});
