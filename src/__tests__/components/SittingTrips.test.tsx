import { fireEvent, render, screen, within } from "@testing-library/react";
import { SittingTrips } from "@/components/driver/SittingTrips";

const mockFrom = jest.fn();
let mockQuery: Record<string, string> = {};
jest.mock("next/router", () => ({ useRouter: () => ({ query: mockQuery }) }));
let mockIsPreview = false;
let mockRouteMatches = false;
jest.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => mockFrom(table) } }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({
  user: { id: "driver", company_id: "company" }, isStaffPreview: mockIsPreview,
}) }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => path }) }));

const trip = {
  order_id: "order", scheduled_for: "2099-01-02T10:00:00Z",
  order: { status: "delivered", order_number: "ORD-TEST", order_items: [] },
  sitting: { sequence_number: 1, guest_count: 10 },
};
const makeTrip = (id: string, assignment_type: string, status: string, sequence_number: number) =>
  ({ ...trip, id, assignment_type, status, sitting: { ...trip.sitting, sequence_number } });

const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  mockIsPreview = false;
  mockRouteMatches = false;
  mockQuery = {};
  mockFrom.mockReset();
  mockFrom.mockImplementation((table: string) => {
    if (table === "equipment_bookings") {
      const chain = { select: jest.fn(), in: jest.fn(), neq: jest.fn().mockResolvedValue({ data: [] }) };
      chain.select.mockReturnValue(chain);
      chain.in.mockReturnValue(chain);
      return chain;
    }
    const chain = {
      select: jest.fn(), eq: jest.fn(), not: jest.fn(),
      order: jest.fn().mockResolvedValue({ data: [
        { ...makeTrip("delivery-1", "delivery", "assigned", 1), scheduled_for: "2099-01-03T23:30:00Z", sitting: { sequence_number: 1, venue_address: mockRouteMatches ? " 1 Main Road " : "Another venue" } },
        { ...makeTrip("pickup-1", "collection", "assigned", 1), sitting: { sequence_number: 1, venue_address: "1 Main Road" } },
        makeTrip("pickup-2", "collection", "accepted", 2),
        makeTrip("pickup-3", "collection", "en_route", 3),
        { ...makeTrip("pickup-4", "collection", "accepted", 4), en_route_at: "2099-01-02T10:00:00Z" },
      ] }),
    };
    chain.select.mockReturnValue(chain);
    chain.eq.mockReturnValue(chain);
    chain.not.mockReturnValue(chain);
    return chain;
  });
});

afterEach(() => { global.fetch = originalFetch; });

async function card(heading: RegExp) {
  return within((await screen.findByRole("heading", { name: heading })).closest("li")!);
}

async function openRequest(label = "Request a new pickup time") {
  const pickup = await card(/Equipment collection.*Sitting 1/);
  fireEvent.click(pickup.getByRole("button", { name: label }));
  fireEvent.change(pickup.getByLabelText("New pickup date"), { target: { value: "2099-01-03" } });
  fireEvent.change(pickup.getByLabelText("New pickup time"), { target: { value: "12:00" } });
  fireEvent.change(pickup.getByLabelText("Why do you need to move the pickup?"), { target: { value: "  Venue access  " } });
  return pickup;
}

test("only eligible collection cards request a new time", async () => {
  render(<SittingTrips />);
  expect((await card(/^Delivery.*Sitting 1/)).queryByRole("button", { name: /request a new/i })).toBeNull();
  expect((await card(/Equipment collection.*Sitting 1/)).getByRole("button", { name: /request a new/i })).toBeEnabled();
  expect((await card(/Equipment collection.*Sitting 2/)).getByRole("button", { name: /request a new/i })).toBeEnabled();
  expect((await card(/Equipment collection.*Sitting 3/)).queryByRole("button", { name: /request a new/i })).toBeNull();
  expect((await card(/Equipment collection.*Sitting 4/)).queryByRole("button", { name: /request a new/i })).toBeNull();
});

test.each([[1, "pickup-1", ["accepted", "en_route"]], [2, "pickup-2", ["en_route"]]] as const)(
  "starts sitting %s pickup with one driver action", async (sequence, assignmentId, stages) => {
    const original = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    global.fetch = fetchMock;
    try {
      render(<SittingTrips />);
      const pickup = await card(new RegExp("Equipment collection.*Sitting " + sequence));
      expect(pickup.queryByRole("button", { name: "Accept collection" })).toBeNull();
      expect((await card(/^Delivery.*Sitting 1/)).getByRole("button", { name: "Accept delivery" })).toBeEnabled();
      expect(fetchMock).not.toHaveBeenCalled();
      fireEvent.click(pickup.getByRole("button", { name: "Start collection trip" }));
      expect(await pickup.findByRole("button", { name: "Start collection trip" })).toBeEnabled();
      expect(fetchMock.mock.calls.map(([path, options]) => [path, JSON.parse(options.body)])).toEqual(
        stages.map(status => ["/api/driver/sitting-trip", { assignmentId, status }]),
      );
    } finally { global.fetch = original; }
  },
);

