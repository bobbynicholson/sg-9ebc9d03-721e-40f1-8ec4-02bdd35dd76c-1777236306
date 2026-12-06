import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AssignedEquipmentReturns } from "@/components/portal/AssignedEquipmentReturns";

jest.mock("@/components/tracking/RouteOptimizationMap", () => ({ __esModule: true, default: () => <div>Saved venue pin</div> }));

let mockPreview = false;
let mockPreviewStaff: { userId: string; fullName: string } | undefined;
jest.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
jest.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "staff", company_id: "company" }, isStaffPreview: mockPreview, staffPreview: mockPreviewStaff }) }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ slug: "spit-braai-delivery", withSlug: (path: string) => "/spit-braai-delivery" + path }) }));

test("shows the order, configured company time zone, and pickup venue", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "Africa/Johannesburg", available: true,
    returns: [{ id: "o1", order_number: "ORD-918993", event_name: "Test return", venue_name: "City Hall",
      venue_address: "Darling Street, Cape Town, South Africa", equipment_return_scheduled_for: "2026-12-07T19:09:00Z" }],
  }) }));
  global.fetch = fetchMock as any;
  try {
    render(<AssignedEquipmentReturns />);
    expect(await screen.findByRole("heading", { name: /ORD-918993/ })).toBeVisible();
    expect(screen.getByText(/21:09/)).toBeVisible();
    expect(screen.getByText("Company time (Africa/Johannesburg)")).toBeVisible();
    expect(screen.getByText("City Hall")).toBeVisible();
    expect(screen.getByText(/No pickup pin is saved/)).toBeVisible();
    const directions = new URL(screen.getByRole("link", { name: "Get directions" }).getAttribute("href")!);
    expect(directions.pathname).toBe("/maps/dir/");
    expect(directions.searchParams.get("destination")).toBe("Darling Street, Cape Town, South Africa");
    expect(directions.searchParams.get("travelmode")).toBe("driving");
    expect(screen.getByRole("button", { name: "Start return" })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledWith("/api/staff/equipment-returns?tenant=spit-braai-delivery&portal=waiter", expect.objectContaining({ cache: "no-store" }));
  } finally { global.fetch = original; }
});

test("shows the order under upcoming returns, with a link to Equipment collections", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "Africa/Johannesburg", available: true, canStart: true,
    returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: "2026-12-07T19:09:00Z" }],
  }) })) as any;
  try {
    render(<AssignedEquipmentReturns driverRouteLink upcoming search="918993" />);
    expect(await screen.findByRole("heading", { name: "ORD-918993" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Upcoming equipment returns" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Open return order" })).toHaveAttribute("href", expect.stringContaining("section=collections&returnId=o1"));
    expect(global.fetch).toHaveBeenCalledWith("/api/staff/equipment-returns?tenant=spit-braai-delivery&portal=driver", expect.anything());
  } finally { global.fetch = original; }
});

test("read-only staff preview can open driving directions but cannot start the return", async () => {
  const original = global.fetch;
  mockPreview = true;
  mockPreviewStaff = { userId: "staff", fullName: "Simon Smith" };
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "Africa/Johannesburg", available: true, canStart: true,
    returns: [{ id: "o1", order_number: "ORD-918993", venue_address: "Darling Street, Cape Town", equipment_return_scheduled_for: "2000-01-01T19:09:00Z" }],
  }) })) as any;
  try {
    render(<AssignedEquipmentReturns />);
    expect(await screen.findByRole("link", { name: "Get directions" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start return" })).not.toBeInTheDocument();
    expect(screen.getByText(/Staff Preview is read-only/)).toBeVisible();
  } finally { global.fetch = original; mockPreview = false; mockPreviewStaff = undefined; }
});
test.each([true, false])("authorized admin can start the selected return (collections list: %s)", async (collectionList) => {
  const original = global.fetch;
  mockPreview = true;
  mockPreviewStaff = { userId: "simon", fullName: "Simon Smith" };
  const fetchMock = jest.fn(async (_url: string, init?: RequestInit) => ({
    ok: true, json: async () => init?.method === "POST" ? { startedAt: "2000-01-01T18:30:00Z" } : {
      timezone: "Africa/Johannesburg", available: true, canStart: true, canStartAsAdmin: true,
      returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: "2000-01-01T19:09:00Z" }],
    },
  }));
  global.fetch = fetchMock as any;
  try {
    render(collectionList ? <AssignedEquipmentReturns driverRouteLink collectionList />
      : <AssignedEquipmentReturns driverRouteLink collectionList focusedReturnId="o1" />);
    const button = await screen.findByRole("button", { name: "Start return" });
    expect(button).toBeEnabled();
    if (collectionList) expect(screen.getByRole("link", { name: "Open return order" })).toBeVisible();
    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/staff/equipment-returns?tenant=spit-braai-delivery&portal=driver&preview_staff_id=simon",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ orderId: "o1", action: "start_as_admin" }) }),
    ));
  } finally { global.fetch = original; mockPreview = false; mockPreviewStaff = undefined; }
});
test("driver can open the order without leaving Equipment collections", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "Africa/Johannesburg", available: true, canStart: true,
    returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: "2026-12-06T23:09:00Z" }],
  }) })) as any;
  try {
    render(<AssignedEquipmentReturns driverRouteLink collectionList />);
    expect(await screen.findByRole("link", { name: "Open return order" })).toHaveAttribute("href",
      "/spit-braai-delivery/team-portal/driver/deliveries?section=collections&returnId=o1#assigned-equipment-returns");
    expect(screen.getByRole("button", { name: "Start return" })).toBeInTheDocument();
  } finally { global.fetch = original; }
});

