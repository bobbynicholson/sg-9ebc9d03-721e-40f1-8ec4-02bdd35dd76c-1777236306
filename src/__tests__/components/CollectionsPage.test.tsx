import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CollectionsPage, { collectionDateWindow } from "@/components/admin/dispatch/CollectionsPanel";

let mockQuery: Record<string, string> = {};
jest.mock("next/router", () => ({ useRouter: () => ({ query: mockQuery }) }));
beforeEach(() => { mockQuery = {}; });
jest.mock("@/components/ProtectedRoute", () => ({ ProtectedRoute: ({ children }: any) => children }));
jest.mock("@/components/admin/AdminNav", () => ({ AdminNav: () => null }));
jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (route: string) => route }) }));

const order = { id: "o1", order_number: "ORD-201", event_name: "Birthday", event_date: "2099-01-01",
  event_time: "12:00", venue_name: "Hall", venue_address: "1 Main Road", venue_lat: -33.9, venue_lng: 18.4, status: "completed" };
const payload = { timezone: "Africa/Johannesburg", trips: [
  { id: "trip-a", status: "assigned", driver_id: "d1", scheduled_for: "2099-01-01T17:00:00Z", order },
  { id: "trip-b", status: "assigned", driver_id: "d1", scheduled_for: "2099-01-02T09:00:00Z", order: { ...order, id: "o2", order_number: "ORD-202" } },
], requests: [{ id: "r1", assignment_id: "trip-a", scheduled_for: "2099-01-02T10:00:00Z", reason: "Combine trips" }],
drivers: [{ id: "d1", full_name: "Driver A" }], deliveries: [], truncated: false };
const json = (value: unknown) => ({ ok: true, json: async () => value });


