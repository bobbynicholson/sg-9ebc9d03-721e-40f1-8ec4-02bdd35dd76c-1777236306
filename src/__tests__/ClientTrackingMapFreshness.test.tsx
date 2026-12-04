import { act, render, screen, waitFor } from "@testing-library/react";
import { ClientTrackingMap } from "@/components/tracking/ClientTrackingMap";

let mockFix: any;
const mockStart = new Date(Date.now() - 60_000).toISOString();
const mockOld = new Date(Date.now() - 120_000).toISOString();
const mockMap = { setView: jest.fn(), fitBounds: jest.fn() };
jest.mock("react-leaflet", () => ({
  MapContainer: ({ children }: any) => <div>{children}</div>,
  TileLayer: () => null, Polyline: () => <div data-testid="direction-line" />,
  Marker: ({ children, title, position }: any) => <div data-testid={title || "venue"} data-position={JSON.stringify(position)}>{children}</div>,
  Popup: ({ children }: any) => <div>{children}</div>, useMap: () => mockMap,
}));
jest.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => { const q: any = { select: () => q, eq: () => q,
    maybeSingle: async () => ({ data: table === "orders" ? { assigned_driver_id: "driver", picked_up_at: mockStart }
      : table === "profiles" ? { full_name: "Test Driver" }
      : { latitude: 21.146, longitude: 72.772, updated_at: mockOld } }) }; return q; },
  channel: () => { const c: any = { on: (_: any, filter: any, callback: any) => { if (filter.table === "driver_locations") mockFix = callback; return c; }, subscribe: () => c }; return c; },
  removeChannel: jest.fn(),
} }));

test("venue stays visible, old driver is hidden, and a current trip fix reveals the car", async () => {
  render(<ClientTrackingMap orderId="order" orderStatus="in_transit"
    driverLocation={{ lat: 21.146, lng: 72.772, driver_name: "Test Driver", last_updated: mockOld }}
    venueLocation={{ lat: -33.9253, lng: 18.4239, address: "Test venue" }} />);
  await waitFor(() => expect(mockFix).toBeDefined());
  expect(screen.getByTestId("venue")).toBeInTheDocument();
  expect(screen.queryByTestId("Driver current location")).not.toBeInTheDocument();
  expect(screen.queryByTestId("direction-line")).not.toBeInTheDocument();
  expect(screen.getByText("Waiting for driver location")).toBeInTheDocument();
  await act(async () => mockFix({ new: { latitude: -33.93, longitude: 18.42, updated_at: new Date().toISOString() } }));
  expect(screen.getByTestId("Driver current location")).toHaveAttribute("data-position", "[-33.93,18.42]");
  expect(screen.getByTestId("direction-line")).toBeInTheDocument();
});