test("does not start a pickup if the first save fails", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "Trip no longer assigned" }) });
  global.fetch = fetchMock;
  try {
    render(<SittingTrips collectionsOnly />);
    const pickup = await card(/Equipment collection.*Sitting 1/);
    fireEvent.click(pickup.getByRole("button", { name: "Start collection trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Trip no longer assigned");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pickup.getByRole("button", { name: "Start collection trip" })).toBeEnabled();
  } finally { global.fetch = original; }
});

test("the form requests approval for the exact sitting pickup, not a schedule change", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  global.fetch = fetchMock;
  try {
    render(<SittingTrips />);
    const pickup = await openRequest();
    fireEvent.click(pickup.getByRole("button", { name: "Send request" }));
    expect(await pickup.findByText(/current schedule until it is approved/)).toBeVisible();
    const posts = fetchMock.mock.calls.filter(([, opts]) => opts?.method === "POST");
    expect(posts).toHaveLength(1);
    const [path, options] = posts[0];
    expect(path).toBe("/api/admin/collections");
    expect(JSON.parse(options.body)).toMatchObject({
      action: "request", assignmentId: "pickup-1", reason: "Venue access",
    });
  } finally { global.fetch = original; }
});

test("staff preview can inspect but cannot submit on the driver's behalf", async () => {
  mockIsPreview = true;
  const original = global.fetch;
  const fetchMock = jest.fn();
  global.fetch = fetchMock;
  try {
    render(<SittingTrips />);
    const pickup = await openRequest("Preview pickup change request");
    expect(pickup.getByRole("button", { name: "Start collection trip" })).toBeDisabled();
    expect(pickup.queryByRole("button", { name: "Send request" })).not.toBeInTheDocument();
    expect(pickup.getByRole("link", { name: "Open in Admin Collections" })).toHaveAttribute("href", "/admin/order-assignments?section=collections&tripId=pickup-1&collectionAction=manage#equipment-collections");
    expect(pickup.getByText(/Staff Preview is read-only/)).toBeVisible();
    fireEvent.submit(pickup.getByRole("form", { name: "Propose a new pickup time" }));
    expect(fetchMock).not.toHaveBeenCalled();
  } finally { global.fetch = original; }
});

test("a driver notification opens only the matching pickup form", async () => {
  mockQuery = { collectionTripId: "pickup-2", collectionAction: "request" };
  render(<SittingTrips />);
  expect((await card(/Equipment collection.*Sitting 2/)).getByRole("form", { name: "Propose a new pickup time" })).toBeVisible();
  expect((await card(/Equipment collection.*Sitting 1/)).queryByRole("form")).toBeNull();
});

test("nearby driver suggestions pick a tenant-local date without submitting a request", async () => {
  mockRouteMatches = true;
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ drivers: [] }) });
  global.fetch = fetchMock;
  try {
    render(<SittingTrips />);
    const pickup = await card(/Equipment collection.*Sitting 1/);
    fireEvent.click(pickup.getByRole("button", { name: "Request a new pickup time" }));
    expect(pickup.getByLabelText("Search from")).toHaveValue("");
    expect(pickup.getByLabelText("Search through")).toHaveValue("");
    const search = pickup.getByRole("button", { name: "Find stops" });
    expect(search).toBeDisabled();
    fireEvent.change(pickup.getByLabelText("Search from"), { target: { value: "2099-01-04" } });
    fireEvent.change(pickup.getByLabelText("Search through"), { target: { value: "2099-01-04" } });
    fireEvent.click(search);
    fireEvent.click(pickup.getByRole("button", { name: /^Delivery.*ORD-TEST/ }));
    expect(pickup.getByLabelText("New pickup date")).toHaveValue("2099-01-04");
    expect(pickup.getByLabelText("New pickup time")).toHaveValue("");
    expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
  } finally { global.fetch = original; }
});

test("the dedicated collections view hides delivery cards without hiding suitable delivery dates", async () => {
  mockRouteMatches = true;
  render(<SittingTrips collectionsOnly />);
  const pickup = await card(/Equipment collection.*Sitting 1/);
  expect(screen.queryByRole("heading", { name: /^Delivery.*Sitting 1/ })).toBeNull();
  fireEvent.click(pickup.getByRole("button", { name: "Request a new pickup time" }));
  fireEvent.change(pickup.getByLabelText("Search from"), { target: { value: "2099-01-04" } });
  fireEvent.change(pickup.getByLabelText("Search through"), { target: { value: "2099-01-04" } });
  fireEvent.click(pickup.getByRole("button", { name: "Find stops" }));
  expect(pickup.getByRole("button", { name: /^Delivery.*ORD-TEST/ })).toBeVisible();
});
