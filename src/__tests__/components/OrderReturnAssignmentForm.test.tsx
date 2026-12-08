import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OrderReturnAssignmentForm } from "@/components/admin/dispatch/OrderReturnAssignmentForm";

jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ slug: "spit-braai-delivery" }) }));

const response = (body: unknown, ok = true) => ({ ok, json: async () => body });
const details = {
  timezone: "Africa/Johannesburg",
  order: { equipment_return_method: "waiter", equipment_return_scheduled_for: null, equipment_return_waiter_id: "w1" },
  trips: [],
  drivers: [{ id: "d1", full_name: "Driver A" }],
  waiters: [{ id: "w1", full_name: "Waiter A" }],
};

test("a waiter return can be changed to a driver with one order-level save", async () => {
  const original = global.fetch;
  const onChanged = jest.fn();
  const fetchMock = jest.fn(async (_url, options) => response(options?.method === "POST" ? { ok: true } : details));
  global.fetch = fetchMock as any;
  try {
    render(<OrderReturnAssignmentForm orderId="o1" onChanged={onChanged} />);
    expect(await screen.findByRole("option", { name: "Waiter A" })).toBeInTheDocument();
    expect(screen.getByLabelText("Who will return the equipment?")).toHaveValue("waiter");
    fireEvent.change(screen.getByLabelText("Who will return the equipment?"), { target: { value: "driver" } });
    fireEvent.change(screen.getByLabelText("Collection driver"), { target: { value: "d1" } });
    fireEvent.change(screen.getByLabelText("Return date"), { target: { value: "2099-01-03" } });
    fireEvent.change(screen.getByLabelText(/Return time/), { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText("Reason for change"), { target: { value: "Waiter unavailable" } });
    fireEvent.click(screen.getByRole("button", { name: "Save return assignment" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    const post = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!;
    expect(JSON.parse(post[1].body)).toMatchObject({ action: "changeOrder", orderId: "o1",
      returnMethod: "driver", driverId: "d1", waiterId: null, reason: "Waiter unavailable" });
  } finally { global.fetch = original; }
});

test("a started return cannot be reassigned", async () => {
  const original = global.fetch;
  global.fetch = jest.fn(async () => response({ ...details, trips: [{ id: "trip", driver_id: "d1", status: "en_route",
    scheduled_for: "2099-01-03T08:00:00Z", en_route_at: "2099-01-03T07:00:00Z", picked_up_at: null, completed_at: null }] })) as any;
  try {
    render(<OrderReturnAssignmentForm orderId="o1" onChanged={jest.fn()} />);
    expect(await screen.findByText(/return has started/)).toBeVisible();
    expect(screen.getByLabelText("Who will return the equipment?")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save return assignment" })).toBeDisabled();
  } finally { global.fetch = original; }
});
