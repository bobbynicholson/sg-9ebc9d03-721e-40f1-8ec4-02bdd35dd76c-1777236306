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
const renderAllDates = () => {
  render(<CollectionsPage />);
  fireEvent.click(screen.getByRole("button", { name: "All dates" }));
};


test("assigned waiters remain visible while the save migration is missing", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async url => json(String(url).includes("action=returnOptions")
    ? { alternateReturnsAvailable: false, waiters: [{ id: "w1", full_name: "Waiter A" }] }
    : { ...payload, requests: [], trips: [payload.trips[0]] })) as any;
  try {
    renderAllDates();
    fireEvent.click((await screen.findAllByRole("button", { name: "Manage return" }))[0]);
    fireEvent.change(screen.getByLabelText("Who will return the equipment?"), { target: { value: "waiter" } });
    expect(await screen.findByRole("option", { name: "Waiter A" })).toBeInTheDocument();
    expect(screen.getByLabelText("Return waiter")).toBeEnabled();
    expect(screen.getByText(/saves require the database update/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save return changes" })).toBeDisabled();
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
    renderAllDates();
    fireEvent.click((await screen.findAllByRole("button", { name: "Manage return" }))[0]);
    const form = within(screen.getByRole("region", { name: "Reschedule collection" }));
    const method = form.getByLabelText("Who will return the equipment?");
    expect(within(method).getAllByRole("option").map(x => x.textContent)).toEqual(["Driver", "Waiter", "Client"]);
    fireEvent.change(method, { target: { value: "waiter" } });
    expect(await form.findByText(/No active waiters are available to select/)).toBeVisible();
    expect(form.getByRole("button", { name: "Save return changes" })).toBeDisabled();
    fireEvent.change(method, { target: { value: "client" } });
    expect(await form.findByText(/Return by Booking client/)).toBeVisible();
    fireEvent.change(form.getByLabelText("Return date"), { target: { value: "2099-01-02" } });
    fireEvent.change(form.getByLabelText("Return time"), { target: { value: "11:30" } });
    fireEvent.change(form.getByLabelText("Reason for change"), { target: { value: "Agreed with client" } });
    fireEvent.click(form.getByRole("button", { name: "Save return changes" }));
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
    renderAllDates();
    expect(await screen.findAllByText(/Order completed/)).toHaveLength(2);
    const requestedCard = screen.getByText("Time change requested").closest("li")!;
    expect(within(requestedCard).getAllByRole("button", { name: "Manage return" })).toHaveLength(1);
    expect(within(requestedCard).queryByRole("link", { name: /Change return assignment|Reschedule pickup/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Manage return" })[0]);
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByText(/Combine trips/)).toBeDefined();
    expect(within(editor).getByLabelText("Search from")).toHaveValue("");
    expect(within(editor).getByLabelText("Return date")).toHaveValue("");
    pickSuggestionDates(editor);
    expect(await within(editor).findByRole("button", { name: /Pickup: ORD-202/ })).toBeVisible();
    const approve = within(editor).getByRole("button", { name: /approve driver/i });
    expect(approve).toBeDisabled();
    fireEvent.change(within(editor).getByLabelText("Reason for change"), { target: { value: "  Confirmed venue access  " } });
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

test("collections open on today's scheduled pickup date", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue(json(payload));
  global.fetch = fetchMock as any;
  try {
    render(<CollectionsPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Date applies to")).toHaveValue("pickup");
    const params = new URL(fetchMock.mock.calls[0][0], "http://localhost").searchParams;
    expect(params.get("from")).toBe(params.get("through"));
    expect(params.get("dateBasis")).toBe("pickup");
    expect(params.has("allDates")).toBe(false);
  } finally { global.fetch = original; }
});

test("invalid date edits do not fetch; applying a valid single day refreshes read-only data", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue(json({ ...payload, migrationRequired: true }));
  global.fetch = fetchMock as any;
  try {
    render(<CollectionsPage />);
    expect(await screen.findByText(/Rescheduling is off/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Manage return" })).not.toBeInTheDocument();
    const initial = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(initial.searchParams.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.click(screen.getByRole("button", { name: "Custom range" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2099-01-01" } });
    expect(screen.getByRole("button", { name: "Apply dates" })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Through"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => new URL(String(url), "http://localhost").searchParams.get("from") === "2099-01-01")).toBe(true));
    const applied = new URL(fetchMock.mock.calls[1][0], "http://localhost");
    expect(applied.searchParams.get("from")).toBe("2099-01-01");
    expect(applied.searchParams.get("through")).toBe("2099-01-01");
  } finally { global.fetch = original; }
});

test("rescheduling makes it clear when there are no nearby stops", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json({ ...payload, trips: [payload.trips[0]], requests: [] })) as any;
  try {
    renderAllDates();
    fireEvent.click((await screen.findAllByRole("button", { name: "Manage return" }))[0]);
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByRole("heading", { name: "Scheduled stops and route fits" })).toBeVisible();
    pickSuggestionDates(editor);
    expect(await within(editor).findByText(/No upcoming returns or deliveries found/)).toBeVisible();
  } finally { global.fetch = original; }
});

test("route suggestions show saved driver, waiter and client returns on their new dates", async () => {
  const original = global.fetch;
  const movedPickup = { ...payload.trips[1], scheduled_for: "2099-01-02T10:00:00Z" };
  const waiterReturn = { id: null, status: "scheduled_return", driver_id: null,
    scheduled_for: "2099-01-02T11:00:00Z", returnMethod: "waiter", returnName: "Waiter A",
    order: { ...order, id: "o3", order_number: "ORD-203" } };
  const clientReturn = { id: null, status: "scheduled_return", driver_id: null,
    scheduled_for: "2099-01-02T12:00:00Z", returnMethod: "client", returnName: "Client A",
    order: { ...order, id: "o4", order_number: "ORD-204" } };
  const fetchMock = jest.fn(async url => {
    const params = new URL(String(url), "http://localhost").searchParams;
    return json(params.has("from") && params.get("from") === "2099-01-01"
      ? { ...payload, requests: [], trips: [payload.trips[0], movedPickup, waiterReturn, clientReturn] }
      : { ...payload, requests: [], trips: [payload.trips[0]] });
  });
  global.fetch = fetchMock as any;
  try {
    renderAllDates();
    fireEvent.click((await screen.findAllByRole("button", { name: "Manage return" }))[0]);
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    pickSuggestionDates(editor);
    expect(await within(editor).findByRole("button", { name: /Pickup: ORD-202/ })).toHaveTextContent("2 Jan 2099");
    expect(within(editor).getByRole("button", { name: /Waiter return: ORD-203/ })).toBeVisible();
    expect(within(editor).getByRole("button", { name: /Client return: ORD-204/ })).toBeVisible();
    const suggestionCall = fetchMock.mock.calls.find(([url]) => new URL(String(url), "http://localhost").searchParams.get("from") === "2099-01-01");
    const params = new URL(String(suggestionCall![0]), "http://localhost").searchParams;
    expect(params.get("dateBasis")).toBe("pickup");
    expect(params.get("includeReturns")).toBe("1");
  } finally { global.fetch = original; }
});

test("the admin notification opens the exact pending request", async () => {
  mockQuery = { tripId: "trip-a", collectionAction: "review" };
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json(payload)) as any;
  try {
    renderAllDates();
    const editor = await screen.findByRole("region", { name: "Reschedule collection" });
    expect(within(editor).getByRole("heading", { name: /Manage return ORD-201/ })).toBeVisible();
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

test("selecting an event date keeps orders with no pickup and pickups booked on another date", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue(json({ ...payload, requests: [], trips: [payload.trips[1],
    { id: null, status: "needs_booking", driver_id: null, scheduled_for: null, order: { ...order, id: "unassigned", order_number: "ORD-UNASSIGNED" } }] }));
  global.fetch = fetchMock as any;
  try {
    renderAllDates();
    await screen.findByText(/ORD-202/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Date applies to"), { target: { value: "event" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Specific date" }));
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => new URL(String(url), "http://localhost").searchParams.get("from") === "2099-01-01")).toBe(true));
    expect(screen.getByText(/ORD-202/)).toBeVisible();
    expect(screen.getByText(/ORD-UNASSIGNED/)).toBeVisible();
    const params = new URL(fetchMock.mock.calls.find(([url]) => new URL(String(url), "http://localhost").searchParams.get("from") === "2099-01-01")![0], "http://localhost").searchParams;
    expect(params.get("dateBasis")).toBe("event"); expect(params.has("allDates")).toBe(false);
  } finally { global.fetch = original; }
});

test("collected orders are hidden from the queue and order picker until history is enabled", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json({ ...payload, requests: [], trips: [{ ...payload.trips[0], status: "completed" }],
    deliveries: [{ ...order, collectionCompleted: true }] })) as any;
  try {
    renderAllDates();
    await screen.findByText("No collections match these filters.");
    expect(screen.queryByRole("option", { name: /ORD-201/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Show completed / collected"));
    expect(screen.getByRole("option", { name: /ORD-201.*Collected/ })).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("ORD-201");
  } finally { global.fetch = original; }
});

test("Kanban groups every return method and offers the same change action", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json({ ...payload, requests: [], trips: [
    { id: null, status: "needs_booking", driver_id: null, scheduled_for: null, order: { ...order, id: "o3", order_number: "ORD-203" } },
    { id: null, status: "scheduled_return", driver_id: null, scheduled_for: "2099-01-02T09:00:00Z", returnMethod: "waiter", returnName: "Waiter A", order: { ...order, id: "o4", order_number: "ORD-204" } },
    { id: "trip-c", status: "en_route", driver_id: "d1", scheduled_for: "2099-01-02T09:00:00Z", order: { ...order, id: "o5", order_number: "ORD-205" } },
  ] })) as any;
  try {
    renderAllDates();
    const board = await screen.findByRole("tabpanel", { name: "Kanban board" });
    expect(within(board).getByRole("region", { name: "Needs a plan" })).toHaveTextContent("ORD-203");
    expect(within(board).getByRole("region", { name: "Scheduled" })).toHaveTextContent("ORD-204");
    expect(within(board).getByRole("region", { name: "In progress" })).toHaveTextContent("ORD-205");
    expect(within(board).getByRole("region", { name: "In progress" })).toHaveTextContent("In progress");
    expect(within(board).getAllByRole("link", { name: /Manage return/ })).toHaveLength(2);
    expect(within(board).getByRole("link", { name: /View return progress/ })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "List" }));
    expect(screen.getByRole("tabpanel", { name: "Collection list" })).toHaveTextContent("ORD-204");
  } finally { global.fetch = original; }
});

test("History opens collected returns and hides active work", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async url => json(String(url).includes("action=history") ? { entries: [{ id: "a1", entity_id: "o2",
    orderNumber: "ORD-202", actorName: "Admin A", action: "collection_assignment_changed",
    created_at: "2026-12-08T10:00:00Z", details: { reason: "Driver unavailable" } }] } : { ...payload, requests: [], trips: [
    payload.trips[0], { ...payload.trips[1], status: "completed" },
  ] })) as any;
  try {
    renderAllDates();
    await screen.findByRole("tabpanel", { name: "Kanban board" });
    fireEvent.click(screen.getByRole("tab", { name: "History" }));
    const history = screen.getByRole("tabpanel", { name: "Collection history" });
    expect(history).toHaveTextContent("ORD-202");
    expect(history).not.toHaveTextContent("ORD-201");
    expect(await screen.findByText(/Driver unavailable/)).toBeVisible();
    expect(screen.getByRole("region", { name: "Collection change history" })).toHaveTextContent("Admin A");
  } finally { global.fetch = original; }
});