test("assigned waiters remain visible while the save migration is missing", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async url => json(String(url).includes("action=returnOptions")
    ? { alternateReturnsAvailable: false, waiters: [{ id: "w1", full_name: "Waiter A" }] }
    : { ...payload, requests: [], trips: [payload.trips[0]] })) as any;
  try {
    render(<CollectionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reschedule" }));
    fireEvent.change(screen.getByLabelText("Who will return the equipment?"), { target: { value: "waiter" } });
    expect(await screen.findByRole("option", { name: "Waiter A" })).toBeInTheDocument();
    expect(screen.getByLabelText("Return waiter")).toBeEnabled();
    expect(screen.getByText(/saves require the database update/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save equipment return" })).toBeDisabled();
  } finally { global.fetch = original; }
});

test("the reschedule form supports a client return, with no driver reassignment", async () => {
  const original = global.fetch;
  const scheduledFor = "2099-01-02T09:30:00Z";
  const fetchMock = jest.fn(async (url, options) => {
    if (options?.method === "POST") return json({ ok: true, scheduledFor, returnMethod: "client" });
    if (String(url).includes("action=returnOptions")) return json({ alternateReturnsAvailable: true, waiters: [], clientName: "Booking client" });
    return json({ ...payload, requests: [], trips: [payload.trips[0]] });
  });
  global.fetch = fetchMock as any;
  try {
    render(<CollectionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reschedule" }));
    const form = within(screen.getByRole("region", { name: "Reschedule collection" }));
    const method = form.getByLabelText("Who will return the equipment?");
    expect(within(method).getAllByRole("option").map(x => x.textContent)).toEqual(["Driver", "Waiter", "Client"]);
    fireEvent.change(method, { target: { value: "waiter" } });
    expect(await form.findByText(/No active waiters are available to select/)).toBeVisible();
    expect(form.getByRole("button", { name: "Save equipment return" })).toBeDisabled();
    fireEvent.change(method, { target: { value: "client" } });
    expect(await form.findByText(/Return by Booking client/)).toBeVisible();
    fireEvent.change(form.getByLabelText("Pickup date"), { target: { value: "2099-01-02" } });
    fireEvent.change(form.getByLabelText("Pickup time"), { target: { value: "11:30" } });
    fireEvent.change(form.getByLabelText("Reason for the pickup change"), { target: { value: "Agreed with client" } });
    fireEvent.click(form.getByRole("button", { name: "Save equipment return" }));
    expect(await screen.findByText(/Return by client scheduled/)).toBeVisible();
    expect(JSON.parse(fetchMock.mock.calls.find(([, options]) => options?.method === "POST")![1].body))
      .toMatchObject({ action: "move", returnMethod: "client", scheduledFor: new Date(scheduledFor).toISOString(), driverId: null });
  } finally { global.fetch = original; }
});


test("admins can review a driver request on a closed order, see nearby work and approve it", async () => {
  const fetchMock = jest.fn().mockImplementation((_, options) => Promise.resolve(json(options?.method === "POST" ? { ok: true } : payload)));
  const original = global.fetch;
  global.fetch = fetchMock as any;
  try {
    render(<CollectionsPage />);
    expect(await screen.findAllByText(/Order closed/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Review request" }));
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByText(/Combine trips/)).toBeDefined();
    expect(within(editor).getByLabelText("Search from")).toHaveValue("");
    expect(within(editor).getByLabelText("Pickup date")).toHaveValue("");
    pickSuggestionDates(editor);
    expect(await within(editor).findByRole("button", { name: /Pickup: ORD-202/ })).toBeVisible();
    const approve = within(editor).getByRole("button", { name: /approve driver/i });
    expect(approve).toBeDisabled();
    fireEvent.change(within(editor).getByLabelText("Reason for the pickup change"), { target: { value: "  Confirmed venue access  " } });
    fireEvent.click(approve);
    expect(await screen.findByText("Collection moved. The new time is saved.")).toBeDefined();
    const post = fetchMock.mock.calls.find(call => call[1]?.method === "POST");
    expect(JSON.parse(post[1].body)).toMatchObject({ action: "move", assignmentId: "trip-a", requestId: "r1", reason: "Confirmed venue access" });
  } finally { global.fetch = original; }
});

test("default filter uses the company calendar across UTC midnight and month boundaries", () => {
  expect(collectionDateWindow(new Date("2026-11-30T23:05:00Z"), "Africa/Johannesburg"))
    .toEqual({ from: "2026-11-24", through: "2026-12-15" });
});

test("invalid date edits do not fetch; applying a valid single day refreshes read-only data", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue(json({ ...payload, migrationRequired: true }));
  global.fetch = fetchMock as any;
  try {
    render(<CollectionsPage />);
    expect(await screen.findByText(/Rescheduling is off/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Review request|Reschedule/ })).not.toBeInTheDocument();
    const initial = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(initial.searchParams.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.click(screen.getByRole("button", { name: "Custom range" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2099-01-01" } });
    expect(screen.getByRole("button", { name: "Apply dates" })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Through"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    const applied = new URL(fetchMock.mock.calls[1][0], "http://localhost");
    expect(applied.searchParams.get("from")).toBe("2099-01-01");
    expect(applied.searchParams.get("through")).toBe("2099-01-01");
  } finally { global.fetch = original; }
});

test("rescheduling makes it clear when there are no nearby stops", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json({ ...payload, trips: [payload.trips[0]], requests: [] })) as any;
  try {
    render(<CollectionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Reschedule" }));
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByRole("heading", { name: "Scheduled stops and route fits" })).toBeVisible();
    pickSuggestionDates(editor);
    expect(await within(editor).findByText(/No upcoming pickups or deliveries found/)).toBeVisible();
  } finally { global.fetch = original; }
});

test("the admin notification opens the exact pending request", async () => {
  mockQuery = { tripId: "trip-a", collectionAction: "review" };
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json(payload)) as any;
  try {
    render(<CollectionsPage />);
    const editor = await screen.findByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByRole("heading", { name: /Move collection ORD-201/ })).toBeVisible();
    expect(within(editor).getByText("Combine trips", { exact: false })).toBeVisible();
    expect(within(editor).getByRole("button", { name: /approve driver/i })).toBeDisabled();
  } finally { global.fetch = original; }
});

function pickSuggestionDates(editor: HTMLElement) {
  const form = within(editor);
  fireEvent.change(form.getByLabelText("Search from"), { target: { value: "2099-01-01" } });
  fireEvent.change(form.getByLabelText("Search through"), { target: { value: "2099-01-02" } });
  fireEvent.click(form.getByRole("button", { name: "Find stops" }));
}

test("event-day and later pickups are calculated in company time from the saved assignment", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json(payload)) as any;
  try {
    render(<CollectionsPage />);
    expect(await screen.findByText(/ORD-201/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Pickup timing"), { target: { value: "later" } });
    expect(screen.queryByText(/ORD-201/)).toBeNull();
    expect(screen.getByText(/ORD-202/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Pickup timing"), { target: { value: "event-day" } });
    expect(screen.getByText(/ORD-201/)).toBeVisible();
    expect(screen.queryByText(/ORD-202/)).toBeNull();
  } finally { global.fetch = original; }
});

test("a move shows the saved date, removes the trip from the old date and opens the new date on demand", async () => {
  mockQuery = { tripId: "trip-a" };
  const original = global.fetch;
  let moved = false;
  const scheduledFor = "2099-01-02T09:30:00Z";
  global.fetch = jest.fn(async (_, options) => {
    if (options?.method === "POST") { moved = true; return json({ ok: true, scheduledFor }); }
    return json({ ...payload, requests: [], trips: [moved ? { ...payload.trips[0], scheduled_for: scheduledFor } : payload.trips[0]] });
  }) as any;
  try {
    render(<CollectionsPage />);
    await screen.findByText(/ORD-201/);
    fireEvent.click(screen.getByRole("button", { name: "Specific date" }));
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reschedule" }));
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    fireEvent.change(within(editor).getByLabelText("Pickup date"), { target: { value: "2099-01-02" } });
    fireEvent.change(within(editor).getByLabelText("Pickup time"), { target: { value: "11:30" } });
    fireEvent.change(within(editor).getByLabelText("Reason for the pickup change"), { target: { value: "New pickup window" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save new pickup time" }));
    expect(await screen.findByText(/Pickup moved to .*11:30/)).toBeVisible();
    expect(await screen.findByText("No collections match these filters.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show new pickup date" }));
    expect(await screen.findByText(/ORD-201/)).toBeVisible();
    expect(screen.getByLabelText("Pick a date")).toHaveValue("2099-01-02");
  } finally { global.fetch = original; }
});
