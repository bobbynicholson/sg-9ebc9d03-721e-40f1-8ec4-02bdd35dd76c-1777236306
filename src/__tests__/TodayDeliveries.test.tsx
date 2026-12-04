import { render, screen } from "@testing-library/react";
import { TodayDeliveries } from "@/components/driver/TodayDeliveries";

const props = { loading: false, driverName: "Ronan Whittaker", orderHref: (id: string) => `/order/${id}`, statusLabel: (s: string) => s === "delivered" ? "Delivered" : "Ready" };
const delivered = { id: "today", order_number: "ORD-918985", client_name: "Client", venue_address: "Venue", status: "delivered", delivered_at: "2026-12-03T10:38:33Z" };

test("keeps today's delivered job visible with its status and local delivery time", () => {
  render(<TodayDeliveries {...props} jobs={[delivered]} />);
  expect(screen.getByRole("heading", { name: "Today’s deliveries" })).toBeVisible();
  expect(screen.getByText("Delivered at 12:38")).toBeVisible();
  expect(screen.getByText(/Ronan Whittaker · 1 today · 1 delivered · 0 left to do/)).toBeVisible();
  expect(screen.getByRole("link", { name: "ORD-918985 · Client" })).toHaveAttribute("href", "/order/today");
});

test("shows pending and delivered jobs together without counting a duplicate twice", () => {
  render(<TodayDeliveries {...props} jobs={[{ ...delivered, status: "ready" }, delivered, { ...delivered, id: "pending", order_number: "ORD-2", status: "ready", delivered_at: null }]} />);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText(/2 today · 1 delivered · 1 left to do/)).toBeVisible();
  expect(screen.getByText("Ready")).toBeVisible();
});

test("does not claim there are no deliveries while loading", () => {
  const { rerender } = render(<TodayDeliveries {...props} jobs={[]} loading />);
  expect(screen.getByRole("status")).toHaveTextContent("Checking today’s work");
  expect(screen.queryByText("No deliveries scheduled for today.")).not.toBeInTheDocument();
  rerender(<TodayDeliveries {...props} jobs={[]} />);
  expect(screen.getByText("No deliveries scheduled for today.")).toBeVisible();
});

test("shows the pickup and delivery points and elapsed pickup-to-delivery time", () => {
  render(<TodayDeliveries {...props} jobs={[{ ...delivered, picked_up_at: "2026-12-03T09:35:03Z", pickup_address: "Dispatch kitchen" }]} />);
  expect(screen.getByText("Dispatch kitchen")).toBeVisible();
  expect(screen.getByText("Venue")).toBeVisible();
  expect(screen.getByText("11:35")).toBeVisible();
  expect(screen.getByText("12:38")).toBeVisible();
  expect(screen.getByText("1h 3m")).toBeVisible();
});

test("keeps missing or inconsistent timing explicit instead of inventing a duration", () => {
  const { rerender } = render(<TodayDeliveries {...props} jobs={[delivered]} />);
  expect(screen.getByText("Pickup location not recorded")).toBeVisible();
  expect(screen.getByText("Time not recorded")).toBeVisible();
  rerender(<TodayDeliveries {...props} jobs={[{ ...delivered, picked_up_at: "2026-12-03T11:00:00Z" }]} />);
  expect(screen.getByText("Time not recorded")).toBeVisible();
});

test("supports overnight delivery duration", () => {
  render(<TodayDeliveries {...props} jobs={[{ ...delivered, picked_up_at: "2026-12-02T21:30:00Z", delivered_at: "2026-12-02T23:15:00Z" }]} />);
  expect(screen.getByText("23:30")).toBeVisible();
  expect(screen.getByText("01:15")).toBeVisible();
  expect(screen.getByText("1h 45m")).toBeVisible();
});