test("the assigned driver can start a due collection without leaving the list", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn(async (_url: string, init?: RequestInit) => ({
    ok: true, json: async () => init?.method === "POST" ? { startedAt: "2000-01-01T18:30:00Z" } : {
      timezone: "Africa/Johannesburg", available: true, canStart: true,
      returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: "2000-01-01T19:09:00Z" }],
    },
  }));
  global.fetch = fetchMock as any;
  try {
    render(<AssignedEquipmentReturns driverRouteLink collectionList />);
    const button = await screen.findByRole("button", { name: "Start return" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/staff/equipment-returns?tenant=spit-braai-delivery&portal=driver",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ orderId: "o1" }) }),
    ));
  } finally { global.fetch = original; }
});
test("Equipment collections opens only the selected return with directions and a link back", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "Africa/Johannesburg", available: true, canStart: true,
    returns: [
      { id: "o1", order_number: "ORD-918993", venue_address: "Wrong street", venue_lat: -33.925, venue_lng: 18.425,
        equipment_return_scheduled_for: "2026-12-06T23:09:00Z" },
      { id: "o2", order_number: "ORD-918994", equipment_return_scheduled_for: "2026-12-08T19:09:00Z" },
      { id: "o3", order_number: "ORD-918995", equipment_return_scheduled_for: "2026-12-07T19:09:00Z" },
    ],
  }) })) as any;
  try {
    render(<AssignedEquipmentReturns driverRouteLink collectionList focusedReturnId="o1" />);
    expect(await screen.findByRole("heading", { name: "ORD-918993" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "ORD-918994" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "ORD-918995" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All collections" })).toHaveAttribute("href", expect.not.stringContaining("returnId"));
    expect(screen.queryByText("Pickup route map")).not.toBeInTheDocument();
    expect(screen.queryByText("Saved venue pin")).not.toBeInTheDocument();
    expect(screen.queryByText(/No pickup pin is saved/)).not.toBeInTheDocument();
    const directionsLink = screen.getByRole("link", { name: "Get directions" });
    expect(directionsLink).toHaveAttribute("target", "_blank");
    const directions = new URL(directionsLink.getAttribute("href")!);
    expect(directions.searchParams.get("destination")).toBe("-33.925,18.425");
    expect(screen.queryByRole("link", { name: /8 Dec 2026/ })).not.toBeInTheDocument();
  } finally { global.fetch = original; }
});

test("staff preview does not request personal assignments without a selected staff member", () => {
  const original = global.fetch;
  const fetchMock = jest.fn();
  global.fetch = fetchMock as any;
  mockPreview = true;
  try {
    render(<AssignedEquipmentReturns />);
    expect(screen.getByText(/Select a staff member to preview their equipment returns/)).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  } finally { global.fetch = original; mockPreview = false; }
});

test("shows the configured local date and time zone for a company outside South Africa", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
    timezone: "America/Los_Angeles", available: true, canStart: true,
    returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: "2026-12-07T03:09:00Z" }],
  }) })) as any;
  try {
    render(<AssignedEquipmentReturns />);
    expect(await screen.findByText("Company time (America/Los Angeles)")).toBeVisible();
    expect(screen.getByText(/6 Dec 2026, 19:09/)).toBeVisible();
    expect(screen.queryByText("South Africa time")).not.toBeInTheDocument();
  } finally { global.fetch = original; }
});

test("an already-started collection shows the next checkpoint and confirms the final count", async () => {
  const original = global.fetch;
  const started = "2000-01-01T18:00:00Z";
  let arrived: string | null = null;
  let collected: string | null = null;
  let back: string | null = null;
  const fetchMock = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const request = JSON.parse(String(init.body));
      if (request.step === "arrive") arrived = started;
      if (request.step === "collect") collected = started;
      if (request.step === "back_at_base" && request.allAccountedFor) back = started;
      return { ok: true, json: async () => ({ startedAt: started, arrivedAt: arrived, collectedAt: collected, backAt: back }) };
    }
    return { ok: true, json: async () => ({
      timezone: "Africa/Johannesburg", canStart: true, journeyAvailable: true,
      returns: [{ id: "o1", order_number: "ORD-918993", equipment_return_scheduled_for: started,
        equipment_return_started_at: started, equipment_return_arrived_at: arrived,
        equipment_return_collected_at: collected, equipment_return_back_at: back }],
    }) };
  });
  global.fetch = fetchMock as any;
  try {
    render(<AssignedEquipmentReturns driverRouteLink collectionList focusedReturnId="o1" />);
    const journey = await screen.findByRole("list", { name: "Return journey" });
    expect(within(journey).getAllByRole("listitem")).toHaveLength(4);
    expect(within(journey).getByText("Started")).toBeVisible();
    fireEvent.click(within(journey).getByRole("button", { name: "Arrived to collect" }));
    expect(screen.queryByRole("button", { name: "Start return" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Mark collected" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark back at base" }));
    expect(await screen.findByText(/Confirm only if all equipment is accounted for/)).toBeVisible();
    expect(back).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm all equipment returned" }));
    expect(await screen.findByText("Back at base", { exact: true })).toBeVisible();
    expect(within(journey).getByText("Done", { exact: true })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      method: "POST", body: JSON.stringify({ orderId: "o1", step: "back_at_base", allAccountedFor: true }),
    }));
  } finally { global.fetch = original; }
});
