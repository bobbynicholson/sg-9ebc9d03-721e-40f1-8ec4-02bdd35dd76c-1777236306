import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettlementDayDetails, settlementDayLabel } from "@/components/driver/SettlementDayDetails";
import { groupSettlementDays } from "@/lib/settlementDays";
import { staffOrderHref } from "@/lib/orderUrls";
import type { DriverPaySummary, ShiftPayLine } from "@/services/driverPayService";

jest.mock("@/lib/tenantUrl", () => ({ useTenantHref: () => ({ withSlug: (path: string) => `/company${path}` }) }));
const money = (value: number) => `R ${value.toFixed(2)}`;
function shift(id: string, date: string, start: string, end: string, hours: number, role: "driver" | "waiter" = "driver"): ShiftPayLine {
  return { shift_id: id, shift_date: date, actual_start: `${date}T${start}:00Z`, actual_end: `${date}T${end}:00Z`, hours, pay: hours * 50, hourly_rate: 50, multiplier: 1, role };
}
function summary(): DriverPaySummary {
  return {
    timezone: "Africa/Johannesburg", rates: { hourly_rate: 50, distance_rate_per_km: 2, base_callout_fee: 0 },
    shifts: [shift("late", "2026-12-03", "12:00", "13:00", 1), shift("old", "2026-12-02", "13:00", "13:30", .5), shift("first", "2026-12-03", "09:00", "10:00", 1), shift("waiter", "2026-12-03", "10:00", "11:00", 1, "waiter")],
    deliveries: [{ order_id: "order", order_number: "ORD-918985", event_date: "2026-12-01", delivery_completed_at: "2026-12-02T22:30:00Z", distance_km: 10, distance_rate: 2, distance_pay: 20, callout_fee: 0, total: 20, distance_source: "order" }],
    totals: { hours_total: 3.5, hourly_pay: 175, distance_total_km: 10, distance_pay: 20, callout_pay: 0, grand_total: 195 },
  };
}

test("combines roles by company day, preserves totals, and excludes gaps between shifts", () => {
  const days = groupSettlementDays(summary());
  expect(days.map(day => day.date)).toEqual(["2026-12-03", "2026-12-02"]);
  expect(days[0].shifts.map(row => row.shift_id)).toEqual(["first", "waiter", "late"]);
  expect(days[0]).toMatchObject({ hours: 3, hourlyPay: 150, deliveryPay: 20, total: 170, distanceKm: 10, firstClockIn: "2026-12-03T09:00:00Z", lastClockOut: "2026-12-03T13:00:00Z" });
  expect(days.reduce((sum, day) => sum + day.total, 0)).toBe(195);
});

test("keeps held entries visible while excluding their time and kilometres", () => {
  const data = summary();
  data.shifts.push({ ...shift("held", "2026-12-03", "00:00", "23:00", 80), needs_review: true, pay: 0 });
  data.deliveries.push({ ...data.deliveries[0], order_id: "held", event_date: null, delivery_completed_at: null, distance_km: 1000, total: 0, route_distance_review_required: true });
  const days = groupSettlementDays(data);
  expect(days[0]).toMatchObject({ hours: 3, hourlyPay: 150, distanceKm: 10, reviews: 1 });
  expect(days.at(-1)).toMatchObject({ date: "undated", distanceKm: 0, reviews: 1 });
});

test("uses event date when completion is missing and retains delivery-only days", () => {
  const data = summary();
  data.deliveries[0].delivery_completed_at = null;
  expect(groupSettlementDays(data).at(-1)).toMatchObject({ date: "2026-12-01", hours: 0, total: 20 });
});

test("daily toggle shows all role clocks, totals and the correct delivery link", async () => {
  const user = userEvent.setup();
  render(<SettlementDayDetails summary={summary()} formatMoney={money} />);
  const heading = screen.getByRole("heading", { name: settlementDayLabel("2026-12-03") });
  const details = heading.closest("details")!;
  expect(details).toHaveAttribute("open");
  expect(within(details).getAllByText("Clock in")).toHaveLength(3);
  expect(within(details).getAllByText("Clock out")).toHaveLength(3);
  expect(within(details).getByText("11:00:00")).toBeVisible();
  expect(within(details).getByRole("link", { name: "ORD-918985" })).toHaveAttribute("href", `/company${staffOrderHref("order", "admin")}`);
  await user.click(heading.closest("summary")!);
  expect(details).not.toHaveAttribute("open");
  await user.click(heading.closest("summary")!);
  expect(details).toHaveAttribute("open");
  expect(within(details).getByText(/Waiter.*1h 00m/)).toBeVisible();
});

test("correction actions target the exact driver shift and exclude waiter shifts", async () => {
  const user = userEvent.setup(), edit = jest.fn(), remove = jest.fn();
  render(<SettlementDayDetails summary={summary()} formatMoney={money} onEditShift={edit} onDeleteShift={remove} />);
  const day = screen.getByRole("region", { name: `Shifts for ${settlementDayLabel("2026-12-03")}` });
  const edits = within(day).getAllByRole("button", { name: /Edit driver shift/ });
  const deletes = within(day).getAllByRole("button", { name: /Delete driver shift/ });
  expect(edits).toHaveLength(2);
  await user.click(edits[0]); await user.click(deletes[1]);
  expect(edit.mock.calls[0][0].shift_id).toBe("first");
  expect(remove.mock.calls[0][0].shift_id).toBe("late");
});

test("restores total work, total kilometres and first-in/last-out summary", () => {
  render(<SettlementDayDetails summary={summary()} formatMoney={money} />);
  expect(screen.getByText("Total worked time").parentElement).toHaveTextContent("3h 30m");
  expect(screen.getByText("Total kilometres").parentElement).toHaveTextContent("10.00 km");
  expect(screen.getByText("Includes estimated mileage")).toBeVisible();
  expect(screen.getByText(/First in 11:00:00.*Last out 15:00:00/)).toBeVisible();
});

test("driver links stay in the driver portal", () => {
  render(<SettlementDayDetails summary={summary()} formatMoney={money} portalRole="driver" />);
  expect(screen.getByRole("link", { name: "ORD-918985" })).toHaveAttribute("href", `/company${staffOrderHref("order", "driver")}`);
  expect(screen.getByRole("link", { name: "Chat about this delivery" })).toHaveAttribute("href", `/company${staffOrderHref("order", "driver", { openChat: true })}`);
  expect(screen.queryByRole("button", { name: /Edit driver shift/ })).not.toBeInTheDocument();
});

test("empty period explains there are no recorded shifts or deliveries", () => {
  render(<SettlementDayDetails summary={{ ...summary(), shifts: [], deliveries: [] }} formatMoney={money} />);
  expect(screen.getByText("No recorded shifts or deliveries in this period.")).toBeVisible();
});
