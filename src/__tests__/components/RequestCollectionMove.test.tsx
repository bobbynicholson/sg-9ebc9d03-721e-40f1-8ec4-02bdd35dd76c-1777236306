import { fireEvent, render, screen } from "@testing-library/react";
import { RequestCollectionMove } from "@/components/driver/RequestCollectionMove";

jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => path }) }));

test("a driver can propose an assigned waiter without moving the scheduled pickup", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn(async (url, options) => ({
    ok: true, json: async () => options?.method === "POST" ? { ok: true } :
      String(url).includes("action=returnOptions") ? { alternateReturnsAvailable: true, waiters: [{ id: "w1", full_name: "Waiter A" }] } : { drivers: [] },
  }));
  global.fetch = fetchMock as any;
  try {
    render(<RequestCollectionMove assignmentId="trip-1" />);
    fireEvent.click(screen.getByRole("button", { name: /request a new pickup time/i }));
    fireEvent.change(screen.getByLabelText("Who will return the equipment?"), { target: { value: "waiter" } });
    await screen.findByRole("option", { name: "Waiter A" });
    fireEvent.change(screen.getByLabelText("Return waiter"), { target: { value: "w1" } });
    fireEvent.change(screen.getByLabelText("New pickup date"), { target: { value: "2099-01-02" } });
    fireEvent.change(screen.getByLabelText("New pickup time"), { target: { value: "11:00" } });
    fireEvent.change(screen.getByLabelText("Why do you need to move the pickup?"), { target: { value: "Waiter is already there" } });
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText(/stays on the current schedule until it is approved/i)).toBeVisible();
    expect(JSON.parse(fetchMock.mock.calls.find(([, options]) => options?.method === "POST")![1].body))
      .toMatchObject({ action: "request", returnMethod: "waiter", waiterId: "w1" });
  } finally { global.fetch = original; }
});


test("driver must provide a nonblank reason and the request sends it trimmed", async () => {
  const original = global.fetch;
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, drivers: [{ id: "backup", full_name: "Backup driver" }] }) });
  global.fetch = fetchMock;
  try {
    render(<RequestCollectionMove assignmentId="trip-1" />);
    fireEvent.click(screen.getByRole("button", { name: /request a new pickup time/i }));
    fireEvent.change(screen.getByLabelText("New pickup date"), { target: { value: "2099-01-02" } });
    fireEvent.change(screen.getByLabelText("New pickup time"), { target: { value: "11:00" } });
    const reason = screen.getByLabelText("Why do you need to move the pickup?");
    const submit = screen.getByRole("button", { name: "Send request" });
    fireEvent.change(reason, { target: { value: "  " } });
    expect(submit).toBeDisabled();
    expect(fetchMock.mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
    fireEvent.change(await screen.findByLabelText("Suggest another driver (optional)"), { target: { value: "backup" } });
    fireEvent.change(reason, { target: { value: "  Combine nearby pickups  " } });
    fireEvent.click(submit);
    expect(await screen.findByText(/request saved for dispatch/i)).toBeVisible();
    expect(JSON.parse(fetchMock.mock.calls.find(([, opts]) => opts?.method === "POST")![1].body)).toMatchObject({
      action: "request", assignmentId: "trip-1", reason: "Combine nearby pickups", driverId: "backup",
    });
  } finally { global.fetch = original; }
});