test("event-day and later pickups are calculated in company time from the saved assignment", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue(json(payload)) as any;
  try {
    renderAllDates();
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
    renderAllDates();
    await screen.findByText(/ORD-201/);
    fireEvent.change(screen.getByLabelText("Date applies to"), { target: { value: "pickup" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Specific date" }));
    fireEvent.change(screen.getByLabelText("Pick a date"), { target: { value: "2099-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Manage return" }))[0]);
    const editor = screen.getByRole("region", { name: "Reschedule collection" });
    fireEvent.change(within(editor).getByLabelText("Return date"), { target: { value: "2099-01-02" } });
    fireEvent.change(within(editor).getByLabelText("Return time"), { target: { value: "11:30" } });
    fireEvent.change(within(editor).getByLabelText("Reason for change"), { target: { value: "New pickup window" } });
    fireEvent.click(within(editor).getByRole("button", { name: "Save return changes" }));
    expect(await screen.findByText(/Pickup moved to .*11:30/)).toBeVisible();
    expect(await screen.findByText("No collections match these filters.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show new pickup date" }));
    expect(await screen.findByText(/ORD-201/)).toBeVisible();
    expect(screen.getByLabelText("Pick a date")).toHaveValue("2099-01-02");
  } finally { global.fetch = original; }
});
